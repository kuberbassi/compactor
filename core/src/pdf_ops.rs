//! Pure-Rust headless PDF structural engine using `lopdf`.
//!
//! Handles page counting, structural stream compression, metadata scrubbing,
//! multi-PDF merging (order-preserving), page reordering/rotation, extraction,
//! margin cropping, and image-to-PDF compilation across WASM, Desktop, and Android.

use std::collections::BTreeMap;

use image::GenericImageView;
use lopdf::{dictionary, Document, Object, ObjectId, Stream};
use miniz_oxide::deflate::compress_to_vec_zlib;

use crate::{CoreError, CoreResult};

const MAX_PDF_PAGES: usize = 25_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PdfPageSize {
    #[default]
    Fit,
    A4,
    Letter,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PdfOrientation {
    #[default]
    Auto,
    Portrait,
    Landscape,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct PdfImageLayoutOptions {
    pub page_size: PdfPageSize,
    pub orientation: PdfOrientation,
    pub margin_pts: f32,
}

fn parse_jpeg_dimensions_and_components(bytes: &[u8]) -> Option<(u32, u32, u8)> {
    if bytes.len() < 4 || bytes[0] != 0xff || bytes[1] != 0xd8 {
        return None;
    }
    let mut i = 2usize;
    while i + 4 <= bytes.len() {
        if bytes[i] != 0xff {
            return None;
        }
        let marker = bytes[i + 1];
        i += 2;
        if marker == 0xd8 || marker == 0xd9 || marker == 0x01 || (0xd0..=0xd7).contains(&marker) {
            continue;
        }
        if i + 2 > bytes.len() {
            return None;
        }
        let seg_len = u16::from_be_bytes([bytes[i], bytes[i + 1]]) as usize;
        if seg_len < 2 || i + seg_len > bytes.len() {
            return None;
        }
        if matches!(marker, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf) {
            if seg_len < 8 {
                return None;
            }
            let h = u16::from_be_bytes([bytes[i + 3], bytes[i + 4]]) as u32;
            let w = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
            let comps = bytes[i + 7];
            return (w > 0 && h > 0 && (comps == 1 || comps == 3)).then_some((w, h, comps));
        }
        i += seg_len;
    }
    None
}

fn composite_image_to_rgb8(img: &image::DynamicImage) -> (u32, u32, Vec<u8>) {
    let (w, h) = img.dimensions();
    let rgba = img.to_rgba8();
    let mut rgb = Vec::with_capacity((w as usize) * (h as usize) * 3);
    for px in rgba.chunks_exact(4) {
        let a = px[3] as u16;
        if a == 255 {
            rgb.extend_from_slice(&px[..3]);
        } else if a == 0 {
            rgb.extend_from_slice(&[255, 255, 255]);
        } else {
            let inv = 255 - a;
            rgb.push(((px[0] as u16 * a + 255 * inv) / 255) as u8);
            rgb.push(((px[1] as u16 * a + 255 * inv) / 255) as u8);
            rgb.push(((px[2] as u16 * a + 255 * inv) / 255) as u8);
        }
    }
    (w, h, rgb)
}

/// Compiles encoded JPEG/PNG/WebP images directly into a multi-page PDF.
/// JPEGs are embedded losslessly as `/DCTDecode` streams without re-encoding; other formats are
/// alpha-composited over white and embedded as zlib `/FlateDecode` RGB streams.
pub fn images_to_pdf(images: &[&[u8]], options: PdfImageLayoutOptions) -> CoreResult<Vec<u8>> {
    if images.is_empty() {
        return Err(CoreError::InvalidInput("No images provided for PDF creation".into()));
    }
    if images.len() > MAX_PDF_PAGES {
        return Err(CoreError::InvalidInput(format!(
            "Image count exceeds safety limit of {MAX_PDF_PAGES} pages."
        )));
    }

    let margin = options.margin_pts.clamp(0.0, 144.0);
    let mut doc = Document::with_version("1.7");
    let pages_id = doc.new_object_id();
    let mut kids: Vec<Object> = Vec::with_capacity(images.len());

    for (idx, bytes) in images.iter().enumerate() {
        if bytes.is_empty() {
            return Err(CoreError::InvalidInput(format!("Image #{} is empty", idx + 1)));
        }

        let (img_w, img_h, xobject_stream) =
            if let Some((w, h, comps)) = parse_jpeg_dimensions_and_components(bytes) {
                let cs = if comps == 1 { "DeviceGray" } else { "DeviceRGB" };
                let dict = dictionary! {
                    "Type" => "XObject",
                    "Subtype" => "Image",
                    "Width" => w as i64,
                    "Height" => h as i64,
                    "ColorSpace" => cs,
                    "BitsPerComponent" => 8,
                    "Filter" => "DCTDecode",
                };
                (w, h, Stream::new(dict, bytes.to_vec()))
            } else {
                let decoded = image::load_from_memory(bytes).map_err(|e| {
                    CoreError::InvalidInput(format!("Failed to decode image #{}: {e}", idx + 1))
                })?;
                let (w, h, rgb) = composite_image_to_rgb8(&decoded);
                let compressed = compress_to_vec_zlib(&rgb, 6);
                let dict = dictionary! {
                    "Type" => "XObject",
                    "Subtype" => "Image",
                    "Width" => w as i64,
                    "Height" => h as i64,
                    "ColorSpace" => "DeviceRGB",
                    "BitsPerComponent" => 8,
                    "Filter" => "FlateDecode",
                };
                (w, h, Stream::new(dict, compressed))
            };

        let raw_w = img_w as f32;
        let raw_h = img_h as f32;
        let (mut page_w, mut page_h) = match options.page_size {
            PdfPageSize::Fit => (raw_w + margin * 2.0, raw_h + margin * 2.0),
            PdfPageSize::A4 => (595.28f32, 841.89f32),
            PdfPageSize::Letter => (612.0f32, 792.0f32),
        };

        if options.page_size != PdfPageSize::Fit {
            let is_landscape = match options.orientation {
                PdfOrientation::Landscape => true,
                PdfOrientation::Portrait => false,
                PdfOrientation::Auto => raw_w > raw_h,
            };
            if (is_landscape && page_w < page_h) || (!is_landscape && page_w > page_h) {
                std::mem::swap(&mut page_w, &mut page_h);
            }
        }

        let draw_area_w = (page_w - margin * 2.0).max(10.0);
        let draw_area_h = (page_h - margin * 2.0).max(10.0);
        let img_aspect = raw_w / raw_h;
        let area_aspect = draw_area_w / draw_area_h;
        let (draw_w, draw_h) = if img_aspect > area_aspect {
            (draw_area_w, draw_area_w / img_aspect)
        } else {
            (draw_area_h * img_aspect, draw_area_h)
        };
        let x = margin + (draw_area_w - draw_w) / 2.0;
        let y = margin + (draw_area_h - draw_h) / 2.0;

        let image_id = doc.add_object(xobject_stream);
        let content = format!(
            "q\n{draw_w:.3} 0 0 {draw_h:.3} {x:.3} {y:.3} cm\n/Im0 Do\nQ\n"
        );
        let content_id = doc.add_object(Stream::new(dictionary! {}, content.into_bytes()));
        let resources = dictionary! {
            "XObject" => dictionary! {
                "Im0" => image_id,
            },
        };
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), page_w.into(), page_h.into()],
            "Resources" => resources,
            "Contents" => content_id,
        });
        kids.push(Object::Reference(page_id));
    }

    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => images.len() as i64,
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);

    let mut out = Vec::new();
    doc.save_to(&mut out)
        .map_err(|e| CoreError::Encode(format!("Failed to serialize image PDF: {e}")))?;
    Ok(out)
}

