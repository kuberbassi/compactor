param(
    [string]$NdkVersion = "27.2.12479018",
    [int]$ApiLevel = 26,
    [ValidateSet("debug", "release")]
    [string]$Profile = "release",
    [switch]$SkipBindings
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$ManifestPath = Join-Path $RepoRoot "mobile-ffi\Cargo.toml"
$JniLibsRoot = Join-Path $RepoRoot "android\app\src\main\jniLibs"
$KotlinOutDir = Join-Path $RepoRoot "android\app\src\main\java"

$SdkRoot = $env:ANDROID_SDK_ROOT
if (-not $SdkRoot) { $SdkRoot = $env:ANDROID_HOME }
if (-not $SdkRoot) { $SdkRoot = Join-Path $env:LOCALAPPDATA "Android\Sdk" }

$NdkRoot = $env:ANDROID_NDK_HOME
if (-not $NdkRoot) { $NdkRoot = Join-Path $SdkRoot "ndk\$NdkVersion" }
if (-not (Test-Path $NdkRoot)) {
    throw "Android NDK not found at '$NdkRoot'. Set ANDROID_NDK_HOME or install NDK $NdkVersion."
}

$ToolchainBin = Join-Path $NdkRoot "toolchains\llvm\prebuilt\windows-x86_64\bin"
if (-not (Test-Path $ToolchainBin)) {
    throw "NDK LLVM bin directory not found at '$ToolchainBin'."
}

$Targets = @(
    @{ Rust = "aarch64-linux-android"; Abi = "arm64-v8a"; Clang = "aarch64-linux-android$ApiLevel-clang.cmd" },
    @{ Rust = "armv7-linux-androideabi"; Abi = "armeabi-v7a"; Clang = "armv7a-linux-androideabi$ApiLevel-clang.cmd" },
    @{ Rust = "x86_64-linux-android"; Abi = "x86_64"; Clang = "x86_64-linux-android$ApiLevel-clang.cmd" }
)

$env:CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER = Join-Path $ToolchainBin "aarch64-linux-android$ApiLevel-clang.cmd"
$env:CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER = Join-Path $ToolchainBin "armv7a-linux-androideabi$ApiLevel-clang.cmd"
$env:CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER = Join-Path $ToolchainBin "x86_64-linux-android$ApiLevel-clang.cmd"
$env:CC_aarch64_linux_android = $env:CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER
$env:CC_armv7_linux_androideabi = $env:CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER
$env:CC_x86_64_linux_android = $env:CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER
$env:AR_aarch64_linux_android = Join-Path $ToolchainBin "llvm-ar.exe"
$env:AR_armv7_linux_androideabi = Join-Path $ToolchainBin "llvm-ar.exe"
$env:AR_x86_64_linux_android = Join-Path $ToolchainBin "llvm-ar.exe"

foreach ($t in $Targets) {
    Write-Host "Building compactor-mobile ($Profile) for $($t.Rust) -> $($t.Abi)..."
    $cargoArgs = @("build", "--manifest-path", $ManifestPath, "--target", $t.Rust, "--lib")
    if ($Profile -eq "release") { $cargoArgs += "--release" }
    & cargo @cargoArgs
    if ($LASTEXITCODE -ne 0) {
        throw "cargo build failed for target $($t.Rust)"
    }
    $soSrc = Join-Path $RepoRoot "mobile-ffi\target\$($t.Rust)\$Profile\libcompactor_mobile.so"
    $abiDir = Join-Path $JniLibsRoot $t.Abi
    New-Item -ItemType Directory -Force -Path $abiDir | Out-Null
    Copy-Item -Force $soSrc (Join-Path $abiDir "libcompactor_mobile.so")
}

if (-not $SkipBindings) {
    Write-Host "Generating UniFFI Kotlin bindings..."
    $arm64So = Join-Path $JniLibsRoot "arm64-v8a\libcompactor_mobile.so"
    New-Item -ItemType Directory -Force -Path $KotlinOutDir | Out-Null
    Push-Location (Join-Path $RepoRoot "mobile-ffi")
    try {
        & cargo run --bin uniffi-bindgen -- generate --library $arm64So --language kotlin --out-dir $KotlinOutDir
        if ($LASTEXITCODE -ne 0) {
            throw "uniffi-bindgen Kotlin generation failed"
        }
    } finally {
        Pop-Location
    }
}

Write-Host "Android Rust native libraries and UniFFI bindings ready:"
Get-ChildItem -Recurse $JniLibsRoot -Filter "*.so" | Select-Object FullName, Length | Format-Table -AutoSize
