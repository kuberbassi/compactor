use std::fmt;

use compactor_core::image_ops::{process_image_bytes, ImageTransformOptions, OutputFormat};
use compactor_core::pdf_ops::{
    compress_pdf_structural, merge_pdfs, pdf_page_count as core_pdf_page_count,
    reorganize_pdf as core_reorganize_pdf,
};

uniffi::setup_scaffolding!();

#[derive(Debug, uniffi::Error)]
pub enum MobileCoreError {
    InvalidInput { message: String },
    Encode { message: String },
}

impl fmt::Display for MobileCoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MobileCoreError::InvalidInput { message } => write!(f, "Invalid input: {message}"),
            MobileCoreError::Encode { message } => write!(f, "Encoding failed: {message}"),
        }
    }
}

impl From<compactor_core::CoreError> for MobileCoreError {
    fn from(err: compactor_core::CoreError) -> Self {
        match err {
            compactor_core::CoreError::InvalidInput(message) => {
                MobileCoreError::InvalidInput { message }
            }
            compactor_core::CoreError::Encode(message) => MobileCoreError::Encode { message },
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileImageOptions {
    pub quality: u8,
    pub max_width: Option<u32>,
    pub max_height: Option<u32>,
    pub rotation: u16,
    pub flip_h: bool,
    pub flip_v: bool,
    pub grayscale: bool,
    pub dpi: Option<u32>,
    pub downsample_by_dpi: bool,
    pub format_mime: String,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileImageOutput {
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub mime: String,
}

#[derive(Debug, Clone, Copy, uniffi::Record)]
pub struct MobilePageCommand {
    pub page_number: u32,
    pub rotation_degrees: i32,
}

#[uniffi::export]
pub fn core_version() -> String {
    compactor_core::VERSION.to_string()
}

#[uniffi::export]
pub fn process_image(
    bytes: Vec<u8>,
    options: MobileImageOptions,
) -> Result<MobileImageOutput, MobileCoreError> {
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
        format: OutputFormat::from_mime(&options.format_mime),
        ..Default::default()
    };
    let out = process_image_bytes(&bytes, opts)?;
    Ok(MobileImageOutput {
        bytes: out.bytes,
        width: out.width,
        height: out.height,
        mime: out.mime.to_string(),
    })
}

#[uniffi::export]
pub fn compress_pdf(bytes: Vec<u8>, remove_metadata: bool) -> Result<Vec<u8>, MobileCoreError> {
    Ok(compress_pdf_structural(&bytes, remove_metadata)?)
}

#[uniffi::export]
pub fn merge_pdf_files(files: Vec<Vec<u8>>) -> Result<Vec<u8>, MobileCoreError> {
    let slices: Vec<&[u8]> = files.iter().map(|v| v.as_slice()).collect();
    Ok(merge_pdfs(&slices)?)
}

#[uniffi::export]
pub fn pdf_page_count(bytes: Vec<u8>) -> Result<u32, MobileCoreError> {
    Ok(core_pdf_page_count(&bytes)?)
}

#[uniffi::export]
pub fn reorganize_pdf(
    bytes: Vec<u8>,
    page_commands: Vec<MobilePageCommand>,
) -> Result<Vec<u8>, MobileCoreError> {
    let cmds: Vec<(u32, i32)> = page_commands
        .into_iter()
        .map(|c| (c.page_number, c.rotation_degrees))
        .collect();
    Ok(core_reorganize_pdf(&bytes, &cmds)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_core_version_and_rejects_invalid_pdf() {
        assert!(!core_version().is_empty());
        let err = pdf_page_count(b"not-a-pdf".to_vec()).unwrap_err();
        matches!(err, MobileCoreError::InvalidInput { .. });
    }
}
