//! Native file-backed streaming helpers shared by Desktop (Tauri) and Android (UniFFI).
//!
//! Keeps large file hashing and batch I/O out of heap-heavy single-buffer IPC layers
//! while enforcing strict canonical path and ZIP-slip protections.

use std::fs::{self, File};
use std::io::{BufWriter, Read, Write};
use std::path::{Path, PathBuf};

use std::sync::atomic::{AtomicU64, Ordering};

use crate::archive_ops::{create_zip, inspect_zip, sanitize_archive_path, ZipInputEntry};
use crate::hash_ops::{HashDigestSet, HasherSession};
use crate::image_ops::{process_image_bytes, ImageTransformOptions};
use crate::pdf_ops::{
    compress_pdf_structural, crop_pdf_margins, extract_pdf_pages, images_to_pdf, merge_pdfs,
    pdf_page_count, reorganize_pdf, rotate_all_pages, PdfImageLayoutOptions,
};
use crate::{CoreError, CoreResult};

const HASH_CHUNK_BYTES: usize = 4 * 1024 * 1024;
const MAX_SINGLE_FILE_BYTES: u64 = 512 * 1024 * 1024;
static TMP_WRITE_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProcessedImageFileMeta {
    pub width: u32,
    pub height: u32,
    pub mime: &'static str,
    pub bytes_written: u64,
}

fn ensure_parent_dir(path: &Path) -> CoreResult<()> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| CoreError::Encode(format!("Failed creating output directory: {e}")))?;
        }
    }
    Ok(())
}

fn write_bytes_atomically(path: &Path, bytes: &[u8]) -> CoreResult<u64> {
    ensure_parent_dir(path)?;
    let seq = TMP_WRITE_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_name = format!(
        ".{}.{}.{seq}.compactor.tmp",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("output"),
        std::process::id(),
    );
    let tmp_path = path.with_file_name(tmp_name);
    let write_res = (|| {
        let mut writer = BufWriter::new(
            File::create(&tmp_path)
                .map_err(|e| CoreError::Encode(format!("Failed creating temp file: {e}")))?,
        );
        writer
            .write_all(bytes)
            .map_err(|e| CoreError::Encode(format!("Failed writing output bytes: {e}")))?;
        writer
            .flush()
            .map_err(|e| CoreError::Encode(format!("Failed flushing output file: {e}")))?;
        Ok::<(), CoreError>(())
    })();
    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    if let Err(_rename_err) = fs::rename(&tmp_path, path) {
        let copy_res = fs::copy(&tmp_path, path)
            .map_err(|e| CoreError::Encode(format!("Failed moving output into place: {e}")));
        let _ = fs::remove_file(&tmp_path);
        copy_res?;
    }
    Ok(bytes.len() as u64)
}

fn read_bounded_file(path: &Path, max_bytes: u64) -> CoreResult<Vec<u8>> {
    let meta = fs::metadata(path)
        .map_err(|e| CoreError::InvalidInput(format!("Cannot inspect file: {e}")))?;
    if !meta.is_file() {
        return Err(CoreError::InvalidInput("Path is not a regular file.".into()));
    }
    if meta.len() > max_bytes {
        return Err(CoreError::InvalidInput(format!(
            "File exceeds safe {} MB in-memory processing ceiling.",
            max_bytes / (1024 * 1024)
        )));
    }
    fs::read(path).map_err(|e| CoreError::InvalidInput(format!("Failed reading file: {e}")))
}

/// Streams a file in fixed 4 MB chunks to compute SHA-256, SHA-1, and SHA-512 in O(1) RAM.
pub fn hash_file(path: &Path) -> CoreResult<HashDigestSet> {
    let mut file = File::open(path)
        .map_err(|e| CoreError::InvalidInput(format!("Failed opening file for hashing: {e}")))?;
    let mut hasher = HasherSession::new();
    let mut buf = vec![0u8; HASH_CHUNK_BYTES];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| CoreError::InvalidInput(format!("Failed reading file for hashing: {e}")))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize())
}

