//! wasm-bindgen adapter. Deliberately thin: convert JS types, call the core,
//! convert errors to JS strings. No business logic lives here.

use wasm_bindgen::prelude::*;

use crate::archive_ops::{create_zip, inspect_zip, ZipInputEntry};
use crate::hash_ops::HasherSession;
use crate::image_ops::{
    encode_jpeg_rgba, process_image_bytes, CropPct, ImageTransformOptions, OutputFormat, ScanFilter,
};
use crate::pdf_ops::{
    compress_pdf_structural, crop_pdf_margins, extract_pdf_pages, images_to_pdf, merge_pdfs,
    pdf_page_count, reorganize_pdf, rotate_all_pages, PdfImageLayoutOptions, PdfOrientation,
    PdfPageSize,
};
use crate::png_encode::{encode_rgba, Effort, PngOptions};

/// Engine build version (for diagnostics in the UI).
#[wasm_bindgen(js_name = coreVersion)]
pub fn core_version() -> String {
    crate::VERSION.to_string()
}

/// Encodes straight RGBA8 pixels to an optimized PNG.
#[wasm_bindgen(js_name = encodePng)]
pub fn encode_png(
    rgba: &[u8],
    width: u32,
    height: u32,
    effort: u8,
    max_colors: u16,
    dither: bool,
    dpi: u32,
) -> Result<Vec<u8>, JsError> {
    let opts = PngOptions {
        effort: Effort::from_level(effort),
        max_colors: (max_colors > 0).then(|| max_colors.clamp(2, 256)),
        dither,
        dpi: (dpi > 0).then_some(dpi),
    };
    encode_rgba(rgba, width, height, opts).map_err(|e| JsError::new(&e.to_string()))
}

/// Encodes straight RGBA8 pixels to JPEG with optional JFIF DPI metadata.
#[wasm_bindgen(js_name = encodeJpeg)]
pub fn encode_jpeg(
    rgba: &[u8],
    width: u32,
    height: u32,
    quality: u8,
    dpi: u32,
) -> Result<Vec<u8>, JsError> {
    encode_jpeg_rgba(rgba, width, height, quality, (dpi > 0).then_some(dpi))
        .map_err(|e| JsError::new(&e.to_string()))
}

/// Processes raw image file bytes headlessly (decode -> transform -> Lanczos3 resize -> encode).
#[wasm_bindgen(js_name = processImageBytes)]
pub fn process_image_wasm(
    input: &[u8],
    quality: u8,
    max_width: u32,
    max_height: u32,
    rotation: u16,
    flip_h: bool,
    flip_v: bool,
    grayscale: bool,
    dpi: u32,
    downsample_by_dpi: bool,
    format_mime: &str,
) -> Result<Vec<u8>, JsError> {
    process_image_bytes(
        input,
        ImageTransformOptions {
            quality,
            max_width: (max_width > 0).then_some(max_width),
            max_height: (max_height > 0).then_some(max_height),
            rotation,
            flip_h,
            flip_v,
            grayscale,
            dpi: (dpi > 0).then_some(dpi),
            downsample_by_dpi,
            format: OutputFormat::from_mime(format_mime),
            crop: None,
            scan_filter: ScanFilter::Original,
        },
    )
    .map(|res| res.bytes)
    .map_err(|e| JsError::new(&e.to_string()))
}

/// Extended headless image pipeline with percentage cropping and document scan filters.
#[wasm_bindgen(js_name = processImageBytesV2)]
pub fn process_image_v2_wasm(
    input: &[u8],
    quality: u8,
    max_width: u32,
    max_height: u32,
    rotation: u16,
    flip_h: bool,
    flip_v: bool,
    grayscale: bool,
    dpi: u32,
    downsample_by_dpi: bool,
    format_mime: &str,
    crop_left_pct: f32,
    crop_top_pct: f32,
    crop_width_pct: f32,
    crop_height_pct: f32,
    scan_filter: &str,
) -> Result<Vec<u8>, JsError> {
    let crop = if crop_left_pct > 0.0
        || crop_top_pct > 0.0
        || (crop_width_pct > 0.0 && crop_width_pct < 100.0)
        || (crop_height_pct > 0.0 && crop_height_pct < 100.0)
    {
        Some(CropPct {
            left_pct: crop_left_pct,
            top_pct: crop_top_pct,
            width_pct: if crop_width_pct > 0.0 { crop_width_pct } else { 100.0 },
            height_pct: if crop_height_pct > 0.0 { crop_height_pct } else { 100.0 },
        })
    } else {
        None
    };

    process_image_bytes(
        input,
        ImageTransformOptions {
            quality,
            max_width: (max_width > 0).then_some(max_width),
            max_height: (max_height > 0).then_some(max_height),
            rotation,
            flip_h,
            flip_v,
            grayscale,
            dpi: (dpi > 0).then_some(dpi),
            downsample_by_dpi,
            format: OutputFormat::from_mime(format_mime),
            crop,
            scan_filter: ScanFilter::from_name(scan_filter),
        },
    )
    .map(|res| res.bytes)
    .map_err(|e| JsError::new(&e.to_string()))
}

