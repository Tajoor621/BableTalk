# Web Chinese handwriting recognition — 20261227-1

The previous drawing pad reused a printed-text OCR engine, with only a
Simplified Chinese pack and a dozen Chinese phrase entries. This release
uses a dedicated local text-line recognizer for Chinese handwriting photos
and pad strokes. It accepts Simplified and Traditional characters, but the
offline phrasebook outputs Simplified Chinese, with 30 explicitly authored
Traditional input alternatives. Recognition is not translation.

## Preparation and use

1. Open BableTalk directly in Safari or Chrome. Choose **Chinese handwriting**
   by the image controls, set the translation target, and choose **Prepare
   Chinese handwriting offline** while connected.
2. Draw a clear horizontal line on the pad or choose a photo/picker. For a
   busy photograph, enable **Select text region** and crop closely to a line
   or separate horizontal lines. For printed pages select the appropriate
   printed Simplified or Traditional mode.
3. Correct recognized characters in Original. Uncertain recognition waits
   for review. Exact offline phrases translate immediately; free-form text
   needs a prepared multilingual engine or explicit photo MyMemory consent.
4. Try airplane mode after preparation. The offline shell, runtime and
   verified weights are cached; browser storage eviction or insufficient
   memory can require preparation again.

This is line recognition, not arbitrary handwriting detection, page-layout
analysis, vertical writing or universal natural-scene OCR. Separate lines,
good contrast, focus and clear characters matter. The confidence score is
a model diagnostic, not a calibrated probability of correctness.

## Pinned additions (no changes to existing model pins)

- PaddlePaddle official [PP-OCRv5_mobile_rec_onnx model card](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx), Apache-2.0
  (license text also available with the bundled OCR runtime).
- [Pinned model/config revision](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/tree/ed152b8b495f84de93cda5709d768548a9127622).
  The model card describes multilingual printed and handwritten recognition,
  including Simplified and Traditional Chinese. The weight is 16,534,782 bytes,
  SHA-256 `da72dc72ca4dc220df0dfde68c1dedc31c58d3e76a25871122e5056227d50092`.
  The browser validates both size and SHA-256 before using the model.
- Character labels extracted in their original order from the official
  [rec.yml](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/blob/ed152b8b495f84de93cda5709d768548a9127622/rec.yml),
  SHA-256 `5dfeb2777f6d0db8177d8128a8acfcf6e6276dc4ac73ea3bf0dc06d6a5e85d8e`.
  The 18,383 labels in web/chinese-characters.json are derived from this
  Apache-2.0 configuration, attributed to PaddlePaddle.
- [ONNX Runtime Web 1.22.0](https://www.npmjs.com/package/onnxruntime-web/v/1.22.0),
  MIT, pinned CDN distribution. Runtime digests are in web/chinese-worker.mjs.
  The WASM execution runtime uses one thread to support browsers without
  cross-origin isolation. No npm dependency or native binary was changed.

Only library/model download requests leave the device during local recognition;
image pixels and handwriting are processed in a dedicated worker. Text is
submitted to MyMemory only with the separate explicit photo consent. Existing
OCR, Whisper and translation asset pins are unchanged.

## Verification

Run `node --test web/check-web.mjs` and serve the checkout at
http://127.0.0.1:8765/BableTalk/ for `python3 web/check-chinese.py`. The latter
uses actual official model/runtime bytes; no recognition mock, with an optional
scratch download cache. It checks Simplified and Traditional printed OCR, a hand-drawn image and real pointer strokes
on the app's pad, with the expected result 你好 → Hello. It also checks offline
reload after preparation. The 240 Chinese mappings and 30 variants are draft
translations, not independently certified human translations. Device-camera
compatibility, complex handwriting, fonts, lighting, accent and dialect
accuracy require representative real-device and speaker testing.

### Audit and regression results

The web root and /web/ entry points now use release 20261227-1 and offline
shell v25. The browser registration handler tolerates an absent registration
result; the previous browser smoke test reported an uncaught error. Camera
scans retain recognized text, reuse the OCR engine where memory permits and
continue if a translation cannot be produced. Photo retry respects the photo
consent rather than the main translator consent. Conversation direction is
explicit; both retry original recording languages and retry selected languages
are available. The phrasebook pair can be changed independently of the main
translator. The original 340 English–Urdu–Pashto entries and existing
dictionary resources are unchanged.

Verified locally using Chromium 131 and the pinned model and language packs:
Simplified printed 你好 → Hello; Traditional printed 謝謝 → Thank you;
handwritten photo and actual pad strokes 你好 → Hello; airplane-mode simulated
offline reload after actual preparation → same recognition and translation.
Real camera-path tests used a Chromium fake camera and canvas MediaStream;
they verified capture, stream closure and scan recovery after a translation
failure. Existing real OCR and document tests passed (including English, Urdu,
Pashto, DOCX, PDF and pasted/picked files); the complex Nastaliq poster
remains imperfect and receives a review warning. The browser speech and
translation integration uses mocked recognition/translation results, not a
dialect accuracy test. The existing PWA share/install/offline test passed.

Typecheck, zero-warning lint, Jest (55 passed, one existing skip), 29 web
unit tests, 12 language-review tests, normal review ledger consistency,
core-dictionary verification, SQLite check and Android/iOS JS bundle
generation passed. Actual platform-signed builds and physical iOS/Android
camera/microphone/handwriting validation were not run. There are 920 draft
translation review records; the human-reviewed release gate is not claimed.