/// Returns the number of pages in a PDF buffer.
pub fn pdf_page_count(bytes: &[u8]) -> CoreResult<u32> {
    if bytes.is_empty() {
        return Err(CoreError::InvalidInput("Empty PDF input".into()));
    }
    let doc = Document::load_mem(bytes)
        .map_err(|e| CoreError::InvalidInput(format!("Invalid PDF: {e}")))?;
    Ok(doc.get_pages().len() as u32)
}

fn scrub_metadata_objects(doc: &mut Document) {
    doc.trailer.remove(b"Info");
    if let Ok(catalog) = doc.catalog_mut() {
        catalog.remove(b"Metadata");
        catalog.remove(b"PieceInfo");
    }
}

/// Compresses PDF streams, prunes unreferenced objects, and optionally strips Info/XMP/PieceInfo metadata.
/// Never returns a buffer larger than the input unless `remove_metadata` is explicitly requested and scrubbing removed data.
pub fn compress_pdf_structural(bytes: &[u8], remove_metadata: bool) -> CoreResult<Vec<u8>> {
    if bytes.is_empty() {
        return Err(CoreError::InvalidInput("Empty PDF input".into()));
    }
    let mut doc = Document::load_mem(bytes)
        .map_err(|e| CoreError::InvalidInput(format!("Invalid PDF: {e}")))?;

    if remove_metadata {
        scrub_metadata_objects(&mut doc);
    }

    doc.prune_objects();
    doc.delete_zero_length_streams();
    doc.compress();

    let mut out = Vec::with_capacity(bytes.len());
    doc.save_to(&mut out)
        .map_err(|e| CoreError::Encode(format!("Failed to save PDF: {e}")))?;

    if out.len() < bytes.len() || remove_metadata {
        Ok(out)
    } else {
        Ok(bytes.to_vec())
    }
}