/// Returns the number of pages in a PDF document.
#[wasm_bindgen(js_name = pdfPageCount)]
pub fn pdf_page_count_wasm(bytes: &[u8]) -> Result<u32, JsError> {
    pdf_page_count(bytes).map_err(|e| JsError::new(&e.to_string()))
}

/// Compresses PDF streams structurally and optionally strips Info/XMP metadata.
#[wasm_bindgen(js_name = compressPdfStructural)]
pub fn compress_pdf_structural_wasm(bytes: &[u8], remove_metadata: bool) -> Result<Vec<u8>, JsError> {
    compress_pdf_structural(bytes, remove_metadata).map_err(|e| JsError::new(&e.to_string()))
}

/// Merges a flat concatenated buffer of PDFs given their byte lengths.
#[wasm_bindgen(js_name = mergePdfBytes)]
pub fn merge_pdf_bytes_wasm(concatenated: &[u8], lengths: &[u32]) -> Result<Vec<u8>, JsError> {
    let mut slices: Vec<&[u8]> = Vec::with_capacity(lengths.len());
    let mut offset = 0usize;
    for &len in lengths {
        let len = len as usize;
        if offset + len > concatenated.len() {
            return Err(JsError::new("PDF slice length exceeds input buffer"));
        }
        slices.push(&concatenated[offset..offset + len]);
        offset += len;
    }
    merge_pdfs(&slices).map_err(|e| JsError::new(&e.to_string()))
}

/// Reorders, filters, and rotates pages in a PDF using paired `[pageNum1Based, rotDeltaDeg, ...]` commands.
#[wasm_bindgen(js_name = reorganizePdfBytes)]
pub fn reorganize_pdf_bytes_wasm(bytes: &[u8], page_commands: &[i32]) -> Result<Vec<u8>, JsError> {
    if page_commands.len() % 2 != 0 {
        return Err(JsError::new("page_commands must contain pairs of [pageNum, rotDelta]"));
    }
    let commands: Vec<(u32, i32)> = page_commands
        .chunks_exact(2)
        .map(|pair| (pair[0].max(1) as u32, pair[1]))
        .collect();
    reorganize_pdf(bytes, &commands).map_err(|e| JsError::new(&e.to_string()))
}

/// Rotates every page in a PDF by `degrees`.
#[wasm_bindgen(js_name = rotateAllPdfPages)]
pub fn rotate_all_pdf_pages_wasm(bytes: &[u8], degrees: i32) -> Result<Vec<u8>, JsError> {
    rotate_all_pages(bytes, degrees).map_err(|e| JsError::new(&e.to_string()))
}

/// Extracts specific 0-based page indices from a PDF.
#[wasm_bindgen(js_name = extractPdfPages)]
pub fn extract_pdf_pages_wasm(bytes: &[u8], indices_zero_based: &[u32]) -> Result<Vec<u8>, JsError> {
    extract_pdf_pages(bytes, indices_zero_based).map_err(|e| JsError::new(&e.to_string()))
}

/// Crops margins off every page in a PDF by percentage.
#[wasm_bindgen(js_name = cropPdfMargins)]
pub fn crop_pdf_margins_wasm(bytes: &[u8], margin_pct: f32) -> Result<Vec<u8>, JsError> {
    crop_pdf_margins(bytes, margin_pct).map_err(|e| JsError::new(&e.to_string()))
}

/// Streaming multi-hash session (SHA-256 + SHA-1 + SHA-512) for multi-GB files in constant memory.
#[wasm_bindgen(js_name = WasmHasherSession)]
pub struct WasmHasherSession {
    inner: Option<HasherSession>,
}

