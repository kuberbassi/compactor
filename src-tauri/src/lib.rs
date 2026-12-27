mod binaries;
mod core_commands;
mod ffmpeg;
mod ffmpeg_security;
mod office;
mod session;

use std::time::Duration;

use serde::Serialize;

use binaries::{detect_hw_video_encoders, find_ffmpeg, find_ffprobe, find_libreoffice};
use session::{cleanup_stale_temp_dirs, register_dropped_paths, terminate_all_active_processes};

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

#[tauri::command]
async fn get_desktop_capabilities() -> DesktopCapabilities {
    tauri::async_runtime::spawn_blocking(|| {
        let cpu_threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4);
        let has_ffmpeg = find_ffmpeg().is_some();
        let has_ffprobe = find_ffprobe().is_some();
        let has_libre_office = find_libreoffice().is_some();
        let hw_video_encoders = if has_ffmpeg {
            detect_hw_video_encoders()
        } else {
            Vec::new()
        };
        DesktopCapabilities {
            is_desktop: true,
            engine_version: compactor_core::VERSION,
            has_ffmpeg,
            has_ffprobe,
            has_libre_office,
            hw_video_encoders,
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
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
        .on_window_event(|_window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                register_dropped_paths(paths);
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_capabilities,
            core_commands::native_process_image,
            core_commands::native_process_image_raw,
            core_commands::native_process_images_batch,
            core_commands::native_process_images_batch_raw,
            core_commands::native_compress_pdf,
            core_commands::native_compress_pdf_raw,
            core_commands::native_merge_pdfs,
            core_commands::native_merge_pdfs_raw,
            core_commands::native_reorganize_pdf,
            core_commands::native_reorganize_pdf_raw,
            core_commands::native_rotate_all_pdf_pages,
            core_commands::native_rotate_all_pdf_pages_raw,
            core_commands::native_extract_pdf_pages,
            core_commands::native_extract_pdf_pages_raw,
            core_commands::native_crop_pdf_margins,
            core_commands::native_crop_pdf_margins_raw,
            core_commands::native_pdf_page_count,
            core_commands::native_pdf_page_count_raw,
            core_commands::native_images_to_pdf_raw,
            core_commands::native_create_zip,
            core_commands::native_create_zip_raw,
            core_commands::native_inspect_zip,
            core_commands::native_inspect_zip_raw,
            core_commands::native_hash_bytes,
            core_commands::native_hash_bytes_raw,
            core_commands::native_hash_temp_session,
            core_commands::native_has_dropped_source,
            core_commands::native_hash_dropped_source,
            office::native_convert_office_to_pdf,
            office::native_convert_office_to_pdf_raw,
            office::native_convert_pdf_to_docx,
            office::native_convert_pdf_to_docx_raw,
            ffmpeg::native_run_ffmpeg,
            ffmpeg::native_create_temp_session,
            ffmpeg::native_append_temp_chunk,
            ffmpeg::native_append_temp_chunk_raw,
            ffmpeg::native_run_ffmpeg_session,
            ffmpeg::native_lossless_multi_cut_session,
            ffmpeg::native_probe_media_duration,
            ffmpeg::native_probe_media_metadata,
            ffmpeg::native_read_temp_chunk,
            ffmpeg::native_open_source_with_dialog,
            ffmpeg::native_save_session_output_with_dialog,
            ffmpeg::native_cancel_session,
            ffmpeg::native_cleanup_temp_session,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_, event| {
        if let tauri::RunEvent::Exit = event {
            terminate_all_active_processes();
        }
    });
}
