//! Palette quantization (lossy PNG) with optional Floyd-Steinberg dithering.
//!
//! This is what lets "PNG quality" actually mean something: instead of shrinking
//! the image (the old canvas behaviour), we keep every pixel and reduce the
//! number of distinct colours so the PNG compresses far better.

use color_quant::NeuQuant;

/// Result of quantizing an RGBA image to a palette.
pub struct Quantized {
    /// RGBA palette entries (at most 256).
    pub palette: Vec<[u8; 4]>,
    /// One palette index per pixel, row-major.
    pub indices: Vec<u8>,
}

/// Maps the UI's 0.0..=1.0 quality slider to a palette size.
/// `None` means "lossless" (no quantization).
pub fn colors_for_quality(quality: f32) -> Option<u16> {
    match quality {
        q if q >= 0.99 => None,
        q if q >= 0.80 => Some(256),
        q if q >= 0.60 => Some(128),
        q if q >= 0.40 => Some(64),
        q if q >= 0.20 => Some(32),
        _ => Some(16),
    }
}

/// Quantizes `rgba` (width * height * 4 bytes) to at most `max_colors` colours.
pub fn quantize(rgba: &[u8], width: usize, height: usize, max_colors: usize, dither: bool) -> Quantized {
    let max_colors = max_colors.clamp(2, 256);
    let has_transparent = rgba.chunks_exact(4).any(|px| px[3] == 0);

    // Fully transparent pixels all collapse into one reserved palette slot, so
    // the quantizer never wastes colours on invisible RGB values.
    let learn_colors = if has_transparent { max_colors - 1 } else { max_colors };
    let learn_pixels: Vec<u8> = rgba
        .chunks_exact(4)
        .filter(|px| px[3] != 0)
        .flatten()
        .copied()
        .collect();

    // NeuQuant needs some pixels to learn from; an all-transparent image just
    // gets the single transparent entry.
    let nq = (!learn_pixels.is_empty()).then(|| NeuQuant::new(10, learn_colors.max(2), &learn_pixels));

    let mut palette: Vec<[u8; 4]> = nq
        .as_ref()
        .map(|nq| {
            nq.color_map_rgba()
                .chunks_exact(4)
                .map(|c| [c[0], c[1], c[2], c[3]])
                .collect()
        })
        .unwrap_or_default();

    let transparent_index = has_transparent.then(|| {
        palette.push([0, 0, 0, 0]);
        (palette.len() - 1) as u8
    });

    let mut indices = Vec::with_capacity(width * height);

    // Two rows of accumulated error (RGB only; alpha is never dithered).
    // Padded by one pixel on each side so neighbours never go out of bounds.
    let row_len = (width + 2) * 3;
    let mut err_cur = vec![0f32; row_len];
    let mut err_next = vec![0f32; row_len];

    for y in 0..height {
        for x in 0..width {
            let i = (y * width + x) * 4;
            let src = &rgba[i..i + 4];

            if src[3] == 0 {
                indices.push(transparent_index.unwrap_or(0));
                continue;
            }
            let Some(nq) = nq.as_ref() else {
                indices.push(0);
                continue;
            };

            let e = (x + 1) * 3;
            let mut px = [src[0], src[1], src[2], src[3]];
            if dither {
                for c in 0..3 {
                    px[c] = (src[c] as f32 + err_cur[e + c]).round().clamp(0.0, 255.0) as u8;
                }
            }

            let idx = nq.index_of(&px);
            indices.push(idx as u8);

            if dither {
                let chosen = palette[idx];
                for c in 0..3 {
                    let err = px[c] as f32 - chosen[c] as f32;
                    err_cur[e + 3 + c] += err * 7.0 / 16.0;
                    err_next[e - 3 + c] += err * 3.0 / 16.0;
                    err_next[e + c] += err * 5.0 / 16.0;
                    err_next[e + 3 + c] += err * 1.0 / 16.0;
                }
            }
        }
        if dither {
            std::mem::swap(&mut err_cur, &mut err_next);
            err_next.fill(0.0);
        }
    }

    Quantized { palette, indices }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quality_mapping_is_monotonic() {
        assert_eq!(colors_for_quality(1.0), None);
        assert_eq!(colors_for_quality(0.85), Some(256));
        assert_eq!(colors_for_quality(0.5), Some(64));
        assert_eq!(colors_for_quality(0.0), Some(16));
    }

    #[test]
    fn respects_color_budget_and_reserves_transparency() {
        // 64x64 gradient with a transparent corner.
        let (w, h) = (64usize, 64usize);
        let mut rgba = Vec::with_capacity(w * h * 4);
        for y in 0..h {
            for x in 0..w {
                let a = if x < 8 && y < 8 { 0 } else { 255 };
                rgba.extend_from_slice(&[(x * 4) as u8, (y * 4) as u8, 128, a]);
            }
        }
        let q = quantize(&rgba, w, h, 32, true);
        assert!(q.palette.len() <= 32);
        assert_eq!(q.indices.len(), w * h);
        // The transparent corner maps to a fully transparent palette entry.
        assert_eq!(q.palette[q.indices[0] as usize][3], 0);
        assert!(q.indices.iter().all(|&i| (i as usize) < q.palette.len()));
    }
}
