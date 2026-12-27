"""Real PP-OCRv5 browser integration. No recognition mock.
Optional BABLETALK_CHINESE_CACHE points to downloaded official, integrity-checked
runtime/model bytes (rec.onnx and three ORT dist files). Otherwise curl downloads
the exact URLs over TLS. No model binaries are committed.
"""
import base64
import hashlib
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright, expect

CACHE = Path(os.environ.get('BABLETALK_CHINESE_CACHE', '/tmp/babletalk-chinese-browser'))
MODEL_SHA = 'da72dc72ca4dc220df0dfde68c1dedc31c58d3e76a25871122e5056227d50092'
RUNTIME = {
    'ort.wasm.min.mjs': '6ef726f355b791129f7ddf3f62e7877a16b9b777abe87004b8ab306e6b9cf265',
    'ort-wasm-simd-threaded.mjs': '30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8',
    'ort-wasm-simd-threaded.wasm': '71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4',
}
STROKES = [[[80,45],[65,78],[42,108]],[[65,83],[67,135],[65,205]],
           [[151,43],[139,73],[114,99]],[[135,75],[190,73],[181,103]],
           [[151,80],[151,184],[142,197],[122,190]],[[128,126],[110,165]],[[171,127],[190,158]],
           [[283,48],[273,88],[252,126],[301,171]],[[246,91],[310,88],[300,127],[278,168],[249,191]],
           [[320,100],[242,106]],[[344,48],[407,48],[385,73],[365,84]],
           [[365,84],[365,182],[359,192],[338,185]],[[328,122],[420,120]]]

def serve(route, name, sha, mime):
    CACHE.mkdir(parents=True, exist_ok=True)
    file = CACHE / name
    if not file.exists():
        subprocess.run(['curl','--fail','--location','--silent','--show-error','--max-time','120',
                        route.request.url,'-o',str(file)], check=True)
    assert hashlib.sha256(file.read_bytes()).hexdigest() == sha, name
    route.fulfill(path=str(file), content_type=mime, headers={'Access-Control-Allow-Origin':'*'})

