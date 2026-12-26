use std::fs;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const MAX_CONCURRENT_FFMPEG: usize = 2;
const MAX_CONCURRENT_OFFICE: usize = 2;

static FFMPEG_PATH_CACHE: OnceLock<Option<PathBuf>> = OnceLock::new();
static FFPROBE_PATH_CACHE: OnceLock<Option<PathBuf>> = OnceLock::new();
static LIBREOFFICE_PATH_CACHE: OnceLock<Option<PathBuf>> = OnceLock::new();
static HW_ENCODERS_CACHE: OnceLock<Vec<String>> = OnceLock::new();
static FFMPEG_SEMAPHORE: OnceLock<tokio::sync::Semaphore> = OnceLock::new();
static OFFICE_SEMAPHORE: OnceLock<tokio::sync::Semaphore> = OnceLock::new();

pub fn ffmpeg_semaphore() -> &'static tokio::sync::Semaphore {
    FFMPEG_SEMAPHORE.get_or_init(|| tokio::sync::Semaphore::new(MAX_CONCURRENT_FFMPEG))
}

pub fn office_semaphore() -> &'static tokio::sync::Semaphore {
    OFFICE_SEMAPHORE.get_or_init(|| tokio::sync::Semaphore::new(MAX_CONCURRENT_OFFICE))
}

pub fn configure_quiet_command(cmd: &mut Command) {
    cmd.stdin(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
}

fn resolve_verified_binary_in_dir(dir: &Path, name: &str) -> Option<PathBuf> {
    if !dir.is_absolute() || !dir.is_dir() {
        return None;
    }
    let candidates: Vec<String> = if cfg!(windows) {
        vec![format!("{name}.exe"), format!("{name}.cmd"), name.to_string()]
    } else {
        vec![name.to_string()]
    };
    for candidate in candidates {
        let p = dir.join(candidate);
        if p.is_file() {
            return Some(fs::canonicalize(&p).unwrap_or(p));
        }
    }
    None
}

fn find_executable(names: &[&str], fallback_paths: &[&str]) -> Option<PathBuf> {
    for path in fallback_paths {
        let p = Path::new(path);
        if p.is_absolute() && p.is_file() {
            return Some(fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf()));
        }
    }

    if let Some(path_var) = std::env::var_os("PATH") {
        for raw_dir in std::env::split_paths(&path_var) {
            if !raw_dir.is_absolute() || !raw_dir.is_dir() {
                continue;
            }
            for name in names {
                if let Some(found) = resolve_verified_binary_in_dir(&raw_dir, name) {
                    return Some(found);
                }
            }
        }
    }
    None
}

pub fn find_ffmpeg() -> Option<PathBuf> {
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
                if winget_link.is_file() {
                    return Some(fs::canonicalize(&winget_link).unwrap_or(winget_link));
                }
            }

            if let Ok(user_profile) = std::env::var("USERPROFILE") {
                let scoop_shim = Path::new(&user_profile).join(r"scoop\shims\ffmpeg.exe");
                if scoop_shim.is_file() {
                    return Some(fs::canonicalize(&scoop_shim).unwrap_or(scoop_shim));
                }
            }

            None
        })
        .clone()
}

pub fn find_ffprobe() -> Option<PathBuf> {
    FFPROBE_PATH_CACHE
        .get_or_init(|| {
            if let Some(ffmpeg) = find_ffmpeg() {
                if let Some(parent) = ffmpeg.parent() {
                    let sibling_name = if cfg!(windows) { "ffprobe.exe" } else { "ffprobe" };
                    let sibling = parent.join(sibling_name);
                    if sibling.is_file() {
                        return Some(fs::canonicalize(&sibling).unwrap_or(sibling));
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

pub fn find_libreoffice() -> Option<PathBuf> {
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

pub fn parse_hw_encoders_from_output(raw: &str) -> Vec<String> {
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
        "vp9_nvenc",
        "vp9_qsv",
        "av1_nvenc",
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

pub fn detect_hw_video_encoders() -> Vec<String> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_hardware_encoders_from_ffmpeg_table() {
        let sample = "
         V..... h264_nvenc           NVIDIA NVENC H.264 encoder (codec h264)
         V..... h264_qsv             H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10 (Intel Quick Sync Video acceleration) (codec h264)
         V..... vp9_nvenc            NVIDIA NVENC VP9 encoder (codec vp9)
         V..... libx264              libx264 H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10 (codec h264)
        ";
        let found = parse_hw_encoders_from_output(sample);
        assert_eq!(found, vec!["h264_nvenc", "h264_qsv", "vp9_nvenc"]);
    }
}
