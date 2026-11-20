//! Pure-Rust headless image processing pipeline (decode, transform, Lanczos3 resize,
//! grayscale, and JPEG/PNG/WebP encoding with DPI metadata).
//!
//! Runs identically in WebAssembly (web), Tauri (Windows/macOS/Linux), and UniFFI (Android).

use std::io::Cursor;

use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat};

use crate::png_encode::{encode_rgba, Effort, PngOptions};
use crate::quantize::colors_for_quality;
use crate::{CoreError, CoreResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OutputFormat {
    Preserve,
    Jpeg,
    Png,
    Webp,
}

impl OutputFormat {
    pub fn from_mime(mime: &str) -> Self {
        match mime.trim().to_ascii_lowercase().as_str() {
            "image/jpeg" | "image/jpg" | "jpeg" | "jpg" => OutputFormat::Jpeg,
            "image/png" | "png" => OutputFormat::Png,
            "image/webp" | "webp" => OutputFormat::Webp,
            _ => OutputFormat::Preserve,
        }
    }

    pub fn mime_type(self) -> &'static str {
        match self {
            OutputFormat::Jpeg => "image/jpeg",
            OutputFormat::Png => "image/png",
            OutputFormat::Webp => "image/webp",
            OutputFormat::Preserve => "application/octet-stream",
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct ImageTransformOptions {
    /// Quality 1..=100
    pub quality: u8,
    pub max_width: Option<u32>,
    pub max_height: Option<u32>,
    pub rotation: u16,
    pub flip_h: bool,
    pub flip_v: bool,
    pub grayscale: bool,
    pub dpi: Option<u32>,
    pub downsample_by_dpi: bool,
    pub format: OutputFormat,
}

impl Default for ImageTransformOptions {
    fn default() -> Self {
        Self {
            quality: 80,
            max_width: None,
            max_height: None,
            rotation: 0,
            flip_h: false,
            flip_v: false,
            grayscale: false,
            dpi: None,
            downsample_by_dpi: false,
            format: OutputFormat::Preserve,
        }
    }
}

pub struct ProcessedImage {
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub mime: &'static str,
}

/// Processes a raw encoded image file (JPEG, PNG, WebP) completely headlessly in Rust.
pub fn process_image_bytes(input: &[u8], opts: ImageTransformOptions) -> CoreResult<ProcessedImage> {
    let detected = image::guess_format(input)
        .map_err(|e| CoreError::InvalidInput(format!("Unrecognized image format: {e}")))?;

    let mut img = image::load_from_memory_with_format(input, detected)
        .map_err(|e| CoreError::InvalidInput(format!("Failed to decode image: {e}")))?;

    // 1. Rotation (normalized to 0/90/180/270)
    img = match opts.rotation % 360 {
        90 => img.rotate90(),
        180 => img.rotate180(),
        270 => img.rotate270(),
        _ => img,
    };

    // 2. Flips
    if opts.flip_h {
        img = img.fliph();
    }
    if opts.flip_v {
        img = img.flipv();
    }

    // 3. Grayscale
    if opts.grayscale {
        img = DynamicImage::ImageLuma8(img.to_luma8());
    }

    // 4. Proportional resize (explicit bounds or DPI-based A4 scaling)
    let (mut target_w, mut target_h) = img.dimensions();
    if let Some(max_w) = opts.max_width.filter(|&v| v > 0 && target_w > v) {
        target_h = ((target_h as u64 * max_w as u64) / target_w as u64).max(1) as u32;
        target_w = max_w;
    }
    if let Some(max_h) = opts.max_height.filter(|&v| v > 0 && target_h > v) {
        target_w = ((target_w as u64 * max_h as u64) / target_h as u64).max(1) as u32;
        target_h = max_h;
    }
    if opts.downsample_by_dpi && opts.max_width.is_none() && opts.max_height.is_none() {
        if let Some(dpi) = opts.dpi.filter(|&d| d > 0) {
            let max_dpi_edge = ((dpi as f64) * 11.7).round().max(120.0) as u32;
            let long_edge = target_w.max(target_h);
            if long_edge > max_dpi_edge {
                let ratio = max_dpi_edge as f64 / long_edge as f64;
                target_w = ((target_w as f64) * ratio).round().max(1.0) as u32;
                target_h = ((target_h as f64) * ratio).round().max(1.0) as u32;
            }
        }
    }

    if (target_w, target_h) != img.dimensions() {
        img = img.resize_exact(target_w, target_h, FilterType::Lanczos3);
    }

    let (out_w, out_h) = img.dimensions();
    let target_format = match opts.format {
        OutputFormat::Preserve => match detected {
            ImageFormat::Png => OutputFormat::Png,
            ImageFormat::WebP => OutputFormat::Webp,
            _ => OutputFormat::Jpeg,
        },
        other => other,
    };

    let q = opts.quality.clamp(1, 100);
    let bytes = match target_format {
        OutputFormat::Png => {
            let rgba = img.to_rgba8();
            let max_colors = colors_for_quality((q as f32) / 100.0);
            encode_rgba(
                rgba.as_raw(),
                out_w,
                out_h,
                PngOptions {
                    effort: Effort::Balanced,
                    max_colors,
                    dither: true,
                    dpi: opts.dpi,
                },
            )?
        }
        OutputFormat::Jpeg => {
            let rgba = img.to_rgba8();
            encode_jpeg_rgba(rgba.as_raw(), out_w, out_h, q, opts.dpi)?
        }
        OutputFormat::Webp => {
            let mut buf = Vec::new();
            img.write_to(&mut Cursor::new(&mut buf), ImageFormat::WebP)
                .map_err(|e| CoreError::Encode(format!("WebP encode failed: {e}")))?;
            buf
        }
        OutputFormat::Preserve => unreachable!(),
    };

    Ok(ProcessedImage {
        bytes,
        width: out_w,
        height: out_h,
        mime: target_format.mime_type(),
    })
}

/// Encodes straight RGBA8 pixels to JPEG (compositing transparency onto white)
/// and optionally embeds a JFIF APP0 DPI density header.
pub fn encode_jpeg_rgba(
    rgba: &[u8],
    width: u32,
    height: u32,
    quality: u8,
    dpi: Option<u32>,
) -> CoreResult<Vec<u8>> {
    if width == 0 || height == 0 {
        return Err(CoreError::InvalidInput("image has zero width or height".into()));
    }
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(4))
        .ok_or_else(|| CoreError::InvalidInput("image dimensions overflow".into()))?;
    if rgba.len() != expected {
        return Err(CoreError::InvalidInput(format!(
            "expected {expected} RGBA bytes, got {}",
            rgba.len()
        )));
    }

    // Composite alpha onto solid white so transparent PNGs convert cleanly to JPEG.
    let mut rgb = Vec::with_capacity((width as usize) * (height as usize) * 3);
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

    let mut out = Vec::new();
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100));
    encoder
        .encode(&rgb, width, height, image::ExtendedColorType::Rgb8)
        .map_err(|e| CoreError::Encode(format!("JPEG encode failed: {e}")))?;

    if let Some(dpi_val) = dpi.filter(|&d| d > 0) {
        apply_jfif_dpi(&mut out, dpi_val);
    }

    Ok(out)
}