/// Processes an image file on disk and writes the output atomically.
pub fn process_image_file(
    input_path: &Path,
    output_path: &Path,
    opts: ImageTransformOptions,
) -> CoreResult<ProcessedImageFileMeta> {
    let input = read_bounded_file(input_path, MAX_SINGLE_FILE_BYTES)?;
    let processed = process_image_bytes(&input, opts)?;
    let bytes_written = write_bytes_atomically(output_path, &processed.bytes)?;
    Ok(ProcessedImageFileMeta {
        width: processed.width,
        height: processed.height,
        mime: processed.mime,
        bytes_written,
    })
}

/// Structurally compresses a PDF file on disk and writes the result atomically.
pub fn compress_pdf_file(
    input_path: &Path,
    output_path: &Path,
    remove_metadata: bool,
) -> CoreResult<u64> {
    let input = read_bounded_file(input_path, MAX_SINGLE_FILE_BYTES)?;
    let out = compress_pdf_structural(&input, remove_metadata)?;
    write_bytes_atomically(output_path, &out)
}

/// Counts pages in a PDF file on disk without copying buffers through FFI boundaries.
pub fn pdf_page_count_file(path: &Path) -> CoreResult<u32> {
    let input = read_bounded_file(path, MAX_SINGLE_FILE_BYTES)?;
    pdf_page_count(&input)
}

/// Reorders, filters, and rotates pages in a PDF file on disk.
pub fn reorganize_pdf_file(
    input_path: &Path,
    output_path: &Path,
    page_commands: &[(u32, i32)],
) -> CoreResult<u64> {
    let input = read_bounded_file(input_path, MAX_SINGLE_FILE_BYTES)?;
    let out = reorganize_pdf(&input, page_commands)?;
    write_bytes_atomically(output_path, &out)
}

/// Rotates every page in a PDF file on disk by `degrees`.
pub fn rotate_all_pdf_pages_file(
    input_path: &Path,
    output_path: &Path,
    degrees: i32,
) -> CoreResult<u64> {
    let input = read_bounded_file(input_path, MAX_SINGLE_FILE_BYTES)?;
    let out = rotate_all_pages(&input, degrees)?;
    write_bytes_atomically(output_path, &out)
}

/// Extracts specific 0-based page indices from a PDF file on disk.
pub fn extract_pdf_pages_file(
    input_path: &Path,
    output_path: &Path,
    zero_based_indices: &[u32],
) -> CoreResult<u64> {
    let input = read_bounded_file(input_path, MAX_SINGLE_FILE_BYTES)?;
    let out = extract_pdf_pages(&input, zero_based_indices)?;
    write_bytes_atomically(output_path, &out)
}

/// Crops margins off every page in a PDF file on disk by `margin_pct`.
pub fn crop_pdf_margins_file(
    input_path: &Path,
    output_path: &Path,
    margin_pct: f32,
) -> CoreResult<u64> {
    let input = read_bounded_file(input_path, MAX_SINGLE_FILE_BYTES)?;
    let out = crop_pdf_margins(&input, margin_pct)?;
    write_bytes_atomically(output_path, &out)
}

/// Merges multiple PDF files on disk in exact input order.
pub fn merge_pdf_files(input_paths: &[PathBuf], output_path: &Path) -> CoreResult<u64> {
    let mut total: u64 = 0;
    let mut buffers = Vec::with_capacity(input_paths.len());
    for path in input_paths {
        let data = read_bounded_file(path, MAX_SINGLE_FILE_BYTES)?;
        total = total.saturating_add(data.len() as u64);
        if total > MAX_SINGLE_FILE_BYTES * 2 {
            return Err(CoreError::InvalidInput(
                "Combined PDF inputs exceed safe 1 GB memory limit.".into(),
            ));
        }
        buffers.push(data);
    }
    let slices: Vec<&[u8]> = buffers.iter().map(|b| b.as_slice()).collect();
    let merged = merge_pdfs(&slices)?;
    write_bytes_atomically(output_path, &merged)
}

