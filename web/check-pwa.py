"""Local integration checks. Use --capture only to refresh manifest screenshots."""
import os, sys, json, struct
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
base='http://127.0.0.1:8765/BableTalk/'
manifest=json.loads((root/'site.webmanifest').read_text())
assert manifest['id']==manifest['scope']=='/BableTalk/'
for path in [manifest['start_url'],manifest['share_target']['action'],manifest['note_taking']['new_note_url']]+[x['url'] for x in manifest['shortcuts']]:
    assert path.startswith(manifest['scope']) and '..' not in path
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_EXECUTABLE'),args=['--no-sandbox'])
    ctx=browser.new_context()
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(base)
    page.wait_for_function('navigator.serviceWorker.controller !== null',timeout=15000)
    expect(page.locator('#phrase-count')).to_contain_text('340 offline entries')
    for entry in manifest['screenshots']:
        w,h=map(int,entry['sizes'].split('x'))
        page.set_viewport_size({'width':w,'height':h})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if '--capture' in sys.argv:
            page.fill('#input','Thank you')
            page.click('#translate')
            expect(page.locator('#output')).to_have_value('شکریہ')
            page.evaluate("""() => document.querySelector('.editors').scrollIntoView({block:'center',behavior:'instant'})""")
            page.evaluate('document.activeElement.blur()')
            page.screenshot(path=str(root/entry['src'].removeprefix('/BableTalk/')))
    for asset in manifest['icons']+manifest['screenshots']+manifest['widgets'][0]['screenshots']:
        body=(root/asset['src'].removeprefix('/BableTalk/')).read_bytes()
        assert body.startswith(b'\x89PNG') and '%dx%d'%struct.unpack('>II',body[16:24])==asset['sizes']
    page.goto(base+'web/#new-note')
    expect(page.locator('#draft')).to_be_focused()
    page.fill('#draft','Travel note')
    page.click('#save-note')
    page.reload()
    expect(page.locator('#draft')).to_have_value('Travel note')
    page.click('#use-note')
    expect(page.locator('#input')).to_have_value('Travel note')
    page.click('#remove-note')
    page.goto(base+'web/?action=web%2Bbabletalk%3Aconversation')
    page.wait_for_url('**/#conversation-workspace')
    page.goto(base+'web/?action=javascript%3Aalert(1)')
    expect(page.locator('#import-status')).to_contain_text('Unknown')
    page.evaluate("""()=>{const f=document.createElement('form');f.method='POST';f.action='share';f.enctype='multipart/form-data';
      const t=document.createElement('input');t.name='text';t.value='Local share';f.append(t);document.body.append(f);f.submit()}""")
    expect(page.locator('#input')).to_have_value('Local share',timeout=12000)
    assert 'Local' not in page.url
    ctx.set_offline(True)
    page.goto(base+'web/?open=file')
    expect(page.locator('#phrase-count')).to_contain_text('340 offline entries')
    assert not errors,errors
    browser.close()
print('PASS manifest assets, notes, routes, private share and offline launch')
