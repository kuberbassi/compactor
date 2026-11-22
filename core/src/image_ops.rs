//! Pure-Rust headless image processing pipeline (decode, crop, transform, scan enhance,
//! Lanczos3 resize, grayscale, and JPEG/PNG/WebP encoding with DPI metadata).
//!
//! Includes decompression-bomb bounds and native multi-core Rayon pixel acceleration.

use std::io::Cursor;

use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat, ImageReader, Limits};

#[cfg(feature = "parallel")]
use rayon::prelude::*;

use crate::png_encode::{encode_rgba, Effort, PngOptions};
use crate::quantize::colors_for_quality;
use crate::{CoreError, CoreResult};

const MAX_DECODE_DIM: u32 = 16_384;
const MAX_DECODE_ALLOC_BYTES: u64 = 512 * 1024 * 1024;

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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScanFilter {
    Original,
    SmartScan,
    Whiteboard,
    Bw,
    Vibrant,
}

impl ScanFilter {
    pub fn from_name(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "smart-scan" | "camscanner" => ScanFilter::SmartScan,
            "whiteboard" => ScanFilter::Whiteboard,
            "bw" | "crisp-bw" => ScanFilter::Bw,
            "vibrant" => ScanFilter::Vibrant,
            _ => ScanFilter::Original,
        }
    }
}

#[derive(Debug, Clone, Copy, Default)]
pub struct CropPct {
    pub left_pct: f32,
    pub top_pct: f32,
    pub width_pct: f32,
    pub height_pct: f32,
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
    pub crop: Option<CropPct>,
    pub scan_filter: ScanFilter,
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
            crop: None,
            scan_filter: ScanFilter::Original,
        }
    }
}

pub struct ProcessedImage {
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub mime: &'static str,
}

fn decode_with_limits(input: &[u8]) -> CoreResult<(DynamicImage, ImageFormat)> {
    let detected = image::guess_format(input)
        .map_err(|e| CoreError::InvalidInput(format!("Unrecognized image format: {e}")))?;

    let mut reader = ImageReader::with_format(Cursor::new(input), detected);
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_DECODE_DIM);
    limits.max_image_height = Some(MAX_DECODE_DIM);
    limits.max_alloc = Some(MAX_DECODE_ALLOC_BYTES);
    reader.limits(limits);

    let img = reader
        .decode()
        .map_err(|e| CoreError::InvalidInput(format!("Failed to decode image: {e}")))?;
    Ok((img, detected))
}

#[inline]
fn apply_scan_pixel(px: &mut [u8; 4], filter: ScanFilter) {
    let r = px[0] as f32;
    let g = px[1] as f32;
    let b = px[2] as f32;

    match filter {
        ScanFilter::Original => {}
        ScanFilter::Bw => {
            let luma = 0.299 * r + 0.587 * g + 0.114 * b;
            let v = if luma > 138.0 { 255 } else { 0 };
            px[0] = v;
            px[1] = v;
            px[2] = v;
        }
        ScanFilter::Whiteboard => {
            let contrast = 1.45f32;
            let nr = ((r - 128.0) * contrast + 148.0).clamp(0.0, 255.0);
            let ng = ((g - 128.0) * contrast + 148.0).clamp(0.0, 255.0);
            let nb = ((b - 128.0) * contrast + 148.0).clamp(0.0, 255.0);
            if nr > 205.0 && ng > 205.0 && nb > 205.0 {
                px[0] = 255;
                px[1] = 255;
                px[2] = 255;
            } else {
                px[0] = nr as u8;
                px[1] = ng as u8;
                px[2] = nb as u8;
            }
        }
        ScanFilter::SmartScan => {
            let luma = 0.299 * r + 0.587 * g + 0.114 * b;
            if luma > 192.0 {
                px[0] = 255;
                px[1] = 255;
                px[2] = 255;
            } else {
                let adj = ((luma - 128.0) * 1.55 + 115.0).clamp(0.0, 255.0) as u8;
                px[0] = adj;
                px[1] = adj;
                px[2] = adj;
            }
        }
        ScanFilter::Vibrant => {
            let avg = (r + g + b) / 3.0;
            px[0] = (avg + (r - avg) * 1.35).clamp(0.0, 255.0) as u8;
            px[1] = (avg + (g - avg) * 1.35).clamp(0.0, 255.0) as u8;
            px[2] = (avg + (b - avg) * 1.35).clamp(0.0, 255.0) as u8;
        }
    }
}

/// Applies a document-scan enhancement filter directly over straight RGBA8 pixels.
pub fn apply_scan_filter_rgba(rgba: &mut [u8], filter: ScanFilter) {
    if filter == ScanFilter::Original {
        return;
    }
    #[cfg(feature = "parallel")]
    rgba.par_chunks_exact_mut(4).for_each(|chunk| {
        let px: &mut [u8; 4] = chunk.try_into().expect("4-byte pixel");
        apply_scan_pixel(px, filter);
    });

    #[cfg(not(feature = "parallel"))]
    for chunk in rgba.chunks_exact_mut(4) {
        let px: &mut [u8; 4] = chunk.try_into().expect("4-byte pixel");
        apply_scan_pixel(px, filter);
    }
}

