//! Pure-Rust PNG optimizer/encoder.
//!
//! Input is straight (non-premultiplied) RGBA8, which is exactly what a browser
//! canvas `getImageData()` returns and what native decoders produce.
//!
//! The output is always a valid PNG. In lossless mode every pixel round-trips
//! exactly; the size win comes from:
//!   1. choosing the cheapest colour type (palette / grey / grey+alpha / RGB / RGBA),
//!   2. the smallest legal bit depth for palettes (1/2/4/8 bits per pixel),
//!   3. trying several scanline filter strategies and keeping the smallest, and
//!   4. maximum-ratio deflate (miniz level 10, or zopfli at `Effort::Max`).
//!
//! Lossy mode first quantizes to a palette (see `quantize`) and then runs the
//! same lossless pipeline on the result.

use std::collections::HashMap;

#[cfg(feature = "parallel")]
use rayon::prelude::*;

use crate::quantize;
use crate::{CoreError, CoreResult};

const MAX_PNG_DIM: u32 = 16_384;
const MAX_PNG_PIXELS: usize = 128_000_000;

/// How hard to try. Higher effort = smaller files, more CPU time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Effort {
    /// One colour mode, one filter heuristic, deflate level 6.
    Fast,
    /// Every candidate colour mode x a few filter strategies, deflate level 10.
    Balanced,
    /// Balanced, then re-compress the winner with zopfli (slow, ~3-8% smaller).
    Max,
}

