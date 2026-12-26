use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::Emitter;
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::binaries::{configure_quiet_command, ffmpeg_semaphore, find_ffmpeg, find_ffprobe};
use crate::core_commands::take_raw_body;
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

pub fn validate_ffmpeg_args(args: &[String]) -> Result<(), String> {
    const FORBIDDEN_FLAGS: &[&str] = &[
        "-filter_script",
        "-filter_complex_script",
        "-lavfi",
        "-protocol_whitelist",
        "-passlogfile",
        "-f_err_detect",
        "-attach",
        "-dump_attachment",
        "-sdp_file",
        "-report",
        "-write_id3v2",
    ];
    const FORBIDDEN_FILTER_TOKENS: &[&str] = &["movie=", "amovie=", "sendcmd=", "zmq="];
    const FORBIDDEN_DEVICES: &[&str] = &[
        "gdigrab",
        "dshow",
        "x11grab",
        "fbdev",
        "lavfi",
        "tty",
        "alsa",
        "pulse",
        "avfoundation",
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
    let mut expect_format_value = false;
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
        if FORBIDDEN_FILTER_TOKENS.iter().any(|tok| lower.contains(tok)) {
            return Err(format!("Restricted FFmpeg filter source is not permitted: {arg}"));
        }
        if FORBIDDEN_SCHEMES.iter().any(|s| lower.contains(s)) {
            return Err("External FFmpeg URI protocols are not permitted.".to_string());
        }
        if expect_format_value && FORBIDDEN_DEVICES.iter().any(|d| lower == *d) {
            return Err(format!("Restricted FFmpeg device format is not permitted: {arg}"));
        }
        let is_placeholder = arg == "{INPUT}"
            || arg == "{OUTPUT}"
            || parse_indexed_input_placeholder(arg).is_some();
        if !is_placeholder {
            if expect_value_after_input_flag {
                return Err(
                    "All FFmpeg input/output file paths must use sandboxed session placeholders."
                        .to_string(),
                );
            }
            let has_path_sep = arg.contains('\\')
                || arg.contains("..")
                || lower.contains(":/")
                || lower.starts_with('/')
                || (arg.contains('/')
                    && !arg.contains("scale=")
                    && !arg.contains("fps=")
                    && !arg.contains("color="));
            if has_path_sep && !arg.starts_with('-') {
                return Err(format!("Unexpected path token in FFmpeg arguments: {arg}"));
            }
            if !arg.starts_with('-')
                && (arg.contains("..") || (!arg.contains('=') && arg.contains('/')))
            {
                return Err(format!("Unexpected path token in FFmpeg arguments: {arg}"));
            }
        }
        expect_value_after_input_flag = lower == "-i";
        expect_format_value = lower == "-f";
    }
    Ok(())
}

pub fn parse_indexed_input_placeholder(token: &str) -> Option<usize> {
    let rest = token.strip_prefix("{INPUT_")?.strip_suffix('}')?;
    if rest.is_empty() || rest.len() > 2 || !rest.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    rest.parse::<usize>().ok()
}

pub fn sanitize_slot_name(raw: Option<&str>) -> Result<String, String> {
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

fn is_gpu_only_filter_expr(expr: &str) -> bool {
    let lower = expr.to_ascii_lowercase();
    !lower.is_empty()
        && (lower.contains("scale_cuda")
            || lower.contains("scale_qsv")
            || lower.contains("scale_vt")
            || lower.contains("scale_vaapi"))
        && !lower.contains("transpose")
        && !lower.contains("hflip")
        && !lower.contains("vflip")
}

fn resolve_hw_decode_args(args: &[String]) -> Option<&'static [&'static str]> {
    let mut i = 0;
    while i < args.len() {
        let lower = args[i].to_ascii_lowercase();
        if lower == "-filter_complex" {
            return None;
        }
        if lower == "-vf" || lower == "-filter:v" {
            if let Some(expr) = args.get(i + 1) {
                if !is_gpu_only_filter_expr(expr) {
                    return None;
                }
            }
            i += 2;
            continue;
        }
        i += 1;
    }
    for arg in args {
        let lower = arg.to_ascii_lowercase();
        if lower.ends_with("_nvenc") {
            return Some(&["-hwaccel", "cuda", "-hwaccel_output_format", "cuda"]);
        }
        if lower.ends_with("_qsv") {
            return Some(&["-hwaccel", "qsv", "-hwaccel_output_format", "qsv"]);
        }
        if lower.ends_with("_videotoolbox") {
            return Some(&["-hwaccel", "videotoolbox"]);
        }
        if lower.ends_with("_amf") {
            return Some(&["-hwaccel", "d3d11va"]);
        }
    }
    None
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

    let hw_decode_args = if use_hw_decode && !args.iter().any(|a| a == "-hwaccel") {
        resolve_hw_decode_args(args).or(if args_use_hw_video_encoder(args) {
            Some(&["-hwaccel", "auto"][..])
        } else {
            None
        })
    } else {
        None
    };
    let session_dir = input_path.parent().unwrap_or_else(|| Path::new("."));
    let default_ext = input_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("bin");

    let has_placeholder = args.iter().any(|a| {
        a == "{INPUT}" || a == "{OUTPUT}" || parse_indexed_input_placeholder(a).is_some()
    });
    if has_placeholder {
        let mut idx = 0usize;
        while idx < args.len() {
            let arg = &args[idx];
            if arg == "-i" && idx + 1 < args.len() {
                if let Some(dec) = hw_decode_args {
                    cmd.args(dec);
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
        if let Some(dec) = hw_decode_args {
            cmd.args(dec);
        }
        cmd.args(["-thread_queue_size", "1024", "-i"])
            .arg(input_path);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_ffmpeg_args_blocks_injection_and_uris() {
        let valid = vec![
            "-i".to_string(),
            "{INPUT}".to_string(),
            "-c:v".to_string(),
            "libx264".to_string(),
            "-crf".to_string(),
            "26".to_string(),
            "{OUTPUT}".to_string(),
        ];
        assert!(validate_ffmpeg_args(&valid).is_ok());

        assert!(validate_ffmpeg_args(&["-filter_script".into(), "evil.txt".into()]).is_err());
        assert!(validate_ffmpeg_args(&["-i".into(), "http://evil.invalid/a.mp4".into()]).is_err());
        assert!(validate_ffmpeg_args(&["-i".into(), "C:\\secret.mp4".into()]).is_err());
        assert!(validate_ffmpeg_args(&["-vf".into(), "movie=/etc/passwd".into()]).is_err());
        assert!(validate_ffmpeg_args(&["-f".into(), "gdigrab".into()]).is_err());
        assert!(validate_ffmpeg_args(&["-vf".into(), "scale=iw/2:ih/2".into()]).is_ok());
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
