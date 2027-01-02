# BableTalk

**No more language barrier.**

BableTalk is a native Android and iOS face-to-face conversation assistant.
Two people share one phone, take turns, and read both languages before
anything is spoken aloud. After the speech and translation models are
prepared, conversation inference runs on the device. There is no account,
no API key, and no cloud speech or translation call in that path.

**Project page:** https://tajoor621.github.io/BableTalk/about.html

**App entry:** https://tajoor621.github.io/BableTalk/

**Web translator:** https://tajoor621.github.io/BableTalk/web/

<a href="https://tajoor621.github.io/BableTalk/"><img src="assets/og.png" alt="BableTalk. No more language barrier. On-device conversation for Android and iOS." width="720"></a>

> **Status.** Development build. The physical-device checklist has not been
> passed. Treat the app as a working native project for development testing.
> It is not a certified interpreter, and no published model score is claimed
> as this application's accuracy.

## Contents

- [What a conversation does](#what-a-conversation-does)
- [Translate window](#translate-window)
- [Languages](#languages)
- [Privacy](#privacy)
- [Name](#name)
- [Requirements](#requirements)
- [Setup](#setup)
- [Models](#models)
- [Android test build](#android-test-build)
- [Offline check](#offline-check)
- [iOS](#ios)
- [Arabic dialect pack](#arabic-dialect-pack)
- [Storage](#storage)
- [Audio route](#audio-route)
- [Qualification](#qualification)
- [References](#references)

## What a conversation does

- 16 kHz mono PCM16 capture, with Silero ONNX streaming voice detection.
  Conversation mode keeps speech as short as 128 ms so a brief yes or no
  can survive.
- Multilingual quantised Whisper base for English, Urdu, Arabic, and Chinese, plus
  experimental Pashto transcription.
- English, Urdu, Arabic, and Chinese translate with each other through on-device
  ML Kit. Conversation saves Pashto as an editable transcript. The Translate
  window additionally offers experimental Pashto speech-to-English.
- Speaker A and speaker B are explicit. The phone does not guess who spoke.
  Both people use the phone microphone, including while headphones are
  connected.
- Stop & translate, bilingual text, correct-and-retranslate, typed turns,
  sentence-by-sentence system speech, and an explicit Play control.
  Recording stops before playback, so the speaker is not fed back into
  recognition.
- The translation aimed at you can play through headphones. Your reply
  plays on the phone speaker. If the private route fails, the app returns
  an error. You can choose the phone speaker for your own listening.
- Sessions are stored in private SQLite, including a session interrupted
  by a call or by leaving the app. Export is an explicit JSON or text
  share. Deletion is explicit. Audio stays in memory and is not written
  as a recording.
- Speech models download and repair in the app from immutable URLs, with
  size and SHA-256 checks. Translation packs are prepared on Wi-Fi. The
  app lists installed voices and surfaces actionable errors.
- Optional MMS-LID-126 audio language identification, with top-k scores
  and conservative ambiguity handling. Choosing each speaker's language
  by hand works without it.
- Optional Arabic dialect candidates from a build-generated Nawah ONNX
  pack, a verified byte-level BPE tokenizer, and accumulated text from
  the same speaker.
- Source CI, plus native Android and iOS build workflows. Read the current
  Actions run for build results. A JavaScript bundle or a mocked test does
  not certify behaviour on a phone.

Use one language per turn, and correct recognition before playing a
translation. Short or mixed Urdu and Hindi can be ambiguous. Names,
amounts, dates, and negation need a person to confirm them. MMS scores are
uncalibrated model scores. A confident language mismatch holds the
translation for review. It leaves the session's language pair as you set it.

The optional MMS checkpoint is about one billion parameters and about
974 MB in the quantised ONNX pack. It stays optional so a normal turn is
not forced to carry that latency and memory cost. Its licence is
CC-BY-NC-4.0. Read that restriction before enabling or distributing it.

Urdu, Pashto, and English have no dialect classifier here. Arabic dialect
labels need enough text from the same speaker. The model card warns about
inputs shorter than about 25 words. The app keeps the original Arabic. It
does not rewrite a dialect into Modern Standard Arabic from a lookup table.
Colloquial Arabic may need a rephrase in Modern Standard Arabic, or a
correction of the recognised words.

Nawah is optional, and its accuracy on a phone is still unqualified.
Specialised Urdu or Arabic Whisper checkpoints, and MOSS or Kitten voices,
are not part of this build. The running baseline is multilingual Whisper
plus whatever matching system voice is installed.

## Translate window

From the home screen, select **Open Translate window** and choose the
source and target languages. Download the pair before going offline.
For voice, also install the multilingual speech model from Models.

| Input | How to use it | Availability |
| --- | --- | --- |
| Text | Type, paste, or open a UTF-8 text file up to 256 KiB. | Android and iOS |
| Photo | Take a photo or select an image, check the recognised text, and translate it. | Both platforms support English, Urdu, Arabic, Pashto, and both Chinese writing systems with bundled models. iOS tries Apple Vision first when available. |
| Recording | Select an audio file or video up to 10 minutes in a format the device can decode. The app reads its audio track. | Android and iOS |
| Live voice | Start microphone capture for the selected source language. | Android and iOS |
| Screen audio | Approve Android's screen-sharing prompt, then play media in an app that allows audio capture. Return to BabelTalk to read the transcript or stop capture. | Android 10 and later |

Translate supports 59 ML Kit text languages after Wi-Fi pair setup. Multilingual
Whisper input is enabled for 58 of the 60 catalog entries (except Esperanto
and Irish). New speech-language combinations have not completed physical
device acceptance. Photo input retains the established English, Urdu, Arabic,
Chinese and Pashto recognition set. The
Translate window also offers experimental Pashto speech to English using
multilingual Whisper. Pashto text translation and translation into Pashto
remain unavailable. Review names, numbers, and
negation before sharing. **Read aloud** uses an installed offline system
voice for the selected language. **Export text** opens the system share
sheet. The Translate window can swap languages, check/download an offline pair,
play at three speeds, copy, enlarge, export or pin a translation. Pinned
translations are kept in private SQLite and can be opened or removed.
The included offline phrasebook covers English, Urdu, Arabic, Chinese,
Pashto, Hindi and Spanish. Unpinned text is not kept when the window closes.

Screen audio translates eligible playback audio and displays the result
in the Translate window. It does not capture screen pixels, calls, or
audio from apps that block capture. On iOS, save a screen recording to Files and open it from **Recording**. The app uses a temporary WAV in private cache for imported
audio and deletes it after transcription. Live audio stays in memory.

### Chinese handwritten notes

Tap **Chinese note → English**, choose **Simplified** or **Traditional**,
and use **Read Chinese note** to open a photo. Review or correct the
recognised Chinese before translating. On first use, download the
Chinese–English translation pair over Wi-Fi. The photo engines are bundled
and operate offline. Android uses ML Kit Chinese OCR, and iOS uses Vision
when supported. The selected Tesseract model provides an offline fallback.
Clear handwriting, good lighting and a tightly framed image improve
recognition. Highly cursive or vertical notes need extra review.

In **Recording**, **Live voice**, or **Screen audio**, choose Chinese as the
source, then select Mandarin or Cantonese. Cantonese uses a separate
574 MB Whisper Large v3 Turbo download and the core voice activity model.
For development, use `python3 scripts/models.py download --cantonese`.
Cantonese output can contain colloquial wording that the general Chinese
text translator may misread. Other regional varieties have no dedicated
speech mode. The photo feature recognises writing and cannot infer the
writer's spoken variety.

### Device checks

After downloading models, switch to airplane mode and try text, a
printed photo, an imported recording, and live voice. Use at least one
English, Urdu, Arabic, and Chinese sample with a known reference, and check the
source and translation independently. Verify offline playback with an
installed voice and export only when requested. On Android, approve and
cancel the system capture prompt, then test permitted media playback and
stop from the Android screen-sharing controls. Use a local media file so
the airplane-mode check does not depend on streaming. The separate web
translator has online options that are off by default (except the explicit
browser speech action, which may use the browser vendor).

## Web translator

Open [BableTalk Web](https://tajoor621.github.io/BableTalk/web/) from any
modern browser. It is an independent progressive web app with text, photo
capture/import, speech dictation, local speech playback, pins, a preset
phrasebook and dictionary, and same-device turn-by-turn conversation and export.

- **Translate** (Automatic) uses a matching preset phrase or a prepared local
  engine by default. Online translation via MyMemory is off by default; check
  **Allow online translation by MyMemory** to opt in. Submitted text is sent to
  MyMemory when opted in and connected (unless a preset matches); the choice
  resets on reload. **Translate offline** never sends submitted text to MyMemory.
  Automatic voice translation is on by default and its mode defaults to offline; online consent is off.
  Select **M2M100 multilingual model** and **Prepare offline model** to load
  the pinned, quantized M2M100 model
  using Transformers.js and ONNX/WASM. It supports 100 languages, including
  Urdu and Pashto. Local inference stays in the browser; opted-in MyMemory has free-service limits.
- The model download is large (hundreds of MB), needs sufficient RAM/storage,
  and can be slow on mobile devices. After setup, try the same engine offline.
  Browser storage may be cleared or evicted; offline inference is not
  guaranteed just because the app shell is installed.
- **Camera / Photo** offers a live local camera preview and the system file picker; decodable images are
  orientation-corrected and resized locally before OCR. Choose the image language near the picker.
  Printed Chinese has separate Simplified and Traditional Tesseract packs;
  Chinese handwriting uses the pinned PaddleOCR PP-OCRv5 recognition model
  on clear horizontal lines (16.5 MB model plus runtime, prepared once online).
  See [Chinese handwriting](docs/CHINESE_HANDWRITING.md). The same recognizer is used
  for handwriting photos and drawn characters. Low-confidence text is editable
  and is not automatically translated. Photo translation has its own unchecked
  MyMemory consent, including when retrying extracted text.
  Prepare the selected source language pack online first. If an iPhone
  HEIC image will not decode, select a JPEG/PNG or set Camera Formats
  to Most Compatible. If an embedded browser blocks camera or file access,
  open the app in Safari or Chrome. Live preview closes on capture, cancellation
  and backgrounding. Continuous scanning reuses its OCR worker, keeps reading
  if offline translation is unavailable, and can stop without closing the preview.
  Imported text remains editable.
- **Document** imports UTF-8/UTF-16 text, CSV, Markdown, JSON, subtitles,
  selectable-text PDF (PDF.js 4.10.38, Apache-2.0; first-use library
  download) and DOCX (main document text). Scanned PDFs need Photo OCR;
  encrypted/legacy DOC files are not supported. Large text is divided
  into reviewable 4,000-character parts rather than silently truncated.
  More import options provides a visible unfiltered file picker, drag and drop,
  and pasting copied images; unsupported file types give a clear error.
  Text, photos, PDFs and DOCX are read locally; only explicitly opted-in
  translation sends submitted text to MyMemory.
- **Offline phrases & words:** 340 first-party English–Urdu–Pashto phrase/
  vocabulary entries, 240 Chinese entries mapped to those languages, and the
  original Arabic, Persian, Hindi and Spanish presets. Browse with independent
  language selectors, search in either language or English, and add phrases
  directly to a face-to-face conversation. Exact or punctuation-normalized complete sentences can
  be translated together if every sentence matches. The offline lookup
  packs contain 1,350 Pashto and 7,286 Urdu headword/POS entries adapted
  from English Wiktionary via Kaikki.org (CC BY-SA 4.0). Search in either
  direction with English; Urdu↔Pashto results linked through an English
  meaning are suggestions only. See [data attribution](web/dictionaries/ATTRIBUTION.html).
  When a full translation is unavailable for an exact dictionary headword,
  the translator shows possible word meanings, explicitly labelled.
  The additional 118 everyday entries cover questions, replies, errands, travel,
  shopping and work. The web translator also recognizes 123 curated common
  source-language variants (the original 93 plus 30 Traditional Chinese forms).
  The new Chinese phrases are drafts pending human linguistic review.
  Unprepared translation jobs do not wait behind a model
  download before offering dictionary lookup.
  Dictionaries are not a free-form grammar engine; review meaning, dialect
  and gender. No model download is required for the cached lookup packs.
- **Record & transcribe** and audio-file import use pinned local Whisper Tiny
  (smaller) or Base (higher accuracy) for up to 60 seconds; initial model
  preparation needs a connection. Stopping a recording starts transcription.
  Automatic translation of recognized text is on by default, with offline
  voice mode selected and all online consents off. To send recognized text to MyMemory, enable automatic
  voice translation, choose online voice mode and allow MyMemory.
  The button **Speak & translate (browser)** (or the corresponding
  conversation button) is the explicit gate for browser-managed recognition,
  independent of the MyMemory opt-in. Browser speech may send audio to the
  browser vendor if a local speech pack has not been prepared. Prepare a
  supported browser local speech pack if you want browser-local recognition;
  otherwise use local Whisper for local speech. Offline playback requires
  a matching installed local voice. Native BableTalk is preferable for
  recordings, screen audio and existing speech language support on mobile.
- **Face to face:** choose independent languages for A and B, record or type
  either speaker, and use the selected speaker direction when reviewing a transcript.
  Retry uses the original recording language and pair; a separate retry button uses the currently selected languages. Exact offline dictionary
  matches can be selected explicitly as possible word meanings, not sentence
  translations. Conversation MyMemory permission stays separate.
- The offline shell, phrasebook, dictionary and pins need no neural model. Pins are
  stored in browser local storage and can be removed. Conversation turns
  are in memory until exported. Do not store sensitive material on a shared
  device.
- This is a zero-paid-service architecture, not a guarantee of third-party
  download uptime, storage permanence, device compatibility or unlimited
  accuracy. No hosted multi-device conversation relay is provided.

Resources: [M2M100 model and MIT license](https://huggingface.co/facebook/m2m100_418M),
[pinned converted ONNX files](https://huggingface.co/Xenova/m2m100_418M/tree/9c374f0b7aca709787cea97b047bfbbd1559d177),
[Transformers.js](https://huggingface.co/docs/transformers.js),
[Tesseract.js](https://github.com/naptha/tesseract.js),
[Whisper tiny ONNX, Apache-2.0](https://huggingface.co/Xenova/whisper-tiny/tree/5332fcc35e32a33b86612b9a57a89be7906102b1),
[Chrome Translator API](https://developer.chrome.com/docs/ai/translator-api).
Prepared web models receive the selected text and produce translations on
the device. Opted-in MyMemory is a separate network path. Native ML Kit text
translation has a different 59-language catalog.

### Offline dictionary and vocabulary review

Open **Dictionary** on the web dashboard. Choose a lookup pair or **English definitions**. Search by typing, use **Record word** with local Whisper, or select text from the original, transcript or photo and press **Dictionary**. **Use this meaning** sends the selected entry back to Translate. Suggested spellings, possible inflections and visual captions are lookup aids. Full-sentence translation uses separate engines.

* The installed web app caches 19 expansion packs (about 13.4 MB compressed) alongside the earlier core dictionaries. These include WordNet definitions, CC-CEDICT Chinese, additional Persian, Arabic, Hindi and other Wiktionary extracts, and CLDR labels. Available examples and lexical relations vary by entry.
* Under **Offline library & sources**, choose **Prepare all additional packs** while connected, then verify **100/100** before disconnecting. The 81 extra WikDict and Wiktionary packs total about 41.5 MB and can also load on first lookup. Download requests identify the language pack. Search terms stay local. Browser storage can be evicted. A modern browser with gzip DecompressionStream and Web Crypto is required.
* The expansion contains 2,104,352 dictionary records across several formats, including English senses and bilingual translation groups. This is not a count of unique words. Another 188,071 localized caption and name records provide partial coverage. All 103 selectors have some lexical coverage with English or English definitions. Bosnian, Croatian and Serbian use a shared Serbo-Croatian lookup pack. Some packs are small, including 81 Northern Sotho translation groups. English has the widest pair coverage. See [data sources, limits and licences](web/dictionaries/library/README.md).
* Enter an integer or decimal with up to 15 digits on each side of the decimal point to read it in English and Persian. Fractional digits are read separately. Use a period or Arabic decimal mark and omit thousands separators.
* Save meanings into local folders, reveal flashcard answers and grade each review. **Export words** saves a JSON backup. **Restore words** merges cards without overwriting existing ones. Search history is opt-in and stores up to 30 submitted searches. Backups and history stay on the device unless explicitly shared. Voice playback uses available local system voices.
* Tested with Chromium, a simulated microphone for dictionary routing, actual dictionary files after an offline reload, file integrity checks and representative lookups. Language accuracy, voice availability and native device behavior need separate review. No account sync or proprietary third-party dictionary content is included.

## Languages

| Language | Speech | Translation |
| --- | --- | --- |
| English | Multilingual Whisper base | On-device, with Urdu and Arabic |
| Urdu | Multilingual Whisper base | On-device, with English and Arabic |
| Arabic | Multilingual Whisper base | On-device, with English and Urdu. Optional dialect candidate after enough same-speaker text. |
| Chinese | Mandarin in Conversation. Mandarin and experimental Cantonese in Translate. | Offline text translation through the Chinese model. |
| Pashto | Experimental transcription | Experimental speech to English in the Translate window. Text translation and translation into Pashto are unavailable. |

## Privacy

The following native-app privacy guarantees describe the installed Android
and iOS apps. The independent [web translator](#web-translator) can send
submitted text to MyMemory only after explicit opt-in, and browser-managed
speech may send audio to the browser vendor when explicitly started without
a prepared local speech pack. Model/library downloads require a connection
but do not upload the user’s transcript.

The schema is created by `src/storage/sessions.ts` through native SQLite.
SQL values are parameterised, and writes are serialised. A crash can leave
an open session and a pending utterance. Those remain visible in saved
history.

Android backup is disabled. iOS stores the database in an Application
Support folder excluded from backup with `NSFileProtectionComplete` on
the directory, database and existing SQLite sidecars. The database cannot
be read while the device is locked; return to the app after unlocking.
The app already stops recording in the background. Temporary iOS export
and camera OCR files also use complete file protection; locking the device
can interrupt work or sharing until it is unlocked. The app does not add
its own database encryption. Protect the device with a screen lock. Conversation audio stays in memory. The most recent 500 turns are shown during a
session. The database retains the session record. The saved-session list
shows the latest 200. Only an explicit Export action opens the system
share sheet. Android exports are swept at module initialization and before
the next export, not while a chooser is open. Camera captures are removed
when recognition finishes or fails, and stale camera files are swept when
the module starts. See [native data checks](docs/NATIVE_DATA_CHECKS.md).

Ask both people before recording or saving their words.

## Name

The repository, this project page, and the product name are BableTalk.
The installed label, the npm package, and the application id still use the
earlier spelling BabelTalk (`com.babeltalk`). The Android development-test
artifact keeps that spelling in its name:
`BabelTalk-Android-development-test-debug-signed`.

## Requirements

- Node 22.11 or newer, npm, and Python 3.10 or newer
- Android: JDK 17, SDK and build-tools 36, NDK 27.1.12297006, CMake 3.22.1
- iOS: macOS, a compatible Xcode, CocoaPods, and iOS 16 or newer

Application id: `com.babeltalk`.

The GitHub Pages entry opens the browser translator directly; the project
information remains available at about.html. The native conversation
engine and screen-audio capture remain native modules.

## Setup

```sh
npm ci
node scripts/check-native-patches.cjs
npm run typecheck
npm run lint -- --max-warnings=0
npm test
python3 scripts/fetch_ocr.py
npm run android
# On macOS:
cd ios
pod install
cd ..
npm run ios
```

Open Models, download the speech models (about 62 MB: Silero plus
multilingual Whisper base, quantised), select the two languages, and
prepare the pair on Wi-Fi. For typed conversations, preparing the pair is enough.
ML Kit manages translation-model integrity
through its SDK. Those weights are not part of the open speech-model lock.
Playback needs a matching system voice. The translated text stays on screen
when a voice is missing. There is no speech-synthesis service key. Check
voice availability in airplane mode.

`npm ci` applies the reviewed compatibility changes in
`scripts/native-compat.cjs`: Gradle namespaces, pinned native ONNX Runtime,
telemetry opt-out, explicit phone-input selection, exact PCM byte counts,
and awaited capture shutdown. The input adapter is pinned. Review those
patches before changing dependency versions. Every replacement is checked;
postinstall and CI fail on an unexpected layout. For production Android
release signing, set the four private Gradle properties or environment
variables described in [Android test build](#android-test-build). Never
commit the signing file or passwords.

## Models

```sh
npm run models:download
python3 scripts/models.py verify
npm run models:android
# Optional, about 974 MB extra, non-commercial MMS licence:
python3 scripts/models.py download --mms
python3 scripts/models.py install-android --mms
```

Android `run-as` installation needs a debuggable build. Models go in the
app's private `files/models` directory. For an iOS development container,
use Xcode Devices and Simulators and place verified weights in
`AppData/Documents/models`. A booted simulator container can be located with:

```sh
xcrun simctl get_app_container booted com.babeltalk data
```

Most people should use the in-app downloader instead. The app checks each
pinned model's size and SHA-256 before its first load in a process. A
successful verification is reused only while the private path, size and
modification time remain unchanged. Repairs invalidate that result, and
a fresh process always verifies again. A mismatch is never cached.

MMS is already ONNX in the pinned Xenova pack. Silero is already ONNX.
Whisper is already GGML quantised. Those locked files do not need a
conversion step. The original English-only model remains supported by the
pipeline default and by the developer model installer.

## Android test build

For an independent Android test build with embedded JavaScript, fetch the
pinned Tesseract photo models from the project root first.

```sh
python3 scripts/fetch_ocr.py
cd android
./gradlew assembleRelease -PallowDebugSigning=true -PreactNativeArchitectures=arm64-v8a
adb install -r app/build/outputs/apk/release/app-release.apk
```

The explicit `-PallowDebugSigning=true` flag uses the public template debug
key for a **development-test APK only**. Debug and offlineQa also use that
key. Actions uploads `BabelTalk-Android-development-test-debug-signed` when
the native workflow succeeds (retained seven days). Never distribute it as
a production release.

For a production release, create and securely retain your own signing
keystore. Supply the following values from environment variables or private
Gradle properties (for example in your user-level `~/.gradle/gradle.properties`;
do not put them in this repository or share them in logs):

- `BABELTALK_RELEASE_STORE_FILE` — absolute path to your private keystore
- `BABELTALK_RELEASE_STORE_PASSWORD`
- `BABELTALK_RELEASE_KEY_ALIAS`
- `BABELTALK_RELEASE_KEY_PASSWORD`

From `android/`, run `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon`
**without** the debug-signing flag. Missing credentials fail release
packaging with a descriptive message. Complete privacy, licence and device
qualification before public distribution. The committed template debug
keystore remains; removing it from Git history is an owner decision.

## Offline check

The `offlineQa` variant removes the Android `INTERNET` permission and is
debuggable, so speech weights can be preloaded with `npm run models:android`.
Prepare ML Kit translation packs before a network-denied test. A normal
release still allows the explicit first-run model downloads.

The inference path does not call a model downloader or a cloud translator.
SDK operational metadata is covered by Google's SDK terms. The app does not
pass a transcript to a network translation endpoint. Confirm the network
behaviour during device qualification. The separate web translator has
MyMemory and automatic voice translation off by default; browser-managed
speech is available only through an explicit button press.

## iOS

On a Mac, install pods and run the app with the commands in
[Setup](#setup). The native workflow builds an unsigned iOS binary
(`CODE_SIGNING_ALLOWED=NO`) in Release configuration. CI checks that the
application contains its JavaScript bundle and OCR model files. The ONNX Runtime C 1.24.3
CocoaPod uses a checksum-pinned mirror because its original download host
fails certificate validation. See docs/VALIDATION.md for provenance. Install on a
physical iPhone using Xcode and your development signing team.

## Arabic dialect pack

Native CI generates and bundles the pinned Apache-2.0 Nawah model. It does
not execute the model repository's Python. The licence text shipped with
that preparation is `docs/licenses/Nawah-Apache-2.0.txt`. Locally, before a
native build, generate the same pack with:

```sh
python3 -m pip install torch==2.6.0 --index-url https://download.pytorch.org/whl/cpu
python3 -m pip install transformers==4.49.0 onnx==1.17.0 onnxruntime==1.24.3
python3 scripts/export_nawah.py
npm test -- bpe
```

The script checks source hashes, reconstructs the mean-pooling classifier,
compares ONNX and PyTorch logits, and writes `generated-assets/nawah`. The
mobile tokenizer is tested against reference token ids. Model weights stay
out of git. Enable Arabic dialect candidates in Models. A missing or corrupt
pack shows a warning and leaves translation available.

Labels require at least 25 words from the same speaker, a model score of at
least 0.8, and a top-two margin of at least 0.2. Those thresholds are
provisional. They are not an independent accuracy calibration. Urdu and
Pashto do not receive dialect labels.

ONNX telemetry is disabled at process startup and before the native
environment is created. The Python conversion opts out before importing the
runtime.

## Storage

See [Privacy](#privacy). Saved history remains the place to recover a
session that was open when the app was interrupted.

## Audio route

The phone microphone is requested and checked for both turns, including
while headphones are connected. Native start and stop are awaited. The
screen stays awake only while a session is active. The build does not assume
two simultaneous physical inputs. Android 12 and newer can select a
communication device. Android 7 through 11 in this build support explicit
wired output. Legacy Bluetooth routing still needs device-specific work.
iOS uses `AVAudioSession` output overrides and checks that the private
output exists.

The app stops recording when it is backgrounded or interrupted. Worth
exercising on a device: phone calls, screen locks, unplugging a headset,
Bluetooth changes, rapid taps, and low memory. A wait under three seconds,
and a one-hour session, are targets. They are not measured results. Pashto
speech quality is experimental. Do not substitute a model paper's word-error
rate for a conversation on this app.

## Qualification

Follow `docs/DEVICE_ACCEPTANCE.md` on a physical Android phone and on an
iPhone before calling a capability device-qualified. `docs/VALIDATION.md`
records which development checks have been run and which have not.

Source verification:

```sh
npm ci
npm run typecheck
npm run lint -- --max-warnings=0
npm test
```

## References

- https://developers.google.com/ml-kit/language/translation/android
- https://developers.google.com/ml-kit/language/translation/ios
- https://developers.google.com/ml-kit/language/translation/translation-language-support
- https://huggingface.co/facebook/mms-lid-126
- https://huggingface.co/Xenova/mms-lid-126
- https://huggingface.co/oddadmix/Nawah-Dialect-BERT-6M
- https://github.com/mybigday/whisper.rn
- https://github.com/snakers4/silero-vad
- https://huggingface.co/ggerganov/whisper.cpp

ML Kit and system speech are the on-device engines in this build. They are
practical mobile components. They are not a Python or LibreTranslate server,
and the app does not bridge a transcript to a laptop or a LAN service.

## Licence

This repository does not include a licence file. Publishing the source does
not, by itself, grant a licence to reuse it. Bundled and downloaded models
keep the terms named in the lock files and in the sections above.

## Installed web app · 20270102-2

[Dashboard audit and verification](docs/WEB_DASHBOARD_AUDIT.md)

Install from https://tajoor621.github.io/BableTalk/ over HTTPS. The root and web entry points serve the same translator. The web app includes local OCR assets for English, Urdu and Pashto. Read one photo while connected before testing offline. Complex Nastaliq lettering needs human review.

Where the OS supports them, use the app shortcuts, open one image, PDF or text file, or share a short message or one file into the app. Shared files take precedence over accompanying text. The service worker hands off shared content in memory for up to one minute. The file picker and paste remain available. Notes are saved explicitly in local browser storage. Delete a saved note on shared devices. Browser speech and opt-in online translation can use external services.

Supported custom links are `web+babletalk:translate`, `web+babletalk:conversation` and `web+babletalk:phrases`. The travel phrase widget, Edge side panel, tabbed mode, new-note shortcut and desktop title bar depend on platform support. Unsupported modes fall back to the standalone app. There is no push server or scheduled background download.

With the repository mounted at /BableTalk/ on localhost port 8765, run `python3 web/check-pwa.py` with Playwright Chromium. Use --capture to regenerate screenshots from the app. Set CHROMIUM_EXECUTABLE for a system browser.