/// Merges multiple PDF buffers sequentially in exact document and page order.
pub fn merge_pdfs(inputs: &[&[u8]]) -> CoreResult<Vec<u8>> {
    if inputs.is_empty() {
        return Err(CoreError::InvalidInput("No PDF documents provided to merge".into()));
    }

    let mut max_id: u32 = 1;
    let mut ordered_page_ids: Vec<ObjectId> = Vec::new();
    let mut documents_pages: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut documents_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut merged = Document::with_version("1.7");

    for (idx, bytes) in inputs.iter().enumerate() {
        let mut doc = Document::load_mem(bytes)
            .map_err(|e| CoreError::InvalidInput(format!("Failed to parse PDF #{}: {e}", idx + 1)))?;
        doc.renumber_objects_with(max_id);
        max_id = doc.max_id + 1;

        for (_, object_id) in doc.get_pages() {
            if ordered_page_ids.len() >= MAX_PDF_PAGES {
                return Err(CoreError::InvalidInput(format!(
                    "Merged PDF exceeds safety limit of {MAX_PDF_PAGES} pages."
                )));
            }
            if let Ok(page_obj) = doc.get_object(object_id) {
                ordered_page_ids.push(object_id);
                documents_pages.insert(object_id, page_obj.clone());
            }
        }
        documents_objects.extend(doc.objects);
    }

    let mut catalog_object: Option<(ObjectId, Object)> = None;
    let mut pages_object: Option<(ObjectId, Object)> = None;

    for (object_id, object) in documents_objects {
        match object.type_name().unwrap_or(b"") {
            b"Catalog" => {
                if catalog_object.is_none() {
                    catalog_object = Some((object_id, object));
                }
            }
            b"Pages" => {
                if let Ok(dictionary) = object.as_dict() {
                    let mut dictionary = dictionary.clone();
                    if let Some((_, ref existing)) = pages_object {
                        if let Ok(old_dict) = existing.as_dict() {
                            dictionary.extend(old_dict);
                        }
                    }
                    pages_object = Some((
                        pages_object.as_ref().map(|(id, _)| *id).unwrap_or(object_id),
                        Object::Dictionary(dictionary),
                    ));
                }
            }
            b"Page" | b"Outlines" | b"Outline" => {}
            _ => {
                merged.objects.insert(object_id, object);
            }
        }
    }

    let (pages_id, pages_obj) = pages_object
        .ok_or_else(|| CoreError::InvalidInput("Missing Pages root in PDF".into()))?;
    let (catalog_id, catalog_obj) = catalog_object
        .ok_or_else(|| CoreError::InvalidInput("Missing Catalog root in PDF".into()))?;

    for &object_id in &ordered_page_ids {
        if let Some(mut object) = documents_pages.remove(&object_id) {
            if let Ok(dict) = object.as_dict_mut() {
                dict.set("Parent", pages_id);
            }
            merged.objects.insert(object_id, object);
        }
    }

    let mut pages_dict = pages_obj
        .as_dict()
        .map_err(|_| CoreError::InvalidInput("Invalid Pages dictionary".into()))?
        .clone();
    pages_dict.set("Count", ordered_page_ids.len() as u32);
    let kid_ids: Vec<Object> = ordered_page_ids.iter().map(|id| Object::Reference(*id)).collect();
    pages_dict.set("Kids", Object::Array(kid_ids));
    merged.objects.insert(pages_id, Object::Dictionary(pages_dict));

    let mut catalog_dict = catalog_obj
        .as_dict()
        .map_err(|_| CoreError::InvalidInput("Invalid Catalog dictionary".into()))?
        .clone();
    catalog_dict.set("Pages", pages_id);
    catalog_dict.remove(b"Outlines");
    merged.objects.insert(catalog_id, Object::Dictionary(catalog_dict));

    merged.trailer.set("Root", catalog_id);
    merged.max_id = max_id;
    merged.renumber_objects();
    merged.adjust_zero_pages();
    merged.compress();

    let mut out = Vec::new();
    merged
        .save_to(&mut out)
        .map_err(|e| CoreError::Encode(format!("Failed to save merged PDF: {e}")))?;
    Ok(out)
}

