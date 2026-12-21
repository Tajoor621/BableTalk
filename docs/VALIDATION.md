# BableTalk development verification — 31 October 2026

The application now implements an offline mobile conversation workflow beyond
the original English-only foundation. The earlier physical-device gate has not
been passed; these integrations are for development qualification.

Baseline checks from 31 October 2026:

- TypeScript and zero-warning lint; 41 Jest tests covering PCM, VAD context,
  capture cancellation during startup, short-reply boundaries, awaited native microphone init/stop, cleanup, language mappings, ambiguity,
  two-way translation direction, private-output failure, transcript retention,
  user corrections, queue finalisation, Arabic-only dialect eligibility, JSON
  export, and byte-level tokenisation.
- Actual SQLite schema, parameterised Unicode round-trip, foreign-key enforcement
  and cascading deletion through Python SQLite (not a mocked database).
- Actual Nawah PyTorch→ONNX export with fixed weights, mean pooling, source hash
  checks, and numerical logit parity on multiple sequence lengths. Mobile byte-BPE
  token IDs match the reference tokenizer on Arabic, diacritics and mixed text.
- Earlier actual Silero ONNX desktop inference on the whisper.cpp JFK fixture:
  344 frames; 208 above 0.6; peak 0.9976. This is a protocol smoke check only.

Jest native bindings are mocked. Those tests establish orchestration, not physical
microphone behaviour or an independent linguistic accuracy score. Source CI omits
the full generated model pack; its full-tokenizer parity test runs in native CI
with the generated pack present.

Native GitHub builds are required. The first builds identified and fixed SDK
setup, iOS minimum target, Gradle API compatibility and a native ML Kit selector
issue. Check the current commit's Actions results rather than treating an earlier
successful source job as a native build qualification.

ONNX model-export telemetry was blocked by automatic review. The safer rerun set
the documented process-lifetime telemetry opt-out before runtime initialisation
and passed. Both mobile runtimes also disable ONNX telemetry before creating the
inference environment. This does not substitute for device network verification.

Still unverified: physical Android/iPhone audio, route changes, system voice
availability, real conversational WER/translation adequacy/dialect calibration,
p50/p95 end-of-speech latency, one-hour battery, low-memory behaviour, accessibility
with assistive technology, and real-user bilingual comprehension. Pashto
text translation and translation into Pashto are unavailable. The Translate
window offers experimental Pashto speech-to-English. Specialised Urdu/Arabic
ASR and bundled neural TTS remain open work.

The current Android and iOS build results, plus automated verification, are
listed in [GitHub Actions](https://github.com/Tajoor621/BableTalk/actions).
See [the device checklist](DEVICE_ACCEPTANCE.md) for physical verification
of imported recordings, Chinese handwriting, and Mandarin and Cantonese speech.

## 2026-12-21 expanded translator and web app

Local verification: npm install, TypeScript, ESLint, Jest (49 passed,
one existing skipped test), four Node web regression checks, and the SQLite
schema check passed. Android and iOS React Native JavaScript bundles were
generated. A headless Chromium phone-size test opened the app at the project
URL, used the preset phrasebook, pinned an Urdu translation, saved a
conversation turn, swapped languages, reloaded with networking disabled,
retained the pin, translated a Pashto preset, and rejected an unlisted phrase.
These checks do not qualify neural inference, camera/OCR, audio capture, local
speech playback, or native APK/IPA on a physical phone. The download-based
M2M100, Whisper and OCR workflows require independent real-device testing.

### iOS dependency download

The first updated native workflow stopped at CocoaPods because
`download.onnxruntime.ai` failed TLS hostname verification, before iOS source
compilation. The original Azure storage URL returned HTTP 404. The local
podspec preserves the published CocoaPods 1.24.3 spec and pins the archive SHA-256
to `b7eedc45932bac758ffd057cac0feb3f682269e47750b159e4c865145cbf0a8e`.
Two independent GitHub-hosted mirrors declare that identical asset digest;
the selected archive was downloaded and its SHA-256 independently recomputed.
The zip contains the expected headers, xcframework and MIT LICENSE.
The mirror is not an official Microsoft host; the digest is corroborated by
the independent mirrors, not a newly published Microsoft checksum. TLS
validation and the archive checksum remain mandatory. A new iOS build is
required to verify this repair.
