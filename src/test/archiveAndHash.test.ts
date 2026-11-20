import { describe, expect, it } from 'vitest';
import {
  computeFileHashes,
  createZipArchive,
  inspectZipArchive,
  normalizeHashInput,
  sanitizeArchiveEntryPath,
  verifyHashMatch,
} from '../utils/archiveAndHash';

describe('archiveAndHash utilities', () => {
  it('sanitizes zip entry paths against directory traversal', () => {
    expect(sanitizeArchiveEntryPath('../../etc/passwd')).toBe('etc/passwd');
    expect(sanitizeArchiveEntryPath('/nested\\dir/./file.txt')).toBe('nested/dir/file.txt');
  });

  it('creates and extracts ZIP archives with deduplicated names', async () => {
    const fileA = new File(['hello world'], 'notes.txt', { type: 'text/plain' });
    const fileB = new File(['second copy'], 'notes.txt', { type: 'text/plain' });

    const { blob, entryCount, totalInputBytes } = await createZipArchive([fileA, fileB], 6);
    expect(entryCount).toBe(2);
    expect(totalInputBytes).toBe(22);

    const zipBytes = new Uint8Array(await blob.arrayBuffer());
    const entries = await inspectZipArchive(zipBytes);
    expect(entries.map((entry) => entry.name)).toEqual(['notes.txt', 'notes (1).txt']);
    expect(new TextDecoder().decode(entries[0].data)).toBe('hello world');
    expect(new TextDecoder().decode(entries[1].data)).toBe('second copy');
  });

  it('computes SHA-256, SHA-1, and SHA-512 hashes and verifies matches', async () => {
    const payload = new TextEncoder().encode('compactor-hash-check');
    const digests = await computeFileHashes(payload, 'sample.bin');

    expect(digests.size).toBe(payload.byteLength);
    expect(digests.sha256).toHaveLength(64);
    expect(digests.sha1).toHaveLength(40);
    expect(digests.sha512).toHaveLength(128);

    expect(normalizeHashInput(`  SHA256: ${digests.sha256.toUpperCase()}  `)).toBe(digests.sha256);

    const matched = verifyHashMatch(digests, `sha256:${digests.sha256.toUpperCase()}`);
    expect(matched.status).toBe('match');
    expect(matched.algorithm).toBe('SHA-256');

    const mismatched = verifyHashMatch(digests, '0'.repeat(64));
    expect(mismatched.status).toBe('mismatch');

    const empty = verifyHashMatch(digests, '   ');
    expect(empty.status).toBe('empty');
  });
});
