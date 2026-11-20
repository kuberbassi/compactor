# Android UniFFI Setup (`mobile-ffi`)

`mobile-ffi` wraps the pure-Rust `compactor-core` crate with **UniFFI** so Android (Kotlin / Jetpack Compose) and iOS (Swift) can call the exact same image & PDF engine natively.

## Prerequisites
1. Install Android NDK via Android Studio SDK Manager (set `ANDROID_NDK_HOME`).
2. Install `cargo-ndk`:
   ```powershell
   cargo install cargo-ndk
   ```
3. Ensure Android Rust targets are installed (already installed on this machine):
   ```powershell
   rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
   ```

## Build `.so` Libraries for Android
```powershell
cargo ndk -t armeabi-v7a -t arm64-v8a -t x86_64 -o android/app/src/main/jniLibs build --manifest-path mobile-ffi/Cargo.toml --release
```

## Generate Kotlin Bindings
```powershell
cargo run --manifest-path mobile-ffi/Cargo.toml --bin uniffi-bindgen -- generate --library target/release/compactor_mobile.dll --language kotlin --out-dir android/app/src/main/java
```
(Replace `compactor_mobile.dll` with `libcompactor_mobile.so` on Linux/macOS.)
