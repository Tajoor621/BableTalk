# BableTalk remediation audit — 2026-12-23

Input: exact GitHub main tree 10ae7b669c73c28e239d16d096376743a6bad0f5 at 0ca16c62d9ff9004e73fa18704fd3cbc1d916fad. The clean worktree was reconstructed and tree-verified as described in AUDIT_BASELINE.md. Local audit commit IDs below refer to that reconstructed checkout; remote commits are recreated with identical trees on the original history. No PR or history rewrite.

Status “partial” denotes completed code with unavailable native test coverage, or Phase 7 design-only fallback. All runnable tests succeeded at completion; one pre-existing Jest test is skipped.

## Phase 0: record remediation baseline without behavior changes

**Status: done. Local audit commit:** `37f6612f4bde93d5c3761b783522e8237cf751b1`.

Baseline only; no behavior changes. npm ci/postinstall installed 869 packages (full output in AUDIT_BASELINE.md). Typecheck, strict lint, Jest (49 passed, one existing skip), 13 web tests, all six syntax checks, SQLite and Android/iOS Metro bundles passed; qa removed. Android Gradle and iOS native compilation skipped without SDK/Xcode. No runnable baseline failure.

Files changed:

- `docs/AUDIT_BASELINE.md`

## Phase 1: make MyMemory and automatic voice translation explicit opt-ins

**Status: done. Local audit commit:** `bcce00159372068ec27156c46f0dba47a965f64e`.

Default unchecked MyMemory consent and automatic voice translation, offline voice strategy; consent is session-memory only and checked at each chunk. Preset and local engines remain available; offline-only button preserved. Tests added for HTML defaults, mocked global fetch/navigator with online and offline paths, prepared local/preset fallback, revoked consent and recursive SW import coverage. node --test web/check-web.mjs: 18 passed; strict lint passed; browser scripts syntax checked. Real browser tests skipped (no Chromium). Owner decision: retain privacy-first default; arbitrary online translation requires explicit opt-in, or local model preparation. Model quality and browser availability are not implied by mocks.

Files changed:

- `README.md`
- `index.html`
- `site.webmanifest`
- `sw.js`
- `web/README.md`
- `web/app.mjs`
- `web/check-browser.py`
- `web/check-real-speech.py`
- `web/check-web.mjs`
- `web/index.html`
- `web/model-worker.mjs`
- `web/speech-worker.mjs`
- `web/translation.mjs`

## Phase 2: distinguish native privacy from optional web services

**Status: done. Local audit commit:** `2a6956a3d6d49d37f039516d5ade487c241d130f`.

README, about and GitHub Pages landing explain separate native and web privacy, MyMemory opt-in and explicit browser speech button/vendor audio possibility. Native offline guarantees retained. grep -n -i 'checkbox|MyMemory|no transcript' with alternation was reviewed; web tests and strict lint passed. Cached page changes advanced version to 20261224-2.

Files changed:

- `README.md`
- `about.html`
- `index.html`
- `site.webmanifest`
- `sw.js`
- `web/app.mjs`
- `web/index.html`
- `web/model-worker.mjs`
- `web/speech-worker.mjs`

## Phase 3: harden native temporary data, SQLite guard and iOS file protection

**Status: partial. Local audit commit:** `727aee2153b3349b78219b71b13c3d6898ef250a`.

Android exports swept on module init and next export, with share sheet protected; camera files swept and cleaned after success/failure. Android/iOS SQL guard rejects prohibited statements and multi-statements. Sole exact existing PRAGMA user_version=1 initializer permitted to preserve the existing schema; other PRAGMA assignments denied. iOS database/sidecars and temporary exports/OCR use complete file protection; app label corrected; disk-space reason E174.1 verified against Apple's required-reason API documentation (see NATIVE_DATA_CHECKS.md). RN plugin source explicitly sets release cleartext false/debug true; merged-manifest check added to CI; actual processReleaseManifest skipped (SDK). Typecheck, strict lint, Jest (49 active), web tests, SQLite and plist parse passed. Native compiler, device file-cache and guard tests unavailable; documented manual procedures. Owner decision: locked-device reads unavailable; retain complete protection or reconsider only after device qualification.

