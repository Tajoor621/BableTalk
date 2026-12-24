# Web camera / file and offline conversation follow-up

Web release: `20261224-12`, offline shell v21. This follows the import and
dictionary release documented in [WEB_IMPORTS.md](WEB_IMPORTS.md).

## Changes

- In addition to the existing system camera, photo and document pickers,
  the translator now has an explicit live camera preview with local capture
  to JPEG and OCR. It stops video tracks on capture, cancel, permission
  timeout, backgrounding, page exit and microphone use. A late permission
  response after cancellation is stopped instead of reopening the camera.
- A visible unfiltered system file picker accepts images, supported
  documents and recordings. Known extensions work even when the Files
  provider omits MIME. Drag/drop and pasted images are additional paths.
  File reading/transcription and OCR status is shown beside the controls.
  No file bytes are submitted to MyMemory. Existing import size and format
  limits still apply.
- Shared trilingual phrasebook: 340 canonical entries (+118), with 93
  explicit source-language variants for web lookup/search. Roman Urdu is
  limited to the listed variants, not a general transliteration system.
  The existing 1,350 Pashto and 7,286 Urdu Wiktionary/Kaikki entries remain
  intact and offline-cached. Dictionary meanings retain provenance and
  context warnings; no arbitrary word stitching for full translation.
- No unprepared local translation waits in the shared heavy-engine queue
  before reporting the missing model or offering dictionary meanings.
  Known phrases continue to bypass the queue.
- Visible web build number and reload link help users distinguish stale
  installed shells. The explicit MyMemory opt-in continues to reset at
  reload. No model pins, lock files, native database schema, licenses,
  dependency manifests or runtime requirements were changed.

## Verification

Local commands: TypeScript typecheck, ESLint with zero warnings, Jest (55
passed and one existing skip), SQLite check, all web module syntax checks,
24/24 web tests, and production Android and iOS JavaScript bundles passed.
Full native SDK builds/device tests were not run in this web-focused follow-up.
All 340 canonical entries are tested in all six
English/Urdu/Pashto directions. Tests use expected phrase data, not
independent linguistic certification.

Both Chromium integration suites passed using a scratch Chromium binary
and local HTTP server. `web/check-browser.py` covers independent text,
conversation and preparation jobs, rapid exact dictionary fallback during
a stalled model download, repeated recorder control and privacy opt-in
(mocked neural/remote speech and translation results), plus a real
offline service worker reload. `web/check-imports.py` covered a real
browser fake-device camera stream including capture, close, permission
denial and late stream cleanup, native file chooser, unfiltered picker,
drag/drop, paste, invalid input recovery, real PDF.js / DOCX extraction,
and actual Tesseract OCR. The OCR test read “Good morning”, “پانی” and
“اوبه” exactly on synthetic images. The restricted test host used a
TLS-enabled curl bridge for the actual pinned CDN files. Offline shell,
dictionary, preset conversation and text file import were also tested.

## Remaining validation and owner decisions

- Real iPhone/Android camera and photo picker permissions, Home Screen PWA
  behavior, HEIC decoding, offline OCR after browser eviction, and natural
  photos/dialect quality still need device tests. Browser host policies
  cannot be overridden by a PWA. In an embedded browser use Safari/Chrome;
  when HEIC decoding is unsupported, export JPEG/PNG or use live camera.
- Free access does not imply redistributable dictionary data. Investigated
  the [Open Pashto-English Dictionary](https://oped.univie.ac.at/),
  its [user manual](https://oped.univie.ac.at/downloads/user-manual-2025-10-31.pdf)
  and [record](https://doi.org/10.5281/zenodo.17487678). The project and
  XML link were verified, but the download/redistribution terms could not
  be verified from the inaccessible record; no OPED content was added.
  Retain attributed Wiktionary/Kaikki packs until a new source's data and
  reuse terms can both be verified. Curated phrases require native-speaker
  review for register, gender and regional variants.
- General free-form offline translation and local speech still require the
  prepared pinned models; the phrasebook is not a language model.

## Mixed print

Select the main source language. Mixed print is enabled by default for English with Urdu, and for Urdu, Arabic, Pashto or Persian with English on web. For single-language pages or limited storage, uncheck Mixed print. Prepare photo OCR again while connected after changing languages. The app serves the OCR engine and English, Urdu and Pashto models from its own site. Other languages still require a CDN on first use. Recognition runs on the device. Translation still uses the selected source and target.

The browser retries difficult layouts and checks line confidence and fragmented text. If a photo is flagged, inspect the editable text before tapping Translate. Continuous scanning skips unreliable frames. Android and iOS source supports mixed English with Urdu, Arabic or Pashto and checks for fragmented text. Verify on physical phones before release.

## Reading a poster

Enable **Select text area** before choosing a photo or capturing a still. Drag over the announcement, leaving logos and decorative illustrations outside the box. For white lettering on a blue or red band, select only that band and enable **Light text on a dark or colored background**. Tap **Read selection**. The selection is processed locally. Continuous scanning still uses the full frame.

For Urdu Nastaliq, verify the recognized words against the poster before using a translation. A confidence check can catch some errors but cannot verify the wording. The poster test uses browser-rendered text and a contrasting URL band, not an original photograph.

## Photo troubleshooting for build 20261224-12

Check the build number at the top of the translator. A website running an older release needs deployment before a reload will include the changes.

Photo reading and large offline model downloads share a queue to limit memory pressure on mobile devices. If a download is blocking recognition, choose **Cancel model preparation and read photo now**. Retry the download later. Preparing photo OCR or reading a photo once while online and under service worker control warms the offline cache. Browser storage eviction can require another download.

A low confidence warning pauses automatic translation. Review editable text and use Translate manually. Urdu Nastaliq may still have recognition errors even with a clear image.