/// Flattens the page tree so all `Kids` hang directly off root `Pages` (resolving nested `/Pages` trees)
/// before mutating page order/rotation cleanly.
fn flatten_pages_parent(doc: &mut Document, pages_id: ObjectId, page_ids: &[ObjectId]) {
    for &pid in page_ids {
        if let Ok(dict) = doc.get_object_mut(pid).and_then(Object::as_dict_mut) {
            dict.set("Parent", pages_id);
        }
    }
}

/// Reorders, filters, and rotates pages in a PDF.
/// `page_commands` is a slice of `(one_based_page_number, rotation_delta_degrees)`.
pub fn reorganize_pdf(bytes: &[u8], page_commands: &[(u32, i32)]) -> CoreResult<Vec<u8>> {
    if page_commands.is_empty() {
        return Err(CoreError::InvalidInput("No pages selected".into()));
    }
    if page_commands.len() > MAX_PDF_PAGES {
        return Err(CoreError::InvalidInput("Requested page count exceeds safety ceiling".into()));
    }

    let mut doc = Document::load_mem(bytes)
        .map_err(|e| CoreError::InvalidInput(format!("Invalid PDF: {e}")))?;
    let existing_pages = doc.get_pages();

    let mut new_kids: Vec<Object> = Vec::with_capacity(page_commands.len());
    let mut keep_page_ids = Vec::with_capacity(page_commands.len());

    for &(page_num, rot_delta) in page_commands {
        let Some(&page_id) = existing_pages.get(&page_num) else {
            return Err(CoreError::InvalidInput(format!("Page {page_num} out of range")));
        };
        if rot_delta != 0 {
            if let Ok(page_dict) = doc.get_object_mut(page_id).and_then(Object::as_dict_mut) {
                let current_rot = page_dict
                    .get(b"Rotate")
                    .and_then(Object::as_i64)
                    .unwrap_or(0) as i32;
                let next_rot = ((current_rot + rot_delta) % 360 + 360) % 360;
                page_dict.set("Rotate", next_rot);
            }
        }
        new_kids.push(Object::Reference(page_id));
        keep_page_ids.push(page_id);
    }

    let pages_id = doc
        .catalog()
        .and_then(|c| c.get(b"Pages"))
        .and_then(Object::as_reference)
        .map_err(|_| CoreError::InvalidInput("Missing root Pages reference".into()))?;

    flatten_pages_parent(&mut doc, pages_id, &keep_page_ids);

    if let Ok(pages_dict) = doc.get_object_mut(pages_id).and_then(Object::as_dict_mut) {
        pages_dict.set("Kids", Object::Array(new_kids));
        pages_dict.set("Count", keep_page_ids.len() as u32);
    }

    doc.prune_objects();
    doc.compress();

    let mut out = Vec::new();
    doc.save_to(&mut out)
        .map_err(|e| CoreError::Encode(format!("Failed to save reorganized PDF: {e}")))?;
    Ok(out)
}