Files changed:

- `App.tsx`
- `README.md`
- `about.html`
- `android/app/src/main/java/com/babeltalk/local/BabelLocalModule.kt`
- `android/app/src/main/java/com/babeltalk/local/BabelMediaModule.kt`
- `android/app/src/main/java/com/babeltalk/local/BabelStorageModule.kt`
- `docs/NATIVE_DATA_CHECKS.md`
- `index.html`
- `ios/BabelTalk/BabelLocal.m`
- `ios/BabelTalk/BabelMedia.m`
- `ios/BabelTalk/BabelStorage.m`
- `ios/BabelTalk/Info.plist`
- `ios/BabelTalk/PrivacyInfo.xcprivacy`
- `site.webmanifest`
- `sw.js`
- `web/app.mjs`
- `web/index.html`
- `web/model-worker.mjs`
- `web/speech-worker.mjs`

## Phase 4: require release signing, pin CI actions and verify compatibility patches

**Status: partial. Local audit commit:** `139e475ceee11a7bb7dcf657b167da3ea96ff70d`.

Credential-based release signing with explicit -PallowDebugSigning=true test escape hatch; debug and offlineQa retain existing debug key; CI development APK clearly named debug-signed. JSC existing dependency pinned to 2026004.0.1 (verified Maven Central POM, BSD-2-Clause); Hermes default unchanged. Seven CI action refs resolved through GitHub API to full SHAs; none left unpinned in these workflows. Every actual native-compat replacement asserts it changed content; independent marker checker added and CI invokes it. Clean npm ci, marker check, strict lint, typecheck, Jest and web tests passed. Scratch copied script with deliberately broken ORT pattern failed with file and pattern as expected; real script not tampered with. Gradle missing-credentials and debug build verification skipped (SDK absent); tests added to CI. Owner: supply signing values privately, decide debug-keystore history cleanup and project license; no key or LICENSE files changed. No added dependency.

Files changed:

- `.github/workflows/native.yml`
- `.github/workflows/verify.yml`
- `README.md`
- `about.html`
- `android/app/build.gradle`
- `index.html`
- `scripts/check-native-patches.cjs`
- `scripts/native-compat.cjs`
- `site.webmanifest`
- `sw.js`
- `web/app.mjs`
- `web/index.html`
- `web/model-worker.mjs`
- `web/speech-worker.mjs`

## Phase 5: drain transcription queue and serialize native capture and translator lifetimes

**Status: partial. Local audit commit:** `f371eb3223d2246f3d859e1c398098831aadc1c8`.

Both new regression tests failed before fix (one transcription instead of two; caller warning missing), then passed after fix (26 targeted tests). Full npm test: 51 passed, one existing skip; typecheck and strict lint passed. Decoder flag cleared within decode, stop drains even in cleanup, and irrecoverable backlog reported. Android cache is synchronized, max three cached pairs, retired clients close only after outstanding download/translate completes; active entries may temporarily exceed cap. Screen state mutations serialized on main Handler, token distinguishes stale starts, bridge/pending cleared on stop, queued PCM suppressed after stop; capture sample format unchanged. Android compilation and device concurrency checks skipped without SDK/device; documented manual tests.

Files changed:

- `android/app/src/main/java/com/babeltalk/local/BabelLocalModule.kt`
- `android/app/src/main/java/com/babeltalk/local/ScreenAudioService.kt`
- `docs/NATIVE_DATA_CHECKS.md`
- `src/audio/pipeline.ts`
- `src/conversation/engine.ts`
- `tests/conversation.test.ts`
- `tests/pipeline.test.ts`

## Phase 6: cache successful model verification within the process

**Status: done. Local audit commit:** `4517575b7d49ccab0cfdf6cdb14fbfd345e486d2`.

