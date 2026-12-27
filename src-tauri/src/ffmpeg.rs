use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::Emitter;
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::binaries::{configure_quiet_command, ffmpeg_semaphore, find_ffmpeg, find_ffprobe};
use crate::core_commands::take_raw_body;
use crate::ffmpeg_security::{
    args_use_hw_video_encoder, build_ffmpeg_command, sanitize_slot_name,
};
use crate::session::{
    clear_session_state, is_session_cancelled, kill_process_by_pid, mark_session_cancelled,
    register_active_pid, register_source_path, resolve_dropped_source_path, sanitize_ext,
    session_dir_from_id, ActiveProcessGuard, NativeSourceFileInfo, TempWorkDir, MAX_CHUNK_BYTES,
    MAX_IPC_BYTES, STREAM_SESSION_PREFIX,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FfmpegProgressPayload {
    session_id: String,
    percent: u8,
    out_time_ms: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeTrimInterval {
    pub start: f64,
    pub end: f64,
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
    if is_session_cancelled(session_id) {
        return Err("Processing cancelled by user.".to_string());
    }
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
    register_active_pid(session_id, child.id());
    let _pid_guard = ActiveProcessGuard {
        session_id: session_id.to_string(),
    };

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
            } else if line.trim() == "progress=end" && last_pct < 99 {
                last_pct = 99;
                let _ = app.emit(
                    "compactor://ffmpeg-progress",
                    FfmpegProgressPayload {
                        session_id: session_id.to_string(),
                        percent: 99,
                        out_time_ms: duration_us.unwrap_or(0) / 1000,
                    },
                );
            }
        }
    }

    let status = child
        .wait()
        .map_err(|e| format!("Failed waiting for FFmpeg: {e}"))?;
    let stderr = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    if is_session_cancelled(session_id) {
        return Err("Processing cancelled by user.".to_string());
    }
    if !status.success() || !output_path.exists() {
        return Err(format!("Native FFmpeg failed: {stderr}"));
    }
    let meta = fs::metadata(output_path)
        .map_err(|e| format!("Failed to verify FFmpeg output file: {e}"))?;
    if meta.len() == 0 {
        return Err("Native FFmpeg finished with an empty 0-byte output file.".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn native_run_ffmpeg(
    bytes: Vec<u8>,
    input_ext: String,
    output_ext: String,
    args: Vec<String>,
) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_IPC_BYTES {
        return Err(
            "Inline buffer exceeds 256 MB; use streaming session for large media.".to_string(),
        );
    }
    let _permit = ffmpeg_semaphore()
        .acquire()
        .await
        .map_err(|e| format!("FFmpeg execution semaphore closed: {e}"))?;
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
pub async fn native_create_temp_session(input_ext: String) -> Result<String, String> {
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
pub async fn native_append_temp_chunk(
    session_id: String,
    input_ext: String,
    chunk: Vec<u8>,
) -> Result<(), String> {
    if chunk.len() > MAX_CHUNK_BYTES {
        return Err("Chunk exceeds 32 MB ceiling.".to_string());
    }
    if is_session_cancelled(&session_id) {
        return Err("Processing cancelled by user.".to_string());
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

#[tauri::command]
pub async fn native_append_temp_chunk_raw(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let session_id = request
        .headers()
        .get("x-session-id")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing x-session-id header.".to_string())?
        .to_string();
    if is_session_cancelled(&session_id) {
        return Err("Processing cancelled by user.".to_string());
    }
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

#[tauri::command]
pub async fn native_run_ffmpeg_session(
    app: tauri::AppHandle,
    session_id: String,
    input_ext: String,
    output_ext: String,
    args: Vec<String>,
    fallback_args: Option<Vec<String>>,
    duration_secs: Option<f64>,
    source_key: Option<String>,
) -> Result<u64, String> {
    let clean_in = sanitize_ext(&input_ext)?;
    let clean_out = sanitize_ext(&output_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = source_key
        .as_deref()
        .and_then(resolve_dropped_source_path)
        .unwrap_or_else(|| dir.join(format!("input.{clean_in}")));
    let output_path = dir.join(format!("output.{clean_out}"));
    let _permit = ffmpeg_semaphore()
        .acquire()
        .await
        .map_err(|e| format!("FFmpeg execution semaphore closed: {e}"))?;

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
                if is_session_cancelled(&session_id) {
                    return Err("Processing cancelled by user.".to_string());
                }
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
                    if is_session_cancelled(&session_id) {
                        return Err("Processing cancelled by user.".to_string());
                    }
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
pub async fn native_lossless_multi_cut_session(
    app: tauri::AppHandle,
    session_id: String,
    input_ext: String,
    output_ext: String,
    intervals: Vec<NativeTrimInterval>,
    remove_audio: bool,
    remove_metadata: bool,
    source_key: Option<String>,
) -> Result<u64, String> {
    if intervals.is_empty() || intervals.len() > 250 {
        return Err("Invalid interval count for lossless multi-cut.".to_string());
    }
    let clean_in = sanitize_ext(&input_ext)?;
    let clean_out = sanitize_ext(&output_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = source_key
        .as_deref()
        .and_then(resolve_dropped_source_path)
        .unwrap_or_else(|| dir.join(format!("input.{clean_in}")));
    let output_path = dir.join(format!("output.{clean_out}"));
    let _permit = ffmpeg_semaphore()
        .acquire()
        .await
        .map_err(|e| format!("FFmpeg execution semaphore closed: {e}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = find_ffmpeg()
            .ok_or_else(|| "Native FFmpeg was not found on this machine.".to_string())?;
        let mut concat_lines = Vec::with_capacity(intervals.len());

        for (idx, interval) in intervals.iter().enumerate() {
            if is_session_cancelled(&session_id) {
                return Err("Processing cancelled by user.".to_string());
            }
            if !interval.start.is_finite()
                || !interval.end.is_finite()
                || interval.end <= interval.start
            {
                return Err("Invalid trim segment boundaries.".to_string());
            }
            let seg_name = format!("seg_{idx}.{clean_out}");
            let seg_path = dir.join(&seg_name);
            let mut cmd = Command::new(&ffmpeg);
            configure_quiet_command(&mut cmd);
            cmd.args([
                "-nostdin",
                "-hide_banner",
                "-protocol_whitelist",
                "file,pipe",
                "-y",
                "-fflags",
                "+genpts",
                "-ss",
                &format!("{:.3}", interval.start),
                "-t",
                &format!("{:.3}", (interval.end - interval.start).max(0.001)),
                "-i",
            ])
            .arg(&input_path)
            .args(["-avoid_negative_ts", "make_zero", "-c", "copy"]);
            if remove_audio {
                cmd.arg("-an");
            }
            cmd.arg(&seg_path);
            cmd.stdout(Stdio::null()).stderr(Stdio::piped());

            let mut child = cmd
                .spawn()
                .map_err(|e| format!("Failed to extract lossless segment: {e}"))?;
            register_active_pid(&session_id, child.id());
            let _pid_guard = ActiveProcessGuard {
                session_id: session_id.clone(),
            };
            let status = child
                .wait()
                .map_err(|e| format!("Segment wait failed: {e}"))?;
            if is_session_cancelled(&session_id) {
                return Err("Processing cancelled by user.".to_string());
            }
            if !status.success() || !seg_path.exists() {
                return Err(format!("Lossless cut failed on segment {}.", idx + 1));
            }
            concat_lines.push(format!("file '{seg_name}'"));

            let pct = (((idx + 1) * 75) / intervals.len()).min(75) as u8;
            let _ = app.emit(
                "compactor://ffmpeg-progress",
                FfmpegProgressPayload {
                    session_id: session_id.clone(),
                    percent: pct,
                    out_time_ms: 0,
                },
            );
        }

        if is_session_cancelled(&session_id) {
            return Err("Processing cancelled by user.".to_string());
        }
        let list_path = dir.join("concat_list.txt");
        fs::write(&list_path, concat_lines.join("\n"))
            .map_err(|e| format!("Failed writing concat list: {e}"))?;

        let mut cmd = Command::new(&ffmpeg);
        configure_quiet_command(&mut cmd);
        cmd.args([
            "-nostdin",
            "-hide_banner",
            "-protocol_whitelist",
            "file,pipe",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
        ])
        .arg(&list_path)
        .args(["-vcodec", "copy"]);
        if remove_audio {
            cmd.arg("-an");
        } else {
            cmd.args(["-acodec", "copy"]);
        }
        if clean_out == "mp4" {
            cmd.args(["-movflags", "+faststart"]);
        }
        if remove_metadata {
            cmd.args(["-map_metadata", "-1"]);
        }
        cmd.arg(&output_path);
        cmd.stdout(Stdio::null()).stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed starting concat muxer: {e}"))?;
        register_active_pid(&session_id, child.id());
        let _pid_guard = ActiveProcessGuard {
            session_id: session_id.clone(),
        };
        let status = child
            .wait()
            .map_err(|e| format!("Concat wait failed: {e}"))?;
        if is_session_cancelled(&session_id) {
            return Err("Processing cancelled by user.".to_string());
        }
        if !status.success() || !output_path.exists() {
            return Err("Lossless multi-cut stitch failed.".to_string());
        }
        let meta = fs::metadata(&output_path)
            .map_err(|e| format!("Failed to stat concatenated output: {e}"))?;
        if meta.len() == 0 {
            return Err("Lossless stitch returned a 0-byte output.".to_string());
        }
        let _ = app.emit(
            "compactor://ffmpeg-progress",
            FfmpegProgressPayload {
                session_id,
                percent: 99,
                out_time_ms: 0,
            },
        );
        Ok(meta.len())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_probe_media_duration(
    session_id: String,
    input_ext: String,
    source_key: Option<String>,
) -> Result<f64, String> {
    let clean_in = sanitize_ext(&input_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = source_key
        .as_deref()
        .and_then(resolve_dropped_source_path)
        .unwrap_or_else(|| dir.join(format!("input.{clean_in}")));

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
pub async fn native_probe_media_metadata(
    session_id: String,
    input_ext: String,
    source_key: Option<String>,
) -> Result<String, String> {
    if is_session_cancelled(&session_id) {
        return Err("Metadata probe was cancelled.".to_string());
    }
    let clean_in = sanitize_ext(&input_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let input_path = source_key
        .as_deref()
        .and_then(resolve_dropped_source_path)
        .unwrap_or_else(|| dir.join(format!("input.{clean_in}")));

    let _permit = ffmpeg_semaphore()
        .acquire()
        .await
        .map_err(|e| format!("FFmpeg execution semaphore closed: {e}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        use std::time::{Duration, Instant};

        const MAX_PROBE_PIPE_BYTES: u64 = 8 * 1024 * 1024;
        const PROBE_TIMEOUT: Duration = Duration::from_secs(15);

        if is_session_cancelled(&session_id) {
            return Err("Metadata probe was cancelled.".to_string());
        }

        let ffprobe = find_ffprobe()
            .ok_or_else(|| "Native ffprobe was not found on this machine.".to_string())?;
        let mut cmd = Command::new(&ffprobe);
        configure_quiet_command(&mut cmd);
        let mut child = cmd
            .args([
                "-v",
                "error",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
            ])
            .arg(&input_path)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Failed to launch ffprobe: {e}"))?;

        register_active_pid(&session_id, child.id());
        let _pid_guard = ActiveProcessGuard {
            session_id: session_id.clone(),
        };

        let stdout_handle = child.stdout.take().map(|out| {
            std::thread::spawn(move || {
                let mut buf = Vec::new();
                let _ = out.take(MAX_PROBE_PIPE_BYTES).read_to_end(&mut buf);
                buf
            })
        });
        let stderr_handle = child.stderr.take().map(|err| {
            std::thread::spawn(move || {
                let mut buf = Vec::new();
                let _ = err.take(MAX_PROBE_PIPE_BYTES).read_to_end(&mut buf);
                buf
            })
        });

        let deadline = Instant::now() + PROBE_TIMEOUT;
        let mut timed_out = false;
        let status = loop {
            if is_session_cancelled(&session_id) {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
            match child.try_wait() {
                Ok(Some(exit_status)) => break Some(Ok(exit_status)),
                Ok(None) => {
                    if Instant::now() >= deadline {
                        timed_out = true;
                        let _ = child.kill();
                        let _ = child.wait();
                        break None;
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(e) => break Some(Err(e)),
            }
        };

        let stdout_bytes = stdout_handle
            .and_then(|h| h.join().ok())
            .unwrap_or_default();
        let stderr_bytes = stderr_handle
            .and_then(|h| h.join().ok())
            .unwrap_or_default();

        let was_cancelled = is_session_cancelled(&session_id);
        drop(_pid_guard);
        clear_session_state(&session_id);

        if was_cancelled {
            return Err("Metadata probe was cancelled.".to_string());
        }
        if timed_out {
            return Err("Native ffprobe metadata inspection timed out after 15s.".to_string());
        }

        let status = status
            .ok_or_else(|| "Metadata probe terminated unexpectedly.".to_string())?
            .map_err(|e| format!("Failed waiting for ffprobe: {e}"))?;
        if !status.success() {
            let stderr = String::from_utf8_lossy(&stderr_bytes);
            return Err(format!(
                "Could not read media metadata with ffprobe: {}",
                stderr.trim()
            ));
        }

        Ok(String::from_utf8_lossy(&stdout_bytes).into_owned())
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))?
}

#[tauri::command]
pub async fn native_read_temp_chunk(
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
        let mut total_read = 0usize;
        while total_read < buf.len() {
            let n = file
                .read(&mut buf[total_read..])
                .map_err(|e| format!("Failed to read FFmpeg output: {e}"))?;
            if n == 0 {
                break;
            }
            total_read += n;
        }
        buf.truncate(total_read);
        Ok::<Vec<u8>, String>(buf)
    })
    .await
    .map_err(|e| format!("Worker thread failed: {e}"))??;

    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn native_open_source_with_dialog(
    app: tauri::AppHandle,
    extensions: Option<Vec<String>>,
) -> Result<Option<NativeSourceFileInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file();
        if let Some(exts) = extensions {
            let clean: Vec<String> = exts
                .into_iter()
                .filter_map(|e| sanitize_ext(&e).ok())
                .collect();
            if !clean.is_empty() {
                let refs: Vec<&str> = clean.iter().map(|s| s.as_str()).collect();
                builder = builder.add_filter("Supported Media & Files", &refs);
            }
        }
        let Some(FilePath::Path(path)) = builder.blocking_pick_file() else {
            return Ok(None);
        };
        Ok(register_source_path(&path))
    })
    .await
    .map_err(|e| format!("Open dialog worker failed: {e}"))?
}

#[tauri::command]
pub async fn native_save_session_output_with_dialog(
    app: tauri::AppHandle,
    session_id: String,
    output_ext: String,
    default_name: String,
) -> Result<Option<String>, String> {
    let clean_out = sanitize_ext(&output_ext)?;
    let dir = session_dir_from_id(&session_id)?;
    let output_path = dir.join(format!("output.{clean_out}"));
    if !output_path.is_file() {
        return Err("Processed output file is missing or incomplete.".to_string());
    }

    let safe_base = Path::new(&default_name)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.trim().is_empty())
        .unwrap_or("export")
        .to_string();
    let default_filename = if safe_base.contains('.') {
        safe_base
    } else {
        format!("{safe_base}.{clean_out}")
    };

    let chosen = tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_file_name(&default_filename)
            .add_filter(&clean_out.to_ascii_uppercase(), &[clean_out.as_str()])
            .blocking_save_file();
        let Some(FilePath::Path(dest_path)) = picked else {
            return Ok::<Option<String>, String>(None);
        };
        if let Err(_rename_err) = fs::rename(&output_path, &dest_path) {
            fs::copy(&output_path, &dest_path)
                .map_err(|e| format!("Failed saving exported file to destination: {e}"))?;
            let _ = fs::remove_file(&output_path);
        }
        Ok(Some(dest_path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| format!("Save worker failed: {e}"))??;

    if chosen.is_some() {
        let _ = fs::remove_dir_all(dir);
    }
    Ok(chosen)
}

#[tauri::command]
pub async fn native_cancel_session(session_id: String) -> Result<(), String> {
    let dir = session_dir_from_id(&session_id)?;
    if let Some(pid) = mark_session_cancelled(&session_id) {
        kill_process_by_pid(pid);
    }
    let _ = fs::remove_dir_all(dir);
    Ok(())
}

#[tauri::command]
pub async fn native_cleanup_temp_session(session_id: String) -> Result<(), String> {
    let dir = session_dir_from_id(&session_id)?;
    if let Some(pid) = mark_session_cancelled(&session_id) {
        kill_process_by_pid(pid);
    }
    let _ = fs::remove_dir_all(dir);
    clear_session_state(&session_id);
    Ok(())
}