impl Effort {
    pub fn from_level(level: u8) -> Self {
        match level {
            0 => Effort::Fast,
            1 => Effort::Balanced,
            _ => Effort::Max,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct PngOptions {
    pub effort: Effort,
    /// `None` = lossless. `Some(n)` = quantize to at most `n` colours (2..=256).
    pub max_colors: Option<u16>,
    /// Floyd-Steinberg dithering when quantizing (smoother gradients).
    pub dither: bool,
    /// Optional physical pixel density (DPI) written as a PNG `pHYs` chunk.
    pub dpi: Option<u32>,
}

impl Default for PngOptions {
    fn default() -> Self {
        Self { effort: Effort::Balanced, max_colors: None, dither: true, dpi: None }
    }
}

/// Zopfli is only worth it below this much filtered data; above it the time
/// cost (it is ~100x slower than deflate) stops being reasonable in a browser.
const ZOPFLI_MAX_BYTES: usize = 6 * 1024 * 1024;

/// Encodes straight RGBA8 pixels to an optimized PNG.
pub fn encode_rgba(rgba: &[u8], width: u32, height: u32, opts: PngOptions) -> CoreResult<Vec<u8>> {
    if width == 0 || height == 0 {
        return Err(CoreError::InvalidInput("image has zero width or height".into()));
    }
    if width > MAX_PNG_DIM || height > MAX_PNG_DIM {
        return Err(CoreError::InvalidInput(format!(
            "image dimensions {width}x{height} exceed safety ceiling ({MAX_PNG_DIM}px)"
        )));
    }
    let (w, h) = (width as usize, height as usize);
    let pixel_count = w
        .checked_mul(h)
        .ok_or_else(|| CoreError::InvalidInput("image dimensions overflow".into()))?;
    if pixel_count > MAX_PNG_PIXELS {
        return Err(CoreError::InvalidInput("image pixel count exceeds memory ceiling".into()));
    }
    let expected = pixel_count
        .checked_mul(4)
        .ok_or_else(|| CoreError::InvalidInput("image dimensions overflow".into()))?;
    if rgba.len() != expected {
        return Err(CoreError::InvalidInput(format!(
            "expected {expected} RGBA bytes for {width}x{height}, got {}",
            rgba.len()
        )));
    }

    let candidates = match opts.max_colors {
        Some(n) => {
            let q = quantize::quantize(rgba, w, h, n as usize, opts.dither);
            vec![Image::from_palette(q.palette, q.indices, w, h)]
        }
        None => lossless_candidates(rgba, w, h, opts.effort),
    };

    let strategies: &[FilterStrategy] = match opts.effort {
        Effort::Fast => &[FilterStrategy::Heuristic],
        Effort::Balanced | Effort::Max => &[
            FilterStrategy::Heuristic,
            FilterStrategy::Fixed(0),
            FilterStrategy::Fixed(4),
        ],
    };
    let level = if opts.effort == Effort::Fast { 6 } else { 10 };

    let mut pairs: Vec<(&Image, FilterStrategy)> = Vec::new();
    for image in &candidates {
        for &strategy in strategies {
            if image.bit_depth < 8 && strategy != FilterStrategy::Heuristic {
                continue;
            }
            pairs.push((image, strategy));
        }
    }

    #[cfg(feature = "parallel")]
    let best: Option<(Vec<u8>, Vec<u8>, &Image)> = pairs
        .into_par_iter()
        .map(|(image, strategy)| {
            let filtered = filter_image(image, strategy);
            let idat = miniz_oxide::deflate::compress_to_vec_zlib(&filtered, level);
            (filtered, idat, image)
        })
        .reduce_with(|a, b| if a.1.len() <= b.1.len() { a } else { b });

    #[cfg(not(feature = "parallel"))]
    let best: Option<(Vec<u8>, Vec<u8>, &Image)> = {
        let mut best: Option<(Vec<u8>, Vec<u8>, &Image)> = None;
        for (image, strategy) in pairs {
            let filtered = filter_image(image, strategy);
            let idat = miniz_oxide::deflate::compress_to_vec_zlib(&filtered, level);
            if best.as_ref().map_or(true, |(_, b, _)| idat.len() < b.len()) {
                best = Some((filtered, idat, image));
            }
        }
        best
    };

    let (filtered, mut idat, image) = best.expect("at least one candidate is always produced");

    #[cfg(feature = "zopfli")]
    if opts.effort == Effort::Max && filtered.len() <= ZOPFLI_MAX_BYTES {
        if let Some(z) = zopfli_zlib(&filtered) {
            if z.len() < idat.len() {
                idat = z;
            }
        }
    }
    #[cfg(not(feature = "zopfli"))]
    let _ = (&filtered, ZOPFLI_MAX_BYTES);

    Ok(write_png(image, &idat, opts.dpi))
}

// ── Colour-mode analysis ─────────────────────────────────────────────────────

/// A packed image ready for filtering: raw scanlines without filter bytes.
struct Image {
    width: usize,
    height: usize,
    color_type: u8, // 0 grey, 2 RGB, 3 palette, 4 grey+alpha, 6 RGBA
    bit_depth: u8,
    /// Bytes per complete pixel for filtering (minimum 1, per the PNG spec).
    filter_bpp: usize,
    row_bytes: usize,
    data: Vec<u8>,
    palette: Vec<[u8; 4]>,
}

impl Image {
    fn from_palette(palette: Vec<[u8; 4]>, indices: Vec<u8>, w: usize, h: usize) -> Image {
        // Put translucent entries first so the tRNS chunk can be truncated.
        let mut order: Vec<usize> = (0..palette.len()).collect();
        order.sort_by_key(|&i| palette[i][3] == 255);
        let mut remap = vec![0u8; palette.len()];
        for (new, &old) in order.iter().enumerate() {
            remap[old] = new as u8;
        }
        let palette: Vec<[u8; 4]> = order.iter().map(|&i| palette[i]).collect();

        let bit_depth = match palette.len() {
            0..=2 => 1,
            3..=4 => 2,
            5..=16 => 4,
            _ => 8,
        };
        let per_byte = 8 / bit_depth as usize;
        let row_bytes = w.div_ceil(per_byte);
        let mut data = vec![0u8; row_bytes * h];
        for y in 0..h {
            let row = &mut data[y * row_bytes..(y + 1) * row_bytes];
            for x in 0..w {
                let idx = remap[indices[y * w + x] as usize];
                let shift = 8 - bit_depth as usize * (x % per_byte + 1);
                row[x / per_byte] |= idx << shift;
            }
        }
        Image { width: w, height: h, color_type: 3, bit_depth, filter_bpp: 1, row_bytes, data, palette }
    }

    fn direct(rgba: &[u8], w: usize, h: usize, color_type: u8) -> Image {
        let channels = match color_type {
            0 => 1,
            4 => 2,
            2 => 3,
            _ => 4,
        };
        let mut data = Vec::with_capacity(w * h * channels);
        for px in rgba.chunks_exact(4) {
            match color_type {
                0 => data.push(px[0]),
                4 => data.extend_from_slice(&[px[0], px[3]]),
                2 => data.extend_from_slice(&px[..3]),
                _ => data.extend_from_slice(px),
            }
        }
        Image {
            width: w,
            height: h,
            color_type,
            bit_depth: 8,
            filter_bpp: channels,
            row_bytes: w * channels,
            data,
            palette: Vec::new(),
        }
    }
}

/// Builds the lossless encodings worth trying for this image.
fn lossless_candidates(rgba: &[u8], w: usize, h: usize, effort: Effort) -> Vec<Image> {
    let mut opaque = true;
    let mut grey = true;
    // Fully transparent pixels can have any RGB without changing the image.
    // Normalising them to zero makes them compress (and palettize) better.
    let mut pixels: Vec<u8> = Vec::with_capacity(rgba.len());
    for px in rgba.chunks_exact(4) {
        if px[3] == 0 {
            pixels.extend_from_slice(&[0, 0, 0, 0]);
            opaque = false;
            continue;
        }
        if px[3] != 255 {
            opaque = false;
        }
        if px[0] != px[1] || px[1] != px[2] {
            grey = false;
        }
        pixels.extend_from_slice(px);
    }

    let direct_type = match (grey, opaque) {
        (true, true) => 0,
        (true, false) => 4,
        (false, true) => 2,
        (false, false) => 6,
    };

    let mut out = Vec::new();
    if let Some((palette, indices)) = exact_palette(&pixels) {
        out.push(Image::from_palette(palette, indices, w, h));
    }
    // With few colours the palette almost always wins; at Fast effort trust it.
    if out.is_empty() || effort != Effort::Fast {
        out.push(Image::direct(&pixels, w, h, direct_type));
    }
    out
}

/// Returns an exact palette if the image has 256 or fewer distinct colours.
fn exact_palette(rgba: &[u8]) -> Option<(Vec<[u8; 4]>, Vec<u8>)> {
    let mut lookup: HashMap<[u8; 4], u8> = HashMap::new();
    let mut palette = Vec::new();
    let mut indices = Vec::with_capacity(rgba.len() / 4);
    for px in rgba.chunks_exact(4) {
        let key = [px[0], px[1], px[2], px[3]];
        let idx = match lookup.get(&key) {
            Some(&i) => i,
            None => {
                if palette.len() == 256 {
                    return None;
                }
                let i = palette.len() as u8;
                palette.push(key);
                lookup.insert(key, i);
                i
            }
        };
        indices.push(idx);
    }
    Some((palette, indices))
}

// ── Scanline filtering ───────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FilterStrategy {
    /// Per row: filter 0 for palette/sub-byte images, otherwise the filter with
    /// the minimum sum of absolute values (the libpng heuristic).
    Heuristic,
    /// The same filter type on every row.
    Fixed(u8),
}

fn filter_image(image: &Image, strategy: FilterStrategy) -> Vec<u8> {
    let rb = image.row_bytes;
    let bpp = image.filter_bpp;
    let mut out = Vec::with_capacity((rb + 1) * image.height);
    let zero_row = vec![0u8; rb];
    let mut scratch = vec![0u8; rb];
    let mut best_row = vec![0u8; rb];

    for y in 0..image.height {
        let cur = &image.data[y * rb..(y + 1) * rb];
        let prev = if y == 0 { &zero_row[..] } else { &image.data[(y - 1) * rb..y * rb] };

        let chosen = match strategy {
            FilterStrategy::Fixed(f) => f,
            FilterStrategy::Heuristic if image.bit_depth < 8 || image.color_type == 3 => 0,
            FilterStrategy::Heuristic => {
                let mut best_type = 0;
                let mut best_score = u64::MAX;
                for f in 0..5u8 {
                    apply_filter(f, cur, prev, bpp, &mut scratch);
                    let score: u64 = scratch.iter().map(|&b| (b as i8).unsigned_abs() as u64).sum();
                    if score < best_score {
                        best_score = score;
                        best_type = f;
                        best_row.copy_from_slice(&scratch);
                    }
                }
                out.push(best_type);
                out.extend_from_slice(&best_row);
                continue;
            }
        };
        apply_filter(chosen, cur, prev, bpp, &mut scratch);
        out.push(chosen);
        out.extend_from_slice(&scratch);
    }
    out
}

fn apply_filter(filter: u8, cur: &[u8], prev: &[u8], bpp: usize, out: &mut [u8]) {
    for i in 0..cur.len() {
        let a = if i >= bpp { cur[i - bpp] } else { 0 };
        let b = prev[i];
        let c = if i >= bpp { prev[i - bpp] } else { 0 };
        out[i] = match filter {
            0 => cur[i],
            1 => cur[i].wrapping_sub(a),
            2 => cur[i].wrapping_sub(b),
            3 => cur[i].wrapping_sub(((a as u16 + b as u16) / 2) as u8),
            _ => cur[i].wrapping_sub(paeth(a, b, c)),
        };
    }
}

fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let p = a as i16 + b as i16 - c as i16;
    let pa = (p - a as i16).abs();
    let pb = (p - b as i16).abs();
    let pc = (p - c as i16).abs();
    if pa <= pb && pa <= pc {
        a
    } else if pb <= pc {
        b
    } else {
        c
    }
}

// ── Deflate + container ──────────────────────────────────────────────────────

#[cfg(feature = "zopfli")]
fn zopfli_zlib(data: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let options = zopfli::Options::default();
    zopfli::compress(options, zopfli::Format::Zlib, data, &mut out).ok()?;
    Some(out)
}

fn write_png(image: &Image, idat: &[u8], dpi: Option<u32>) -> Vec<u8> {
    let mut png = Vec::with_capacity(idat.len() + 1024);
    png.extend_from_slice(&[0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n']);

    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&(image.width as u32).to_be_bytes());
    ihdr.extend_from_slice(&(image.height as u32).to_be_bytes());
    // bit depth, colour type, compression, filter method, interlace
    ihdr.extend_from_slice(&[image.bit_depth, image.color_type, 0, 0, 0]);
    write_chunk(&mut png, b"IHDR", &ihdr);

    if let Some(dpi_val) = dpi.filter(|&d| d > 0) {
        let ppm = ((dpi_val as f64) / 0.0254).round() as u32;
        let mut phys = Vec::with_capacity(9);
        phys.extend_from_slice(&ppm.to_be_bytes());
        phys.extend_from_slice(&ppm.to_be_bytes());
        phys.push(1); // unit: meter
        write_chunk(&mut png, b"pHYs", &phys);
    }

    if image.color_type == 3 {
        let plte: Vec<u8> = image.palette.iter().flat_map(|c| [c[0], c[1], c[2]]).collect();
        write_chunk(&mut png, b"PLTE", &plte);
        // Translucent entries were sorted first, so tRNS stops at the last one.
        let trns: Vec<u8> = image.palette.iter().map(|c| c[3]).take_while(|&a| a != 255).collect();
        if !trns.is_empty() {
            write_chunk(&mut png, b"tRNS", &trns);
        }
    }

    write_chunk(&mut png, b"IDAT", idat);
    write_chunk(&mut png, b"IEND", &[]);
    png
}

fn write_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let mut crc = crc32fast::Hasher::new();
    crc.update(kind);
    crc.update(data);
    out.extend_from_slice(&crc.finalize().to_be_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Decodes a PNG back to straight RGBA8 using the reference `png` crate.
    fn decode(bytes: &[u8]) -> (u32, u32, Vec<u8>) {
        let mut decoder = png::Decoder::new(bytes);
        decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
        let mut reader = decoder.read_info().expect("valid PNG header");
        let mut buf = vec![0; reader.output_buffer_size()];
        let info = reader.next_frame(&mut buf).expect("valid PNG frame");
        buf.truncate(info.buffer_size());
        // Normalise grey / grey+alpha / RGB output to RGBA for comparison.
        let rgba = match info.color_type {
            png::ColorType::Rgba => buf,
            png::ColorType::Rgb => buf.chunks_exact(3).flat_map(|p| [p[0], p[1], p[2], 255]).collect(),
            png::ColorType::GrayscaleAlpha => buf.chunks_exact(2).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect(),
            png::ColorType::Grayscale => buf.iter().flat_map(|&g| [g, g, g, 255]).collect(),
            other => panic!("unexpected decoded colour type {other:?}"),
        };
        (info.width, info.height, rgba)
    }

    fn photo_like(w: usize, h: usize, alpha: bool) -> Vec<u8> {
        let mut v = Vec::with_capacity(w * h * 4);
        for y in 0..h {
            for x in 0..w {
                let n = ((x * 7919 + y * 104729) % 23) as u8; // mild noise
                let a = if alpha { ((x + y) % 256) as u8 } else { 255 };
                v.extend_from_slice(&[(x % 256) as u8 ^ n, (y % 256) as u8, ((x + y) / 3 % 256) as u8, a]);
            }
        }
        v
    }

    fn assert_lossless(rgba: &[u8], w: u32, h: u32, effort: Effort) -> Vec<u8> {
        let out = encode_rgba(rgba, w, h, PngOptions { effort, max_colors: None, dither: false, dpi: None }).unwrap();
        let (dw, dh, decoded) = decode(&out);
        assert_eq!((dw, dh), (w, h));
        // Fully transparent pixels may have their RGB zeroed; compare visible pixels exactly.
        for (i, (a, b)) in rgba.chunks_exact(4).zip(decoded.chunks_exact(4)).enumerate() {
            if a[3] == 0 {
                assert_eq!(b[3], 0, "pixel {i} should stay transparent");
            } else {
                assert_eq!(a, b, "pixel {i} differs");
            }
        }
        out
    }

    #[test]
    fn rgba_photo_round_trips_at_every_effort() {
        let img = photo_like(97, 61, true);
        for effort in [Effort::Fast, Effort::Balanced, Effort::Max] {
            assert_lossless(&img, 97, 61, effort);
        }
    }

    #[test]
    fn opaque_image_drops_alpha_channel() {
        let img = photo_like(64, 64, false);
        let out = assert_lossless(&img, 64, 64, Effort::Balanced);
        assert_eq!(out[25], 2, "colour type should be RGB");
    }

    #[test]
    fn greyscale_image_uses_grey_colour_type() {
        let img: Vec<u8> = (0..128 * 128).flat_map(|i| {
            let g = ((i * 31) % 251) as u8;
            [g, g, g, 255]
        }).collect();
        let out = assert_lossless(&img, 128, 128, Effort::Balanced);
        assert!(out[25] == 0 || out[25] == 3, "grey or palette expected, got {}", out[25]);
    }

    #[test]
    fn two_colour_image_becomes_1_bit_palette() {
        let img: Vec<u8> = (0..33 * 17).flat_map(|i| if i % 3 == 0 { [0, 0, 0, 255] } else { [255, 255, 255, 255] }).collect();
        let out = assert_lossless(&img, 33, 17, Effort::Balanced);
        assert_eq!(out[24], 1, "bit depth");
        assert_eq!(out[25], 3, "palette colour type");
    }

    #[test]
    fn palette_with_transparency_round_trips() {
        let img: Vec<u8> = (0..40 * 40).flat_map(|i| match i % 4 {
            0 => [255, 0, 0, 255],
            1 => [0, 255, 0, 128],
            2 => [9, 9, 9, 0],
            _ => [0, 0, 255, 255],
        }).collect();
        assert_lossless(&img, 40, 40, Effort::Max);
    }

    #[test]
    fn lossy_mode_respects_colour_budget_and_is_smaller() {
        // Textured image with varied gradients + hash noise (realistic photo behaviour)
        let (w, h) = (200usize, 150usize);
        let mut img = Vec::with_capacity(w * h * 4);
        for y in 0..h {
            for x in 0..w {
                let hash = ((x.wrapping_mul(374761393) ^ y.wrapping_mul(668265263)) >> 16) as u8;
                let r = ((x * 2 + (hash & 31) as usize) % 256) as u8;
                let g = ((y * 2 + ((hash >> 2) & 31) as usize) % 256) as u8;
                let b = (((x + y) + ((hash >> 4) & 31) as usize) % 256) as u8;
                img.extend_from_slice(&[r, g, b, 255]);
            }
        }
        let lossless = encode_rgba(&img, 200, 150, PngOptions { effort: Effort::Balanced, max_colors: None, dither: false, dpi: None }).unwrap();
        let lossy = encode_rgba(&img, 200, 150, PngOptions { effort: Effort::Balanced, max_colors: Some(64), dither: true, dpi: None }).unwrap();
        let (_, _, decoded) = decode(&lossy);
        let mut colours: Vec<[u8; 4]> = decoded.chunks_exact(4).map(|p| [p[0], p[1], p[2], p[3]]).collect();
        colours.sort();
        colours.dedup();
        assert!(colours.len() <= 64, "got {} colours", colours.len());
        assert!(lossy.len() < lossless.len(), "lossy {} should beat lossless {}", lossy.len(), lossless.len());
    }

    #[test]
    fn rejects_bad_buffer_length() {
        let err = encode_rgba(&[0; 10], 2, 2, PngOptions::default()).unwrap_err();
        assert!(matches!(err, CoreError::InvalidInput(_)));
    }

    #[test]
    fn writes_phys_chunk_when_dpi_is_provided() {
        let rgba = vec![255u8; 4 * 4 * 4];
        let out = encode_rgba(&rgba, 4, 4, PngOptions { dpi: Some(300), ..Default::default() }).unwrap();
        assert!(out.windows(4).any(|w| w == b"pHYs"), "pHYs chunk should be present");
    }
}