#[wasm_bindgen(js_class = WasmHasherSession)]
impl WasmHasherSession {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            inner: Some(HasherSession::new()),
        }
    }

    pub fn update(&mut self, chunk: &[u8]) {
        if let Some(session) = self.inner.as_mut() {
            session.update(chunk);
        }
    }

    /// Finalizes hashes and returns `"sha256|sha1|sha512|totalBytes"`.
    pub fn finalize(&mut self) -> Result<String, JsError> {
        let session = self
            .inner
            .take()
            .ok_or_else(|| JsError::new("HasherSession already finalized"))?;
        let d = session.finalize();
        Ok(format!("{}|{}|{}|{}", d.sha256, d.sha1, d.sha512, d.total_bytes))
    }
}

/// Builds a ZIP archive from concatenated entry payloads, newline-separated names, and lengths.
#[wasm_bindgen(js_name = createZipBytes)]
pub fn create_zip_bytes_wasm(
    names: Vec<String>,
    concatenated: &[u8],
    lengths: &[u32],
    level: u8,
) -> Result<Vec<u8>, JsError> {
    if names.len() != lengths.len() {
        return Err(JsError::new("names and lengths arrays must match"));
    }
    let mut entries = Vec::with_capacity(names.len());
    let mut offset = 0usize;
    for (name, &len) in names.iter().zip(lengths.iter()) {
        let len = len as usize;
        if offset + len > concatenated.len() {
            return Err(JsError::new("ZIP entry slice exceeds concatenated buffer"));
        }
        entries.push(ZipInputEntry {
            name: name.as_str(),
            data: &concatenated[offset..offset + len],
        });
        offset += len;
    }
    create_zip(&entries, level).map_err(|e| JsError::new(&e.to_string()))
}

/// Packed result of safe ZIP inspection (binary framed to avoid JSON allocation overhead).
/// Binary layout: `[u32 count][for each entry: u32 nameLen, nameUtf8, u32 dataLen, dataBytes]`.
#[wasm_bindgen(js_name = inspectZipBytes)]
pub fn inspect_zip_bytes_wasm(zip_bytes: &[u8]) -> Result<Vec<u8>, JsError> {
    let entries = inspect_zip(zip_bytes).map_err(|e| JsError::new(&e.to_string()))?;
    let total: usize = 4
        + entries
            .iter()
            .map(|e| 8 + e.name.len() + e.data.len())
            .sum::<usize>();
    let mut packed = Vec::with_capacity(total);
    packed.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    for entry in entries {
        let nb = entry.name.as_bytes();
        packed.extend_from_slice(&(nb.len() as u32).to_le_bytes());
        packed.extend_from_slice(nb);
        packed.extend_from_slice(&(entry.data.len() as u32).to_le_bytes());
        packed.extend_from_slice(&entry.data);
    }
    Ok(packed)
}

/// Compiles encoded JPEG/PNG/WebP images directly into a multi-page PDF via shared Rust core.
#[wasm_bindgen(js_name = imagesToPdfBytes)]
pub fn images_to_pdf_bytes_wasm(
    concatenated: &[u8],
    lengths: &[u32],
    page_size: &str,
    orientation: &str,
    margin_pts: f32,
) -> Result<Vec<u8>, JsError> {
    let mut slices: Vec<&[u8]> = Vec::with_capacity(lengths.len());
    let mut offset = 0usize;
    for &len in lengths {
        let len = len as usize;
        if offset + len > concatenated.len() {
            return Err(JsError::new("Image slice length exceeds input buffer"));
        }
        slices.push(&concatenated[offset..offset + len]);
        offset += len;
    }
    let page_size_enum = match page_size.trim().to_ascii_lowercase().as_str() {
        "a4" => PdfPageSize::A4,
        "letter" => PdfPageSize::Letter,
        _ => PdfPageSize::Fit,
    };
    let orientation_enum = match orientation.trim().to_ascii_lowercase().as_str() {
        "portrait" => PdfOrientation::Portrait,
        "landscape" => PdfOrientation::Landscape,
        _ => PdfOrientation::Auto,
    };
    images_to_pdf(
        &slices,
        PdfImageLayoutOptions {
            page_size: page_size_enum,
            orientation: orientation_enum,
            margin_pts,
        },
    )
    .map_err(|e| JsError::new(&e.to_string()))
}
