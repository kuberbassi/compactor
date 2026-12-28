# Releasing Compactor

Compactor uses a **separate `release` branch** so day-to-day development on `main` never triggers accidental public releases.

## How to cut a release
1. Make sure `main` is ready and green in CI (`Quality`).
2. Push `main` to `release`:
   ```powershell
   git checkout main
   git pull origin main
   git push origin main:release
   ```
3. GitHub Actions (`.github/workflows/release.yml`) automatically:
   - Computes the next strict 3-part SemVer version (`scripts/release/next-version.mjs`, starting from `0.2.1` and incrementing by `+0.0.1`).
   - Stamps all manifests (`package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `core/Cargo.toml`, `mobile-ffi/Cargo.toml`, `android/app/build.gradle.kts`).
   - Builds `Compactor-{version}-windows-x64-setup.exe` (NSIS, per-user, no UAC).
   - Builds & signs `Compactor-{version}-android-universal.apk` (`arm64-v8a`) **once all 4 Android signing secrets are configured** (skips cleanly with a warning when all 4 are unset; fails loudly if only partial secrets are set).
   - Runs size + magic-byte sanity checks (`MZ` / `PK`), writes and verifies `checksums-sha256.txt`, signs it with Ed25519 if `UPDATE_SIGNING_PRIVATE_KEY` is configured, and attaches **GitHub Artifact Attestations** (SLSA provenance).
   - Tags `vX.Y.Z` (protected by immutable `v*` tag ruleset), publishes the GitHub Release, and commits stamped version files back to `release` with `[skip ci]`.

## Manual minor / major bump
Run **Actions → Release → Run workflow** on the `release` branch and pick `minor` or `major`.

## Secrets (optional until needed)
- **Android signing (add all 4 together):** `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`
- **Optional Ed25519 checksum signing:** `UPDATE_SIGNING_PRIVATE_KEY` (generate with `node scripts/release/sign-checksums.mjs --generate` and back up in Bitwarden)


## Ed25519 Checksum Signing Public Key
Releases automatically sign `checksums-sha256.txt` → `checksums-sha256.txt.sig` using the repository's `UPDATE_SIGNING_PRIVATE_KEY` secret. Verify with:
```sh
node scripts/release/sign-checksums.mjs --verify checksums-sha256.txt checksums-sha256.txt.sig MCowBQYDK2VwAyEAkgVmRevFXRwEVkAEqSzNKOlebvJ714qiaRls8PsGMKk=
```
