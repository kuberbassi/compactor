use compactor_core::archive_ops::{create_zip, inspect_zip, ZipInputEntry};
use compactor_core::fs_ops::hash_file;
use compactor_core::hash_ops::compute_hashes;
use compactor_core::image_ops::{
    process_image_bytes, CropPct, ImageTransformOptions, OutputFormat, ScanFilter,
};
use compactor_core::pdf_ops::{
    compress_pdf_structural, crop_pdf_margins, extract_pdf_pages, images_to_pdf, merge_pdfs,
    pdf_page_count, reorganize_pdf, rotate_all_pages, PdfImageLayoutOptions, PdfOrientation,
    PdfPageSize,
};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::session::{
    resolve_dropped_source_path, sanitize_ext, session_dir_from_id, MAX_BATCH_IPC_BYTES,
    MAX_IPC_BYTES,
};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeImageOptions {
    pub quality: u8,
    pub max_width: Option<u32>,
    pub max_height: Option<u32>,
    pub rotation: u16,
    pub flip_h: bool,
    pub flip_v: bool,
    pub grayscale: bool,
    pub dpi: Option<u32>,
    pub downsample_by_dpi: bool,
    pub format: String,
    #[serde(default)]
    pub crop_left_pct: Option<f32>,
    #[serde(default)]
    pub crop_top_pct: Option<f32>,
    #[serde(default)]
    pub crop_width_pct: Option<f32>,
    #[serde(default)]
    pub crop_height_pct: Option<f32>,
    #[serde(default)]
    pub scan_filter: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeImageOutput {
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub mime: &'static str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeImageBatchItem {
    pub bytes: Vec<u8>,
    pub options: NativeImageOptions,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativePageCommand {
    pub page_num_1_based: u32,
    pub rot_delta: i32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeZipEntryInput {
    pub name: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeZipEntryOutput {
    pub name: String,
    pub size: usize,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeHashOutput {
    pub sha256: String,
    pub sha1: String,
    pub sha512: String,
    pub total_bytes: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativePdfLayoutOptions {
    page_size: Option<String>,
    orientation: Option<String>,
    margin_pts: Option<f32>,
}

pub fn read_u32_le(buf: &[u8], pos: &mut usize) -> Result<u32, String> {
    if *pos + 4 > buf.len() {
        return Err("Truncated binary bundle header.".to_string());
    }
    let val = u32::from_le_bytes(buf[*pos..*pos + 4].try_into().unwrap());
    *pos += 4;
    Ok(val)
}

fn encode_mime_code(mime: &str) -> u8 {
    match mime {
        "image/png" => 1,
        "image/webp" => 2,
        _ => 0,
    }
}

fn decode_raw_header_json<T: for<'de> Deserialize<'de>>(
    request: &tauri::ipc::Request<'_>,
    header_name: &str,
) -> Result<T, String> {
    let raw = request
        .headers()
        .get(header_name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("Missing {header_name} header."))?;
    serde_json::from_str::<T>(raw).map_err(|e| format!("Invalid {header_name} JSON: {e}"))
}

pub fn take_raw_body(request: &tauri::ipc::Request<'_>, max_bytes: usize) -> Result<Vec<u8>, String> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => {
            if bytes.len() > max_bytes {
                return Err(format!(
                    "Raw payload exceeds {} MB safety ceiling.",
                    max_bytes / (1024 * 1024)
                ));
            }
            Ok(bytes.clone())
        }
        tauri::ipc::InvokeBody::Json(_) => Err("Expected raw binary IPC body.".to_string()),
    }
}

fn to_core_image_options(options: &NativeImageOptions) -> ImageTransformOptions {
    let crop = match (
        options.crop_left_pct,
        options.crop_top_pct,
        options.crop_width_pct,
        options.crop_height_pct,
    ) {
        (Some(l), Some(t), Some(w), Some(h))
            if l > 0.0 || t > 0.0 || w < 100.0 || h < 100.0 =>
        {
            Some(CropPct {
                left_pct: l,
                top_pct: t,
                width_pct: w,
                height_pct: h,
            })
        }
        _ => None,
    };
    ImageTransformOptions {
        quality: options.quality,
        max_width: options.max_width,
        max_height: options.max_height,
        rotation: options.rotation,
        flip_h: options.flip_h,
        flip_v: options.flip_v,
        grayscale: options.grayscale,
        dpi: options.dpi,
        downsample_by_dpi: options.downsample_by_dpi,
        format: OutputFormat::from_mime(&options.format),
        crop,
        scan_filter: options
            .scan_filter
            .as_deref()
            .map(ScanFilter::from_name)
            .unwrap_or(ScanFilter::Original),
    }
}

fn hash_output_from_digest(d: compactor_core::hash_ops::HashDigestSet) -> NativeHashOutput {
    NativeHashOutput {
        sha256: d.sha256,
        sha1: d.sha1,
        sha512: d.sha512,
        total_bytes: d.total_bytes,
    }
}

#[tauri::command]
pub async fn native_process_image_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let options: NativeImageOptions = decode_raw_header_json(&request, "x-image-options")?;
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let framed = tauri::async_runtime::spawn_blocking(move || {
        let opts = to_core_image_options(&options);
        let out = process_image_bytes(&bytes, opts).map_err(|e| e.to_string())?;
        let mut buf = Vec::with_capacity(9 + out.bytes.len());
        buf.extend_from_slice(&out.width.to_le_bytes());
        buf.extend_from_slice(&out.height.to_le_bytes());
        buf.push(encode_mime_code(out.mime));
        buf.extend_from_slice(&out.bytes);
        Ok::<Vec<u8>, String>(buf)
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(framed))
}

#[tauri::command]
pub async fn native_process_images_batch_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = take_raw_body(&request, MAX_BATCH_IPC_BYTES)?;
    let framed = tauri::async_runtime::spawn_blocking(move || {
        let mut cursor = 0usize;
        let count = read_u32_le(&bytes, &mut cursor)? as usize;
        if count > 2000 {
            return Err("Batch item count exceeds limit.".to_string());
        }
        let mut specs: Vec<(NativeImageOptions, usize, usize)> = Vec::with_capacity(count);
        for _ in 0..count {
            let opt_len = read_u32_le(&bytes, &mut cursor)? as usize;
            if cursor + opt_len > bytes.len() {
                return Err("Truncated batch options payload.".to_string());
            }
            let opts: NativeImageOptions = serde_json::from_slice(&bytes[cursor..cursor + opt_len])
                .map_err(|e| format!("Invalid batch options JSON: {e}"))?;
            cursor += opt_len;
            let data_len = read_u32_le(&bytes, &mut cursor)? as usize;
            if cursor + data_len > bytes.len() {
                return Err("Truncated batch image payload.".to_string());
            }
            let start = cursor;
            cursor += data_len;
            specs.push((opts, start, cursor));
        }

        let window_size = rayon::current_num_threads().clamp(2, 4);
        let mut results = Vec::with_capacity(specs.len());
        for batch in specs.chunks(window_size) {
            let chunk_res = batch
                .par_iter()
                .map(|(opt, start, end)| {
                    let core_opts = to_core_image_options(opt);
                    process_image_bytes(&bytes[*start..*end], core_opts).map_err(|e| e.to_string())
                })
                .collect::<Result<Vec<_>, String>>()?;
            results.extend(chunk_res);
        }

        let total_out_len: usize = 4 + results.iter().map(|r| 13 + r.bytes.len()).sum::<usize>();
        let mut out = Vec::with_capacity(total_out_len);
        out.extend_from_slice(&(results.len() as u32).to_le_bytes());
        for entry in results {
            out.extend_from_slice(&entry.width.to_le_bytes());
            out.extend_from_slice(&entry.height.to_le_bytes());
            out.push(encode_mime_code(entry.mime));
            out.extend_from_slice(&(entry.bytes.len() as u32).to_le_bytes());
            out.extend_from_slice(&entry.bytes);
        }
        Ok::<Vec<u8>, String>(out)
    })
    .await
    .map_err(|e| format!("Batch worker failed: {e}"))??;
    Ok(tauri::ipc::Response::new(framed))
}

#[tauri::command]
pub async fn native_compress_pdf_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let remove_metadata = request
        .headers()
        .get("x-remove-metadata")
        .and_then(|v| v.to_str().ok())
        .map(|v| v == "true" || v == "1")
        .unwrap_or(false);
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        compress_pdf_structural(&bytes, remove_metadata).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
pub async fn native_reorganize_pdf_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let commands: Vec<NativePageCommand> = decode_raw_header_json(&request, "x-page-commands")?;
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        let pairs: Vec<(u32, i32)> = commands
            .into_iter()
            .map(|c| (c.page_num_1_based.max(1), c.rot_delta))
            .collect();
        reorganize_pdf(&bytes, &pairs).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
pub async fn native_rotate_all_pdf_pages_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let degrees = request
        .headers()
        .get("x-degrees")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<i32>().ok())
        .ok_or_else(|| "Invalid x-degrees header.".to_string())?;
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        rotate_all_pages(&bytes, degrees).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
pub async fn native_extract_pdf_pages_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let indices: Vec<u32> = decode_raw_header_json(&request, "x-indices")?;
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        extract_pdf_pages(&bytes, &indices).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
pub async fn native_crop_pdf_margins_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let margin_pct = request
        .headers()
        .get("x-margin-pct")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<f32>().ok())
        .ok_or_else(|| "Invalid x-margin-pct header.".to_string())?;
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        crop_pdf_margins(&bytes, margin_pct).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
pub async fn native_pdf_page_count_raw(request: tauri::ipc::Request<'_>) -> Result<u32, String> {
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    tauri::async_runtime::spawn_blocking(move || pdf_page_count(&bytes).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_images_to_pdf_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let opts: NativePdfLayoutOptions = decode_raw_header_json(&request, "x-pdf-layout")?;
    let bytes = take_raw_body(&request, MAX_BATCH_IPC_BYTES)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        let mut cursor = 0usize;
        let count = read_u32_le(&bytes, &mut cursor)? as usize;
        if count == 0 || count > 2000 {
            return Err("Image count out of bounds.".to_string());
        }
        let mut slices: Vec<&[u8]> = Vec::with_capacity(count);
        for _ in 0..count {
            let len = read_u32_le(&bytes, &mut cursor)? as usize;
            if cursor + len > bytes.len() {
                return Err("Truncated image PDF payload.".to_string());
            }
            slices.push(&bytes[cursor..cursor + len]);
            cursor += len;
        }
        let page_size = match opts
            .page_size
            .as_deref()
            .unwrap_or("fit")
            .to_ascii_lowercase()
            .as_str()
        {
            "a4" => PdfPageSize::A4,
            "letter" => PdfPageSize::Letter,
            _ => PdfPageSize::Fit,
        };
        let orientation = match opts
            .orientation
            .as_deref()
            .unwrap_or("auto")
            .to_ascii_lowercase()
            .as_str()
        {
            "portrait" => PdfOrientation::Portrait,
            "landscape" => PdfOrientation::Landscape,
            _ => PdfOrientation::Auto,
        };
        images_to_pdf(
            &slices,
            PdfImageLayoutOptions {
                page_size,
                orientation,
                margin_pts: opts.margin_pts.unwrap_or(0.0),
            },
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
pub async fn native_hash_bytes_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<NativeHashOutput, String> {
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    tauri::async_runtime::spawn_blocking(move || hash_output_from_digest(compute_hashes(&bytes)))
        .await
        .map_err(|e| format!("Worker thread failed: {e}"))
}

#[tauri::command]
pub async fn native_create_zip_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let level = request
        .headers()
        .get("x-zip-level")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u8>().ok())
        .unwrap_or(6);
    let bytes = take_raw_body(&request, MAX_BATCH_IPC_BYTES)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        let mut cursor = 0usize;
        let count = read_u32_le(&bytes, &mut cursor)? as usize;
        if count > 20_000 {
            return Err("Archive entry count exceeds limit.".to_string());
        }
        let mut entries: Vec<ZipInputEntry<'_>> = Vec::with_capacity(count);
        for _ in 0..count {
            let name_len = read_u32_le(&bytes, &mut cursor)? as usize;
            if cursor + name_len > bytes.len() {
                return Err("Truncated archive entry name.".to_string());
            }
            let name = std::str::from_utf8(&bytes[cursor..cursor + name_len])
                .map_err(|_| "Invalid UTF-8 archive entry name.".to_string())?;
            cursor += name_len;
            let data_len = read_u32_le(&bytes, &mut cursor)? as usize;
            if cursor + data_len > bytes.len() {
                return Err("Truncated archive entry payload.".to_string());
            }
            let data = &bytes[cursor..cursor + data_len];
            cursor += data_len;
            entries.push(ZipInputEntry { name, data });
        }
        create_zip(&entries, level).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
pub async fn native_merge_pdfs_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = take_raw_body(&request, MAX_BATCH_IPC_BYTES)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        let mut cursor = 0usize;
        let count = read_u32_le(&bytes, &mut cursor)? as usize;
        if count == 0 || count > 2000 {
            return Err("Merged PDF count out of bounds.".to_string());
        }
        let mut slices: Vec<&[u8]> = Vec::with_capacity(count);
        for _ in 0..count {
            let len = read_u32_le(&bytes, &mut cursor)? as usize;
            if cursor + len > bytes.len() {
                return Err("Truncated merged PDF payload.".to_string());
            }
            slices.push(&bytes[cursor..cursor + len]);
            cursor += len;
        }
        merge_pdfs(&slices).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
pub async fn native_inspect_zip_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let framed = tauri::async_runtime::spawn_blocking(move || {
        let entries = inspect_zip(&bytes).map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        out.extend_from_slice(&(entries.len() as u32).to_le_bytes());
        for entry in entries {
            let name_bytes = entry.name.as_bytes();
            out.extend_from_slice(&(name_bytes.len() as u32).to_le_bytes());
            out.extend_from_slice(&entry.uncompressed_size.to_le_bytes());
            out.extend_from_slice(&(entry.data.len() as u32).to_le_bytes());
            out.extend_from_slice(name_bytes);
            out.extend_from_slice(&entry.data);
        }
        Ok::<Vec<u8>, String>(out)
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(framed))
}

#[tauri::command]
pub async fn native_process_image(
    bytes: Vec<u8>,
    options: NativeImageOptions,
) -> Result<NativeImageOutput, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("Input image exceeds 256 MB buffer limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let opts = to_core_image_options(&options);
        let out = process_image_bytes(&bytes, opts).map_err(|e| e.to_string())?;
        Ok(NativeImageOutput {
            bytes: out.bytes,
            width: out.width,
            height: out.height,
            mime: out.mime,
        })
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_process_images_batch(
    items: Vec<NativeImageBatchItem>,
) -> Result<Vec<NativeImageOutput>, String> {
    let total_bytes: usize = items.iter().map(|i| i.bytes.len()).sum();
    if total_bytes > MAX_IPC_BYTES {
        return Err("Image batch exceeds 256 MB memory limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        items
            .into_par_iter()
            .map(|item| {
                let opts = to_core_image_options(&item.options);
                let out = process_image_bytes(&item.bytes, opts).map_err(|e| e.to_string())?;
                Ok(NativeImageOutput {
                    bytes: out.bytes,
                    width: out.width,
                    height: out.height,
                    mime: out.mime,
                })
            })
            .collect::<Result<Vec<_>, String>>()
    })
    .await
    .map_err(|e| format!("Batch worker failed: {e}"))?
}

#[tauri::command]
pub async fn native_compress_pdf(bytes: Vec<u8>, remove_metadata: bool) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("PDF exceeds 256 MB limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        compress_pdf_structural(&bytes, remove_metadata).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_merge_pdfs(files: Vec<Vec<u8>>) -> Result<Vec<u8>, String> {
    let total: usize = files.iter().map(|f| f.len()).sum();
    if total > MAX_IPC_BYTES {
        return Err("Merged PDF inputs exceed 256 MB memory limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let slices: Vec<&[u8]> = files.iter().map(|v| v.as_slice()).collect();
        merge_pdfs(&slices).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_reorganize_pdf(
    bytes: Vec<u8>,
    commands: Vec<NativePageCommand>,
) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("PDF exceeds 256 MB limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let pairs: Vec<(u32, i32)> = commands
            .into_iter()
            .map(|c| (c.page_num_1_based.max(1), c.rot_delta))
            .collect();
        reorganize_pdf(&bytes, &pairs).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_rotate_all_pdf_pages(bytes: Vec<u8>, degrees: i32) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("PDF exceeds 256 MB limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        rotate_all_pages(&bytes, degrees).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_extract_pdf_pages(bytes: Vec<u8>, indices: Vec<u32>) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("PDF exceeds 256 MB limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        extract_pdf_pages(&bytes, &indices).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_crop_pdf_margins(bytes: Vec<u8>, margin_pct: f32) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("PDF exceeds 256 MB limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        crop_pdf_margins(&bytes, margin_pct).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_pdf_page_count(bytes: Vec<u8>) -> Result<u32, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("PDF exceeds 256 MB limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || pdf_page_count(&bytes).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_create_zip(
    entries: Vec<NativeZipEntryInput>,
    level: u8,
) -> Result<Vec<u8>, String> {
    let total: usize = entries.iter().map(|e| e.bytes.len()).sum();
    if total > MAX_IPC_BYTES {
        return Err("Archive inputs exceed 256 MB memory limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let refs: Vec<ZipInputEntry<'_>> = entries
            .iter()
            .map(|e| ZipInputEntry {
                name: e.name.as_str(),
                data: e.bytes.as_slice(),
            })
            .collect();
        create_zip(&refs, level).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_inspect_zip(bytes: Vec<u8>) -> Result<Vec<NativeZipEntryOutput>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("Archive exceeds 256 MB memory limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let entries = inspect_zip(&bytes).map_err(|e| e.to_string())?;
        Ok(entries
            .into_iter()
            .map(|e| NativeZipEntryOutput {
                name: e.name,
                size: e.uncompressed_size,
                bytes: e.data,
            })
            .collect())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_hash_bytes(bytes: Vec<u8>) -> Result<NativeHashOutput, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("Input exceeds 256 MB single-buffer limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || hash_output_from_digest(compute_hashes(&bytes)))
        .await
        .map_err(|e| format!("Worker thread failed: {e}"))
}

#[tauri::command]
pub async fn native_hash_temp_session(
    session_id: String,
    input_ext: String,
) -> Result<NativeHashOutput, String> {
    let clean_in = sanitize_ext(&input_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = dir.join(format!("input.{clean_in}"));

    tauri::async_runtime::spawn_blocking(move || {
        hash_file(&input_path)
            .map(hash_output_from_digest)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_has_dropped_source(source_key: String) -> bool {
    resolve_dropped_source_path(&source_key).is_some()
}

#[tauri::command]
pub async fn native_hash_dropped_source(source_key: String) -> Result<NativeHashOutput, String> {
    let path = resolve_dropped_source_path(&source_key)
        .ok_or_else(|| "Registered source path is unavailable.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        hash_file(&path)
            .map(hash_output_from_digest)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}
