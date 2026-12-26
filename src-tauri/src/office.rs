use std::fs;
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::binaries::{configure_quiet_command, find_libreoffice, office_semaphore};
use crate::core_commands::take_raw_body;
use crate::session::{
    register_active_pid, sanitize_ext, wait_with_timeout, ActiveProcessGuard, TempWorkDir,
    MAX_IPC_BYTES,
};

const OFFICE_TIMEOUT: Duration = Duration::from_secs(180);

async fn run_libreoffice_conversion(
    bytes: Vec<u8>,
    prefix: &str,
    input_ext: &str,
    output_ext: &str,
    infilter: Option<&'static str>,
    error_message: &'static str,
) -> Result<Vec<u8>, String> {
    let clean_in = sanitize_ext(input_ext)?;
    let clean_out = sanitize_ext(output_ext)?;
    let _permit = office_semaphore()
        .acquire()
        .await
        .map_err(|e| format!("Office worker pool unavailable: {e}"))?;

    let prefix_owned = prefix.to_string();
    let error_owned = error_message.to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let soffice = find_libreoffice()
            .ok_or_else(|| "LibreOffice (soffice) was not found on this machine.".to_string())?;
        let work = TempWorkDir::new(&prefix_owned)?;
        let profile_dir = work.path().join("lo-profile");
        fs::create_dir_all(&profile_dir)
            .map_err(|e| format!("Failed to create LO profile: {e}"))?;
        let profile_uri = format!(
            "file:///{}",
            profile_dir
                .to_string_lossy()
                .replace('\\', "/")
                .trim_start_matches('/')
        );

        let input_path = work.path().join(format!("input.{clean_in}"));
        let output_path = work.path().join(format!("input.{clean_out}"));
        fs::write(&input_path, &bytes).map_err(|e| format!("Failed to write temp file: {e}"))?;

        let mut cmd = Command::new(&soffice);
        configure_quiet_command(&mut cmd);
        cmd.arg("--headless")
            .arg("--norestore")
            .arg(format!("-env:UserInstallation={profile_uri}"));
        if let Some(filter) = infilter {
            cmd.arg(format!("--infilter={filter}"));
        }
        cmd.arg("--convert-to")
            .arg(&clean_out)
            .arg("--outdir")
            .arg(work.path())
            .arg(&input_path);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to launch LibreOffice: {e}"))?;
        let tracking_id = format!(
            "office-{}-{}-{}",
            std::process::id(),
            child.id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        );
        register_active_pid(&tracking_id, child.id());
        let _pid_guard = ActiveProcessGuard {
            session_id: tracking_id,
        };

        let status = wait_with_timeout(&mut child, OFFICE_TIMEOUT)?;
        if !status.success() || !output_path.exists() {
            return Err(error_owned);
        }
        fs::read(&output_path).map_err(|e| format!("Failed to read converted output: {e}"))
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_convert_office_to_pdf_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let extension = request
        .headers()
        .get("x-extension")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing x-extension header.".to_string())?
        .to_string();
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let out = run_libreoffice_conversion(
        bytes,
        "office",
        &extension,
        "pdf",
        None,
        "LibreOffice could not convert this document to PDF.",
    )
    .await?;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
pub async fn native_convert_pdf_to_docx_raw(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = take_raw_body(&request, MAX_IPC_BYTES)?;
    let out = run_libreoffice_conversion(
        bytes,
        "pdf-docx",
        "pdf",
        "docx",
        Some("writer_pdf_import"),
        "LibreOffice could not convert this PDF to Word (.docx).",
    )
    .await?;
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
pub async fn native_convert_office_to_pdf(
    bytes: Vec<u8>,
    extension: String,
) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("Document exceeds 256 MB limit.".to_string());
    }
    run_libreoffice_conversion(
        bytes,
        "office",
        &extension,
        "pdf",
        None,
        "LibreOffice could not convert this document to PDF.",
    )
    .await
}

#[tauri::command]
pub async fn native_convert_pdf_to_docx(bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err("PDF exceeds 256 MB limit.".to_string());
    }
    run_libreoffice_conversion(
        bytes,
        "pdf-docx",
        "pdf",
        "docx",
        Some("writer_pdf_import"),
        "LibreOffice could not convert this PDF to Word (.docx).",
    )
    .await
}