/// Processes a raw encoded image file (JPEG, PNG, WebP) completely headlessly in Rust.
pub fn process_image_bytes(input: &[u8], opts: ImageTransformOptions) -> CoreResult<ProcessedImage> {
    let (mut img, detected) = decode_with_limits(input)?;

    // 1. Optional percentage crop in source pixel coordinates
    if let Some(c) = opts.crop {
        let (src_w, src_h) = img.dimensions();
        let left_pct = c.left_pct.clamp(0.0, 99.0);
        let top_pct = c.top_pct.clamp(0.0, 99.0);
        let width_pct = c.width_pct.clamp(1.0, 100.0 - left_pct);
        let height_pct = c.height_pct.clamp(1.0, 100.0 - top_pct);
        if left_pct > 0.0 || top_pct > 0.0 || width_pct < 100.0 || height_pct < 100.0 {
            let x = ((left_pct / 100.0) * src_w as f32).round().clamp(0.0, (src_w.saturating_sub(1)) as f32) as u32;
            let y = ((top_pct / 100.0) * src_h as f32).round().clamp(0.0, (src_h.saturating_sub(1)) as f32) as u32;
            let cw = ((width_pct / 100.0) * src_w as f32).round().max(1.0).min((src_w - x) as f32) as u32;
            let ch = ((height_pct / 100.0) * src_h as f32).round().max(1.0).min((src_h - y) as f32) as u32;
            img = img.crop_imm(x, y, cw, ch);
        }
    }

    // 2. Rotation (normalized to 0/90/180/270)
    img = match opts.rotation % 360 {
        90 => img.rotate90(),
        180 => img.rotate180(),
        270 => img.rotate270(),
        _ => img,
    };

    // 3. Flips
    if opts.flip_h {
        img = img.fliph();
    }
    if opts.flip_v {
        img = img.flipv();
    }

    // 4. Grayscale / Document scan enhancements
    if opts.grayscale {
        img = DynamicImage::ImageLuma8(img.to_luma8());
    }
    if opts.scan_filter != ScanFilter::Original {
        let mut rgba = img.into_rgba8();
        apply_scan_filter_rgba(rgba.as_mut(), opts.scan_filter);
        img = DynamicImage::ImageRgba8(rgba);
    }

    // 5. Proportional resize (explicit bounds or DPI-based A4 scaling)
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
            if !img.color().has_alpha() {
                let rgb = img.to_rgb8();
                encode_rgb8_jpeg(rgb.as_raw(), out_w, out_h, q, opts.dpi)?
            } else {
                let rgba = img.to_rgba8();
                encode_jpeg_rgba(rgba.as_raw(), out_w, out_h, q, opts.dpi)?
            }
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

fn encode_rgb8_jpeg(
    rgb: &[u8],
    width: u32,
    height: u32,
    quality: u8,
    dpi: Option<u32>,
) -> CoreResult<Vec<u8>> {
    let mut out = Vec::new();
    let mut encoder =
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100));
    encoder
        .encode(rgb, width, height, image::ExtendedColorType::Rgb8)
        .map_err(|e| CoreError::Encode(format!("JPEG encode failed: {e}")))?;
    if let Some(dpi_val) = dpi.filter(|&d| d > 0) {
        apply_jfif_dpi(&mut out, dpi_val);
    }
    Ok(out)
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
    if width > MAX_DECODE_DIM || height > MAX_DECODE_DIM {
        return Err(CoreError::InvalidInput("image dimensions exceed ceiling".into()));
    }
    let pixel_count = (width as usize)
        .checked_mul(height as usize)
        .ok_or_else(|| CoreError::InvalidInput("image dimensions overflow".into()))?;
    let expected = pixel_count
        .checked_mul(4)
        .ok_or_else(|| CoreError::InvalidInput("image dimensions overflow".into()))?;
    if rgba.len() != expected {
        return Err(CoreError::InvalidInput(format!(
            "expected {expected} RGBA bytes, got {}",
            rgba.len()
        )));
    }

    let mut rgb = vec![0u8; pixel_count * 3];

    #[cfg(feature = "parallel")]
    rgb.par_chunks_exact_mut(3)
        .zip(rgba.par_chunks_exact(4))
        .for_each(|(dst, px)| {
            let a = px[3] as u16;
            if a == 255 {
                dst.copy_from_slice(&px[..3]);
            } else if a == 0 {
                dst.copy_from_slice(&[255, 255, 255]);
            } else {
                let inv = 255 - a;
                dst[0] = ((px[0] as u16 * a + 255 * inv) / 255) as u8;
                dst[1] = ((px[1] as u16 * a + 255 * inv) / 255) as u8;
                dst[2] = ((px[2] as u16 * a + 255 * inv) / 255) as u8;
            }
        });

    #[cfg(not(feature = "parallel"))]
    for (dst, px) in rgb.chunks_exact_mut(3).zip(rgba.chunks_exact(4)) {
        let a = px[3] as u16;
        if a == 255 {
            dst.copy_from_slice(&px[..3]);
        } else if a == 0 {
            dst.copy_from_slice(&[255, 255, 255]);
        } else {
            let inv = 255 - a;
            dst[0] = ((px[0] as u16 * a + 255 * inv) / 255) as u8;
            dst[1] = ((px[1] as u16 * a + 255 * inv) / 255) as u8;
            dst[2] = ((px[2] as u16 * a + 255 * inv) / 255) as u8;
        }
    }

    encode_rgb8_jpeg(&rgb, width, height, quality, dpi)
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
    fn processes_png_with_crop_rotation_scan_filter_and_resize() {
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
                crop: Some(CropPct {
                    left_pct: 0.0,
                    top_pct: 0.0,
                    width_pct: 50.0,
                    height_pct: 100.0,
                }),
                scan_filter: ScanFilter::Bw,
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(res.mime, "image/jpeg");
        // Crop 50% width -> 16x16, rotated 90 deg -> 16x16
        assert_eq!((res.width, res.height), (16, 16));
        assert_eq!(u16::from_be_bytes([res.bytes[14], res.bytes[15]]), 150);
    }
}
