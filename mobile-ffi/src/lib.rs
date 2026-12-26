use std::fmt;
use std::path::{Path, PathBuf};

use compactor_core::archive_ops::{create_zip, inspect_zip, ZipInputEntry};
use compactor_core::fs_ops::{
    compress_pdf_file as core_compress_pdf_file,
    create_zip_from_files as core_create_zip_from_files,
    crop_pdf_margins_file as core_crop_pdf_margins_file,
    extract_pdf_pages_file as core_extract_pdf_pages_file,
    extract_zip_to_dir as core_extract_zip_to_dir, hash_file as core_hash_file,
    images_to_pdf_files as core_images_to_pdf_files,
    merge_pdf_files as core_merge_pdf_files_paths,
    pdf_page_count_file as core_pdf_page_count_file,
    process_image_file as core_process_image_file,
    reorganize_pdf_file as core_reorganize_pdf_file,
    rotate_all_pdf_pages_file as core_rotate_all_pdf_pages_file,
};
use compactor_core::hash_ops::compute_hashes;
use compactor_core::image_ops::{
    process_image_bytes, CropPct, ImageTransformOptions, OutputFormat, ScanFilter,
};
use compactor_core::pdf_ops::{
    compress_pdf_structural, crop_pdf_margins as core_crop_pdf_margins,
    extract_pdf_pages as core_extract_pdf_pages, images_to_pdf as core_images_to_pdf,
    merge_pdfs, pdf_page_count as core_pdf_page_count,
    reorganize_pdf as core_reorganize_pdf, rotate_all_pages as core_rotate_all_pages,
    PdfImageLayoutOptions, PdfOrientation, PdfPageSize,
};

uniffi::setup_scaffolding!();

#[derive(Debug, uniffi::Error)]
pub enum MobileCoreError {
    InvalidInput { detail: String },
    Encode { detail: String },
}

impl fmt::Display for MobileCoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MobileCoreError::InvalidInput { detail } => write!(f, "Invalid input: {detail}"),
            MobileCoreError::Encode { detail } => write!(f, "Encoding failed: {detail}"),
        }
    }
}

