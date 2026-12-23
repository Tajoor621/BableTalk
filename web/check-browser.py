from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse,parse_qs
import os

# Run against a local HTTP server exposing the repository under /BableTalk/.
# Mock external neural/provider results; test the real browser, controls and recorder.
with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),headless=True,args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
  ctx=browser.new_context(service_workers='block',permissions=['microphone'],viewport={'width':390,'height':844})
  page=ctx.new_page()
  page.add_init_script("Object.defineProperty(window, 'Translator', {value: undefined, configurable: true})")
  page.add_init_script("""
    window.SpeechRecognition=class {
      start(){this.timer=setTimeout(()=>{const r=[{transcript:this.lang.startsWith('ps')?'سلامونه':'A browser speech test'}];r.isFinal=true;this.onresult?.({results:[r]});this.onend?.();},250)}
      stop(){clearTimeout(this.timer);this.onend?.()}
      abort(){clearTimeout(this.timer)}
    }
  """)
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  online_requests=[]
  def fake_online(route):
    online_requests.append(route.request.url)
    q=parse_qs(urlparse(route.request.url).query)
    assert q['langpair'][0] in ['en|ps','ps|en','en|ur']
    if q['q'][0]=='premise':
      assert q['langpair'][0]=='en|ur'
      route.fulfill(json={'responseStatus':200,'responseData':{'translatedText':'مفروضہ'}},headers={'Access-Control-Allow-Origin':'*'});return
    route.fulfill(json={'responseStatus':200,'responseData':{'translatedText':'دا یوه ازموینه ده' if q['langpair'][0]=='en|ps' else 'This is a test'}},headers={'Access-Control-Allow-Origin':'*'})
  ctx.route('https://api.mymemory.translated.net/**',fake_online)
  ctx.route('**/model-worker.mjs*',lambda r:r.fulfill(content_type='text/javascript',body="self.onmessage=({data})=>{if(data.type==='prepare'){self.postMessage({type:'progress',text:'Downloading encoder · 38%'});setTimeout(()=>self.postMessage({type:'ready',id:data.id}),5000);}else self.postMessage({type:'result',id:data.id,text:'محلي ژباړه'});};"))
  ctx.route('**/speech-worker.mjs*',lambda r:r.fulfill(content_type='text/javascript',body="self.onmessage=({data})=>self.postMessage(data.type==='prepare'?{type:'ready',id:data.id}:data.samples instanceof Float32Array && data.language==='ps'?{type:'result',id:data.id,text:'سلامونه'}:{type:'error',id:data.id,text:'wrong capture language or samples'});"))
  page.goto('http://127.0.0.1:8765/BableTalk/')
  expect(page.locator('#source')).to_have_value('en')
  expect(page.locator('#phrases .entry').first).to_be_visible()
  expect(page.locator('#allow-online-translation')).not_to_be_checked()
  expect(page.locator('#auto-voice-translation')).not_to_be_checked()
  expect(page.locator('#voice-translation-mode')).to_have_value('offline')
  page.locator('#input').fill('Thank you')
  page.locator('#translate').click()
  expect(page.locator('#output')).to_have_value('شکریہ')
  page.locator('#input').fill('premise')
  page.locator('#translate').click()
  expect(page.locator('#status')).to_contain_text('Online translation is off')
  assert not online_requests, online_requests
  # Prepared local engine stays local even with the device online.
  page.locator('#prepare').click()
  expect(page.locator('#model-status')).to_contain_text('38%')
  # A cold model download must not stall the cached dictionary or preset turns.
  page.locator('#target').select_option('ps')
  page.locator('#input').fill('illumination')
  page.locator('#translate-offline').click()
  expect(page.locator('#status')).to_contain_text('Offline dictionary',timeout=2500)
  page.locator('#target').select_option('ur')
  page.locator('#input').fill('premise')
  expect(page.locator('#model-status')).to_contain_text('Offline translation model ready',timeout=15000)
  page.locator('#translate').click()
  expect(page.locator('#output')).to_have_value('محلي ژباړه')
  assert not online_requests, online_requests
  # The screenshot word can use online translation only after opt-in.
  page.locator('#allow-online-translation').check()
  page.locator('#voice-translation-mode').select_option('auto')
  page.locator('#auto-voice-translation').check()
  page.locator('#input').fill('premise')
  page.locator('#translate').click()
  expect(page.locator('#output')).to_have_value('مفروضہ')
  expect(page.locator('#status')).to_contain_text('MyMemory')
  page.locator('#target').select_option('ps')
  page.locator('#input').fill('Thank you')
  page.locator('#translate').click()
  expect(page.locator('#output')).to_have_value('مننه')
  page.locator('#input').fill('A new free-form sentence')
  page.locator('#translate-offline').click()
  expect(page.locator('#output')).to_have_value('محلي ژباړه')
  expect(page.locator('#translate')).to_be_enabled()
  # While the model is preparing, both independent online workflows work.
  page.locator('#prepare').click()
  expect(page.locator('#model-status')).to_contain_text('38%')
  expect(page.locator('#mic')).to_be_enabled()
  expect(page.locator('#cancel')).to_be_visible()
  expect(page.locator('#cancel-main')).to_be_hidden()
  page.locator('#turn-target').select_option('ps')
  page.locator('#turn-input').fill('A typed turn')
  page.locator('#translate').click()
  page.locator('#turn-a').click()
  expect(page.locator('#output')).to_have_value('دا یوه ازموینه ده')
  expect(page.locator('#turns .entry')).to_have_count(1)
  expect(page.locator('#model-status')).to_contain_text('Offline translation model ready',timeout=15000)
  page.locator('#translate-offline').click()
  expect(page.locator('#output')).to_have_value('محلي ژباړه',timeout=15000)
  page.locator('#input').fill('Another sentence outside the phrasebook')
  page.locator('#translate').click()
  expect(page.locator('#output')).to_have_value('دا یوه ازموینه ده')
  page.locator('#turn-input').fill('دا یوه ازموینه ده')
  page.locator('#turn-b').click()
  expect(page.locator('#turns .entry')).to_have_count(2)
  expect(page.locator('#turns .entry').last).to_contain_text('This is a test')
  # Record both times; Stop must automatically invoke ASR and append a turn.
  for count in [3,4]:
    page.locator('#record-turn-b').click()
    expect(page.locator('#record-turn-b')).to_have_text('■ Stop recording')
    page.wait_for_timeout(800)
    page.locator('#record-turn-b').click()
    expect(page.locator('#turn-preview')).to_be_visible()
    expect(page.locator('#turns .entry')).to_have_count(count,timeout=15000)
    expect(page.locator('#turns .entry').last).to_contain_text('سلامونه')
  # Main microphone remains independent of conversation languages.
  page.locator('#source').select_option('ps')
  page.locator('#target').select_option('en')
  for _ in range(2):
    page.locator('#mic').click()
    expect(page.locator('#mic')).to_have_text('■ Stop recording')
    page.wait_for_timeout(800)
    page.locator('#mic').click()
    expect(page.locator('#input')).to_have_value('سلامونه',timeout=15000)
    expect(page.locator('#output')).to_have_value('Hello',timeout=15000)
    expect(page.locator('#record-preview')).to_be_visible()
  page.locator('#auto-voice-translation').uncheck()
  page.locator('#browser-mic').click()
  expect(page.locator('#status')).to_contain_text('Transcript ready')
  expect(page.locator('#input')).to_have_value('سلامونه')
  expect(page.locator('#output')).to_have_value('')
  page.locator('#translate').click()
  expect(page.locator('#output')).to_have_value('Hello')
  page.locator('#auto-voice-translation').check()
  page.locator('#browser-turn-b').click()
  expect(page.locator('#turns .entry')).to_have_count(5)
  expect(page.locator('#turn-target')).to_have_value('ps')
  expect(page.locator('#source')).to_have_value('ps')
  page.locator('#browser-turn-b').click()
  expect(page.locator('#turns .entry')).to_have_count(6)
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  assert not errors,errors
  page.reload()
  expect(page.locator('#allow-online-translation')).not_to_be_checked()
  expect(page.locator('#auto-voice-translation')).not_to_be_checked()
  expect(page.locator('#voice-translation-mode')).to_have_value('offline')
  print('PASS: premise translation, active controls during stalled model preparation, independent tasks, explicit offline translation, repeated conversation, real fake-device capture -> mock ASR and mock browser speech.')
  ctx.close()
  ctx=browser.new_context()
  page=ctx.new_page()
  page.add_init_script("Object.defineProperty(window, 'Translator', {value: undefined, configurable: true})")
  page.goto('http://127.0.0.1:8765/BableTalk/')
  page.wait_for_function("navigator.serviceWorker.controller !== null",timeout=15000)
  ctx.set_offline(True)
  page.reload()
  expect(page.locator('#source')).to_have_value('en')
  expect(page.locator('#phrases .entry').first).to_be_visible()
  page.locator('#target').select_option('fa')
  page.locator('#input').fill('Thank you')
  page.locator('#translate').click()
  expect(page.locator('#output')).to_have_value('متشکرم')
  page.locator('#input').fill('unlisted offline test sentence')
  page.locator('#translate').click()
  expect(page.locator('#status')).to_contain_text('Offline model not ready')
  expect(page.locator('#translate')).to_be_enabled()
  print('PASS: real service worker shell offline reload, Persian phrase translation and unprepared-model feedback.')
  browser.close()
