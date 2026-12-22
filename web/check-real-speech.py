"""Real Whisper smoke test: no worker/model mocking; use a synthetic voice fixture."""
import os
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

with tempfile.TemporaryDirectory() as tmp:
    wav = Path(tmp) / 'speech.wav'
    subprocess.run(['espeak-ng', '-v', 'en-us', '-s', '135', '-w', str(wav),
                    'Good morning. This is a test of speech recognition.'], check=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),
                                     headless=True, args=['--no-sandbox'])
        context = browser.new_context()
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto('http://127.0.0.1:8765/BableTalk/')
        expect(page.locator('#source')).to_have_value('en')
        page.locator('#auto-voice-translation').uncheck()
        page.locator('#speech-engine').select_option('tiny')
        page.locator('#recording').set_input_files(str(wav))
        page.wait_for_function(
            "document.querySelector('#input').value.trim() || document.querySelector('#status').classList.contains('error')",
            timeout=300000)
        transcript = page.locator('#input').input_value().lower()
        status = page.locator('#status').inner_text()
        assert 'test' in transcript and ('morning' in transcript or 'recognition' in transcript), (transcript, status)
        assert not errors, errors
        print('PASS: real Whisper Tiny audio decoding and inference:', transcript)
        # Repeated inference with the already loaded model, no page refresh.
        page.locator('#clear').click()
        page.locator('#recording').set_input_files(str(wav))
        page.wait_for_function(
            "document.querySelector('#input').value.trim() || document.querySelector('#status').classList.contains('error')",
            timeout=120000)
        again = page.locator('#input').input_value().lower()
        assert 'test' in again, (again, page.locator('#status').inner_text())
        print('PASS: real repeated transcription:', again)
        browser.close()
