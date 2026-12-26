use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::binaries::configure_quiet_command;

pub const MAX_IPC_BYTES: usize = 256 * 1024 * 1024;
pub const MAX_BATCH_IPC_BYTES: usize = 512 * 1024 * 1024;
pub const MAX_CHUNK_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_DROPPED_SOURCES: usize = 256;
pub const STREAM_SESSION_ROOT: &str = "compactor-sessions";
pub const STREAM_SESSION_PREFIX: &str = "compactor-stream-";
pub const TEMP_PREFIXES: &[&str] = &[
    "compactor-stream-",
    "compactor-ffmpeg-",
    "compactor-office-",
    "compactor-pdf-docx-",
];

#[derive(Debug, Default, Clone)]
struct ActiveSessionState {
    pid: Option<u32>,
    cancelled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeSourceFileInfo {
    pub source_key: String,
    pub name: String,
    pub size: u64,
    pub ext: String,
}

static ACTIVE_SESSIONS: OnceLock<Mutex<HashMap<String, ActiveSessionState>>> = OnceLock::new();
static DROPPED_SOURCE_PATHS: OnceLock<Mutex<(VecDeque<String>, HashMap<String, PathBuf>)>> =
    OnceLock::new();

fn active_sessions() -> &'static Mutex<HashMap<String, ActiveSessionState>> {
    ACTIVE_SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn dropped_sources() -> &'static Mutex<(VecDeque<String>, HashMap<String, PathBuf>)> {
    DROPPED_SOURCE_PATHS.get_or_init(|| Mutex::new((VecDeque::new(), HashMap::new())))
}

