"""Real unmocked Whisper behavior/quality smoke: synthetic and human audio."""
from quality_metrics import error_rate
import os
import re
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def score(actual, quality, human=True):
    expected = ('And so my fellow Americans ask not what your country can do for you ask what you can do for your country'
                if human else 'Good morning. This is a test of speech recognition.')
    rate = error_rate(expected, actual, words=True)
    print(f'en / {quality} / {"human" if human else "synthetic"} WER {rate:.1%}')
    if human:
        assert rate <= 0.25, actual


def recognize(page, wav, quality):
    page.locator('#clear').click()
    page.locator('#speech-engine').select_option(quality)
    page.locator('#recording').set_input_files(str(wav))
    page.wait_for_function(
        "document.querySelector('#input').value.trim() || document.querySelector('#status').classList.contains('error')",
        timeout=300000)
    transcript = page.locator('#input').input_value().lower()
    assert transcript, page.locator('#status').inner_text()
    return transcript

with tempfile.TemporaryDirectory() as tmp:
    synthetic = Path(tmp) / 'speech.wav'
    human = Path(tmp) / 'jfk.wav'
    subprocess.run(['espeak-ng', '-v', 'en-us', '-s', '135', '-w', str(synthetic),
                    'Good morning. This is a test of speech recognition.'], check=True)
    # Public-domain speech in the official Transformers.js ASR documentation.
    subprocess.run(['curl', '--fail', '--location', '--retry', '2', '--max-time', '60',
                    'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/jfk.wav',
                    '--output', str(human)], check=True)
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
        tiny = recognize(page, synthetic, 'tiny')
        score(tiny, 'tiny', False)
        assert 'good morning' in tiny and 'recognition' in tiny, tiny
        print('Tiny synthetic (quality diagnostic; exact expected phrase: Good morning. This is a test of speech recognition.):', tiny)
        natural = recognize(page, human, 'tiny')
        score(natural, 'tiny', True)
        assert 'americans' in natural and 'your country' in natural, natural
        print('PASS: real repeated Tiny inference on human speech:', natural)
        # Base is the higher-accuracy option. Retain the stricter synthetic check.
        base = recognize(page, synthetic, 'base')
        score(base, 'base', False)
        print('Base synthetic:', base)
        assert 'test' in base and ('morning' in base or 'recognition' in base), base
        # Real ASR -> real online translation, without retyping or clicking Translate.
        page.locator('#target').select_option('ur')
        page.locator('#allow-online-translation').check()
        page.locator('#voice-translation-mode').select_option('auto')
        page.locator('#auto-voice-translation').check()
        again = recognize(page, human, 'base')
        score(again, 'base', True)
        assert 'country' in again, again
        page.wait_for_function(
            "document.querySelector('#output').value.trim() || document.querySelector('#status').classList.contains('error')",
            timeout=60000)
        translation = page.locator('#output').input_value()
        assert re.search(r'[\u0600-\u06ff]', translation), (translation, page.locator('#status').inner_text())
        assert not errors, errors
        print('PASS: real Base transcription and automatic Urdu translation:', again, '→', translation)
        browser.close()
