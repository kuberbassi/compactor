//! Streaming multi-algorithm cryptographic hashing (SHA-256, SHA-1, SHA-512).
//!
//! Designed so gigabyte-scale files can be hashed chunk-by-chunk in O(1) memory
//! without allocating the entire payload upfront.

use sha2::{Digest as _, Sha256, Sha512};

/// Hex-encoded digest bundle returned after hashing completes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HashDigestSet {
    pub sha256: String,
    pub sha1: String,
    pub sha512: String,
    pub total_bytes: u64,
}

/// Pure-Rust FIPS 180-4 SHA-1 implementation with zero extra crate dependencies.
#[derive(Clone)]
struct Sha1State {
    state: [u32; 5],
    len_bits: u64,
    buf: [u8; 64],
    buf_len: usize,
}

impl Default for Sha1State {
    fn default() -> Self {
        Self {
            state: [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0],
            len_bits: 0,
            buf: [0u8; 64],
            buf_len: 0,
        }
    }
}

impl Sha1State {
    fn compress_block(state: &mut [u32; 5], block: &[u8; 64]) {
        let mut w = [0u32; 80];
        for (i, word) in w.iter_mut().take(16).enumerate() {
            let base = i * 4;
            *word = u32::from_be_bytes([
                block[base],
                block[base + 1],
                block[base + 2],
                block[base + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let [mut a, mut b, mut c, mut d, mut e] = *state;
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDCu32),
                _ => (b ^ c ^ d, 0xCA62C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }

        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
    }

    fn update(&mut self, mut input: &[u8]) {
        self.len_bits = self.len_bits.wrapping_add((input.len() as u64).wrapping_mul(8));
        if self.buf_len > 0 {
            let take = (64 - self.buf_len).min(input.len());
            self.buf[self.buf_len..self.buf_len + take].copy_from_slice(&input[..take]);
            self.buf_len += take;
            input = &input[take..];
            if self.buf_len == 64 {
                let block = self.buf;
                Self::compress_block(&mut self.state, &block);
                self.buf_len = 0;
            }
        }
        while input.len() >= 64 {
            let block: &[u8; 64] = input[..64].try_into().expect("64-byte slice");
            Self::compress_block(&mut self.state, block);
            input = &input[64..];
        }
        if !input.is_empty() {
            self.buf[..input.len()].copy_from_slice(input);
            self.buf_len = input.len();
        }
    }

    fn finalize(mut self) -> [u8; 20] {
        let total_bits = self.len_bits;
        self.update(&[0x80]);
        if self.buf_len > 56 {
            self.buf[self.buf_len..64].fill(0);
            let block = self.buf;
            Self::compress_block(&mut self.state, &block);
            self.buf_len = 0;
        }
        self.buf[self.buf_len..56].fill(0);
        self.buf[56..64].copy_from_slice(&total_bits.to_be_bytes());
        let block = self.buf;
        Self::compress_block(&mut self.state, &block);

        let mut out = [0u8; 20];
        for (i, word) in self.state.iter().enumerate() {
            out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
        }
        out
    }
}

fn to_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

/// Stateful incremental hasher that updates SHA-256, SHA-1, and SHA-512 in a single pass.
pub struct HasherSession {
    sha256: Sha256,
    sha1: Sha1State,
    sha512: Sha512,
    total_bytes: u64,
}

impl Default for HasherSession {
    fn default() -> Self {
        Self::new()
    }
}

impl HasherSession {
    pub fn new() -> Self {
        Self {
            sha256: Sha256::new(),
            sha1: Sha1State::default(),
            sha512: Sha512::new(),
            total_bytes: 0,
        }
    }

    /// Feeds the next chunk into all active digests simultaneously.
    pub fn update(&mut self, chunk: &[u8]) {
        if chunk.is_empty() {
            return;
        }
        self.sha256.update(chunk);
        self.sha1.update(chunk);
        self.sha512.update(chunk);
        self.total_bytes = self.total_bytes.saturating_add(chunk.len() as u64);
    }

    /// Consumes the session and produces lowercase hexadecimal digests.
    pub fn finalize(self) -> HashDigestSet {
        let s256 = self.sha256.finalize();
        let s1 = self.sha1.finalize();
        let s512 = self.sha512.finalize();
        HashDigestSet {
            sha256: to_hex(&s256),
            sha1: to_hex(&s1),
            sha512: to_hex(&s512),
            total_bytes: self.total_bytes,
        }
    }
}

/// Computes SHA-256, SHA-1, and SHA-512 for an in-memory buffer in one pass.
pub fn compute_hashes(bytes: &[u8]) -> HashDigestSet {
    let mut session = HasherSession::new();
    session.update(bytes);
    session.finalize()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_nist_abc_test_vectors() {
        let d = compute_hashes(b"abc");
        assert_eq!(
            d.sha256,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(d.sha1, "a9993e364706816aba3e25717850c26c9cd0d89d");
        assert_eq!(
            d.sha512,
            "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a\
             2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f"
        );
        assert_eq!(d.total_bytes, 3);
    }

    #[test]
    fn streaming_matches_single_shot_across_block_boundaries() {
        let payload: Vec<u8> = (0..10_000).map(|i| (i * 31 % 251) as u8).collect();
        let single = compute_hashes(&payload);

        let mut streamed = HasherSession::new();
        for chunk in payload.chunks(137) {
            streamed.update(chunk);
        }
        assert_eq!(streamed.finalize(), single);
    }
}
