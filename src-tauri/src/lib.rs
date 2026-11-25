use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use compactor_core::archive_ops::{create_zip, inspect_zip, ZipInputEntry};
use compactor_core::hash_ops::compute_hashes;
use compactor_core::image_ops::{
    process_image_bytes, CropPct, ImageTransformOptions, OutputFormat, ScanFilter,
};
use compactor_core::pdf_ops::{
    compress_pdf_structural, crop_pdf_margins, extract_pdf_pages, merge_pdfs, pdf_page_count,
    reorganize_pdf, rotate_all_pages,
};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use tauri::Emitter;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const MAX_IPC_BYTES: usize = 256 * 1024 * 1024;
const MAX_BATCH_IPC_BYTES: usize = 512 * 1024 * 1024;
const MAX_CHUNK_BYTES: usize = 32 * 1024 * 1024;
const STREAM_SESSION_PREFIX: &str = "compactor-stream-";
const TEMP_PREFIXES: &[&str] = &[
    "compactor-stream-",
    "compactor-ffmpeg-",
    "compactor-office-",
    "compactor-pdf-docx-",
];

static FFMPEG_PATH_CACHE: OnceLock<Option<PathBuf>> = OnceLock::new();
static FFPROBE_PATH_CACHE: OnceLock<Option<PathBuf>> = OnceLock::new();
static LIBREOFFICE_PATH_CACHE: OnceLock<Option<PathBuf>> = OnceLock::new();
static HW_ENCODERS_CACHE: OnceLock<Vec<String>> = OnceLock::new();

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopCapabilities {
    pub is_desktop: bool,
    pub engine_version: &'static str,
    pub has_ffmpeg: bool,
    pub has_ffprobe: bool,
    pub has_libre_office: bool,
    pub hw_video_encoders: Vec<String>,
    pub cpu_threads: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FfmpegProgressPayload {
    session_id: String,
    percent: u8,
    out_time_ms: u64,
}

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

fn configure_quiet_command(cmd: &mut Command) {
    cmd.stdin(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
}

fn find_executable(names: &[&str], fallback_paths: &[&str]) -> Option<PathBuf> {
    for name in names {
        for flag in ["-version", "--version"] {
            let mut cmd = Command::new(name);
            cmd.arg(flag);
            configure_quiet_command(&mut cmd);
            if let Ok(output) = cmd.output() {
                if output.status.success() {
                    return Some(PathBuf::from(name));
                }
            }
        }
    }
    for path in fallback_paths {
        let p = Path::new(path);
        if p.exists() {
            return Some(p.to_path_buf());
        }
    }
    None
}

fn find_ffmpeg() -> Option<PathBuf> {
    FFMPEG_PATH_CACHE
        .get_or_init(|| {
            if let Some(found) = find_executable(
                &["ffmpeg"],
                &[
                    r"C:\ffmpeg\bin\ffmpeg.exe",
                    r"C:\Program Files\ffmpeg\bin\ffmpeg.exe",
                    r"C:\ProgramData\chocolatey\bin\ffmpeg.exe",
                    "/usr/local/bin/ffmpeg",
                    "/opt/homebrew/bin/ffmpeg",
                ],
            ) {
                return Some(found);
            }

            if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
                let winget_link =
                    Path::new(&local_app_data).join(r"Microsoft\WinGet\Links\ffmpeg.exe");
                if winget_link.exists() {
                    return Some(winget_link);
                }
            }

            if let Ok(user_profile) = std::env::var("USERPROFILE") {
                let scoop_shim = Path::new(&user_profile).join(r"scoop\shims\ffmpeg.exe");
                if scoop_shim.exists() {
                    return Some(scoop_shim);
                }
            }

            None
        })
        .clone()
}

fn find_ffprobe() -> Option<PathBuf> {
    FFPROBE_PATH_CACHE
        .get_or_init(|| {
            if let Some(ffmpeg) = find_ffmpeg() {
                if let Some(parent) = ffmpeg.parent() {
                    let sibling_name = if cfg!(windows) { "ffprobe.exe" } else { "ffprobe" };
                    let sibling = parent.join(sibling_name);
                    if sibling.exists() {
                        return Some(sibling);
                    }
                }
            }
            find_executable(
                &["ffprobe"],
                &[
                    r"C:\ffmpeg\bin\ffprobe.exe",
                    r"C:\Program Files\ffmpeg\bin\ffprobe.exe",
                    r"C:\ProgramData\chocolatey\bin\ffprobe.exe",
                    "/usr/local/bin/ffprobe",
                    "/opt/homebrew/bin/ffprobe",
                ],
            )
        })
        .clone()
}

fn find_libreoffice() -> Option<PathBuf> {
    LIBREOFFICE_PATH_CACHE
        .get_or_init(|| {
            find_executable(
                &["soffice", "libreoffice"],
                &[
                    r"C:\Program Files\LibreOffice\program\soffice.exe",
                    r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
                    "/Applications/LibreOffice.app/Contents/MacOS/soffice",
                    "/usr/bin/soffice",
                ],
            )
        })
        .clone()
}

fn parse_hw_encoders_from_output(raw: &str) -> Vec<String> {
    const CANDIDATES: &[&str] = &[
        "h264_nvenc",
        "h264_videotoolbox",
        "h264_qsv",
        "h264_amf",
        "h264_vaapi",
        "hevc_nvenc",
        "hevc_videotoolbox",
        "hevc_qsv",
        "hevc_amf",
    ];
    let mut detected = Vec::new();
    for line in raw.lines() {
        for &enc in CANDIDATES {
            if line.split_whitespace().any(|tok| tok == enc)
                && !detected.iter().any(|existing: &String| existing == enc)
            {
                detected.push(enc.to_string());
            }
        }
    }
    detected
}

fn detect_hw_video_encoders() -> Vec<String> {
    HW_ENCODERS_CACHE
        .get_or_init(|| {
            let Some(ffmpeg) = find_ffmpeg() else {
                return Vec::new();
            };
            let mut cmd = Command::new(&ffmpeg);
            cmd.args(["-hide_banner", "-encoders"]);
            configure_quiet_command(&mut cmd);
            match cmd.output() {
                Ok(out) if out.status.success() => {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    parse_hw_encoders_from_output(&stdout)
                }
                _ => Vec::new(),
            }
        })
        .clone()
}

struct TempWorkDir(PathBuf);

impl TempWorkDir {
    fn new(prefix: &str) -> Result<Self, String> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir =
            std::env::temp_dir().join(format!("compactor-{prefix}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&dir).map_err(|e| format!("Failed to create temp directory: {e}"))?;
        Ok(Self(dir))
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempWorkDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn cleanup_stale_temp_dirs(max_age: Duration) {
    let Ok(entries) = fs::read_dir(std::env::temp_dir()) else {
        return;
    };
    let now = SystemTime::now();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if !TEMP_PREFIXES.iter().any(|prefix| name_str.starts_with(prefix)) {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_dir() {
            continue;
        }
        if let Ok(modified) = meta.modified() {
            if let Ok(age) = now.duration_since(modified) {
                if age > max_age {
                    let _ = fs::remove_dir_all(entry.path());
                }
            }
        }
    }
}

fn sanitize_ext(ext: &str) -> Result<String, String> {
    let trimmed = ext.trim().trim_start_matches('.');
    if trimmed.is_empty()
        || trimmed.len() > 12
        || !trimmed.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("Invalid file extension.".to_string());
    }
    Ok(trimmed.to_string())
}

fn session_dir_from_id(session_id: &str) -> Result<PathBuf, String> {
    if session_id.is_empty()
        || session_id.len() > 96
        || !session_id.starts_with(STREAM_SESSION_PREFIX)
        || !session_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid session ID.".to_string());
    }
    Ok(std::env::temp_dir().join(session_id))
}

fn validate_ffmpeg_args(args: &[String]) -> Result<(), String> {
    const FORBIDDEN_FLAGS: &[&str] = &[
        "-filter_script",
        "-filter_complex_script",
        "-protocol_whitelist",
        "-passlogfile",
        "-f_err_detect",
    ];
    const FORBIDDEN_SCHEMES: &[&str] = &[
        "file:",
        "http:",
        "https:",
        "ftp:",
        "rtmp:",
        "rtsp:",
        "tcp:",
        "udp:",
        "subfile:",
        "concat:",
    ];

    let mut expect_value_after_input_flag = false;
    for arg in args {
        if arg.len() > 4096 || arg.contains('\0') {
            return Err("Rejected oversized or NUL-containing FFmpeg argument.".to_string());
        }
        let lower = arg.to_ascii_lowercase();
        if arg.starts_with('@') {
            return Err("FFmpeg response files (@) are not permitted.".to_string());
        }
        if FORBIDDEN_FLAGS.iter().any(|f| lower.starts_with(f)) {
            return Err(format!("Restricted FFmpeg flag is not permitted: {arg}"));
        }
        if FORBIDDEN_SCHEMES.iter().any(|s| lower.contains(s)) {
            return Err("External FFmpeg URI protocols are not permitted.".to_string());
        }
        let is_placeholder = arg == "{INPUT}" || arg == "{OUTPUT}" || parse_indexed_input_placeholder(arg).is_some();
        if !is_placeholder {
            if expect_value_after_input_flag {
                return Err("All FFmpeg input/output file paths must use sandboxed session placeholders.".to_string());
            }
            if arg.contains("..") || (!arg.starts_with('-') && (arg.contains('/') || arg.contains('\\'))) {
                // Allow filter strings with ratios or arithmetic expressions without path traversal.
                if !arg.contains("color=") && !arg.contains('=') {
                    return Err(format!("Unexpected path token in FFmpeg arguments: {arg}"));
                }
            }
        }
        expect_value_after_input_flag = lower == "-i";
    }
    Ok(())
}

fn parse_indexed_input_placeholder(token: &str) -> Option<usize> {
    let rest = token.strip_prefix("{INPUT_")?.strip_suffix('}')?;
    if rest.is_empty() || rest.len() > 2 || !rest.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    rest.parse::<usize>().ok()
}

fn sanitize_slot_name(raw: Option<&str>) -> Result<String, String> {
    let Some(slot) = raw else {
        return Ok("input".to_string());
    };
    if slot == "input" {
        return Ok("input".to_string());
    }
    if let Some(rest) = slot.strip_prefix("input_") {
        if !rest.is_empty() && rest.len() <= 2 && rest.bytes().all(|b| b.is_ascii_digit()) {
            return Ok(format!("input_{rest}"));
        }
    }
    Err("Invalid session input slot name.".to_string())
}

fn resolve_input_slot_path(dir: &Path, slot_prefix: &str, default_ext: &str) -> PathBuf {
    if let Ok(entries) = fs::read_dir(dir) {
        let prefix = format!("{slot_prefix}.");
        for entry in entries.flatten() {
            let name = entry.file_name();
            let s = name.to_string_lossy();
            if s.starts_with(&prefix) {
                return entry.path();
            }
        }
    }
    dir.join(format!("{slot_prefix}.{default_ext}"))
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

#[tauri::command]
async fn get_desktop_capabilities() -> DesktopCapabilities {
    tauri::async_runtime::spawn_blocking(|| {
        let cpu_threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4);
        DesktopCapabilities {
            is_desktop: true,
            engine_version: compactor_core::VERSION,
            has_ffmpeg: find_ffmpeg().is_some(),
            has_ffprobe: find_ffprobe().is_some(),
            has_libre_office: find_libreoffice().is_some(),
            hw_video_encoders: detect_hw_video_encoders(),
            cpu_threads,
        }
    })
    .await
    .unwrap_or(DesktopCapabilities {
        is_desktop: true,
        engine_version: compactor_core::VERSION,
        has_ffmpeg: false,
        has_ffprobe: false,
        has_libre_office: false,
        hw_video_encoders: Vec::new(),
        cpu_threads: 4,
    })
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

fn take_raw_body(request: &tauri::ipc::Request<'_>, max_bytes: usize) -> Result<Vec<u8>, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected raw binary request body.".to_string());
    };
    if bytes.len() > max_bytes {
        return Err("Payload exceeds desktop IPC limit.".to_string());
    }
    Ok(bytes.clone())
}

#[tauri::command]
async fn native_process_image_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let options: NativeImageOptions = decode_raw_header_json(&request, "x-image-options")?;
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let framed = tauri::async_runtime::spawn_blocking(move || {
        let opts = to_core_image_options(&options);
        let out = process_image_bytes(&bytes, opts).map_err(|e| e.to_string())?;
        let mut payload = Vec::with_capacity(9 + out.bytes.len());
        payload.extend_from_slice(&out.width.to_le_bytes());
        payload.extend_from_slice(&out.height.to_le_bytes());
        payload.push(encode_mime_code(out.mime));
        payload.extend_from_slice(&out.bytes);
        Ok::<Vec<u8>, String>(payload)
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(framed))
}

#[tauri::command]
async fn native_process_images_batch_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = take_raw_body(&request, MAX_BATCH_IPC_BYTES)?;
    let framed = tauri::async_runtime::spawn_blocking(move || {
        let mut cursor = 0usize;
        let read_u32 = |buf: &[u8], pos: &mut usize| -> Result<u32, String> {
            if *pos + 4 > buf.len() {
                return Err("Truncated batch frame header.".to_string());
            }
            let val = u32::from_le_bytes(buf[*pos..*pos + 4].try_into().unwrap());
            *pos += 4;
            Ok(val)
        };
        let count = read_u32(&bytes, &mut cursor)? as usize;
        if count > 2000 {
            return Err("Batch item count exceeds limit.".to_string());
        }
        let mut specs: Vec<(NativeImageOptions, usize, usize)> = Vec::with_capacity(count);
        for _ in 0..count {
            let opt_len = read_u32(&bytes, &mut cursor)? as usize;
            if cursor + opt_len > bytes.len() {
                return Err("Truncated batch options payload.".to_string());
            }
            let opts: NativeImageOptions = serde_json::from_slice(&bytes[cursor..cursor + opt_len])
                .map_err(|e| format!("Invalid batch options JSON: {e}"))?;
            cursor += opt_len;
            let data_len = read_u32(&bytes, &mut cursor)? as usize;
            if cursor + data_len > bytes.len() {
                return Err("Truncated batch image payload.".to_string());
            }
            let start = cursor;
            cursor += data_len;
            specs.push((opts, start, cursor));
        }

        let results = specs
            .into_par_iter()
            .map(|(opt, start, end)| {
                let core_opts = to_core_image_options(&opt);
                process_image_bytes(&bytes[start..end], core_opts).map_err(|e| e.to_string())
            })
            .collect::<Result<Vec<_>, String>>()?;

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
async fn native_compress_pdf_raw(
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
async fn native_reorganize_pdf_raw(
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
async fn native_rotate_all_pdf_pages_raw(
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
async fn native_extract_pdf_pages_raw(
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
async fn native_crop_pdf_margins_raw(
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
async fn native_pdf_page_count_raw(request: tauri::ipc::Request<'_>) -> Result<u32, String> {
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    tauri::async_runtime::spawn_blocking(move || pdf_page_count(&bytes).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
async fn native_hash_bytes_raw(request: tauri::ipc::Request<'_>) -> Result<NativeHashOutput, String> {
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    tauri::async_runtime::spawn_blocking(move || {
        let d = compute_hashes(&bytes);
        NativeHashOutput {
            sha256: d.sha256,
            sha1: d.sha1,
            sha512: d.sha512,
            total_bytes: d.total_bytes,
        }
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))
}

#[tauri::command]
async fn native_create_zip_raw(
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
        let read_u32 = |buf: &[u8], pos: &mut usize| -> Result<u32, String> {
            if *pos + 4 > buf.len() {
                return Err("Truncated zip bundle header.".to_string());
            }
            let val = u32::from_le_bytes(buf[*pos..*pos + 4].try_into().unwrap());
            *pos += 4;
            Ok(val)
        };
        let count = read_u32(&bytes, &mut cursor)? as usize;
        if count > 20_000 {
            return Err("Archive entry count exceeds limit.".to_string());
        }
        let mut entries: Vec<ZipInputEntry<'_>> = Vec::with_capacity(count);
        for _ in 0..count {
            let name_len = read_u32(&bytes, &mut cursor)? as usize;
            if cursor + name_len > bytes.len() {
                return Err("Truncated archive entry name.".to_string());
            }
            let name = std::str::from_utf8(&bytes[cursor..cursor + name_len])
                .map_err(|_| "Invalid UTF-8 archive entry name.".to_string())?;
            cursor += name_len;
            let data_len = read_u32(&bytes, &mut cursor)? as usize;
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
async fn native_convert_office_to_pdf_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let extension = request
        .headers()
        .get("x-extension")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing x-extension header.".to_string())?
        .to_string();
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        let soffice = find_libreoffice()
            .ok_or_else(|| "LibreOffice (soffice) was not found on this machine.".to_string())?;
        let clean_ext = sanitize_ext(&extension)?;

        let work = TempWorkDir::new("office")?;
        let profile_dir = work.path().join("lo-profile");
        fs::create_dir_all(&profile_dir).map_err(|e| format!("Failed to create LO profile: {e}"))?;
        let profile_uri = format!(
            "file:///{}",
            profile_dir.to_string_lossy().replace('\\', "/").trim_start_matches('/')
        );

        let input_path = work.path().join(format!("input.{clean_ext}"));
        let output_path = work.path().join("input.pdf");
        fs::write(&input_path, &bytes).map_err(|e| format!("Failed to write temp file: {e}"))?;

        let mut cmd = Command::new(&soffice);
        configure_quiet_command(&mut cmd);
        let status = cmd
            .arg("--headless")
            .arg("--norestore")
            .arg(format!("-env:UserInstallation={profile_uri}"))
            .arg("--convert-to")
            .arg("pdf")
            .arg("--outdir")
            .arg(work.path())
            .arg(&input_path)
            .status()
            .map_err(|e| format!("Failed to launch LibreOffice: {e}"))?;

        if !status.success() || !output_path.exists() {
            return Err("LibreOffice could not convert this document to PDF.".to_string());
        }
        fs::read(&output_path).map_err(|e| format!("Failed to read converted PDF: {e}"))
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
async fn native_convert_pdf_to_docx_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        let soffice = find_libreoffice()
            .ok_or_else(|| "LibreOffice (soffice) was not found on this machine.".to_string())?;
        let work = TempWorkDir::new("pdf-docx")?;
        let profile_dir = work.path().join("lo-profile");
        fs::create_dir_all(&profile_dir).map_err(|e| format!("Failed to create LO profile: {e}"))?;
        let profile_uri = format!(
            "file:///{}",
            profile_dir.to_string_lossy().replace('\\', "/").trim_start_matches('/')
        );

        let input_path = work.path().join("input.pdf");
        let output_path = work.path().join("input.docx");
        fs::write(&input_path, &bytes).map_err(|e| format!("Failed to write temp PDF: {e}"))?;

        let mut cmd = Command::new(&soffice);
        configure_quiet_command(&mut cmd);
        let status = cmd
            .arg("--headless")
            .arg("--norestore")
            .arg(format!("-env:UserInstallation={profile_uri}"))
            .arg("--infilter=writer_pdf_import")
            .arg("--convert-to")
            .arg("docx")
            .arg("--outdir")
            .arg(work.path())
            .arg(&input_path)
            .status()
            .map_err(|e| format!("Failed to launch LibreOffice: {e}"))?;

        if !status.success() || !output_path.exists() {
            return Err("LibreOffice could not convert this PDF to Word (.docx).".to_string());
        }
        fs::read(&output_path).map_err(|e| format!("Failed to read converted DOCX: {e}"))
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
async fn native_process_image(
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
async fn native_process_images_batch(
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
async fn native_compress_pdf(bytes: Vec<u8>, remove_metadata: bool) -> Result<Vec<u8>, String> {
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
async fn native_merge_pdfs(files: Vec<Vec<u8>>) -> Result<Vec<u8>, String> {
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
async fn native_reorganize_pdf(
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
async fn native_rotate_all_pdf_pages(bytes: Vec<u8>, degrees: i32) -> Result<Vec<u8>, String> {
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
async fn native_extract_pdf_pages(bytes: Vec<u8>, indices: Vec<u32>) -> Result<Vec<u8>, String> {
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
async fn native_crop_pdf_margins(bytes: Vec<u8>, margin_pct: f32) -> Result<Vec<u8>, String> {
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
async fn native_pdf_page_count(bytes: Vec<u8>) -> Result<u32, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("PDF exceeds 256 MB limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || pdf_page_count(&bytes).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
async fn native_create_zip(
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
async fn native_inspect_zip(bytes: Vec<u8>) -> Result<Vec<NativeZipEntryOutput>, String> {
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
async fn native_hash_bytes(bytes: Vec<u8>) -> Result<NativeHashOutput, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("Input exceeds 256 MB single-buffer limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let d = compute_hashes(&bytes);
        NativeHashOutput {
            sha256: d.sha256,
            sha1: d.sha1,
            sha512: d.sha512,
            total_bytes: d.total_bytes,
        }
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))
}

#[tauri::command]
async fn native_hash_temp_session(
    session_id: String,
    input_ext: String,
) -> Result<NativeHashOutput, String> {
    let clean_in = sanitize_ext(&input_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = dir.join(format!("input.{clean_in}"));

    tauri::async_runtime::spawn_blocking(move || {
        let mut file =
            fs::File::open(&input_path).map_err(|e| format!("Failed to open temp file: {e}"))?;
        let mut hasher = compactor_core::hash_ops::HasherSession::new();
        let mut buf = vec![0u8; 4 * 1024 * 1024];
        loop {
            let n = file
                .read(&mut buf)
                .map_err(|e| format!("Failed to read temp file: {e}"))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        let d = hasher.finalize();
        Ok(NativeHashOutput {
            sha256: d.sha256,
            sha1: d.sha1,
            sha512: d.sha512,
            total_bytes: d.total_bytes,
        })
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
async fn native_convert_office_to_pdf(
    bytes: Vec<u8>,
    extension: String,
) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("Document exceeds 256 MB limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let soffice = find_libreoffice()
            .ok_or_else(|| "LibreOffice (soffice) was not found on this machine.".to_string())?;
        let clean_ext = sanitize_ext(&extension)?;

        let work = TempWorkDir::new("office")?;
        let profile_dir = work.path().join("lo-profile");
        fs::create_dir_all(&profile_dir).map_err(|e| format!("Failed to create LO profile: {e}"))?;
        let profile_uri = format!(
            "file:///{}",
            profile_dir.to_string_lossy().replace('\\', "/").trim_start_matches('/')
        );

        let input_path = work.path().join(format!("input.{clean_ext}"));
        let output_path = work.path().join("input.pdf");
        fs::write(&input_path, &bytes).map_err(|e| format!("Failed to write temp file: {e}"))?;

        let mut cmd = Command::new(&soffice);
        configure_quiet_command(&mut cmd);
        let status = cmd
            .arg("--headless")
            .arg("--norestore")
            .arg(format!("-env:UserInstallation={profile_uri}"))
            .arg("--convert-to")
            .arg("pdf")
            .arg("--outdir")
            .arg(work.path())
            .arg(&input_path)
            .status()
            .map_err(|e| format!("Failed to launch LibreOffice: {e}"))?;

        if !status.success() || !output_path.exists() {
            return Err("LibreOffice could not convert this document to PDF.".to_string());
        }

        fs::read(&output_path).map_err(|e| format!("Failed to read converted PDF: {e}"))
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
async fn native_convert_pdf_to_docx(bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("PDF exceeds 256 MB limit.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let soffice = find_libreoffice()
            .ok_or_else(|| "LibreOffice (soffice) was not found on this machine.".to_string())?;
        let work = TempWorkDir::new("pdf-docx")?;
        let profile_dir = work.path().join("lo-profile");
        fs::create_dir_all(&profile_dir).map_err(|e| format!("Failed to create LO profile: {e}"))?;
        let profile_uri = format!(
            "file:///{}",
            profile_dir.to_string_lossy().replace('\\', "/").trim_start_matches('/')
        );

        let input_path = work.path().join("input.pdf");
        let output_path = work.path().join("input.docx");
        fs::write(&input_path, &bytes).map_err(|e| format!("Failed to write temp PDF: {e}"))?;

        let mut cmd = Command::new(&soffice);
        configure_quiet_command(&mut cmd);
        let status = cmd
            .arg("--headless")
            .arg("--norestore")
            .arg(format!("-env:UserInstallation={profile_uri}"))
            .arg("--infilter=writer_pdf_import")
            .arg("--convert-to")
            .arg("docx")
            .arg("--outdir")
            .arg(work.path())
            .arg(&input_path)
            .status()
            .map_err(|e| format!("Failed to launch LibreOffice: {e}"))?;

        if !status.success() || !output_path.exists() {
            return Err("LibreOffice could not convert this PDF to Word (.docx).".to_string());
        }

        fs::read(&output_path).map_err(|e| format!("Failed to read converted DOCX: {e}"))
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

fn args_use_hw_video_encoder(args: &[String]) -> bool {
    args.iter().any(|arg| {
        let lower = arg.to_ascii_lowercase();
        lower.ends_with("_nvenc")
            || lower.ends_with("_qsv")
            || lower.ends_with("_amf")
            || lower.ends_with("_videotoolbox")
            || lower.ends_with("_vaapi")
    })
}

fn build_ffmpeg_command(
    ffmpeg: &Path,
    input_path: &Path,
    output_path: &Path,
    args: &[String],
    with_progress_pipe: bool,
    use_hw_decode: bool,
) -> Result<Command, String> {
    validate_ffmpeg_args(args)?;

    let mut cmd = Command::new(ffmpeg);
    configure_quiet_command(&mut cmd);
    cmd.args(["-nostdin", "-hide_banner", "-protocol_whitelist", "file,pipe"]);
    if !args.iter().any(|a| a == "-threads") {
        cmd.args(["-threads", "0"]);
    }
    if !args.iter().any(|a| a == "-filter_threads") {
        cmd.args(["-filter_threads", "0"]);
    }
    if !args.iter().any(|a| a == "-filter_complex_threads") {
        cmd.args(["-filter_complex_threads", "0"]);
    }
    if !args.iter().any(|a| a == "-y") {
        cmd.arg("-y");
    }

    let inject_hw_decode =
        use_hw_decode && args_use_hw_video_encoder(args) && !args.iter().any(|a| a == "-hwaccel");
    let session_dir = input_path.parent().unwrap_or_else(|| Path::new("."));
    let default_ext = input_path.extension().and_then(|e| e.to_str()).unwrap_or("bin");

    let has_placeholder = args.iter().any(|a| {
        a == "{INPUT}" || a == "{OUTPUT}" || parse_indexed_input_placeholder(a).is_some()
    });
    if has_placeholder {
        let mut idx = 0usize;
        while idx < args.len() {
            let arg = &args[idx];
            if arg == "-i" && idx + 1 < args.len() {
                if inject_hw_decode {
                    cmd.args(["-hwaccel", "auto"]);
                }
                cmd.args(["-thread_queue_size", "1024", "-i"]);
                let next_arg = &args[idx + 1];
                if next_arg == "{INPUT}" {
                    cmd.arg(input_path);
                } else if let Some(slot_idx) = parse_indexed_input_placeholder(next_arg) {
                    cmd.arg(resolve_input_slot_path(
                        session_dir,
                        &format!("input_{slot_idx}"),
                        default_ext,
                    ));
                } else {
                    cmd.arg(next_arg);
                }
                idx += 2;
                continue;
            }
            if arg == "{INPUT}" {
                cmd.arg(input_path);
            } else if let Some(slot_idx) = parse_indexed_input_placeholder(arg) {
                cmd.arg(resolve_input_slot_path(
                    session_dir,
                    &format!("input_{slot_idx}"),
                    default_ext,
                ));
            } else if arg == "{OUTPUT}" {
                if with_progress_pipe {
                    cmd.args(["-progress", "pipe:1", "-nostats"]);
                }
                cmd.arg(output_path);
            } else {
                cmd.arg(arg);
            }
            idx += 1;
        }
    } else {
        if inject_hw_decode {
            cmd.args(["-hwaccel", "auto"]);
        }
        cmd.args(["-thread_queue_size", "1024", "-i"]).arg(input_path);
        for arg in args {
            cmd.arg(arg);
        }
        if with_progress_pipe {
            cmd.args(["-progress", "pipe:1", "-nostats"]);
        }
        cmd.arg(output_path);
    }

    Ok(cmd)
}

#[tauri::command]
async fn native_run_ffmpeg(
    bytes: Vec<u8>,
    input_ext: String,
    output_ext: String,
    args: Vec<String>,
) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("Inline buffer exceeds 256 MB; use streaming session for large media.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = find_ffmpeg()
            .ok_or_else(|| "Native FFmpeg was not found on this machine.".to_string())?;
        let clean_in = sanitize_ext(&input_ext)?;
        let clean_out = sanitize_ext(&output_ext)?;

        let work = TempWorkDir::new("ffmpeg")?;
        let input_path = work.path().join(format!("input.{clean_in}"));
        let output_path = work.path().join(format!("output.{clean_out}"));
        fs::write(&input_path, &bytes).map_err(|e| format!("Failed to write temp media: {e}"))?;

        let mut cmd = build_ffmpeg_command(&ffmpeg, &input_path, &output_path, &args, false, false)?;
        let output = cmd
            .output()
            .map_err(|e| format!("Failed to launch FFmpeg: {e}"))?;

        if !output.status.success() || !output_path.exists() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Native FFmpeg failed: {stderr}"));
        }

        fs::read(&output_path).map_err(|e| format!("Failed to read FFmpeg output: {e}"))
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
async fn native_create_temp_session(input_ext: String) -> Result<String, String> {
    let clean_in = sanitize_ext(&input_ext)?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let session_id = format!("{STREAM_SESSION_PREFIX}{}-{nanos}", std::process::id());
    let dir = session_dir_from_id(&session_id)?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create temp session: {e}"))?;
    let input_path = dir.join(format!("input.{clean_in}"));
    fs::File::create(&input_path).map_err(|e| format!("Failed to create temp input file: {e}"))?;
    Ok(session_id)
}

#[tauri::command]
async fn native_append_temp_chunk(
    session_id: String,
    input_ext: String,
    chunk: Vec<u8>,
) -> Result<(), String> {
    if chunk.len() > MAX_CHUNK_BYTES {
        return Err("Chunk exceeds 32 MB ceiling.".to_string());
    }
    let clean_in = sanitize_ext(&input_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = dir.join(format!("input.{clean_in}"));
    tauri::async_runtime::spawn_blocking(move || {
        let mut file = OpenOptions::new()
            .append(true)
            .open(&input_path)
            .map_err(|e| format!("Failed to open temp input file: {e}"))?;
        file.write_all(&chunk)
            .map_err(|e| format!("Failed to write chunk: {e}"))
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

/// Binary IPC fast-path: accepts raw `Uint8Array` directly in request body without JSON array expansion.
#[tauri::command]
async fn native_append_temp_chunk_raw(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let session_id = request
        .headers()
        .get("x-session-id")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing x-session-id header.".to_string())?
        .to_string();
    let input_ext = request
        .headers()
        .get("x-input-ext")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing x-input-ext header.".to_string())?
        .to_string();
    let slot_name = sanitize_slot_name(
        request
            .headers()
            .get("x-input-slot")
            .and_then(|v| v.to_str().ok()),
    )?;
    let data = take_raw_body(&request, MAX_CHUNK_BYTES)?;

    let clean_in = sanitize_ext(&input_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = dir.join(format!("{slot_name}.{clean_in}"));

    tauri::async_runtime::spawn_blocking(move || {
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&input_path)
            .map_err(|e| format!("Failed to open temp input file: {e}"))?;
        file.write_all(&data)
            .map_err(|e| format!("Failed to write chunk: {e}"))
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

fn execute_ffmpeg_with_progress(
    app: &tauri::AppHandle,
    session_id: &str,
    ffmpeg: &Path,
    input_path: &Path,
    output_path: &Path,
    args: &[String],
    duration_secs: Option<f64>,
    use_hw_decode: bool,
) -> Result<(), String> {
    let mut cmd = build_ffmpeg_command(
        ffmpeg,
        input_path,
        output_path,
        args,
        true,
        use_hw_decode,
    )?;
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch FFmpeg: {e}"))?;

    let stdout = child.stdout.take();
    let stderr_handle = child.stderr.take().map(|err| {
        std::thread::spawn(move || {
            let mut buf = String::new();
            let mut reader = BufReader::new(err);
            let _ = reader.read_to_string(&mut buf);
            buf
        })
    });

    if let Some(out_pipe) = stdout {
        let reader = BufReader::new(out_pipe);
        let duration_us = duration_secs
            .filter(|&d| d.is_finite() && d > 0.0)
            .map(|d| (d * 1_000_000.0) as u64);
        let mut last_pct: u8 = 0;

        for line in reader.lines().map_while(Result::ok) {
            if let Some(raw_us) = line.strip_prefix("out_time_us=") {
                if let Ok(us) = raw_us.trim().parse::<u64>() {
                    if let Some(total_us) = duration_us {
                        let pct = ((us.saturating_mul(100)) / total_us.max(1)).min(99) as u8;
                        if pct > last_pct {
                            last_pct = pct;
                            let _ = app.emit(
                                "compactor://ffmpeg-progress",
                                FfmpegProgressPayload {
                                    session_id: session_id.to_string(),
                                    percent: pct,
                                    out_time_ms: us / 1000,
                                },
                            );
                        }
                    }
                }
            }
        }
    }

    let status = child
        .wait()
        .map_err(|e| format!("Failed waiting for FFmpeg: {e}"))?;
    let stderr = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    if !status.success() || !output_path.exists() {
        return Err(format!("Native FFmpeg failed: {stderr}"));
    }
    Ok(())
}

#[tauri::command]
async fn native_run_ffmpeg_session(
    app: tauri::AppHandle,
    session_id: String,
    input_ext: String,
    output_ext: String,
    args: Vec<String>,
    fallback_args: Option<Vec<String>>,
    duration_secs: Option<f64>,
) -> Result<u64, String> {
    let clean_in = sanitize_ext(&input_ext)?;
    let clean_out = sanitize_ext(&output_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = dir.join(format!("input.{clean_in}"));
    let output_path = dir.join(format!("output.{clean_out}"));

    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = find_ffmpeg()
            .ok_or_else(|| "Native FFmpeg was not found on this machine.".to_string())?;

        let primary_hw_decode = args_use_hw_video_encoder(&args);
        match execute_ffmpeg_with_progress(
            &app,
            &session_id,
            &ffmpeg,
            &input_path,
            &output_path,
            &args,
            duration_secs,
            primary_hw_decode,
        ) {
            Ok(()) => {}
            Err(first_err) => {
                // If auto hwaccel decode failed on an unusual codec, retry GPU encode with CPU decode first
                let gpu_retry_ok = if primary_hw_decode {
                    let _ = fs::remove_file(&output_path);
                    execute_ffmpeg_with_progress(
                        &app,
                        &session_id,
                        &ffmpeg,
                        &input_path,
                        &output_path,
                        &args,
                        duration_secs,
                        false,
                    )
                    .is_ok()
                } else {
                    false
                };

                if !gpu_retry_ok {
                    if let Some(ref fb_args) = fallback_args {
                        let _ = fs::remove_file(&output_path);
                        execute_ffmpeg_with_progress(
                            &app,
                            &session_id,
                            &ffmpeg,
                            &input_path,
                            &output_path,
                            fb_args,
                            duration_secs,
                            false,
                        )
                        .map_err(|fb_err| format!("{first_err}\nCPU fallback also failed: {fb_err}"))?;
                    } else {
                        return Err(first_err);
                    }
                }
            }
        }

        let meta = fs::metadata(&output_path)
            .map_err(|e| format!("Failed to stat FFmpeg output: {e}"))?;
        Ok(meta.len())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
async fn native_probe_media_duration(
    session_id: String,
    input_ext: String,
) -> Result<f64, String> {
    let clean_in = sanitize_ext(&input_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = dir.join(format!("input.{clean_in}"));

    tauri::async_runtime::spawn_blocking(move || {
        let ffprobe = find_ffprobe()
            .ok_or_else(|| "Native ffprobe was not found on this machine.".to_string())?;
        let mut cmd = Command::new(&ffprobe);
        configure_quiet_command(&mut cmd);
        let output = cmd
            .args([
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
            ])
            .arg(&input_path)
            .output()
            .map_err(|e| format!("Failed to launch ffprobe: {e}"))?;

        if !output.status.success() {
            return Err("Could not read media duration with ffprobe.".to_string());
        }
        let text = String::from_utf8_lossy(&output.stdout);
        text.trim()
            .parse::<f64>()
            .ok()
            .filter(|&d| d.is_finite() && d > 0.0)
            .ok_or_else(|| "Could not parse numeric duration from ffprobe.".to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
async fn native_read_temp_chunk(
    session_id: String,
    output_ext: String,
    offset: u64,
    length: u64,
) -> Result<tauri::ipc::Response, String> {
    if length as usize > MAX_CHUNK_BYTES {
        return Err("Requested chunk length exceeds 32 MB ceiling.".to_string());
    }
    let clean_out = sanitize_ext(&output_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let output_path = dir.join(format!("output.{clean_out}"));

    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let mut file = fs::File::open(&output_path)
            .map_err(|e| format!("Failed to open FFmpeg output: {e}"))?;
        file.seek(SeekFrom::Start(offset))
            .map_err(|e| format!("Failed to seek FFmpeg output: {e}"))?;
        let mut buf = vec![0u8; length as usize];
        let read_len = file
            .read(&mut buf)
            .map_err(|e| format!("Failed to read FFmpeg output: {e}"))?;
        buf.truncate(read_len);
        Ok::<Vec<u8>, String>(buf)
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;

    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn native_cleanup_temp_session(session_id: String) -> Result<(), String> {
    let dir = session_dir_from_id(&session_id)?;
    let _ = fs::remove_dir_all(dir);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            std::thread::spawn(|| {
                cleanup_stale_temp_dirs(Duration::from_secs(6 * 3600));
            });
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_capabilities,
            native_process_image,
            native_process_image_raw,
            native_process_images_batch,
            native_process_images_batch_raw,
            native_compress_pdf,
            native_compress_pdf_raw,
            native_merge_pdfs,
            native_reorganize_pdf,
            native_reorganize_pdf_raw,
            native_rotate_all_pdf_pages,
            native_rotate_all_pdf_pages_raw,
            native_extract_pdf_pages,
            native_extract_pdf_pages_raw,
            native_crop_pdf_margins,
            native_crop_pdf_margins_raw,
            native_pdf_page_count,
            native_pdf_page_count_raw,
            native_create_zip,
            native_create_zip_raw,
            native_inspect_zip,
            native_hash_bytes,
            native_hash_bytes_raw,
            native_hash_temp_session,
            native_convert_office_to_pdf,
            native_convert_office_to_pdf_raw,
            native_convert_pdf_to_docx,
            native_convert_pdf_to_docx_raw,
            native_run_ffmpeg,
            native_create_temp_session,
            native_append_temp_chunk,
            native_append_temp_chunk_raw,
            native_run_ffmpeg_session,
            native_probe_media_duration,
            native_read_temp_chunk,
            native_cleanup_temp_session,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_id_rejects_traversal_and_foreign_prefixes() {
        assert!(session_dir_from_id("compactor-stream-123-456").is_ok());
        assert!(session_dir_from_id("../Windows").is_err());
        assert!(session_dir_from_id("compactor-other-123").is_err());
        assert!(session_dir_from_id("compactor-stream-bad/slash").is_err());
    }

    #[test]
    fn sanitize_ext_enforces_short_alphanumeric() {
        assert_eq!(sanitize_ext(".MP4 ").unwrap(), "MP4");
        assert!(sanitize_ext("../../../sh").is_err());
        assert!(sanitize_ext("...").is_err());
        assert!(sanitize_ext("verylongextensionname").is_err());
    }

    #[test]
    fn validate_ffmpeg_args_blocks_injection_and_uris() {
        let valid = vec![
            "-i".to_string(),
            "{INPUT}".to_string(),
            "-vcodec".to_string(),
            "h264_nvenc".to_string(),
            "{OUTPUT}".to_string(),
        ];
        assert!(validate_ffmpeg_args(&valid).is_ok());

        let with_script = vec!["-filter_script".to_string(), "evil.txt".to_string()];
        assert!(validate_ffmpeg_args(&with_script).is_err());

        let with_uri = vec!["-i".to_string(), "http://evil.invalid/a.mp4".to_string()];
        assert!(validate_ffmpeg_args(&with_uri).is_err());

        let with_raw_input_path = vec!["-i".to_string(), "C:\\secret.mp4".to_string()];
        assert!(validate_ffmpeg_args(&with_raw_input_path).is_err());
    }

    #[test]
    fn detects_hardware_encoders_from_ffmpeg_table() {
        let sample = "
         V..... h264_nvenc           NVIDIA NVENC H.264 encoder (codec h264)
         V..... h264_qsv             H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10 (Intel Quick Sync Video acceleration) (codec h264)
         V..... libx264              libx264 H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10 (codec h264)
        ";
        let found = parse_hw_encoders_from_output(sample);
        assert_eq!(found, vec!["h264_nvenc", "h264_qsv"]);
    }

    #[test]
    fn accepts_indexed_input_placeholders_and_slot_names() {
        assert_eq!(parse_indexed_input_placeholder("{INPUT_0}"), Some(0));
        assert_eq!(parse_indexed_input_placeholder("{INPUT_12}"), Some(12));
        assert_eq!(parse_indexed_input_placeholder("{INPUT_bad}"), None);
        assert_eq!(sanitize_slot_name(None).unwrap(), "input");
        assert_eq!(sanitize_slot_name(Some("input_3")).unwrap(), "input_3");
        assert!(sanitize_slot_name(Some("../escape")).is_err());

        let multi = vec![
            "-i".to_string(),
            "{INPUT_0}".to_string(),
            "-i".to_string(),
            "{INPUT_1}".to_string(),
            "-filter_complex".to_string(),
            "[0:a][1:a]concat=n=2:v=0:a=1[outa]".to_string(),
            "{OUTPUT}".to_string(),
        ];
        assert!(validate_ffmpeg_args(&multi).is_ok());
    }
}
