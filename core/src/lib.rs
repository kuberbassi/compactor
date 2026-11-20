//! compactor-core: the shared processing engine for Compactor.
//!
//! Everything in here is plain, platform-independent Rust. Platform glue lives
//! in thin adapter modules (`wasm` today; Tauri commands and UniFFI later), so
//! the same code runs on the website, the desktop app and Android.

pub mod image_ops;
pub mod pdf_ops;
pub mod png_encode;
pub mod quantize;

#[cfg(target_arch = "wasm32")]
mod wasm;

use std::fmt;

/// Errors surfaced to callers. Kept small and descriptive on purpose: these
/// messages end up in the UI.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CoreError {
    InvalidInput(String),
    Encode(String),
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            CoreError::InvalidInput(msg) => write!(f, "Invalid input: {msg}"),
            CoreError::Encode(msg) => write!(f, "Encoding failed: {msg}"),
        }
    }
}

impl std::error::Error for CoreError {}

pub type CoreResult<T> = Result<T, CoreError>;

/// Crate version, exposed so the UI can show which engine build is running.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