impl From<compactor_core::CoreError> for MobileCoreError {
    fn from(err: compactor_core::CoreError) -> Self {
        match err {
            compactor_core::CoreError::InvalidInput(detail) => {
                MobileCoreError::InvalidInput { detail }
            }
            compactor_core::CoreError::Encode(detail) => MobileCoreError::Encode { detail },
        }
    }
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileCropPct {
    pub left_pct: f32,
    pub top_pct: f32,
    pub width_pct: f32,
    pub height_pct: f32,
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
    pub crop: Option<MobileCropPct>,
    pub scan_filter: String,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileImageOutput {
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub mime: String,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileImageFileOutput {
    pub width: u32,
    pub height: u32,
    pub mime: String,
    pub bytes_written: u64,
}

#[derive(Debug, Clone, Copy, uniffi::Record)]
pub struct MobilePageCommand {
    pub page_number: u32,
    pub rotation_degrees: i32,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MobilePdfLayoutOptions {
    /// "fit" | "a4" | "letter"
    pub page_size: String,
    /// "auto" | "portrait" | "landscape"
    pub orientation: String,
    pub margin_pts: f32,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileZipInputEntry {
    pub name: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileZipFileEntry {
    pub name: String,
    pub source_path: String,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileZipExtractedEntry {
    pub name: String,
    pub uncompressed_size: u64,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileHashDigest {
    pub sha256: String,
    pub sha1: String,
    pub sha512: String,
    pub total_bytes: u64,
}

fn to_core_image_options(options: &MobileImageOptions) -> ImageTransformOptions {
    ImageTransformOptions {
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
        crop: options.crop.as_ref().map(|c| CropPct {
            left_pct: c.left_pct,
            top_pct: c.top_pct,
            width_pct: c.width_pct,
            height_pct: c.height_pct,
        }),
        scan_filter: ScanFilter::from_name(&options.scan_filter),
    }
}

fn to_core_pdf_layout(options: &MobilePdfLayoutOptions) -> PdfImageLayoutOptions {
    let page_size = match options.page_size.trim().to_ascii_lowercase().as_str() {
        "a4" => PdfPageSize::A4,
        "letter" => PdfPageSize::Letter,
        _ => PdfPageSize::Fit,
    };
    let orientation = match options.orientation.trim().to_ascii_lowercase().as_str() {
        "portrait" => PdfOrientation::Portrait,
        "landscape" => PdfOrientation::Landscape,
        _ => PdfOrientation::Auto,
    };
    PdfImageLayoutOptions {
        page_size,
        orientation,
        margin_pts: options.margin_pts,
    }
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
    let opts = to_core_image_options(&options);
    let out = process_image_bytes(&bytes, opts)?;
    Ok(MobileImageOutput {
        bytes: out.bytes,
        width: out.width,
        height: out.height,
        mime: out.mime.to_string(),
    })
}

#[uniffi::export]
pub fn process_image_file(
    input_path: String,
    output_path: String,
    options: MobileImageOptions,
) -> Result<MobileImageFileOutput, MobileCoreError> {
    let opts = to_core_image_options(&options);
    let meta = core_process_image_file(Path::new(&input_path), Path::new(&output_path), opts)?;
    Ok(MobileImageFileOutput {
        width: meta.width,
        height: meta.height,
        mime: meta.mime.to_string(),
        bytes_written: meta.bytes_written,
    })
}

#[uniffi::export]
pub fn compress_pdf(bytes: Vec<u8>, remove_metadata: bool) -> Result<Vec<u8>, MobileCoreError> {
    Ok(compress_pdf_structural(&bytes, remove_metadata)?)
}

#[uniffi::export]
pub fn compress_pdf_file(
    input_path: String,
    output_path: String,
    remove_metadata: bool,
) -> Result<u64, MobileCoreError> {
    Ok(core_compress_pdf_file(
        Path::new(&input_path),
        Path::new(&output_path),
        remove_metadata,
    )?)
}

#[uniffi::export]
pub fn merge_pdf_files(files: Vec<Vec<u8>>) -> Result<Vec<u8>, MobileCoreError> {
    let slices: Vec<&[u8]> = files.iter().map(|v| v.as_slice()).collect();
    Ok(merge_pdfs(&slices)?)
}

#[uniffi::export]
pub fn merge_pdf_paths(
    input_paths: Vec<String>,
    output_path: String,
) -> Result<u64, MobileCoreError> {
    let paths: Vec<PathBuf> = input_paths.into_iter().map(PathBuf::from).collect();
    Ok(core_merge_pdf_files_paths(&paths, Path::new(&output_path))?)
}

#[uniffi::export]
pub fn pdf_page_count(bytes: Vec<u8>) -> Result<u32, MobileCoreError> {
    Ok(core_pdf_page_count(&bytes)?)
}

#[uniffi::export]
pub fn pdf_page_count_file(path: String) -> Result<u32, MobileCoreError> {
    Ok(core_pdf_page_count_file(Path::new(&path))?)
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

#[uniffi::export]
pub fn reorganize_pdf_file(
    input_path: String,
    output_path: String,
    page_commands: Vec<MobilePageCommand>,
) -> Result<u64, MobileCoreError> {
    let cmds: Vec<(u32, i32)> = page_commands
        .into_iter()
        .map(|c| (c.page_number, c.rotation_degrees))
        .collect();
    Ok(core_reorganize_pdf_file(
        Path::new(&input_path),
        Path::new(&output_path),
        &cmds,
    )?)
}

#[uniffi::export]
pub fn rotate_all_pdf_pages(bytes: Vec<u8>, degrees: i32) -> Result<Vec<u8>, MobileCoreError> {
    Ok(core_rotate_all_pages(&bytes, degrees)?)
}

#[uniffi::export]
pub fn rotate_all_pdf_pages_file(
    input_path: String,
    output_path: String,
    degrees: i32,
) -> Result<u64, MobileCoreError> {
    Ok(core_rotate_all_pdf_pages_file(
        Path::new(&input_path),
        Path::new(&output_path),
        degrees,
    )?)
}

#[uniffi::export]
pub fn extract_pdf_pages(
    bytes: Vec<u8>,
    indices_zero_based: Vec<u32>,
) -> Result<Vec<u8>, MobileCoreError> {
    Ok(core_extract_pdf_pages(&bytes, &indices_zero_based)?)
}

#[uniffi::export]
pub fn extract_pdf_pages_file(
    input_path: String,
    output_path: String,
    indices_zero_based: Vec<u32>,
) -> Result<u64, MobileCoreError> {
    Ok(core_extract_pdf_pages_file(
        Path::new(&input_path),
        Path::new(&output_path),
        &indices_zero_based,
    )?)
}

#[uniffi::export]
pub fn crop_pdf_margins(bytes: Vec<u8>, margin_pct: f32) -> Result<Vec<u8>, MobileCoreError> {
    Ok(core_crop_pdf_margins(&bytes, margin_pct)?)
}

#[uniffi::export]
pub fn crop_pdf_margins_file(
    input_path: String,
    output_path: String,
    margin_pct: f32,
) -> Result<u64, MobileCoreError> {
    Ok(core_crop_pdf_margins_file(
        Path::new(&input_path),
        Path::new(&output_path),
        margin_pct,
    )?)
}

#[uniffi::export]
pub fn images_to_pdf(
    images: Vec<Vec<u8>>,
    options: MobilePdfLayoutOptions,
) -> Result<Vec<u8>, MobileCoreError> {
    let slices: Vec<&[u8]> = images.iter().map(|v| v.as_slice()).collect();
    Ok(core_images_to_pdf(&slices, to_core_pdf_layout(&options))?)
}

#[uniffi::export]
pub fn images_to_pdf_paths(
    input_paths: Vec<String>,
    output_path: String,
    options: MobilePdfLayoutOptions,
) -> Result<u64, MobileCoreError> {
    let paths: Vec<PathBuf> = input_paths.into_iter().map(PathBuf::from).collect();
    Ok(core_images_to_pdf_files(
        &paths,
        Path::new(&output_path),
        to_core_pdf_layout(&options),
    )?)
}

#[uniffi::export]
pub fn create_zip_archive(
    entries: Vec<MobileZipInputEntry>,
    level: u8,
) -> Result<Vec<u8>, MobileCoreError> {
    let refs: Vec<ZipInputEntry<'_>> = entries
        .iter()
        .map(|e| ZipInputEntry {
            name: e.name.as_str(),
            data: e.bytes.as_slice(),
        })
        .collect();
    Ok(create_zip(&refs, level)?)
}

#[uniffi::export]
pub fn create_zip_from_files(
    entries: Vec<MobileZipFileEntry>,
    output_path: String,
    level: u8,
) -> Result<u64, MobileCoreError> {
    let pairs: Vec<(String, PathBuf)> = entries
        .into_iter()
        .map(|e| (e.name, PathBuf::from(e.source_path)))
        .collect();
    Ok(core_create_zip_from_files(&pairs, Path::new(&output_path), level)?)
}

#[uniffi::export]
pub fn inspect_zip_archive(bytes: Vec<u8>) -> Result<Vec<MobileZipExtractedEntry>, MobileCoreError> {
    let entries = inspect_zip(&bytes)?;
    Ok(entries
        .into_iter()
        .map(|e| MobileZipExtractedEntry {
            name: e.name,
            uncompressed_size: e.uncompressed_size as u64,
            bytes: e.data,
        })
        .collect())
}

#[uniffi::export]
pub fn extract_zip_to_dir(
    zip_path: String,
    dest_dir: String,
) -> Result<Vec<String>, MobileCoreError> {
    Ok(core_extract_zip_to_dir(Path::new(&zip_path), Path::new(&dest_dir))?)
}

#[uniffi::export]
pub fn hash_bytes(bytes: Vec<u8>) -> MobileHashDigest {
    let d = compute_hashes(&bytes);
    MobileHashDigest {
        sha256: d.sha256,
        sha1: d.sha1,
        sha512: d.sha512,
        total_bytes: d.total_bytes,
    }
}

#[uniffi::export]
pub fn hash_file(path: String) -> Result<MobileHashDigest, MobileCoreError> {
    let d = core_hash_file(Path::new(&path))?;
    Ok(MobileHashDigest {
        sha256: d.sha256,
        sha1: d.sha1,
        sha512: d.sha512,
        total_bytes: d.total_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_core_version_and_rejects_invalid_pdf() {
        assert_eq!(core_version(), "0.2.0");
        let err = pdf_page_count(b"not-a-pdf".to_vec()).unwrap_err();
        assert!(matches!(err, MobileCoreError::InvalidInput { .. }));
    }

    #[test]
    fn round_trips_zip_and_hashes_via_mobile_ffi() {
        let zip = create_zip_archive(
            vec![MobileZipInputEntry {
                name: "../hello.txt".into(),
                bytes: b"abc".to_vec(),
            }],
            6,
        )
        .unwrap();
        let extracted = inspect_zip_archive(zip).unwrap();
        assert_eq!(extracted.len(), 1);
        assert_eq!(extracted[0].name, "hello.txt");
        assert_eq!(extracted[0].bytes, b"abc");

        let digest = hash_bytes(b"abc".to_vec());
        assert_eq!(
            digest.sha256,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