fn fnv1a_64_hex(input: &[u8]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &byte in input {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}

pub fn source_key_for_path(path: &Path) -> Option<(String, PathBuf)> {
    let canonical = fs::canonicalize(path).ok()?;
    let meta = fs::metadata(&canonical).ok()?;
    if !meta.is_file() {
        return None;
    }
    let name = canonical.file_name()?.to_str()?.to_ascii_lowercase();
    let path_tag = fnv1a_64_hex(canonical.to_string_lossy().as_bytes());
    Some((format!("{name}:{}:{path_tag}", meta.len()), canonical))
}

pub fn register_source_path(path: &Path) -> Option<NativeSourceFileInfo> {
    let (key, canonical) = source_key_for_path(path)?;
    let meta = fs::metadata(&canonical).ok()?;
    let name = canonical.file_name()?.to_str()?.to_string();
    let ext = canonical
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("bin")
        .to_ascii_lowercase();
    if let Ok(mut guard) = dropped_sources().lock() {
        let (order, map) = &mut *guard;
        if !map.contains_key(&key) {
            if order.len() >= MAX_DROPPED_SOURCES {
                if let Some(evicted) = order.pop_front() {
                    map.remove(&evicted);
                }
            }
            order.push_back(key.clone());
        }
        map.insert(key.clone(), canonical);
    }
    Some(NativeSourceFileInfo {
        source_key: key,
        name,
        size: meta.len(),
        ext,
    })
}

pub fn register_dropped_paths(paths: &[PathBuf]) {
    for path in paths {
        let _ = register_source_path(path);
    }
}

pub fn resolve_dropped_source_path(source_key: &str) -> Option<PathBuf> {
    let cached = dropped_sources()
        .lock()
        .ok()
        .and_then(|guard| guard.1.get(source_key).cloned())?;
    let (current_key, canonical) = source_key_for_path(&cached)?;
    (current_key == source_key).then_some(canonical)
}

pub fn register_active_pid(session_id: &str, pid: u32) {
    if let Ok(mut guard) = active_sessions().lock() {
        let entry = guard.entry(session_id.to_string()).or_default();
        entry.pid = Some(pid);
        if entry.cancelled {
            kill_process_by_pid(pid);
            entry.pid = None;
        }
    }
}

pub fn unregister_active_pid(session_id: &str) {
    if let Ok(mut guard) = active_sessions().lock() {
        if let Some(entry) = guard.get_mut(session_id) {
            entry.pid = None;
            if !entry.cancelled {
                guard.remove(session_id);
            }
        }
    }
}

pub fn is_session_cancelled(session_id: &str) -> bool {
    active_sessions()
        .lock()
        .ok()
        .and_then(|guard| guard.get(session_id).map(|s| s.cancelled))
        .unwrap_or(false)
}

pub fn mark_session_cancelled(session_id: &str) -> Option<u32> {
    if let Ok(mut guard) = active_sessions().lock() {
        let entry = guard.entry(session_id.to_string()).or_default();
        entry.cancelled = true;
        return entry.pid.take();
    }
    None
}

pub fn clear_session_state(session_id: &str) {
    if let Ok(mut guard) = active_sessions().lock() {
        guard.remove(session_id);
    }
}

pub fn kill_process_by_pid(pid: u32) {
    #[cfg(windows)]
    {
        let mut cmd = std::process::Command::new("taskkill");
        cmd.args(["/PID", &pid.to_string(), "/T", "/F"]);
        configure_quiet_command(&mut cmd);
        let _ = cmd.status();
    }
    #[cfg(not(windows))]
    {
        let mut cmd = std::process::Command::new("kill");
        cmd.args(["-9", &pid.to_string()]);
        configure_quiet_command(&mut cmd);
        let _ = cmd.status();
    }
}

pub fn terminate_all_active_processes() {
    let pids: Vec<u32> = if let Ok(mut guard) = active_sessions().lock() {
        guard
            .drain()
            .filter_map(|(_, mut state)| state.pid.take())
            .collect()
    } else {
        Vec::new()
    };
    for pid in pids {
        kill_process_by_pid(pid);
    }
}

pub struct ActiveProcessGuard {
    pub session_id: String,
}

impl Drop for ActiveProcessGuard {
    fn drop(&mut self) {
        unregister_active_pid(&self.session_id);
    }
}

pub fn wait_with_timeout(
    child: &mut Child,
    timeout: Duration,
) -> Result<std::process::ExitStatus, String> {
    let deadline = SystemTime::now() + timeout;
    loop {
        if let Some(status) = child
            .try_wait()
            .map_err(|e| format!("Failed polling subprocess: {e}"))?
        {
            return Ok(status);
        }
        if SystemTime::now() >= deadline {
            kill_process_by_pid(child.id());
            let _ = child.kill();
            let _ = child.wait();
            return Err("Process timed out cleanly before stalling system resources.".to_string());
        }
        std::thread::sleep(Duration::from_millis(45));
    }
}

pub struct TempWorkDir(PathBuf);

impl TempWorkDir {
    pub fn new(prefix: &str) -> Result<Self, String> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir =
            std::env::temp_dir().join(format!("compactor-{prefix}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&dir).map_err(|e| format!("Failed to create temp directory: {e}"))?;
        Ok(Self(dir))
    }

    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempWorkDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub fn sessions_root_dir() -> PathBuf {
    std::env::temp_dir().join(STREAM_SESSION_ROOT)
}

fn cleanup_stale_dir_entries(base_dir: &Path, prefixes: &[&str], max_age: Duration) {
    let Ok(entries) = fs::read_dir(base_dir) else {
        return;
    };
    let now = SystemTime::now();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if !prefixes.iter().any(|prefix| name_str.starts_with(prefix)) {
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

pub fn cleanup_stale_temp_dirs(max_age: Duration) {
    cleanup_stale_dir_entries(&std::env::temp_dir(), TEMP_PREFIXES, max_age);
    cleanup_stale_dir_entries(&sessions_root_dir(), &[STREAM_SESSION_PREFIX], max_age);
}

pub fn sanitize_ext(ext: &str) -> Result<String, String> {
    let trimmed = ext.trim().trim_start_matches('.');
    if trimmed.is_empty()
        || trimmed.len() > 12
        || !trimmed.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("Invalid file extension.".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn session_dir_from_id(session_id: &str) -> Result<PathBuf, String> {
    if session_id.is_empty()
        || session_id.len() > 96
        || !session_id.starts_with(STREAM_SESSION_PREFIX)
        || !session_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid session ID.".to_string());
    }
    let root = sessions_root_dir();
    let candidate = root.join(session_id);
    if root.exists() && candidate.exists() {
        let canonical_root =
            fs::canonicalize(&root).map_err(|e| format!("Temp root invalid: {e}"))?;
        let canonical_candidate =
            fs::canonicalize(&candidate).map_err(|e| format!("Session dir invalid: {e}"))?;
        if !canonical_candidate.starts_with(&canonical_root) {
            return Err("Access denied: invalid session path.".to_string());
        }
    }
    Ok(candidate)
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
        assert_eq!(sanitize_ext(".mp4").unwrap(), "mp4");
        assert_eq!(sanitize_ext("docx").unwrap(), "docx");
        assert!(sanitize_ext("").is_err());
        assert!(sanitize_ext("../exe").is_err());
        assert!(sanitize_ext("toolongextension123").is_err());
    }

    #[test]
    fn dropped_source_registry_canonicalizes_and_validates_files() {
        let dir = TempWorkDir::new("ffmpeg").unwrap();
        let file_path = dir.path().join("clip.mp4");
        fs::write(&file_path, b"1234567890").unwrap();

        let (key, canonical) = source_key_for_path(&file_path).expect("valid file key");
        assert!(key.starts_with("clip.mp4:10:"), "unexpected key: {key}");
        assert!(canonical.exists());

        // Same filename and exact byte length in a different directory must NOT collide.
        let other_dir = TempWorkDir::new("ffmpeg").unwrap();
        let other_path = other_dir.path().join("clip.mp4");
        fs::write(&other_path, b"abcdefghij").unwrap();
        let (other_key, other_canonical) =
            source_key_for_path(&other_path).expect("valid second file key");
        assert_ne!(key, other_key);

        let registered = register_source_path(&file_path).expect("registered");
        let registered_other = register_source_path(&other_path).expect("registered other");
        assert_eq!(registered.source_key, key);
        assert_eq!(registered.size, 10);
        assert_eq!(registered.ext, "mp4");
        assert_eq!(resolve_dropped_source_path(&key), Some(canonical));
        assert_eq!(
            resolve_dropped_source_path(&registered_other.source_key),
            Some(other_canonical)
        );
        assert!(resolve_dropped_source_path("missing.mp4:99").is_none());
        assert!(source_key_for_path(dir.path()).is_none());
    }

    #[test]
    fn session_cancel_flag_persists_until_explicit_clear() {
        let sid = "compactor-stream-test-cancel-flag";
        clear_session_state(sid);
        assert!(!is_session_cancelled(sid));
        mark_session_cancelled(sid);
        assert!(is_session_cancelled(sid));
        unregister_active_pid(sid);
        assert!(is_session_cancelled(sid));
        clear_session_state(sid);
        assert!(!is_session_cancelled(sid));
    }
}