def serve_printed_pack(route):
    # The existing versioned Tesseract Chinese language pack, not a mock.
    name=route.request.url.split('/')[-1]
    file=CACHE / name
    if not file.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        subprocess.run(['curl','--fail','--location','--silent','--show-error','--max-time','120',
                        route.request.url,'-o',str(file)],check=True)
    route.fulfill(path=str(file),content_type='application/gzip',headers={'Access-Control-Allow-Origin':'*'})

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),
                              args=['--no-sandbox','--disable-dev-shm-usage'],headless=True)
    ctx=browser.new_context(service_workers='allow',viewport={'width':1000,'height':850})
    ctx.route('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/**',
              lambda r:serve(r,r.request.url.split('/')[-1],RUNTIME[r.request.url.split('/')[-1]],
                             'application/wasm' if r.request.url.endswith('.wasm') else 'text/javascript'))
    ctx.route('https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/**',
              lambda r:serve(r,'rec.onnx',MODEL_SHA,'application/octet-stream'))
    ctx.route('https://cdn.jsdelivr.net/npm/@tesseract.js-data/chi_*/**',serve_printed_pack)
    page=ctx.new_page()
    # Defer registration until after the first preparation so Playwright can
    # route the real external bytes before a service worker controls fetch.
    page.add_init_script("window.startRealSW=navigator.serviceWorker.register.bind(navigator.serviceWorker);navigator.serviceWorker.register=()=>Promise.resolve(undefined)")
    errors=[]; requests=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:requests.append(r.url))
    page.goto('http://127.0.0.1:8765/BableTalk/web/')
    expect(page.locator('#phrases .entry').first).to_be_visible()
    page.locator('#target').select_option('en')
    page.locator('#photo-language').select_option('zh')
    for mode, sample, translation in [('chi_sim','你好','Hello'),('chi_tra','謝謝','Thank you')]:
        page.locator('#photo-kind').select_option(mode)
        printed=page.evaluate("""({mode,sample})=>{const c=document.createElement('canvas');c.width=600;c.height=300;
          const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,600,300);x.fillStyle='black';
          x.font=mode==='chi_sim'?'130px "Noto Sans CJK SC",sans-serif':'130px "Noto Sans CJK TC",sans-serif';
          x.fillText(sample,120,195);return c.toDataURL().split(',')[1];}""",{'mode':mode,'sample':sample})
        page.locator('#photo').set_input_files({'name':'print.png','mimeType':'image/png','buffer':base64.b64decode(printed)})
        expect(page.locator('#input')).to_have_value(sample,timeout=120000)
        expect(page.locator('#output')).to_have_value(translation,timeout=30000)
        print(f'PASS: real printed OCR {sample} -> {translation}',flush=True)
    page.locator('#chinese-handwriting').click()
    expect(page.locator('#photo-language')).to_have_value('zh')
    expect(page.locator('#photo-kind')).to_have_value('handwriting')
    page.locator('#prepare-chinese').click()
    expect(page.locator('#chinese-status')).to_contain_text('model prepared',timeout=120000)
    # Actual handwritten sample generated from strokes, loaded via real file input.
    png=page.evaluate("""strokes=>{const c=document.createElement('canvas');c.width=500;c.height=260;
      const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,500,260);x.strokeStyle='black';
      x.lineWidth=10;x.lineCap='round';x.lineJoin='round';for(const s of strokes){
      x.beginPath();x.moveTo(...s[0]);for(const pt of s.slice(1))x.lineTo(...pt);x.stroke();}
      return c.toDataURL().split(',')[1];}""",STROKES)
    page.locator('#photo').set_input_files({'name':'handwritten.png','mimeType':'image/png','buffer':base64.b64decode(png)})
    expect(page.locator('#input')).to_have_value('你好',timeout=120000)
    expect(page.locator('#output')).to_have_value('Hello',timeout=30000)
    expect(page.locator('#photo-translate')).to_be_visible()
    print('PASS: handwritten photo recognized 你好 and translated Hello locally.',flush=True)
    # Draw actual pointer strokes on the app's canvas.
    pad=page.locator('#pad');pad.scroll_into_view_if_needed()
    box=pad.bounding_box()
    for stroke in STROKES:
        def move(pt):
            page.mouse.move(box['x']+box['width']*(pt[0]/500),box['y']+box['height']*(pt[1]/260))
        move(stroke[0]);page.mouse.down()
        for pt in stroke[1:]:move(pt)
        page.mouse.up()
    page.locator('#read-pad').click()
    expect(page.locator('#import-status')).to_contain_text('Chinese handwriting recognized',timeout=120000)
    expect(page.locator('#input')).to_have_value('你好')
    expect(page.locator('#output')).to_have_value('Hello')
    assert not [u for u in requests if 'mymemory.translated.net' in u]
    assert not errors,errors
    print('PASS: real handwriting pad pointer strokes -> actual local model -> offline phrase translation; no MyMemory request.',flush=True)
    # The first preparation populated Cache Storage. Install the genuine shell,
    # reload without internet, and exercise the same actual inference worker.
    page.evaluate("window.startRealSW('/BableTalk/sw.js',{updateViaCache:'none'})")
    page.wait_for_function("navigator.serviceWorker.controller !== null",timeout=30000)
    ctx.unroute_all()
    ctx.set_offline(True)
    page.reload()
    expect(page.locator('#phrases .entry').first).to_be_visible()
    page.locator('#target').select_option('en')
    page.locator('#chinese-handwriting').click()
    page.locator('#photo').set_input_files({'name':'offline-handwritten.png','mimeType':'image/png','buffer':base64.b64decode(png)})
    expect(page.locator('#input')).to_have_value('你好',timeout=120000)
    expect(page.locator('#output')).to_have_value('Hello',timeout=30000)
    assert not errors, errors
    print('PASS: prepared weights and runtime, real service-worker offline reload, actual Chinese OCR and translation offline.',flush=True)
    browser.close()
