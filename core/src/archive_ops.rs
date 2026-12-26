//! Pure-Rust ZIP creator & inspector with strict traversal and zip-bomb protections.
//!
//! Uses `crc32fast` + `miniz_oxide` (zero extra dependencies) and scales across CPU cores
//! when the `parallel` feature is active on native desktop.

use std::collections::HashMap;

use miniz_oxide::deflate::compress_to_vec;
use miniz_oxide::inflate::decompress_to_vec_with_limit;

#[cfg(feature = "parallel")]
use rayon::prelude::*;

use crate::{CoreError, CoreResult};

const MAX_ARCHIVE_ENTRIES: usize = 10_000;
const MAX_ENTRY_UNCOMPRESSED_BYTES: usize = 512 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES: u64 = 1536 * 1024 * 1024;
const MAX_ZIP_BOMB_RATIO: usize = 100;
const ZIP_BOMB_RATIO_CHECK_THRESHOLD: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct ZipInputEntry<'a> {
    pub name: &'a str,
    pub data: &'a [u8],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ZipExtractedEntry {
    pub name: String,
    pub uncompressed_size: usize,
    pub data: Vec<u8>,
}

/// Strips drive prefixes, leading slashes, NUL/colon ADS tokens, and directory traversal segments (`.`, `..`).
pub fn sanitize_archive_path(raw: &str) -> String {
    let normalized = raw.replace('\\', "/").replace('\0', "");
    let without_drive = if normalized.len() >= 2
        && normalized.as_bytes()[0].is_ascii_alphabetic()
        && normalized.as_bytes()[1] == b':'
    {
        &normalized[2..]
    } else {
        &normalized[..]
    };

    let clean_parts: Vec<String> = without_drive
        .trim_start_matches('/')
        .split('/')
        .filter_map(|seg| {
            let cleaned: String = seg
                .chars()
                .filter(|c| !c.is_control() && *c != ':')
                .collect();
            let trimmed = cleaned.trim_end_matches(['.', ' ']);
            if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
                None
            } else {
                Some(cleaned)
            }
        })
        .collect();
    clean_parts.join("/")
}

fn deduplicate_names<'a>(entries: &[ZipInputEntry<'a>]) -> Vec<(String, &'a [u8])> {
    let mut counts: HashMap<String, usize> = HashMap::with_capacity(entries.len());
    entries
        .iter()
        .map(|entry| {
            let base = {
                let s = sanitize_archive_path(entry.name);
                if s.is_empty() {
                    "file".to_string()
                } else {
                    s
                }
            };
            let count = counts.entry(base.clone()).or_insert(0);
            let idx = *count;
            *count += 1;
            if idx == 0 {
                return (base, entry.data);
            }
            let unique = match base.rfind('.') {
                Some(dot) if dot > 0 => format!("{} ({idx}){}", &base[..dot], &base[dot..]),
                _ => format!("{base} ({idx})"),
            };
            (unique, entry.data)
        })
        .collect()
}

struct CompressedEntry {
    name_bytes: Vec<u8>,
    crc32: u32,
    method: u16,
    compressed: Vec<u8>,
    uncompressed_size: u32,
}

fn compress_single_entry(name: String, data: &[u8], level: u8) -> CoreResult<CompressedEntry> {
    if data.len() > MAX_ENTRY_UNCOMPRESSED_BYTES {
        return Err(CoreError::InvalidInput(format!(
            "Entry '{name}' exceeds 512 MB single-entry ZIP32 limit."
        )));
    }
    let mut crc = crc32fast::Hasher::new();
    crc.update(data);
    let crc32 = crc.finalize();

    let lvl = level.min(9);
    let (method, compressed) = if lvl == 0 || data.is_empty() {
        (0u16, data.to_vec())
    } else {
        let deflated = compress_to_vec(data, lvl);
        // Only keep deflate when it actually shrinks the payload
        if deflated.len() < data.len() {
            (8u16, deflated)
        } else {
            (0u16, data.to_vec())
        }
    };

    Ok(CompressedEntry {
        name_bytes: name.into_bytes(),
        crc32,
        method,
        compressed,
        uncompressed_size: data.len() as u32,
    })
}

