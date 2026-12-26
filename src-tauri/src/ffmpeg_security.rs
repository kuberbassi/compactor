use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::binaries::configure_quiet_command;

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
    const FORBIDDEN_FILTER_TOKENS: &[&str] = &[
        "movie=",
        "amovie=",
        "sendcmd=",
        "zmq=",
        "subtitles=",
        "ass=",
        "fontfile=",
        "textfile=",
        "lut3d=",
    ];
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
    let mut has_input_placeholder = false;
    let mut has_output_placeholder = false;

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
        if FORBIDDEN_FILTER_TOKENS
            .iter()
            .any(|tok| lower.contains(tok))
        {
            return Err(format!(
                "Restricted FFmpeg filter source is not permitted: {arg}"
            ));
        }
        if FORBIDDEN_SCHEMES.iter().any(|s| lower.contains(s)) {
            return Err("External FFmpeg URI protocols are not permitted.".to_string());
        }
        if expect_format_value && FORBIDDEN_DEVICES.iter().any(|d| lower == *d) {
            return Err(format!(
                "Restricted FFmpeg device format is not permitted: {arg}"
            ));
        }

        let is_input_ph = arg == "{INPUT}" || parse_indexed_input_placeholder(arg).is_some();
        let is_output_ph = arg == "{OUTPUT}";
        if is_input_ph {
            has_input_placeholder = true;
        }
        if is_output_ph {
            has_output_placeholder = true;
        }

        if !is_input_ph && !is_output_ph {
            if expect_value_after_input_flag {
                return Err(
                    "All FFmpeg input/output file paths must use sandboxed session placeholders."
                        .to_string(),
                );
            }
            let bytes = arg.as_bytes();
            let looks_like_windows_drive = bytes.len() >= 2
                && bytes[0].is_ascii_alphabetic()
                && bytes[1] == b':'
                && (bytes.len() == 2 || !bytes[2].is_ascii_digit());
            let has_path_sep = arg.contains('\\')
                || arg.contains("..")
                || lower.contains(":/")
                || lower.starts_with('/')
                || looks_like_windows_drive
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

    if has_input_placeholder && !has_output_placeholder {
        return Err("FFmpeg placeholder arguments must include {OUTPUT}.".to_string());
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

pub fn resolve_input_slot_path(dir: &Path, slot_prefix: &str, default_ext: &str) -> PathBuf {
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

pub fn args_use_hw_video_encoder(args: &[String]) -> bool {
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

pub fn resolve_hw_decode_args(args: &[String]) -> Option<&'static [&'static str]> {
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

pub fn build_ffmpeg_command(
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
        assert!(validate_ffmpeg_args(&["C:secret.mp4".into()]).is_err());
        assert!(validate_ffmpeg_args(&["-vf".into(), "movie=/etc/passwd".into()]).is_err());
        assert!(validate_ffmpeg_args(&["-vf".into(), "subtitles=secret.srt".into()]).is_err());
        assert!(validate_ffmpeg_args(&["-vf".into(), "drawtext=fontfile=a.ttf".into()]).is_err());
        assert!(validate_ffmpeg_args(&["-f".into(), "gdigrab".into()]).is_err());
        assert!(validate_ffmpeg_args(&["-i".into(), "{INPUT}".into(), "bare.mp4".into()]).is_err());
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
