# BableTalk translation features

The [Google Translate iOS listing](https://apps.apple.com/ae/app/google-translate/id414706506) describes nine feature categories. This is the implementation status for this source revision. Language coverage and device support differ.

| Feature | Mobile web | Android and iOS source |
| --- | --- | --- |
| Type to translate | Phrasebook, prepared models or opt-in MyMemory | Download a supported ML Kit pair |
| Offline | Cached phrases and prepared models | Install the selected language pair and speech models |
| Instant camera | Periodic OCR captions, no spatial overlay | Single captures only |
| Photos | Camera, file picker or paste, with automatic first-part translation | Capture or import and translate supported pairs |
| Dictation | Local Whisper or browser speech | Recording or Live voice |
| Conversation | Select the speaker per turn and optionally rotate the latest translation | Same interaction, with model setup on the conversation screen |
| Transcribe | Live browser recognition in sessions of up to about a minute | Live voice segments |
| Handwriting | Experimental printed-letter OCR on a drawing pad | No dedicated drawing pad |
| Phrasebook | Pin translations on the device | Saved entries in the translation window |

## Device acceptance checks

Use a physical iPhone and Android phone. For native builds follow the README asset preparation steps, including scripts/fetch_ocr.py. For the web app use HTTPS in Safari and Chrome.

1. Choose English to Urdu. Photograph and import a high-contrast “Thank you” sample separately. Confirm editable English and a translation. Repeat after denying and restoring camera access.
2. Install the translation pair and speech models. Speak an English turn and an Urdu reply, review both transcripts, rotate the latest result, then repeat in airplane mode.
3. On web, test camera scanning, close it and confirm the camera indicator turns off. Write clear block letters on the pad. Verify the recognized text before using the result.
4. Disable online translation and check unavailable-model feedback. Enable only the desired online option and verify it resets on reload. Browser speech may use an external speech service.