/// Compiles multiple image files on disk into a single PDF document.
pub fn images_to_pdf_files(
    input_paths: &[PathBuf],
    output_path: &Path,
    options: PdfImageLayoutOptions,
) -> CoreResult<u64> {
    let mut total: u64 = 0;
    let mut buffers = Vec::with_capacity(input_paths.len());
    for path in input_paths {
        let data = read_bounded_file(path, MAX_SINGLE_FILE_BYTES)?;
        total = total.saturating_add(data.len() as u64);
        if total > MAX_SINGLE_FILE_BYTES * 2 {
            return Err(CoreError::InvalidInput(
                "Combined image inputs exceed safe 1 GB memory limit.".into(),
            ));
        }
        buffers.push(data);
    }
    let slices: Vec<&[u8]> = buffers.iter().map(|b| b.as_slice()).collect();
    let pdf = images_to_pdf(&slices, options)?;
    write_bytes_atomically(output_path, &pdf)
}

/// Creates a ZIP archive on disk from `(archive_entry_name, source_path)` pairs.
pub fn create_zip_from_files(
    entries: &[(String, PathBuf)],
    output_path: &Path,
    level: u8,
) -> CoreResult<u64> {
    let mut total: u64 = 0;
    let mut loaded: Vec<(String, Vec<u8>)> = Vec::with_capacity(entries.len());
    for (name, path) in entries {
        let data = read_bounded_file(path, MAX_SINGLE_FILE_BYTES)?;
        total = total.saturating_add(data.len() as u64);
        if total > 1536 * 1024 * 1024 {
            return Err(CoreError::InvalidInput(
                "Combined archive inputs exceed safe 1.5 GB limit.".into(),
            ));
        }
        loaded.push((name.clone(), data));
    }
    let refs: Vec<ZipInputEntry<'_>> = loaded
        .iter()
        .map(|(name, data)| ZipInputEntry {
            name: name.as_str(),
            data: data.as_slice(),
        })
        .collect();
    let zip_bytes = create_zip(&refs, level)?;
    write_bytes_atomically(output_path, &zip_bytes)
}

