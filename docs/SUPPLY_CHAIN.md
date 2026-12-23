# Phase 8 — supply-chain investigation (2026-12-23)

Report only. No binary, dependency, version, checksum or model pin changed.
"Verified" means source text was actually read or local files inspected,
not that a native artifact was compiled or downloaded during this phase.

## iOS ONNX Runtime 1.24.3

- **Verified — official distribution:** Microsoft's
  [installation guide](https://onnxruntime.ai/docs/install/) documents the
  C/C++ and Objective-C CocoaPods packages. The published
  [1.24.3 C podspec](https://github.com/CocoaPods/Specs/blob/master/Specs/3/a/a/onnxruntime-c/1.24.3/onnxruntime-c.podspec.json)
  specifies HTTPS on download.onnxruntime.ai and **no archive SHA-256**.
  The [official v1.24.3 release asset list](https://api.github.com/repos/microsoft/onnxruntime/releases/tags/v1.24.3)
  contains Linux, macOS and Windows packages (with asset digests), but
  no iOS XCFramework or pod archive. The macOS archive is not an iOS build.
- **Verified — current reported outage:** the upstream
  [TLS issue #34408](https://github.com/microsoft/onnxruntime/issues/34408)
  has a December 21 report of a hostname mismatch on precisely the
  1.24.3 archive URL. The issue also reports a Swift package repository
  404 on December 19 and that its targets used the same archive host.
  **Unverified:** present-day TLS handshakes and Swift package availability
  were not independently tested here; never disable certificate validation.
- **Verified — current project:** [local pinned podspec](../ios/vendor/onnxruntime-c.podspec.json)
  uses an HTTPS GitHub archive in a-ghorbani/pocketpal-ai and a SHA-256
  pin. [Prior validation](VALIDATION.md#ios-dependency-download) records
  two independent mirror digest declarations and a recomputation, but
  no Microsoft-published archive checksum. The mirror pin enforces
  identical bytes to that selected archive, not publisher provenance.
  **Unverified:** equivalence to Microsoft's original bytes and current
  mirror TLS/download were not re-tested. An issue commenter describes
  a NuGet XCFramework workaround; its equivalence to the CocoaPods
  binary is not established and it is not a drop-in verified replacement.

## Build from source at v1.24.3

- **Verified:** the [iOS build guide](https://onnxruntime.ai/docs/build/ios.html)
  requires macOS, Xcode, CMake and Python; the
  [custom package guide](https://onnxruntime.ai/docs/build/custom.html)
  documents assembling local pods. The actual
  [tagged assembly script](https://github.com/microsoft/onnxruntime/blob/v1.24.3/tools/ci_build/github/apple/build_and_assemble_apple_pods.py)
  accepts the arguments below and stages C and Objective-C pods.
  The [tagged full settings](https://github.com/microsoft/onnxruntime/blob/v1.24.3/tools/ci_build/github/apple/default_full_apple_framework_build_settings.json)
  build arm64 device, arm64/x86_64 simulator, macOS slices,
  with CoreML and XNNPACK, iOS 15.1 deployment, and no reduced ops list.
  The project's existing iOS CI job uses macos-15 with a 45-minute
  timeout ([workflow](../.github/workflows/native.yml)).
- **Unverified — proposed command sequence:** on a clean Mac with Xcode,
  CMake, Python, CocoaPods and their upstream build prerequisites present,
  build the full package, preserve the same version, and run upstream tests.
  Arguments verified against the tagged script, but no macOS runner was
  used in this phase:

  ```sh
  git clone --branch v1.24.3 --recurse-submodules https://github.com/microsoft/onnxruntime.git ort
  cd ort
  git submodule update --init --recursive
  python3 tools/ci_build/github/apple/build_and_assemble_apple_pods.py \
    --build-dir "$PWD/build/apple_framework" \
    --staging-dir "$PWD/build/apple_pod_staging" \
    --pod-version 1.24.3 \
    --build-settings-file tools/ci_build/github/apple/default_full_apple_framework_build_settings.json \
    --test
  ```

- **Unverified estimate:** reserve 60–120 minutes for a cold full
  multi-architecture compile/package/test on a hosted Mac, plus app
  build time; cache immutable inputs/artifacts and measure actual time.
  This estimate is not a measured benchmark. A separate macOS job with
  a larger timeout is more practical than assuming the existing 45-minute
  app job can complete it. Source build provenance improves when the tag
  commit and submodules are pinned and the output checksum is recorded,
  but compiling does not guarantee byte-identical official artifacts.
- **Recommendation (unverified until tested):** prefer an official,
  independently authenticated 1.24.3 artifact if the host recovers and
  publisher verification is available. Until then retain the existing
  pinned mirror only with owner approval, or qualify a source build in
  a separate workflow. For the official artifact change
  `ios/vendor/onnxruntime-c.podspec.json` and `ios/Podfile` source
  selection, plus `docs/VALIDATION.md` and README. For source build,
  add a build script and artifact job to `.github/workflows/native.yml`,
  conditionally select the staged local pod in `ios/Podfile`, retire the
  mirror spec only after native qualification, update README and validation.
  Recheck headers, all slices, telemetry disabled, actual Silero/MMS/Nawah
  inference and offline sessions; inspect regenerated CocoaPods metadata.
  Do not make these changes without owner approval.

## JitPack OCR dependency

- **Verified — local inspection:** [android/app/build.gradle](../android/app/build.gradle)
  resolves `cz.adaptech.tesseract4android:tesseract4android:4.9.0` from
  JitPack (a third-party build host); the repository filter limits the group.
  [Gradle's dependency-verification guide](https://docs.gradle.org/current/userguide/dependency_verification.html)
  documents artifact SHA-256 enforcement via gradle/verification-metadata.xml.
- **Unverified options / recommendation:** first qualify the exact existing
  AAR and transitive metadata, record independently verified checksums in
  `android/gradle/verification-metadata.xml` and test failure on tampering.
  Alternatively mirror the already verified artifact in an owner-controlled
  Maven repository (changes android/app/build.gradle and verification
  metadata), or replace it after license, OCR language/quality, offline,
  ABI and regression checks. No artifact or alternative has been qualified
  in this phase. Retain the version and OCR asset pins now.
