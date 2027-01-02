"""Real browser file-picker, local OCR and document import integration.
Run with local server rooted at /BableTalk/. Real Tesseract/PDF.js, no mock
recognition or extraction. Optional curl bridge for a restricted test host
uses the exact CDN bytes (TLS remains enabled).
"""
from quality_metrics import error_rate
import base64
import re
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


def fixture_pdf(scan=None):
    stream = b'BT /F1 32 Tf 72 700 Td (Good morning) Tj ET'
    objects = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        b'<< /Length ' + str(len(stream)).encode() + b' >>\nstream\n' + stream + b'\nendstream',
    ]
    if scan:
        stream = b'q 600 0 0 128 6 500 cm /Photo Do Q'
        objects[2] = objects[2].replace(b'/Font << /F1', b'/XObject << /Photo')
        objects[3] = (b'<< /Type /XObject /Subtype /Image /Width 1500 /Height 320 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '
                      + str(len(scan)).encode()+b' >>\nstream\n'+scan+b'\nendstream')
        objects[4] = b'<< /Length '+str(len(stream)).encode()+b' >>\nstream\n'+stream+b'\nendstream'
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
      headless=True,args=['--no-sandbox','--disable-dev-shm-usage',
                          '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    ctx=browser.new_context(viewport={'width':390,'height':844}, service_workers='block', permissions=['camera'])
    if os.environ.get('BABLETALK_TEST_CURL_CDN'):
        ctx.route('https://cdn.jsdelivr.net/npm/**', route_cdn)
    page=ctx.new_page()
    errors=[]
    requests=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('request',lambda req:requests.append(req.url))
    page.goto(URL)
    expect(page.locator('#phrase-count')).to_contain_text('340 offline entries')
    expect(page.locator('#build-version')).to_have_text('20270102-2')
    # The native visible, unfiltered picker accepts files without a declared MIME.
    page.locator('#import-options summary').click()
    upload(page,'any-file','from-files.txt','','Where shall we meet?'.encode())
    expect(page.locator('#input')).to_have_value('Where shall we meet?')
    page.locator('#translate-offline').click()
    expect(page.locator('#output')).to_have_value('ہم کہاں ملیں؟')
    upload(page,'any-file','invalid.exe','application/octet-stream',b'binary')
    expect(page.locator('#import-status')).to_contain_text('Unsupported file type')
    page.locator('#file-drop').evaluate("(el)=>{const dt=new DataTransfer();dt.items.add(new File(['Good morning'],'dropped.txt',{type:'text/plain'}));el.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));}")
    expect(page.locator('#input')).to_have_value('Good morning')
    # Actual getUserMedia stream (Chromium's fake device), not a mocked API.
    page.locator('#live-camera').click()
    expect(page.locator('#camera-capture')).to_be_enabled(timeout=20000)
    page.wait_for_function("document.querySelector('#camera-video').videoWidth > 0")
    page.evaluate("window.testCameraTrack=document.querySelector('#camera-video').srcObject.getVideoTracks()[0]")
    page.locator('#camera-close').click()
    expect(page.locator('#camera-panel')).to_be_hidden()
    assert page.evaluate("window.testCameraTrack.readyState==='ended'")
    # Denied permission is visible, and retry with a late permission response
    # cannot leak a camera stream after the user closes the panel.
    page.evaluate("()=>{window.realGUM=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('denied','NotAllowedError'));}")
    page.locator('#live-camera').click()
    expect(page.locator('#import-status')).to_contain_text('permission denied')
    expect(page.locator('#camera-panel')).to_be_hidden()
    page.evaluate("()=>{navigator.mediaDevices.getUserMedia=async opts=>{await new Promise(r=>setTimeout(r,500)); const stream=await window.realGUM(opts);window.lateTrack=stream.getVideoTracks()[0];return stream;};}")
    page.locator('#live-camera').click()
    page.locator('#camera-close').click()
    page.wait_for_function("window.lateTrack?.readyState==='ended'",timeout=10000)
    expect(page.locator('#camera-panel')).to_be_hidden()
    page.evaluate("()=>{navigator.mediaDevices.getUserMedia=window.realGUM;}")
    page.locator('#live-camera').click()
    expect(page.locator('#camera-capture')).to_be_enabled(timeout=20000)
    page.wait_for_function("document.querySelector('#camera-video').videoWidth > 0")
    page.evaluate("window.testCameraTrack=document.querySelector('#camera-video').srcObject.getVideoTracks()[0]")
    page.locator('#camera-capture').click()
    expect(page.locator('#camera-panel')).to_be_hidden()
    assert page.evaluate("window.testCameraTrack.readyState==='ended'")
    # Fake video need not contain readable text; verify it reaches the real OCR.
    page.wait_for_function("['Reading photo text','Photo text recognized','No readable text found'].some(s=>document.querySelector('#import-status').textContent.includes(s))",timeout=180000)
    # A new document cancels this main job without leaving the camera running.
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
    last=page.locator('#input').input_value()
    page.locator('#input').fill('Unknown sentence 78524')
    page.locator('#import-prev').click()
    expect(page.locator('#input')).to_have_value(first)
    page.locator('#translate-all').click()
    expect(page.locator('#status')).to_contain_text('Stopped at part 2')
    expect(page.locator('#save-all')).to_be_disabled()
    page.locator('#input').fill(last)
    page.locator('#translate-all').click()
    expect(page.locator('#save-all')).to_be_enabled()
    with page.expect_download() as saved:
        page.locator('#save-all').click()
    assert len(saved.value.path().read_text().strip().splitlines()) == 500
    page.locator('#import-prev').click()
    assert page.locator('#output').input_value()
    page.locator('#target').select_option('ps')
    expect(page.locator('#save-all')).to_be_disabled()
    expect(page.locator('#output')).to_have_value('')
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
    page.locator('#clear').click()
    upload(page,'document','scan.pdf','application/pdf',fixture_pdf(image_bytes(page,'Good morning')))
    expect(page.locator('#input')).to_have_value('Good morning',timeout=120000)
    expect(page.locator('#import-status')).to_contain_text('Document imported',timeout=120000)
    expect(page.locator('#input')).to_have_value('Good morning')
    # A corrupted photo must fail and a valid file must work immediately after.
    upload(page,'photo','broken.jpg','image/jpeg',b'not an image')
    expect(page.locator('#import-status')).to_contain_text('photo format cannot be decoded',timeout=35000)
    jpg=image_bytes(page,'Good morning')
    # Hold the shared queue with a stalled local download.
    page.route('**/model-worker.mjs*',lambda r:r.fulfill(content_type='text/javascript',body="self.onmessage=()=>self.postMessage({type:'progress',text:'Waiting for download'})"))
    page.locator('#prepare').click()
    expect(page.locator('#model-status')).to_contain_text('Waiting for download')
    upload(page,'photo','blocked.jpg','image/jpeg',jpg)
    page.locator('#prioritize-photo').click(timeout=6000)
    expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=90000)
    expect(page.locator('#prioritize-photo')).to_be_hidden()
    expect(page.locator('#input')).to_have_value('Good morning')
    upload(page,'photo','greeting.jpg','image/jpeg',jpg)
    expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=180000)
    expect(page.locator('#input')).to_have_value('Good morning')
    expect(page.locator('#output')).to_have_value('سهار مو پخیر')
    # Send a known frame through a real MediaStream and the live OCR path.
    page.evaluate("""()=>{
      const frame=document.createElement('canvas'); frame.width=900;frame.height=220;
      const ctx=frame.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,900,220);
      ctx.fillStyle='black';ctx.font='80px Arial';ctx.fillText('Good morning',40,140);
      window.frameText='An unlisted example';window.feed=setInterval(()=>{ctx.fillStyle='white';ctx.fillRect(0,0,900,220);ctx.fillStyle='black';ctx.fillText(window.frameText,40,140);},250);
      navigator.mediaDevices.getUserMedia=async()=>frame.captureStream(4);
    }""")
    page.locator('#live-camera').click()
    page.locator('#scan-loop').click()
    expect(page.locator('#scan-result')).to_contain_text('An unlisted example',timeout=120000)
    expect(page.locator('#status')).to_contain_text('continuing to scan')
    page.evaluate("window.frameText='Good morning'")
    expect(page.locator('#scan-result')).to_have_text('سهار مو پخیر',timeout=120000)
    page.locator('#scan-stop').click()
    expect(page.locator('#camera-capture')).to_be_enabled(timeout=10000)
    expect(page.locator('#camera-panel')).to_be_visible()
    page.locator('#camera-close').click()
    expect(page.locator('#camera-panel')).to_be_hidden()
    page.evaluate("()=>{clearInterval(window.feed);navigator.mediaDevices.getUserMedia=window.realGUM;}")
    page.locator('#ink summary').click()
    page.locator('#read-pad').click()
    expect(page.locator('#import-status')).to_contain_text('Write on the pad')
    page.locator('#pad').evaluate("""pad=>{
      const ctx=pad.getContext('2d');ctx.font='90px sans-serif';ctx.fillStyle='black';
      ctx.fillText('Good morning',80,230);
    }""")
    # The pad uses pointer capture. Exercise writing and erasing with a real pointer.
    page.locator('#pad').hover(position={'x':10,'y':10})
    page.mouse.down()
    page.mouse.up()
    page.locator('#read-pad').click()
    expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=120000)
    expect(page.locator('#output')).to_have_value('سهار مو پخیر')
    page.locator('#erase-pad').click()
    # Pasted photo, local extraction with the actual engine.
    page.locator('#input').evaluate("""(el,b64)=>{const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([bytes],'pasted.jpg',{type:'image/jpeg'}));el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));}""",base64.b64encode(jpg).decode())
    expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=180000)
    expect(page.locator('#input')).to_have_value('Good morning')
    upload(page,'camera','greeting-camera.jpg','image/jpeg',jpg)
    expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=180000)
    expect(page.locator('#input')).to_have_value('Good morning')
    mixed=page.evaluate("""()=>{
      const c=document.createElement('canvas');c.width=1700;c.height=520;
      const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,c.width,c.height);
      x.fillStyle='black';x.font='60px sans-serif';
      x.fillText('Ministry of IT & Telecom',50,90);
      x.fillText('https://portal-attestation.mofa.gov.pk/login',50,200);
      x.font='100px "Noto Naskh Arabic", serif';x.fillText('پانی',500,400);
      return c.toDataURL().split(',')[1];
    }""")
    upload(page,'photo','mixed.png','image/png',base64.b64decode(mixed))
    expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=120000)
    result=page.locator('#input').input_value()
    print('Mixed print:',repr(result),flush=True)
    assert 'Ministry' in result and 'پانی' in result and 'portal-attestation.mofa.gov.pk/login' in result,result
    poster=page.evaluate("""()=>{
      const c=document.createElement('canvas');c.width=1024;c.height=900;
      const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,c.width,c.height);
      x.fillStyle='#154956';x.font='48px "Noto Nastaliq Urdu"';x.textAlign='center';
      x.fillText('لمبی قطاروں میں کھڑے ہو کر سارا دن',512,170);
      x.fillStyle='#bd2534';x.fillText('ضائع کرنا کسے پسند ہے؟',512,300);
      x.fillStyle='#30398a';x.fillRect(40,400,944,120);
      x.fillStyle='white';x.font='36px sans-serif';
      x.fillText('https://portal-attestation.mofa.gov.pk/login',512,474);
      x.fillStyle='black';x.fillText('Unrelated text',512,800);
      return c.toDataURL().split(',')[1];
    }""")
    page.locator('#select-region').check()
    for y1,y2,light in [(0.04,0.41,False),(0.46,0.56,True)]:
        upload(page,'camera','poster.png','image/png',base64.b64decode(poster))
        canvas=page.locator('#region-picker canvas')
        expect(canvas).to_be_visible()
        rect=canvas.bounding_box()
        page.mouse.move(rect['x']+rect['width']*.055,rect['y']+rect['height']*y1)
        page.mouse.down()
        page.mouse.move(rect['x']+rect['width']*.945,rect['y']+rect['height']*y2,steps=8)
        page.mouse.up()
        if light: page.locator('#region-picker input').check()
        page.locator('#region-picker .primary').click()
        expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=90000)
        text=page.locator('#input').input_value()
        print('Poster selection:',repr(text),flush=True)
        assert 'Unrelated' not in text
        if not light:
            assert 'قطاروں' in text,text
            expect(page.locator('#status')).to_contain_text('low confidence')
            expect(page.locator('#output')).to_have_value('')
        if light: assert text=='https://portal-attestation.mofa.gov.pk/login',text
    page.locator('#select-region').uncheck()
    # OCR with the actual priority language packs, not simulated translations.
    for tag,text in [('ur','پانی'),('ps','اوبه')]:
        page.locator('#source').select_option(tag)
        page.locator('#target').select_option('en')
        upload(page,'photo',tag+'.jpg','image/jpeg',image_bytes(page,text,True))
        expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=180000)
        actual=page.locator('#input').input_value()
        print(f'{tag} CER {error_rate(text,actual):.1%} real OCR diagnostic: {actual!r} (sample {text!r})',flush=True)
        assert actual.strip()==text,actual
    assert not [u for u in requests if 'mymemory.translated.net' in u]
    assert not errors,errors
    print('PASS: live-camera capture/stop, visible universal picker, pasted photo, real system file pickers, UTF text and DOCX, actual PDF.js extraction, real English/Urdu/Pashto Tesseract OCR and camera-picker path, recovery and local-only translation.',flush=True)
    ctx.close()
    ctx=browser.new_context()
    page=ctx.new_page()
    page.goto(URL)
    page.wait_for_function('navigator.serviceWorker.controller !== null',timeout=20000)
    upload(page,'photo','warm.jpg','image/jpeg',jpg)
    expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=90000)
    ctx.set_offline(True);page.reload()
    expect(page.locator('#phrase-count')).to_contain_text('340 offline entries')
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
    if not page.locator('#output').input_value():
        page.locator('#meaning-options button').filter(has_text='چراغ').first.click()
    expect(page.locator('#output')).to_have_value(re.compile('.*چراغ.*'))
    page.locator('#dictionary-search').fill('book')
    expect(page.locator('#dictionary-results .entry').filter(has_text='کتاب').first).to_be_visible(timeout=20000)
    upload(page,'photo','offline.jpg','image/jpeg',jpg)
    expect(page.locator('#status')).to_contain_text('Photo text recognized',timeout=90000)
    expect(page.locator('#output')).to_have_value('سهار مو پخیر')
    upload(page,'document','offline.txt','text/plain','Good morning'.encode())
    expect(page.locator('#input')).to_have_value('Good morning')
    print('PASS: offline shell, expanded phrase and dictionary lookup, conversation and document import after a real service-worker reload.',flush=True)
    browser.close()
