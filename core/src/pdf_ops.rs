//! Pure-Rust headless PDF structural engine using `lopdf`.
//!
//! Handles page counting, structural stream compression, metadata stripping,
//! multi-PDF merging, and page reordering/rotation across WebAssembly, Desktop, and Android.

use std::collections::BTreeMap;

use lopdf::{Document, Object, ObjectId};

use crate::{CoreError, CoreResult};

/// Returns the number of pages in a PDF buffer.
pub fn pdf_page_count(bytes: &[u8]) -> CoreResult<u32> {
    let doc = Document::load_mem(bytes)
        .map_err(|e| CoreError::InvalidInput(format!("Invalid PDF: {e}")))?;
    Ok(doc.get_pages().len() as u32)
}

/// Compresses PDF streams, prunes unreferenced objects, and optionally strips Info/XMP metadata.
/// Never returns a buffer larger than the input.
pub fn compress_pdf_structural(bytes: &[u8], remove_metadata: bool) -> CoreResult<Vec<u8>> {
    let mut doc = Document::load_mem(bytes)
        .map_err(|e| CoreError::InvalidInput(format!("Invalid PDF: {e}")))?;

    if remove_metadata {
        doc.trailer.remove(b"Info");
        if let Ok(catalog) = doc.catalog_mut() {
            catalog.remove(b"Metadata");
        }
    }

    doc.prune_objects();
    doc.delete_zero_length_streams();
    doc.compress();

    let mut out = Vec::with_capacity(bytes.len());
    doc.save_to(&mut out)
        .map_err(|e| CoreError::Encode(format!("Failed to save PDF: {e}")))?;

    if out.len() < bytes.len() {
        Ok(out)
    } else {
        Ok(bytes.to_vec())
    }
}

/// Merges multiple PDF buffers sequentially into a single PDF document.
pub fn merge_pdfs(inputs: &[&[u8]]) -> CoreResult<Vec<u8>> {
    if inputs.is_empty() {
        return Err(CoreError::InvalidInput("No PDF documents provided to merge".into()));
    }

    let mut max_id: u32 = 1;
    let mut documents_pages: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut documents_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut merged = Document::with_version("1.7");

    for (idx, bytes) in inputs.iter().enumerate() {
        let mut doc = Document::load_mem(bytes)
            .map_err(|e| CoreError::InvalidInput(format!("Failed to parse PDF #{}: {e}", idx + 1)))?;
        doc.renumber_objects_with(max_id);
        max_id = doc.max_id + 1;

        for (_, object_id) in doc.get_pages() {
            if let Ok(page_obj) = doc.get_object(object_id) {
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

    for (object_id, mut object) in documents_pages {
        if let Ok(dict) = object.as_dict_mut() {
            dict.set("Parent", pages_id);
        }
        merged.objects.insert(object_id, object);
    }

    let mut pages_dict = pages_obj
        .as_dict()
        .map_err(|_| CoreError::InvalidInput("Invalid Pages dictionary".into()))?
        .clone();
    pages_dict.set("Count", merged.objects.iter().filter(|(_, o)| o.type_name().unwrap_or(b"") == b"Page").count() as u32);
    let kid_ids: Vec<Object> = merged
        .objects
        .iter()
        .filter(|(_, o)| o.type_name().unwrap_or(b"") == b"Page")
        .map(|(id, _)| Object::Reference(*id))
        .collect();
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

/// Reorders, filters, and rotates pages in a PDF.
/// `page_commands` is a slice of `(one_based_page_number, rotation_delta_degrees)`.
pub fn reorganize_pdf(bytes: &[u8], page_commands: &[(u32, i32)]) -> CoreResult<Vec<u8>> {
    if page_commands.is_empty() {
        return Err(CoreError::InvalidInput("No pages selected".into()));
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

    // Update the root Pages node with the new Kids array and Count
    let pages_id = doc
        .catalog()
        .and_then(|c| c.get(b"Pages"))
        .and_then(Object::as_reference)
        .map_err(|_| CoreError::InvalidInput("Missing root Pages reference".into()))?;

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
    fn merges_multiple_pdfs_in_order() {
        let a = make_sample_pdf(2, "Doc A");
        let b = make_sample_pdf(3, "Doc B");
        let merged = merge_pdfs(&[&a, &b]).unwrap();
        assert_eq!(pdf_page_count(&merged).unwrap(), 5);
    }

    #[test]
    fn reorganizes_and_rotates_pages() {
        let pdf = make_sample_pdf(4, "Four Pages");
        let reorganized = reorganize_pdf(&pdf, &[(4, 90), (1, 180)]).unwrap();
        assert_eq!(pdf_page_count(&reorganized).unwrap(), 2);

        let doc = Document::load_mem(&reorganized).unwrap();
        let pages = doc.get_pages();
        let p1 = doc.get_dictionary(pages[&1]).unwrap();
        let p2 = doc.get_dictionary(pages[&2]).unwrap();
        assert_eq!(p1.get(b"Rotate").unwrap().as_i64().unwrap(), 90);
        assert_eq!(p2.get(b"Rotate").unwrap().as_i64().unwrap(), 180);
    }
}
