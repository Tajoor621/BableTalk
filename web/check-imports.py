"""Real browser file-picker, local OCR and document import integration.
Run with local server rooted at /BableTalk/. Real Tesseract/PDF.js, no mock
recognition or extraction. Optional curl bridge for a restricted test host
uses the exact CDN bytes (TLS remains enabled).
"""
import base64
import hashlib
import io
import os
from pathlib import Path
import subprocess
import zipfile
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

URL = 'http://127.0.0.1:8765/BableTalk/'
CACHE = Path('/tmp/babletalk-cdn-test')
MIMES = {'.mjs': 'text/javascript', '.js': 'text/javascript',
         '.wasm': 'application/wasm', '.gz': 'application/gzip',
         '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream'}


def fixture_pdf():
    stream = b'BT /F1 32 Tf 72 700 Td (Good morning) Tj ET'
    objects = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        b'<< /Length ' + str(len(stream)).encode() + b' >>\nstream\n' + stream + b'\nendstream',
    ]
    pdf = b'%PDF-1.4\n'
    offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf += str(i).encode()+b' 0 obj\n'+obj+b'\nendobj\n'
    xref = len(pdf)
    pdf += b'xref\n0 6\n0000000000 65535 f \n'
    for n in offsets[1:]:
        pdf += f'{n:010} 00000 n \n'.encode()
    return pdf+b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+str(xref).encode()+b'\n%%EOF\n'


def fixture_docx():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>آپ کا نام کیا ہے؟</w:t></w:r></w:p></w:body></w:document>')
    return buffer.getvalue()


def route_cdn(route):
    url = route.request.url
    CACHE.mkdir(exist_ok=True)
    path = CACHE / hashlib.sha256(url.encode()).hexdigest()
    if not path.exists():
        subprocess.run(['curl', '--fail', '--location', '--silent', '--show-error',
                        '--max-time', '80', url, '-o', str(path)], check=True)
    suffix = Path(urlsplit(url).path).suffix
    route.fulfill(body=path.read_bytes(), content_type=MIMES.get(suffix, 'application/octet-stream'),
                  headers={'Access-Control-Allow-Origin': '*'})


def upload(page, control, name, mime, contents):
    # Click the real input, verify that the browser opened the picker, then supply
    # a test fixture instead of accessing any user files.
    with page.expect_file_chooser() as chooser:
        page.locator('#'+control).click()
    chooser.value.set_files({'name': name, 'mimeType': mime, 'buffer': contents})