/// Rotates every page in a PDF by `degrees` (e.g. 90, 180, 270).
pub fn rotate_all_pages(bytes: &[u8], degrees: i32) -> CoreResult<Vec<u8>> {
    let doc = Document::load_mem(bytes)
        .map_err(|e| CoreError::InvalidInput(format!("Invalid PDF: {e}")))?;
    let commands: Vec<(u32, i32)> = doc
        .get_pages()
        .keys()
        .map(|&page_num| (page_num, degrees))
        .collect();
    reorganize_pdf(bytes, &commands)
}

/// Extracts specific 0-based page indices from a PDF in order.
pub fn extract_pdf_pages(bytes: &[u8], zero_based_indices: &[u32]) -> CoreResult<Vec<u8>> {
    if zero_based_indices.is_empty() {
        return Err(CoreError::InvalidInput("Select at least one page to extract".into()));
    }
    let commands: Vec<(u32, i32)> = zero_based_indices
        .iter()
        .map(|&idx| (idx.saturating_add(1), 0))
        .collect();
    reorganize_pdf(bytes, &commands)
}

fn obj_to_f32(obj: &Object) -> Option<f32> {
    match obj {
        Object::Integer(v) => Some(*v as f32),
        Object::Real(v) => Some(*v),
        _ => None,
    }
}

fn read_page_box(doc: &Document, page_id: ObjectId, pages_id: ObjectId) -> [f32; 4] {
    for target in [page_id, pages_id] {
        if let Ok(dict) = doc.get_dictionary(target) {
            for key in [b"CropBox".as_slice(), b"MediaBox".as_slice()] {
                if let Ok(Object::Array(arr)) = dict.get(key) {
                    if arr.len() == 4 {
                        if let (Some(x0), Some(y0), Some(x1), Some(y1)) = (
                            obj_to_f32(&arr[0]),
                            obj_to_f32(&arr[1]),
                            obj_to_f32(&arr[2]),
                            obj_to_f32(&arr[3]),
                        ) {
                            return [x0, y0, x1, y1];
                        }
                    }
                }
            }
        }
    }
    [0.0, 0.0, 612.0, 792.0]
}