/// Extracts a ZIP archive into `dest_dir` with strict ZIP-slip canonical boundary checks.
pub fn extract_zip_to_dir(zip_path: &Path, dest_dir: &Path) -> CoreResult<Vec<String>> {
    let zip_bytes = read_bounded_file(zip_path, MAX_SINGLE_FILE_BYTES)?;
    let entries = inspect_zip(&zip_bytes)?;
    fs::create_dir_all(dest_dir)
        .map_err(|e| CoreError::Encode(format!("Failed creating destination folder: {e}")))?;
    let canonical_root = fs::canonicalize(dest_dir)
        .map_err(|e| CoreError::Encode(format!("Failed resolving destination folder: {e}")))?;

    let mut written_paths = Vec::with_capacity(entries.len());
    for entry in entries {
        let safe_rel = sanitize_archive_path(&entry.name);
        if safe_rel.is_empty() {
            continue;
        }
        let target = canonical_root.join(&safe_rel);
        if !target.starts_with(&canonical_root) {
            return Err(CoreError::InvalidInput(format!(
                "Blocked unsafe archive path '{}'",
                entry.name
            )));
        }
        ensure_parent_dir(&target)?;
        if let Some(parent) = target.parent() {
            let canonical_parent = fs::canonicalize(parent)
                .map_err(|e| CoreError::Encode(format!("Failed verifying parent dir: {e}")))?;
            if !canonical_parent.starts_with(&canonical_root) {
                return Err(CoreError::InvalidInput(format!(
                    "Blocked symlink traversal outside destination for '{}'",
                    entry.name
                )));
            }
        }
        write_bytes_atomically(&target, &entry.data)?;
        written_paths.push(safe_rel);
    }
    Ok(written_paths)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("compactor-fs-test-{tag}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn hashes_and_round_trips_zip_files_safely() {
        let dir = make_temp_dir("zip-hash");
        let input = dir.join("hello.txt");
        let zip_out = dir.join("bundle.zip");
        let extract_dir = dir.join("out");
        fs::write(&input, b"abc").unwrap();

        let digest = hash_file(&input).unwrap();
        assert_eq!(
            digest.sha256,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(digest.total_bytes, 3);

        let size = create_zip_from_files(
            &[
                ("../nested/hello.txt".into(), input.clone()),
                ("C:\\sub\\evil:ads.txt".into(), input),
            ],
            &zip_out,
            6,
        )
        .unwrap();
        assert!(size > 0);
        let extracted = extract_zip_to_dir(&zip_out, &extract_dir).unwrap();
        assert_eq!(extracted, vec!["nested/hello.txt", "sub/evilads.txt"]);
        assert_eq!(fs::read(extract_dir.join("nested/hello.txt")).unwrap(), b"abc");
        assert_eq!(fs::read(extract_dir.join("sub/evilads.txt")).unwrap(), b"abc");
        assert!(read_bounded_file(&extract_dir, MAX_SINGLE_FILE_BYTES).is_err());

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn round_trips_file_backed_pdf_operations() {
        let dir = make_temp_dir("pdf-fs");
        let img1 = dir.join("p1.png");
        let img2 = dir.join("p2.png");
        let png_bytes = {
            let mut img = image::RgbaImage::new(16, 16);
            for p in img.pixels_mut() {
                *p = image::Rgba([44, 229, 131, 255]);
            }
            let mut buf = Vec::new();
            image::DynamicImage::ImageRgba8(img)
                .write_to(&mut std::io::Cursor::new(&mut buf), image::ImageFormat::Png)
                .unwrap();
            buf
        };
        fs::write(&img1, &png_bytes).unwrap();
        fs::write(&img2, &png_bytes).unwrap();

        let pdf_a = dir.join("a.pdf");
        let pdf_comp = dir.join("comp.pdf");
        let pdf_ext = dir.join("ext.pdf");
        let pdf_rot = dir.join("rot.pdf");
        let pdf_crop = dir.join("crop.pdf");
        let pdf_reorg = dir.join("reorg.pdf");
        let pdf_merged = dir.join("merged.pdf");

        images_to_pdf_files(
            &[img1, img2],
            &pdf_a,
            PdfImageLayoutOptions::default(),
        )
        .unwrap();
        assert_eq!(pdf_page_count_file(&pdf_a).unwrap(), 2);

        compress_pdf_file(&pdf_a, &pdf_comp, true).unwrap();
        assert_eq!(pdf_page_count_file(&pdf_comp).unwrap(), 2);

        extract_pdf_pages_file(&pdf_comp, &pdf_ext, &[1]).unwrap();
        assert_eq!(pdf_page_count_file(&pdf_ext).unwrap(), 1);

        rotate_all_pdf_pages_file(&pdf_ext, &pdf_rot, 90).unwrap();
        assert_eq!(pdf_page_count_file(&pdf_rot).unwrap(), 1);

        crop_pdf_margins_file(&pdf_rot, &pdf_crop, 5.0).unwrap();
        assert_eq!(pdf_page_count_file(&pdf_crop).unwrap(), 1);

        reorganize_pdf_file(&pdf_comp, &pdf_reorg, &[(2, 90), (1, 0)]).unwrap();
        assert_eq!(pdf_page_count_file(&pdf_reorg).unwrap(), 2);

        merge_pdf_files(&[pdf_ext, pdf_reorg], &pdf_merged).unwrap();
        assert_eq!(pdf_page_count_file(&pdf_merged).unwrap(), 3);

        let _ = fs::remove_dir_all(dir);
    }
}