/// Builds a valid standard PKZIP archive from input entries.
/// Level: 0 = store, 1 = fast deflate, 6 = balanced, 9 = max deflate.
pub fn create_zip(entries: &[ZipInputEntry<'_>], level: u8) -> CoreResult<Vec<u8>> {
    if entries.is_empty() {
        return Err(CoreError::InvalidInput("Select at least one file to create a ZIP archive.".into()));
    }
    if entries.len() > MAX_ARCHIVE_ENTRIES {
        return Err(CoreError::InvalidInput(format!(
            "Archive exceeds maximum {MAX_ARCHIVE_ENTRIES} entries."
        )));
    }

    let prepared = deduplicate_names(entries);
    #[cfg(feature = "parallel")]
    let compressed_entries: Vec<CompressedEntry> = prepared
        .into_par_iter()
        .map(|(name, data)| compress_single_entry(name, data, level))
        .collect::<CoreResult<Vec<_>>>()?;

    #[cfg(not(feature = "parallel"))]
    let compressed_entries: Vec<CompressedEntry> = prepared
        .into_iter()
        .map(|(name, data)| compress_single_entry(name, data, level))
        .collect::<CoreResult<Vec<_>>>()?;

    let estimated_size: usize = compressed_entries
        .iter()
        .map(|e| e.compressed.len() + e.name_bytes.len() * 2 + 128)
        .sum::<usize>()
        + 64;
    if estimated_size > u32::MAX as usize {
        return Err(CoreError::InvalidInput("Archive exceeds 4 GB classic ZIP limit.".into()));
    }

    let mut out = Vec::with_capacity(estimated_size);
    let mut central_directory = Vec::with_capacity(compressed_entries.len() * 64);

    for entry in &compressed_entries {
        let local_offset = out.len() as u32;
        let name_len = entry.name_bytes.len() as u16;
        let comp_size = entry.compressed.len() as u32;
        // Bit 11 (0x0800): UTF-8 filename encoding
        let flags: u16 = 0x0800;

        // Local file header (30 bytes + name)
        out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes()); // version needed: 2.0
        out.extend_from_slice(&flags.to_le_bytes());
        out.extend_from_slice(&entry.method.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // mod time
        out.extend_from_slice(&0x0021u16.to_le_bytes()); // neutral DOS date 1980-01-01
        out.extend_from_slice(&entry.crc32.to_le_bytes());
        out.extend_from_slice(&comp_size.to_le_bytes());
        out.extend_from_slice(&entry.uncompressed_size.to_le_bytes());
        out.extend_from_slice(&name_len.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // extra len
        out.extend_from_slice(&entry.name_bytes);
        out.extend_from_slice(&entry.compressed);

        // Central directory header (46 bytes + name)
        central_directory.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        central_directory.extend_from_slice(&20u16.to_le_bytes()); // version made by
        central_directory.extend_from_slice(&20u16.to_le_bytes()); // version needed
        central_directory.extend_from_slice(&flags.to_le_bytes());
        central_directory.extend_from_slice(&entry.method.to_le_bytes());
        central_directory.extend_from_slice(&0u16.to_le_bytes());
        central_directory.extend_from_slice(&0x0021u16.to_le_bytes());
        central_directory.extend_from_slice(&entry.crc32.to_le_bytes());
        central_directory.extend_from_slice(&comp_size.to_le_bytes());
        central_directory.extend_from_slice(&entry.uncompressed_size.to_le_bytes());
        central_directory.extend_from_slice(&name_len.to_le_bytes());
        central_directory.extend_from_slice(&0u16.to_le_bytes()); // extra len
        central_directory.extend_from_slice(&0u16.to_le_bytes()); // comment len
        central_directory.extend_from_slice(&0u16.to_le_bytes()); // disk number
        central_directory.extend_from_slice(&0u16.to_le_bytes()); // internal attrs
        central_directory.extend_from_slice(&0u32.to_le_bytes()); // external attrs
        central_directory.extend_from_slice(&local_offset.to_le_bytes());
        central_directory.extend_from_slice(&entry.name_bytes);
    }

    let cd_offset = out.len() as u32;
    let cd_size = central_directory.len() as u32;
    let total_entries = compressed_entries.len() as u16;
    out.extend_from_slice(&central_directory);

    // End of Central Directory (22 bytes)
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes()); // disk
    out.extend_from_slice(&0u16.to_le_bytes()); // cd disk
    out.extend_from_slice(&total_entries.to_le_bytes());
    out.extend_from_slice(&total_entries.to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes()); // comment len

    Ok(out)
}

fn le_u16(b: &[u8], off: usize) -> CoreResult<u16> {
    let slice: [u8; 2] = b
        .get(off..off + 2)
        .and_then(|s| s.try_into().ok())
        .ok_or_else(|| CoreError::InvalidInput("Truncated ZIP structure".into()))?;
    Ok(u16::from_le_bytes(slice))
}

fn le_u32(b: &[u8], off: usize) -> CoreResult<u32> {
    let slice: [u8; 4] = b
        .get(off..off + 4)
        .and_then(|s| s.try_into().ok())
        .ok_or_else(|| CoreError::InvalidInput("Truncated ZIP structure".into()))?;
    Ok(u32::from_le_bytes(slice))
}

/// Inspects and safely extracts non-directory entries from a ZIP archive, enforcing
/// path-traversal sanitization, CRC32 checks, and zip-bomb ratio/byte limits.
pub fn inspect_zip(zip_bytes: &[u8]) -> CoreResult<Vec<ZipExtractedEntry>> {
    if zip_bytes.len() < 22 {
        return Err(CoreError::InvalidInput("Invalid ZIP file: too short".into()));
    }

    // Locate EOCD signature scanning backward up to max comment length (64 KB + 22)
    let search_start = zip_bytes.len().saturating_sub(65_557);
    let mut eocd_off = None;
    let mut pos = zip_bytes.len() - 22;
    loop {
        if zip_bytes.get(pos..pos + 4) == Some(&0x0605_4b50u32.to_le_bytes()) {
            eocd_off = Some(pos);
            break;
        }
        if pos <= search_start {
            break;
        }
        pos -= 1;
    }
    let eocd = eocd_off.ok_or_else(|| CoreError::InvalidInput("Missing ZIP End-of-Central-Directory record".into()))?;

    let entry_count = le_u16(zip_bytes, eocd + 10)? as usize;
    if entry_count > MAX_ARCHIVE_ENTRIES {
        return Err(CoreError::InvalidInput(format!(
            "Archive has {entry_count} entries (exceeds safe limit {MAX_ARCHIVE_ENTRIES})."
        )));
    }
    let cd_size = le_u32(zip_bytes, eocd + 12)? as usize;
    let cd_offset = le_u32(zip_bytes, eocd + 16)? as usize;
    let cd_end = cd_offset
        .checked_add(cd_size)
        .ok_or_else(|| CoreError::InvalidInput("ZIP Central Directory offset overflow".into()))?;
    if cd_end > eocd {
        return Err(CoreError::InvalidInput("Corrupt ZIP Central Directory bounds".into()));
    }

    let mut out = Vec::with_capacity(entry_count);
    let mut cursor = cd_offset;
    let mut total_uncompressed: u64 = 0;

    for _ in 0..entry_count {
        if cursor + 46 > cd_end || zip_bytes.get(cursor..cursor + 4) != Some(&0x0201_4b50u32.to_le_bytes()) {
            return Err(CoreError::InvalidInput("Invalid ZIP Central Directory header".into()));
        }
        let flags = le_u16(zip_bytes, cursor + 8)?;
        if (flags & 0x0001) != 0 {
            return Err(CoreError::InvalidInput("Encrypted ZIP archives require external decryption.".into()));
        }
        let method = le_u16(zip_bytes, cursor + 10)?;
        let expected_crc = le_u32(zip_bytes, cursor + 16)?;
        let comp_size = le_u32(zip_bytes, cursor + 20)? as usize;
        let declared_uncomp = le_u32(zip_bytes, cursor + 24)? as usize;
        let name_len = le_u16(zip_bytes, cursor + 28)? as usize;
        let extra_len = le_u16(zip_bytes, cursor + 30)? as usize;
        let comment_len = le_u16(zip_bytes, cursor + 32)? as usize;
        let local_offset = le_u32(zip_bytes, cursor + 42)? as usize;

        let name_start = cursor + 46;
        let name_end = name_start + name_len;
        if name_end + extra_len + comment_len > cd_end {
            return Err(CoreError::InvalidInput("Truncated ZIP entry metadata".into()));
        }
        let raw_name = String::from_utf8_lossy(&zip_bytes[name_start..name_end]);
        cursor = name_end + extra_len + comment_len;

        if raw_name.ends_with('/') && declared_uncomp == 0 {
            continue;
        }
        let safe_name = sanitize_archive_path(&raw_name);
        if safe_name.is_empty() {
            continue;
        }

        if declared_uncomp > MAX_ENTRY_UNCOMPRESSED_BYTES {
            return Err(CoreError::InvalidInput(format!(
                "Entry '{safe_name}' exceeds safe 512 MB decompression limit."
            )));
        }

        // Verify local file header & locate compressed stream
        if local_offset + 30 > cd_offset || zip_bytes.get(local_offset..local_offset + 4) != Some(&0x0403_4b50u32.to_le_bytes()) {
            return Err(CoreError::InvalidInput(format!("Invalid local header for '{safe_name}'")));
        }
        let local_name_len = le_u16(zip_bytes, local_offset + 26)? as usize;
        let local_extra_len = le_u16(zip_bytes, local_offset + 28)? as usize;
        let data_start = local_offset + 30 + local_name_len + local_extra_len;
        let data_end = data_start
            .checked_add(comp_size)
            .ok_or_else(|| CoreError::InvalidInput("ZIP data slice overflow".into()))?;
        if data_end > cd_offset {
            return Err(CoreError::InvalidInput(format!("Truncated stream for '{safe_name}'")));
        }
        let comp_slice = &zip_bytes[data_start..data_end];

        let data = match method {
            0 => comp_slice.to_vec(),
            8 => decompress_to_vec_with_limit(comp_slice, MAX_ENTRY_UNCOMPRESSED_BYTES).map_err(|e| {
                CoreError::InvalidInput(format!("Decompression limit or corruption on '{safe_name}': {e:?}"))
            })?,
            other => {
                return Err(CoreError::InvalidInput(format!(
                    "Unsupported ZIP compression method ({other}) on '{safe_name}'"
                )));
            }
        };

        if data.len() >= ZIP_BOMB_RATIO_CHECK_THRESHOLD {
            let ratio = data.len() / comp_slice.len().max(1);
            if ratio > MAX_ZIP_BOMB_RATIO {
                return Err(CoreError::InvalidInput(format!(
                    "Suspicious compression ratio ({ratio}:1) rejected for '{safe_name}'."
                )));
            }
        }

        total_uncompressed = total_uncompressed.saturating_add(data.len() as u64);
        if total_uncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES {
            return Err(CoreError::InvalidInput(
                "Total extracted archive size exceeds safe memory ceiling.".into(),
            ));
        }

        let mut crc = crc32fast::Hasher::new();
        crc.update(&data);
        if crc.finalize() != expected_crc {
            return Err(CoreError::InvalidInput(format!(
                "CRC-32 mismatch for '{safe_name}' (corrupted archive)."
            )));
        }

        out.push(ZipExtractedEntry {
            name: safe_name,
            uncompressed_size: data.len(),
            data,
        });
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_traversal_and_drive_paths() {
        assert_eq!(sanitize_archive_path("../../../etc/passwd"), "etc/passwd");
        assert_eq!(sanitize_archive_path("C:\\Windows\\System32\\cmd.exe"), "Windows/System32/cmd.exe");
        assert_eq!(sanitize_archive_path("/./docs//report.pdf"), "docs/report.pdf");
    }

    #[test]
    fn round_trips_zip_entries_with_dedup_and_crc_verification() {
        let a = b"Hello Compactor Rust Archive Engine! Repeated text compresses well: AAAAAAAAAAAAAAAA";
        let b = &[1u8, 2, 3, 4, 5];
        let zip = create_zip(
            &[
                ZipInputEntry { name: "../nested/hello.txt", data: a },
                ZipInputEntry { name: "nested/hello.txt", data: b },
            ],
            6,
        )
        .unwrap();

        let entries = inspect_zip(&zip).unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].name, "nested/hello.txt");
        assert_eq!(entries[0].data, a);
        assert_eq!(entries[1].name, "nested/hello (1).txt");
        assert_eq!(entries[1].data, b);
    }

    #[test]
    fn rejects_zip_with_corrupt_crc() {
        let mut zip = create_zip(
            &[ZipInputEntry { name: "sample.bin", data: b"1234567890" }],
            0,
        )
        .unwrap();
        // Flip one byte in stored payload
        let idx = zip.windows(10).position(|w| w == b"1234567890").unwrap();
        zip[idx] ^= 0xff;
        assert!(inspect_zip(&zip).is_err());
    }
}