/// Crops margins off every page in a PDF by percentage (0..45%).
pub fn crop_pdf_margins(bytes: &[u8], margin_pct: f32) -> CoreResult<Vec<u8>> {
    let pct = margin_pct.clamp(0.0, 45.0);
    let mut doc = Document::load_mem(bytes)
        .map_err(|e| CoreError::InvalidInput(format!("Invalid PDF: {e}")))?;
    let pages_id = doc
        .catalog()
        .and_then(|c| c.get(b"Pages"))
        .and_then(Object::as_reference)
        .map_err(|_| CoreError::InvalidInput("Missing root Pages reference".into()))?;
    let pages = doc.get_pages();

    for (_, page_id) in pages {
        let [x0, y0, x1, y1] = read_page_box(&doc, page_id, pages_id);
        let w = (x1 - x0).abs();
        let h = (y1 - y0).abs();
        let dx = w * (pct / 100.0);
        let dy = h * (pct / 100.0);
        let nx0 = x0.min(x1) + dx;
        let ny0 = y0.min(y1) + dy;
        let nx1 = (x0.max(x1) - dx).max(nx0 + 10.0);
        let ny1 = (y0.max(y1) - dy).max(ny0 + 10.0);
        if let Ok(dict) = doc.get_object_mut(page_id).and_then(Object::as_dict_mut) {
            dict.set(
                "CropBox",
                Object::Array(vec![nx0.into(), ny0.into(), nx1.into(), ny1.into()]),
            );
        }
    }

    doc.compress();
    let mut out = Vec::new();
    doc.save_to(&mut out)
        .map_err(|e| CoreError::Encode(format!("Failed to save cropped PDF: {e}")))?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::{dictionary, Stream};

    fn make_sample_pdf(num_pages: u32, title: &str) -> Vec<u8> {
        let mut doc = Document::with_version("1.7");
        let pages_id = doc.new_object_id();
        let mut kids = Vec::new();
        for _ in 0..num_pages {
            let content_id = doc.add_object(Stream::new(dictionary! {}, b"BT /F1 12 Tf 72 720 Td (Hello) Tj ET".to_vec()));
            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
                "Contents" => content_id,
            });
            kids.push(Object::Reference(page_id));
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => kids,
                "Count" => num_pages,
            }),
        );
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        let info_id = doc.add_object(dictionary! {
            "Title" => Object::string_literal(title),
        });
        doc.trailer.set("Root", catalog_id);
        doc.trailer.set("Info", info_id);

        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        bytes
    }

    #[test]
    fn counts_and_strips_metadata_during_structural_compress() {
        let pdf = make_sample_pdf(3, "Secret Title");
        assert_eq!(pdf_page_count(&pdf).unwrap(), 3);

        let compressed = compress_pdf_structural(&pdf, true).unwrap();
        assert_eq!(pdf_page_count(&compressed).unwrap(), 3);
        let reloaded = Document::load_mem(&compressed).unwrap();
        assert!(reloaded.trailer.get(b"Info").is_err(), "Info metadata should be stripped");
    }

    #[test]
    fn merges_multiple_pdfs_preserving_exact_order() {
        let a = make_sample_pdf(2, "Doc A");
        let b = make_sample_pdf(3, "Doc B");
        let merged = merge_pdfs(&[&a, &b]).unwrap();
        assert_eq!(pdf_page_count(&merged).unwrap(), 5);
    }

    #[test]
    fn reorganizes_rotates_extracts_and_crops_pages() {
        let pdf = make_sample_pdf(4, "Four Pages");
        let reorganized = reorganize_pdf(&pdf, &[(4, 90), (1, 180)]).unwrap();
        assert_eq!(pdf_page_count(&reorganized).unwrap(), 2);

        let rotated_all = rotate_all_pages(&reorganized, 90).unwrap();
        let doc = Document::load_mem(&rotated_all).unwrap();
        let pages = doc.get_pages();
        assert_eq!(doc.get_dictionary(pages[&1]).unwrap().get(b"Rotate").unwrap().as_i64().unwrap(), 180);
        assert_eq!(doc.get_dictionary(pages[&2]).unwrap().get(b"Rotate").unwrap().as_i64().unwrap(), 270);

        let extracted = extract_pdf_pages(&pdf, &[1, 3]).unwrap();
        assert_eq!(pdf_page_count(&extracted).unwrap(), 2);

        let cropped = crop_pdf_margins(&extracted, 10.0).unwrap();
        let cropped_doc = Document::load_mem(&cropped).unwrap();
        let first_crop = cropped_doc
            .get_dictionary(cropped_doc.get_pages()[&1])
            .unwrap()
            .get(b"CropBox")
            .unwrap()
            .as_array()
            .unwrap();
        assert_eq!(first_crop.len(), 4);
    }

    #[test]
    fn compiles_jpeg_and_png_images_into_pdf() {
        let png = crate::png_encode::encode_rgba(
            &vec![200u8; 16 * 8 * 4],
            16,
            8,
            crate::png_encode::PngOptions::default(),
        )
        .unwrap();
        let jpg = crate::image_ops::encode_jpeg_rgba(&vec![100u8; 8 * 16 * 4], 8, 16, 85, None)
            .unwrap();

        let pdf = images_to_pdf(
            &[&png, &jpg],
            PdfImageLayoutOptions {
                page_size: PdfPageSize::A4,
                orientation: PdfOrientation::Auto,
                margin_pts: 20.0,
            },
        )
        .unwrap();

        assert_eq!(pdf_page_count(&pdf).unwrap(), 2);
        let doc = Document::load_mem(&pdf).unwrap();
        let pages = doc.get_pages();
        let p1 = read_page_box(&doc, pages[&1], doc.catalog().unwrap().get(b"Pages").unwrap().as_reference().unwrap());
        let p2 = read_page_box(&doc, pages[&2], doc.catalog().unwrap().get(b"Pages").unwrap().as_reference().unwrap());
        // First image is landscape (16x8), second is portrait (8x16)
        assert!(p1[2] > p1[3], "Landscape image should use landscape A4");
        assert!(p2[3] > p2[2], "Portrait image should use portrait A4");
    }
}