def image_bytes(page, text, rtl=False):
    data = page.evaluate("""({text,rtl})=>{
      const c=document.createElement('canvas');c.width=1500;c.height=320;
      const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,c.width,c.height);
      x.fillStyle='black';x.font=rtl?'100px "Noto Naskh Arabic", serif':'100px sans-serif';
      x.direction=rtl?'rtl':'ltr';x.textAlign='center';x.textBaseline='middle';
      x.fillText(text,750,160);return c.toDataURL('image/jpeg',.96).split(',')[1];
    }""", {'text': text, 'rtl': rtl})
    return base64.b64decode(data)


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),
      headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(viewport={'width':390,'height':844}, service_workers='block')
    if os.environ.get('BABLETALK_TEST_CURL_CDN'):
        ctx.route('https://cdn.jsdelivr.net/npm/**', route_cdn)
    page=ctx.new_page()
    errors=[]
    requests=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('request',lambda req:requests.append(req.url))
    page.goto(URL)
    expect(page.locator('#phrase-count')).to_contain_text('222 offline entries')
    upload(page,'document','hello.txt','text/plain','Good morning'.encode())
    expect(page.locator('#input')).to_have_value('Good morning')
    page.locator('#translate-offline').click()
    expect(page.locator('#output')).to_have_value('صبح بخیر')
    # Retry same filename and confirm unsupported/bad file does not poison the next import.
    upload(page,'document','broken.txt','text/plain',b'\xff\xff\xff')
    expect(page.locator('#import-status')).to_contain_text('not valid')
    upload(page,'document','hello.txt','text/plain','Hello'.encode())
    expect(page.locator('#input')).to_have_value('Hello')
    long_text='Good morning.\n'*500
    upload(page,'document','long.txt','text/plain',long_text.encode())
    expect(page.locator('#import-pages')).to_be_visible()
    first=page.locator('#input').input_value()
    page.locator('#import-next').click()
    assert page.locator('#input').input_value() != first or page.locator('#import-page-label').inner_text()=='Part 2 of 2'
    page.locator('#import-prev').click()
    expect(page.locator('#input')).to_have_value(first)
    page.locator('#source').select_option('ur')
    page.locator('#target').select_option('ps')
    upload(page,'document','message.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document',fixture_docx())
    expect(page.locator('#input')).to_have_value('آپ کا نام کیا ہے؟')
    page.locator('#translate-offline').click()
    expect(page.locator('#output')).to_have_value('ستاسو نوم څه دی؟')
    page.locator('#source').select_option('en')
    upload(page,'document','message.pdf','application/pdf',fixture_pdf())
    expect(page.locator('#input')).to_have_value('Good morning',timeout=90000)
    page.locator('#translate-offline').click()
    expect(page.locator('#output')).to_have_value('سهار مو پخیر')
    # A corrupted photo must fail and a valid file must work immediately after.
    upload(page,'photo','broken.jpg','image/jpeg',b'not an image')
    expect(page.locator('#import-status')).to_contain_text('photo format cannot be decoded',timeout=35000)
    jpg=image_bytes(page,'Good morning')
    upload(page,'photo','greeting.jpg','image/jpeg',jpg)
    expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=180000)
    expect(page.locator('#input')).to_have_value('Good morning')
    page.locator('#translate-offline').click()
    expect(page.locator('#output')).to_have_value('سهار مو پخیر')
    upload(page,'camera','greeting-camera.jpg','image/jpeg',jpg)
    expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=180000)
    expect(page.locator('#input')).to_have_value('Good morning')
    # OCR with the actual priority language packs, not simulated translations.
    for tag,text in [('ur','پانی'),('ps','اوبه')]:
        page.locator('#source').select_option(tag)
        page.locator('#target').select_option('en')
        upload(page,'photo',tag+'.jpg','image/jpeg',image_bytes(page,text,True))
        expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=180000)
        actual=page.locator('#input').input_value()
        print(f'{tag} real OCR diagnostic: {actual!r} (sample {text!r})',flush=True)
        assert actual.strip(),actual
    assert not [u for u in requests if 'mymemory.translated.net' in u]
    assert not errors,errors
    print('PASS: real system file pickers, UTF text and DOCX, actual PDF.js extraction, real English/Urdu/Pashto Tesseract OCR and camera-picker path, recovery and local-only translation.',flush=True)
    ctx.close()
    ctx=browser.new_context()
    page=ctx.new_page()
    page.goto(URL)
    page.wait_for_function('navigator.serviceWorker.controller !== null',timeout=20000)
    ctx.set_offline(True);page.reload()
    expect(page.locator('#phrase-count')).to_contain_text('222 offline entries')
    page.locator('#target').select_option('ps')
    page.locator('#input').fill('Good morning. How are you?')
    page.locator('#translate-offline').click()
    expect(page.locator('#output')).to_have_value('سهار مو پخیر تاسو څنګه یاست؟')
    page.locator('#turn-target').select_option('ps')
    page.locator('#turn-input').fill('Where is the airport?')
    page.locator('#turn-offline').click()
    expect(page.locator('#turns .entry').last).to_contain_text('هوايي ډګر چېرته دی؟')
    page.locator('#input').fill('illumination')
    page.locator('#translate-offline').click()
    expect(page.locator('#status')).to_contain_text('Offline dictionary')
    assert 'چراغ' in page.locator('#output').input_value()
    page.locator('#dictionary-search').fill('book')
    expect(page.locator('#dictionary-results .entry').filter(has_text='کتاب').first).to_be_visible(timeout=20000)
    upload(page,'document','offline.txt','text/plain','Good morning'.encode())
    expect(page.locator('#input')).to_have_value('Good morning')
    print('PASS: offline shell, expanded phrase and dictionary lookup, conversation and document import after a real service-worker reload.',flush=True)
    browser.close()
