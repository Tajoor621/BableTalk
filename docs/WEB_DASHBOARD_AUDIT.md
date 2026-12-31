# BableTalk web audit · 20261231-1

Scope covers the GitHub Pages root and /web/ app including its installed PWA. Native builds have separate code. The browser lists 103 languages. M2M100 supports 100 tags, Whisper 85 and printed OCR 82. The source and target selections determine what can run. Devices supply their own speech voices and browser translation pairs.

## Findings and fixes

| Area | Failure or confusing behavior | Change and remaining constraint |
| --- | --- | --- |
| Dashboard | Import settings pushed Translate far down the page. Links from the root could resolve under /web/ and reload the app. | The large Translate toggle keeps both editors together. Six shortcuts stay on the current page. Tests check entry-point parity and draft retention. |
| Language selection | The phrasebook substituted English or Urdu for an unsupported selection. | Keep the requested language and show empty coverage. The dictionary covers English, Urdu, Pashto, Persian and Arabic. |
| Model setup | Automatic mode overlooked a browser translator installed outside BableTalk. Unsupported pairs could start a large M2M100 download. | Query built-in availability without starting a download. Validate pairs before preparing. Model history reflects preparation, not a guarantee that browser storage still contains the files. |
| Online translation | The earlier CI speech test transcribed correctly and failed on MyMemory HTTP 429. Long documents shared a 35-second deadline. | Give each request its own timeout. Reuse an identical line within a request and fall back to an available local engine. Without one, preserve the transcript and show the quota error. Online access remains opt-in. |
| Speech and conversation | Live dictation could submit a final segment twice. Opening saved work during a recording could leave the microphone active. | Track submissions and cancel the active main capture before restoring a saved result. Browser speech may use a vendor service. |
| Camera and PDFs | Photo permission differed from the text checkbox. Scanned PDF pages dropped OCR confidence information. | Show the applicable permission and list uncertain or blank scanned pages. Pages containing selectable text use PDF text extraction. A page containing both text and scanned images may need manual cropping. |
| Documents | Swapping languages could discard all imported parts. Repeated lines consumed quota. | Keep imported source parts on swap, clear stale results and allow another translation. Exports are plain text. |
| Accuracy | Real English-to-Urdu M2M100 output introduced Thursday for “tomorrow”. A cropped Urdu poster also yielded incorrect words. | Flag changes to recognized weekday names, digits and unchanged text. These are review hints with possible false positives. Low-confidence photos still require review. No general semantic verification is available. |

## Evidence

- Run `node --test web/check-web.mjs` and the language-review and core-dictionary suites. The language review inventory contains 920 draft translations and zero marked reviewed. Automated checks validate structure and behavior. Independent bilingual review is still needed.
- Serve the repository under /BableTalk/ on port 8765. Run the Chromium checks in web/check-browser.py, check-imports.py, check-chinese.py and check-pwa.py. The browser test mocks remote engines and uses simulated media. Import and Chinese tests run actual OCR and PDF extraction. Fixtures include mixed print, Chinese strokes, English, Pashto and Urdu, an interrupted 500-line document and offline reloads.
- Additional Chromium checks used 320, 390, 768, 810 and 1280 pixel widths, a simulated HTTP 429 with an available browser engine, real Whisper Tiny and Base with the public-domain English recording from check-real-speech.py, live MyMemory Urdu output, and actual M2M100 inference. The synthetic espeak-ng fixture was not run locally.
- Physical phones, regional accents, difficult handwriting, untested language pairs, storage eviction and future provider availability remain device or service dependent. Verify names, dates, amounts and instructions before relying on a translation.