Process-only success cache keyed by absolute path, byte size, mtime and expected hash. Failures not cached; repairs invalidate temp/destination; first load still verifies via verifyFile called by verifyModels or verifyMms. Existing loaders confirmed by source inspection (pipeline, media, MMS). Four added tests: two unchanged starts, modified metadata (incorrect size fails immediately; correct changed test spec rehashes), repeated failure/missing metadata, mutation while hashing. Targeted 7 passed; initial test isolation fixed by resetAllMocks; initial typecheck identified RNFS declaration/runtime mismatch, handled Date or numeric mtime; retest typecheck, strict lint and 55 active Jest tests passed, one pre-existing skip. Core hash calls 4→2 over two starts measured by mock; with MMS the same per-file reduction implies 6→3 if all metadata unchanged (not a device timing). Cache cannot detect same-size content tampering with preserved mtime within a process; fresh process verifies.

Files changed:

- `README.md`
- `src/models/store.ts`
- `tests/models.test.ts`

## Phase 7: document deferred narrow storage API and native compatibility tests

**Status: partial. Local audit commit:** `96831c0bb1eae5ebf2a543e0d1f66c4e0799d1f2`.

All runnable prior tests passed, but no native Android/XCTest harness to test an existing v1 database against a new API. Per conditional instruction, no code or schema changed, docs/STORAGE_API.md defines all nine fixed operations, serialization and compatibility test plan. No native tests claimed. Owner decision: qualify Android and iOS integration tests before removing generic bridge.

Files changed:

- `docs/STORAGE_API.md`

## Phase 8: investigate native runtime and JitPack supply chain

**Status: done. Local audit commit:** `b3c4be9ea76a54c2d05f1948c87efc992a866eb4`.

Report only; read official Microsoft install/build/custom docs, tagged upstream build settings and packaging script, release API assets, CocoaPods published podspec and upstream TLS issue; inspected current local pin and JitPack config. docs/SUPPLY_CHAIN.md labels verified sources vs estimates, exact command sequence and files for future change. No native binary/dependency edits, no source build/TLS download tested here. Owner decision: keep pinned mirror short-term, prefer authenticated official artifact or qualify tagged source build; review OCR artifact checksum/mirror.

Files changed:

- `docs/SUPPLY_CHAIN.md`

## Phase 9: final verification

**Status: partial** — every runnable command passed; native builds and real device/browser testing remain unavailable. Files changed: this report. No new tests in this phase.

| Command | Result |
|---|---|
| `npm ci` | PASS; postinstall ran, 869 packages |
| `node scripts/check-native-patches.cjs` | PASS |
| `npm run typecheck` | PASS |
| `npm run lint -- --max-warnings=0` | PASS |
| `npm test` | PASS: 10 suites; 55 passed, 1 existing skipped |
| `node --test web/check-web.mjs` | PASS: 18/18 |
| `node --check web/operations.mjs` | PASS |
| `node --check web/translation.mjs` | PASS |
| `node --check web/app.mjs` | PASS |
| `node --check web/model-worker.mjs` | PASS |
| `node --check web/speech-worker.mjs` | PASS |
| `node --check sw.js` | PASS |
| `python3 scripts/check_sqlite.py` | PASS |
| `npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output qa/android.bundle` | PASS |
| `npx react-native bundle --platform ios --dev false --entry-file index.js --bundle-output qa/ios.bundle` | PASS |
| `cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon` | SKIPPED: Android SDK absent |
| `Xcode native build` | SKIPPED: Linux, no Xcode |
| `Browser/real device tests` | SKIPPED: no local browser binary or native device |

Both Metro bundles succeeded; qa/ removed. They are JS bundles, not compiled APK/IPA. Existing dependency deprecation warnings and the missing assets destination warning do not fail these commands. The CI will exercise additional native tests when run.

### Diff audit before this report commit