/// Patches or inserts the JFIF APP0 DPI density bytes inside an encoded JPEG buffer.
pub fn apply_jfif_dpi(jpeg: &mut Vec<u8>, dpi: u32) {
    if jpeg.len() < 4 || jpeg[0] != 0xff || jpeg[1] != 0xd8 {
        return;
    }
    let safe_dpi = dpi.clamp(1, 65535) as u16;
    let [hi, lo] = safe_dpi.to_be_bytes();

    if jpeg.len() >= 20
        && jpeg[2] == 0xff
        && jpeg[3] == 0xe0
        && &jpeg[6..11] == b"JFIF\0"
    {
        jpeg[13] = 1; // units = DPI
        jpeg[14] = hi;
        jpeg[15] = lo;
        jpeg[16] = hi;
        jpeg[17] = lo;
        return;
    }

    let jfif = [
        0xff, 0xe0, 0x00, 0x10,
        b'J', b'F', b'I', b'F', 0x00,
        0x01, 0x01, 0x01,
        hi, lo, hi, lo,
        0x00, 0x00,
    ];
    jpeg.splice(2..2, jfif);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_jpeg_with_jfif_dpi_and_alpha_compositing() {
        // 4x4 image: half transparent, half red
        let mut rgba = Vec::with_capacity(4 * 4 * 4);
        for i in 0..16 {
            if i < 8 {
                rgba.extend_from_slice(&[0, 0, 0, 0]);
            } else {
                rgba.extend_from_slice(&[220, 40, 40, 255]);
            }
        }
        let jpeg = encode_jpeg_rgba(&rgba, 4, 4, 85, Some(200)).unwrap();
        assert_eq!(&jpeg[0..2], &[0xff, 0xd8]);
        assert_eq!(&jpeg[6..11], b"JFIF\0");
        assert_eq!(jpeg[13], 1);
        assert_eq!(u16::from_be_bytes([jpeg[14], jpeg[15]]), 200);
    }

    #[test]
    fn processes_png_to_resized_jpeg_headlessly() {
        // Build a valid 32x16 PNG in memory first
        let rgba = vec![120u8; 32 * 16 * 4];
        let src_png = encode_rgba(&rgba, 32, 16, PngOptions::default()).unwrap();

        let res = process_image_bytes(
            &src_png,
            ImageTransformOptions {
                quality: 80,
                max_width: Some(16),
                rotation: 90,
                dpi: Some(150),
                format: OutputFormat::Jpeg,
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(res.mime, "image/jpeg");
        // After 90 deg rotation (16x32) and max_width 16, dimensions stay 16x32
        assert_eq!((res.width, res.height), (16, 32));
        assert_eq!(u16::from_be_bytes([res.bytes[14], res.bytes[15]]), 150);
    }
}
