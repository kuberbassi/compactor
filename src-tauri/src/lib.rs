use std::fs::{self, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use compactor_core::image_ops::{process_image_bytes, ImageTransformOptions, OutputFormat};
use compactor_core::pdf_ops::{compress_pdf_structural, merge_pdfs};
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopCapabilities {
    pub is_desktop: bool,
    pub engine_version: &'static str,
    pub has_ffmpeg: bool,
    pub has_libre_office: bool,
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
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeImageOutput {
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub mime: &'static str,
}

fn find_executable(names: &[&str], fallback_paths: &[&str]) -> Option<PathBuf> {
    for name in names {
        if let Ok(output) = Command::new(name).arg("-version").output() {
            if output.status.success() {
                return Some(PathBuf::from(name));
            }
        }
        if let Ok(output) = Command::new(name).arg("--version").output() {
            if output.status.success() {
                return Some(PathBuf::from(name));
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
        let winget_link = Path::new(&local_app_data).join(r"Microsoft\WinGet\Links\ffmpeg.exe");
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
}

fn find_libreoffice() -> Option<PathBuf> {
    find_executable(
        &["soffice", "libreoffice"],
        &[
            r"C:\Program Files\LibreOffice\program\soffice.exe",
            r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
            "/Applications/LibreOffice.app/Contents/MacOS/soffice",
            "/usr/bin/soffice",
        ],
    )
}

struct TempWorkDir(PathBuf);

impl TempWorkDir {
    fn new(prefix: &str) -> Result<Self, String> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("compactor-{prefix}-{}-{nanos}", std::process::id()));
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

#[tauri::command]
async fn get_desktop_capabilities() -> DesktopCapabilities {
    tauri::async_runtime::spawn_blocking(|| DesktopCapabilities {
        is_desktop: true,
        engine_version: compactor_core::VERSION,
        has_ffmpeg: find_ffmpeg().is_some(),
        has_libre_office: find_libreoffice().is_some(),
    })
    .await
    .unwrap_or(DesktopCapabilities {
        is_desktop: true,
        engine_version: compactor_core::VERSION,
        has_ffmpeg: false,
        has_libre_office: false,
    })
}

#[tauri::command]
async fn native_process_image(
    bytes: Vec<u8>,
    options: NativeImageOptions,
) -> Result<NativeImageOutput, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let opts = ImageTransformOptions {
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
        };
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
async fn native_compress_pdf(bytes: Vec<u8>, remove_metadata: bool) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        compress_pdf_structural(&bytes, remove_metadata).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
async fn native_merge_pdfs(files: Vec<Vec<u8>>) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let slices: Vec<&[u8]> = files.iter().map(|v| v.as_slice()).collect();
        merge_pdfs(&slices).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
async fn native_convert_office_to_pdf(
    bytes: Vec<u8>,
    extension: String,
) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let soffice = find_libreoffice()
            .ok_or_else(|| "LibreOffice (soffice) was not found on this machine.".to_string())?;
        let clean_ext = extension
            .trim()
            .trim_start_matches('.')
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect::<String>();
        if clean_ext.is_empty() {
            return Err("Invalid file extension.".to_string());
        }

        let work = TempWorkDir::new("office")?;
        let input_path = work.path().join(format!("input.{clean_ext}"));
        let output_path = work.path().join("input.pdf");
        fs::write(&input_path, &bytes).map_err(|e| format!("Failed to write temp file: {e}"))?;

        let status = Command::new(&soffice)
            .arg("--headless")
            .arg("--norestore")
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
    tauri::async_runtime::spawn_blocking(move || {
        let soffice = find_libreoffice()
            .ok_or_else(|| "LibreOffice (soffice) was not found on this machine.".to_string())?;
        let work = TempWorkDir::new("pdf-docx")?;
        let input_path = work.path().join("input.pdf");
        let output_path = work.path().join("input.docx");
        fs::write(&input_path, &bytes).map_err(|e| format!("Failed to write temp PDF: {e}"))?;

        let status = Command::new(&soffice)
            .arg("--headless")
            .arg("--norestore")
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

#[tauri::command]
async fn native_run_ffmpeg(
    bytes: Vec<u8>,
    input_ext: String,
    output_ext: String,
    args: Vec<String>,
) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = find_ffmpeg()
            .ok_or_else(|| "Native FFmpeg was not found on this machine.".to_string())?;
        let clean_in = input_ext
            .trim()
            .trim_start_matches('.')
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect::<String>();
        let clean_out = output_ext
            .trim()
            .trim_start_matches('.')
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect::<String>();
        if clean_in.is_empty() || clean_out.is_empty() {
            return Err("Invalid media extension.".to_string());
        }

        let work = TempWorkDir::new("ffmpeg")?;
        let input_path = work.path().join(format!("input.{clean_in}"));
        let output_path = work.path().join(format!("output.{clean_out}"));
        fs::write(&input_path, &bytes).map_err(|e| format!("Failed to write temp media: {e}"))?;

        let mut cmd = Command::new(&ffmpeg);
        let has_placeholder = args.iter().any(|a| a == "{INPUT}" || a == "{OUTPUT}");
        if has_placeholder {
            if !args.iter().any(|a| a == "-y") {
                cmd.arg("-y");
            }
            for arg in &args {
                if arg == "{INPUT}" {
                    cmd.arg(&input_path);
                } else if arg == "{OUTPUT}" {
                    cmd.arg(&output_path);
                } else {
                    cmd.arg(arg);
                }
            }
        } else {
            cmd.arg("-y").arg("-i").arg(&input_path);
            for arg in &args {
                cmd.arg(arg);
            }
            cmd.arg(&output_path);
        }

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

fn sanitize_ext(ext: &str) -> Result<String, String> {
    let clean = ext
        .trim()
        .trim_start_matches('.')
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>();
    if clean.is_empty() {
        Err("Invalid file extension.".to_string())
    } else {
        Ok(clean)
    }
}

fn session_dir_from_id(session_id: &str) -> Result<PathBuf, String> {
    let clean_id: String = session_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if clean_id.is_empty() || clean_id != session_id {
        return Err("Invalid session ID.".to_string());
    }
    Ok(std::env::temp_dir().join(clean_id))
}

#[tauri::command]
async fn native_create_temp_session(input_ext: String) -> Result<String, String> {
    let clean_in = sanitize_ext(&input_ext)?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let session_id = format!("compactor-stream-{}-{nanos}", std::process::id());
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

#[tauri::command]
async fn native_run_ffmpeg_session(
    session_id: String,
    input_ext: String,
    output_ext: String,
    args: Vec<String>,
) -> Result<u64, String> {
    let clean_in = sanitize_ext(&input_ext)?;
    let clean_out = sanitize_ext(&output_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = dir.join(format!("input.{clean_in}"));
    let output_path = dir.join(format!("output.{clean_out}"));

    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = find_ffmpeg()
            .ok_or_else(|| "Native FFmpeg was not found on this machine.".to_string())?;
        let mut cmd = Command::new(&ffmpeg);
        if !args.iter().any(|a| a == "-y") {
            cmd.arg("-y");
        }
        for arg in &args {
            if arg == "{INPUT}" {
                cmd.arg(&input_path);
            } else if arg == "{OUTPUT}" {
                cmd.arg(&output_path);
            } else {
                cmd.arg(arg);
            }
        }
        let output = cmd
            .output()
            .map_err(|e| format!("Failed to launch FFmpeg: {e}"))?;
        if !output.status.success() || !output_path.exists() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Native FFmpeg failed: {stderr}"));
        }
        let meta = fs::metadata(&output_path)
            .map_err(|e| format!("Failed to stat FFmpeg output: {e}"))?;
        Ok(meta.len())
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
) -> Result<Vec<u8>, String> {
    let clean_out = sanitize_ext(&output_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let output_path = dir.join(format!("output.{clean_out}"));

    tauri::async_runtime::spawn_blocking(move || {
        let mut file = fs::File::open(&output_path)
            .map_err(|e| format!("Failed to open FFmpeg output: {e}"))?;
        file.seek(SeekFrom::Start(offset))
            .map_err(|e| format!("Failed to seek FFmpeg output: {e}"))?;
        let mut buf = vec![0u8; length as usize];
        let read_len = file
            .read(&mut buf)
            .map_err(|e| format!("Failed to read FFmpeg output: {e}"))?;
        buf.truncate(read_len);
        Ok(buf)
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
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
            native_compress_pdf,
            native_merge_pdfs,
            native_convert_office_to_pdf,
            native_convert_pdf_to_docx,
            native_run_ffmpeg,
            native_create_temp_session,
            native_append_temp_chunk,
            native_run_ffmpeg_session,
            native_read_temp_chunk,
            native_cleanup_temp_session,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