```text
 .github/workflows/native.yml                       |  47 ++-
 .github/workflows/verify.yml                       |  13 +-
 App.tsx                                            |   2 +-
 README.md                                          | 112 ++++--
 about.html                                         |  27 +-
 android/app/build.gradle                           |  39 +-
 .../java/com/babeltalk/local/BabelLocalModule.kt   |  94 ++++-
 .../java/com/babeltalk/local/BabelMediaModule.kt   |  33 +-
 .../java/com/babeltalk/local/BabelStorageModule.kt |  20 +
 .../java/com/babeltalk/local/ScreenAudioService.kt | 109 +++--
 docs/NATIVE_DATA_CHECKS.md                         |  89 +++++
 docs/STORAGE_API.md                                |  44 +++
 docs/SUPPLY_CHAIN.md                               | 102 +++++
 index.html                                         |   6 +-
 ios/BabelTalk/BabelLocal.m                         |   6 +-
 ios/BabelTalk/BabelMedia.m                         |   2 +-
 ios/BabelTalk/BabelStorage.m                       |  37 +-
 ios/BabelTalk/Info.plist                           |   2 +-
 ios/BabelTalk/PrivacyInfo.xcprivacy                |   8 +
 scripts/check-native-patches.cjs                   | 110 ++++++
 scripts/native-compat.cjs                          | 440 +++++++++++++--------
 site.webmanifest                                   |   4 +-
 src/audio/pipeline.ts                              | 143 ++++---
 src/conversation/engine.ts                         |   5 +-
 src/models/store.ts                                |  49 ++-
 sw.js                                              |   6 +-
 tests/conversation.test.ts                         |  11 +
 tests/models.test.ts                               |  66 +++-
 tests/pipeline.test.ts                             |  25 ++
 web/README.md                                      |   6 +-
 web/app.mjs                                        |  30 +-
 web/check-browser.py                               |  29 +-
 web/check-real-speech.py                           |   2 +
 web/check-web.mjs                                  |  85 ++++
 web/index.html                                     |  14 +-
 web/model-worker.mjs                               |   2 +-
 web/speech-worker.mjs                              |   2 +-
 web/translation.mjs                                |  34 +-
 38 files changed, 1444 insertions(+), 411 deletions(-)
```

The following diff returned **no output** (exit 0):

```sh
git diff 37f6612 -- '*.lock.json' package-lock.json ios/vendor/onnxruntime-c.podspec.json scripts/fetch_ocr.py scripts/models.py src/storage/sessions.ts
```

Worker diff (only cache version strings changed):

```diff
diff --git a/web/model-worker.mjs b/web/model-worker.mjs
index 5a4b4bd..b9dd8d1 100644
--- a/web/model-worker.mjs
+++ b/web/model-worker.mjs
@@ -1,4 +1,4 @@
-import { modelTags, textChunks } from './languages.mjs?v=20261222-2';
+import { modelTags, textChunks } from './languages.mjs?v=20261224-4';
 let loading = null;
 async function prepare() {
   if (!loading) loading = (async () => {
diff --git a/web/speech-worker.mjs b/web/speech-worker.mjs
index 7c66222..df400b5 100644
--- a/web/speech-worker.mjs
+++ b/web/speech-worker.mjs
@@ -1,4 +1,4 @@
-import { speechTags } from './languages.mjs?v=20261222-2';
+import { speechTags } from './languages.mjs?v=20261224-4';
 let pipelinePromise;
 async function prepare(quality) {
   if (!pipelinePromise) pipelinePromise=(async()=>{
```

No pinned model URL, byte size, SHA-256, SQLite schema or user_version changed. No lock entry, generated model, new dependency, license file or signing secret was committed. Existing debug.keystore unchanged. Web cache/version is consistently 20261224-4.

### Owner decisions

- Keep the opt-in MyMemory policy; the current setting resets at reload. Browser speech explicitly invokes the browser and may use vendor services.
- Choose a repository license; no LICENSE added.
- Decide whether and how to remove committed debug-key history (separate owner-approved history rewrite); create/protect private release credentials.
- iOS: decide whether to keep the pinned third-party runtime, use an authenticated Microsoft artifact after recovery, or qualify a v1.24.3 source build. See SUPPLY_CHAIN.md.
- Accept complete iOS file protection and inability to read the database while locked; background recording stops already. Confirm on passcode-enabled device.
- Approve native storage API only after both platforms pass existing-database integration tests; approve JitPack artifact verification approach.
- Verify all native build/device behavior and real web microphone/transcription/translation, including Pashto, Urdu, Arabic, Persian and English, before asserting production accuracy. No language-quality guarantee is made by unit tests.
