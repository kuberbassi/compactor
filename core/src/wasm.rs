//! wasm-bindgen adapter. Deliberately thin: convert JS types, call the core,
//! convert errors to JS strings. No logic lives here.

use wasm_bindgen::prelude::*;

use crate::image_ops::{encode_jpeg_rgba, process_image_bytes, ImageTransformOptions, OutputFormat};
use crate::pdf_ops::{compress_pdf_structural, merge_pdfs, pdf_page_count, reorganize_pdf};
use crate::png_encode::{encode_rgba, Effort, PngOptions};

/// Engine build version (for diagnostics in the UI).
#[wasm_bindgen(js_name = coreVersion)]
pub fn core_version() -> String {
    crate::VERSION.to_string()
}

/// Encodes straight RGBA8 pixels (e.g. `ImageData.data`) to an optimized PNG.
///
/// * `effort`: 0 = fast, 1 = balanced, 2 = max (zopfli).
/// * `max_colors`: 0 = lossless, otherwise quantize to 2..=256 colours.
/// * `dither`: Floyd-Steinberg dithering when quantizing.
/// * `dpi`: 0 = omit `pHYs`, otherwise physical DPI metadata to embed.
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
    let opts = ImageTransformOptions {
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
    };
    process_image_bytes(input, opts)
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
