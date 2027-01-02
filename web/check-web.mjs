import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ocrTags,modelTags,tags,speechTags,matchPhrase,textChunks,languageName} from './languages.mjs';
const phrases=JSON.parse(readFileSync(new URL('../src/translate/phrases.json',import.meta.url),'utf8'));
test('100 unique real multilingual model tags including Urdu, Pashto and Punjabi',()=>{
  assert.equal(new Set(modelTags).size,100);
  for(const code of ['ur','ps','pa','ar','en','zh'])assert.ok(modelTags.includes(code));
  assert.equal(tags.length,103);
  assert.ok(languageName('ps'));
  assert.equal(new Set(speechTags).size,speechTags.length);
  for(const code of ['ur','ps','pa','ar','en','zh'])assert.ok(speechTags.includes(code));
});
test('exact offline phrase matches; never fabricates free-form output',()=>{
  assert.equal(matchPhrase(phrases,' Thank you ','en','ur'),'شکریہ');
  assert.equal(matchPhrase(phrases,'مننه','ps','eng'),null);
  assert.equal(matchPhrase(phrases,'مننه','ps','en'),'Thank you');
  assert.equal(matchPhrase(phrases,'unlisted sentence','en','ur'),null);
});
test('bounded Unicode chunks preserve characters',()=>{
  const source='ایک جملہ۔ 😀 '.repeat(30);
  const chunks=textChunks(source,24);
  assert.ok(chunks.every(s=>Array.from(s).length<=24));
  assert.equal(chunks.join(' ').replace(/\s/g,''),source.replace(/\s/g,''));
  assert.throws(()=>textChunks('x',0));
});
test('all offline shell files exist and manifest targets app',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../site.webmanifest',import.meta.url),'utf8'));
  assert.equal(manifest.display,'standalone');
  assert.ok(manifest.start_url.startsWith('/BableTalk/web/?v='));
  const html=readFileSync(new URL('index.html',import.meta.url),'utf8');
  const script=readFileSync(new URL('app.mjs',import.meta.url),'utf8');
  const ids=[...script.matchAll(/\$\('([^']+)'\)/g)].map(m=>m[1]);
  const root=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  for(const id of ids)for(const page of [html,root])assert.ok(page.includes('id="'+id+'"'), 'Missing control: '+id);
});

import {byteChunks,onlineTranslate,selectExactTranslation} from './translation.mjs';
import {speechLocales} from './languages.mjs';
test('regional speech preferences cover five priority languages without faking dialect models',()=>{
  for(const lang of ['ps','ur','ar','fa','en']){
    assert.ok(modelTags.includes(lang));
    assert.ok(speechTags.includes(lang));
    assert.ok(speechLocales(lang).length>=2);
    assert.ok(speechLocales(lang).every(([locale])=>locale.startsWith(lang+'-')));
  }
  assert.equal(matchPhrase(phrases,'Thank you','en','fa'),'متشکرم');
});
test('online translation chunks preserve Unicode and respect the provider byte limit',()=>{
  const text='پښتو فارسی اردو العربية English 😀 '.repeat(90);
  const pieces=byteChunks(text);
  assert.equal(pieces.join(''),text);
  assert.ok(pieces.every(s=>new TextEncoder().encode(s).length<=450));
  assert.ok(byteChunks('A 😀 B 😀',4).every(s=>new TextEncoder().encode(s).length<=4));
});
test('online translation uses real pair parameters, preserves paragraphs and disables caching',async()=>{
  const calls=[];
  const result=await onlineTranslate('First\nSecond','en','ps',{fetcher:async(url,options)=>{
    calls.push([url,options]);return {ok:true,json:async()=>({responseStatus:200,responseData:{match:1,translatedText:url.searchParams.get('q')==='First'?'لومړی':'دوهم'}})};
  }});
  assert.equal(result,'لومړی\nدوهم');
  assert.equal(calls.length,2);
  assert.equal(calls[0][0].searchParams.get('langpair'),'en|ps');
  assert.equal(calls[0][1].cache,'no-store');
  assert.equal(calls[0][1].credentials,'omit');
});
test('online translation rejects quota and provider errors instead of displaying warning as translated text',async()=>{
  for(const data of [
    {responseStatus:429,responseData:{match:1,translatedText:'MYMEMORY WARNING'}},
    {responseStatus:200,quotaFinished:true,responseData:{match:1,translatedText:'Quota exceeded'}},
    {responseStatus:200,responseData:{match:1,translatedText:''}}
  ])await assert.rejects(onlineTranslate('Hello','en','ur',{fetcher:async()=>({ok:true,json:async()=>data})}),/could not translate/);
  const controller=new AbortController();controller.abort();
  await assert.rejects(onlineTranslate('Hello','en','ur',{signal:controller.signal,fetcher:()=>{throw new Error('must not call');}}),{name:'AbortError'});
});

test('release-versioned app, imports, manifest and cache keys agree',()=>{
  const html=readFileSync(new URL('index.html',import.meta.url),'utf8');
  const app=readFileSync(new URL('app.mjs',import.meta.url),'utf8');
  const shell=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
  const version=html.match(/app\.mjs\?v=([^"]+)/)[1];
  for(const path of ['web/app.mjs','web/languages.mjs','web/translation.mjs','web/operations.mjs','web/model-worker.mjs','web/speech-worker.mjs','web/styles.css','src/translate/phrases.json'])assert.ok(shell.includes(path+'?v='+version),path);
  for(const path of ['languages.mjs','translation.mjs','operations.mjs','model-worker.mjs','speech-worker.mjs'])assert.ok(app.includes(path+'?v='+version),path);
  assert.ok(JSON.parse(readFileSync(new URL('../site.webmanifest',import.meta.url),'utf8')).start_url.endsWith('?v='+version));
});

test('reject fuzzy memory and select exact neural translation rather than altering source meaning',()=>{
  const original='I will meet you tomorrow morning.';
  const expected='سأقابلك صباح الغد.';
  const data={responseStatus:200,responseData:{translatedText:'سأقابلك الساعة 11',match:.87},matches:[
    {segment:'Avo will meet you tomorrow morning.',translation:'سأقابلك الساعة 11',match:.87,quality:0,'created-by':'Public_Corpora'},
    {segment:original,translation:expected,match:.85,quality:70,'created-by':'MT!',model:'neural'}
  ]};
  assert.equal(selectExactTranslation(data,original),expected);
  assert.throws(()=>selectExactTranslation({...data,matches:[data.matches[0]]},original),/only similar sentences/);
  assert.throws(()=>selectExactTranslation({...data,matches:[]},original),/No exact-source/);
});

import {JobHub,SerialQueue,abortable} from './operations.mjs';
test('main, conversation and preparation are independent; stale completion cannot cancel new work',()=>{
  const hub=new JobHub();
  const a=hub.start('main'),b=hub.start('turn'),c=hub.start('models');
  assert.ok(a.current()&&b.current()&&c.current());
  const next=hub.start('main');
  assert.ok(a.signal.aborted&&next.current()&&b.current()&&c.current());
  assert.equal(hub.finish(a),false);
  assert.equal(hub.active('main'),next);
  hub.cancel('turn');
  assert.ok(b.signal.aborted&&next.current()&&c.current());
  assert.equal(hub.finish(next),true);
  assert.ok(c.current());
});
test('heavy engines are serialized and cancellation releases the queue',async()=>{
  const hub=new JobHub(),queue=new SerialQueue(),events=[];
  const first=hub.start('models'),second=hub.start('main'),third=hub.start('turn');
  let release;
  const gate=new Promise(r=>release=r);
  const a=queue.run(first,async()=>{events.push('first');await gate;});
  const b=queue.run(second,()=>events.push('second'));
  const c=queue.run(third,()=>events.push('third'));
  const reject=assert.rejects(b,{name:'AbortError'});
  hub.cancel('main');
  await Promise.resolve();
  assert.deepEqual(events,['first']);
  release();await Promise.all([a,reject,c]);
  assert.deepEqual(events,['first','third']);
});
test('timed out or aborted external operations reject without poisoning later operations',async()=>{
  await assert.rejects(abortable(new Promise(()=>{}),null,5),/timed out/);
  const controller=new AbortController();
  const job=abortable(new Promise(()=>{}),controller.signal,1000);
  controller.abort();
  await assert.rejects(job,{name:'AbortError'});
  assert.equal(await abortable(Promise.resolve('ready'),null,1000),'ready');
});

import {translateWithPolicy} from './translation.mjs';
test('privacy default is opt-in, automatic offline voice translation, and offline voice mode selected',()=>{
  const html=readFileSync(new URL('index.html',import.meta.url),'utf8');
  for(const id of ['allow-online-translation','turn-online','photo-online']){
    const input=html.match(new RegExp('<input\\b[^>]*id="'+id+'"[^>]*>'))?.[0];
    assert.ok(input,id);assert.doesNotMatch(input,/\bchecked\b/i);
  }
  const modes=html.match(/<select id="voice-translation-mode">([\s\S]*?)<\/select>/)[1];
  assert.match(modes,/<option value="offline" selected>/);
  assert.doesNotMatch(modes,/<option value="auto" selected>/);
});
test('default online/offline page never calls MyMemory, preserves preset and prepared local routes, and opt-in resets per call',async()=>{
  const urls=[],localCalls=[];
  const options={
    preset:(s,a,b)=>matchPhrase(phrases,s,a,b),
    local:async(...args)=>{localCalls.push(args);return {text:'local result',engine:'Prepared model'};},
    fetcher:async url=>{urls.push(url.href);return {ok:true,json:async()=>({responseStatus:200,responseData:{match:1,translatedText:'online result'}})};}
  };
  // Use the same live navigator and checkbox callback contract as the app.
  for(const online of [true,false]){
    const policy={...options,isOnline:()=>online,allowOnline:()=>false};
    assert.equal((await translateWithPolicy('Thank you','en','ur',policy)).text,'شکریہ');
    assert.equal((await translateWithPolicy('Unlisted sentence','en','ur',policy)).text,'local result');
  }
  assert.equal(localCalls.length,2);
  assert.deepEqual(urls,[]);
  const optedIn={...options,isOnline:()=>true,allowOnline:()=>true};
  assert.equal((await translateWithPolicy('Unlisted sentence','en','ur',optedIn)).engine,'MyMemory · online translation');
  assert.equal(urls.length,1);assert.match(urls[0],/^https:\/\/api\.mymemory\.translated\.net\//);
  assert.equal((await translateWithPolicy('Unlisted sentence','en','ur',{...optedIn,mode:'offline'})).text,'local result');
  assert.equal((await translateWithPolicy('Unlisted sentence','en','ur',{...options,isOnline:()=>true})).text,'local result');
  assert.equal(urls.length,1);
  await assert.rejects(translateWithPolicy('Unlisted sentence','en','ur',{...options,isOnline:()=>true,local:async()=>{throw new Error('Offline model not ready');}}),/Online translation is off/);
});
test('revoking consent prevents subsequent chunk requests',async()=>{
  let allow=true,calls=0;
  await assert.rejects(onlineTranslate('First\nSecond','en','ur',{
    allowOnline:()=>allow,fetcher:async()=>{calls++;allow=false;return {ok:true,json:async()=>({responseStatus:200,responseData:{match:1,translatedText:'first'}})};}
  }),/Online translation is off/);
  assert.equal(calls,1);
});
test('recursively cache every local module referenced by HTML and web imports, including query strings',()=>{
  const root=new URL('../',import.meta.url);
  const html=readFileSync(new URL('web/index.html',root),'utf8');
  const sw=readFileSync(new URL('sw.js',root),'utf8');
  const files=new Set([...sw.match(/const files\s*=\s*\[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]));
  const visited=new Set();
  function visit(spec,base){
    const url=new URL(spec,base);
    if(!url.href.startsWith(root.href))return; // External pinned libraries are runtime resources.
    const path=url.href.slice(root.href.length);
    assert.ok(files.has(path),'Missing cached module: '+path);
    if(visited.has(path))return;
    visited.add(path);
    const code=readFileSync(url,'utf8');
    for(const m of code.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"]([^'"]+\.mjs(?:\?[^'"]+)?)['"]/g))visit(m[1],url);
    for(const m of code.matchAll(/['"](\.\/[^'"]+-worker\.mjs\?[^'"]+)['"]/g))visit(m[1],url);
  }
  for(const m of html.matchAll(/<script\b[^>]*src="([^"]+\.mjs[^"]*)"[^>]*>/g))visit(m[1],new URL('web/index.html',root));
  assert.ok(visited.has([...files].find(p=>p.startsWith('web/translation.mjs?'))));
});

test('real default navigator and global fetch contract does not expose text',async(t)=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  let online=true;
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{get onLine(){return online;}}});
  const requests=[];
  t.mock.method(globalThis,'fetch',async url=>{requests.push(url.href);return {ok:true,json:async()=>({responseStatus:200,responseData:{match:1,translatedText:'network'}})};});
  const options={preset:(s,a,b)=>matchPhrase(phrases,s,a,b),local:async()=>({text:'prepared',engine:'local'})};
  try{
    for(const connected of [true,false]){
      online=connected;
      assert.equal((await translateWithPolicy('Thank you','en','ur',options)).text,'شکریہ');
      assert.equal((await translateWithPolicy('Other sentence','en','ur',options)).text,'prepared');
    }
    assert.deepEqual(requests,[]);
    online=true;
    assert.equal((await translateWithPolicy('Other sentence','en','ur',{...options,allowOnline:()=>true})).text,'network');
    assert.equal(requests.length,1);
  }finally{
    if(previous)Object.defineProperty(globalThis,'navigator',previous);
    else delete globalThis.navigator;
  }
});

import {OfflineDictionary} from './dictionary.mjs';
import {decodeText,splitImportText,scaledPhotoDimensions,validatePhoto,wordXml,importKind} from './imports.mjs';
import {deflateRawSync} from 'node:zlib';
test('340 trilingual presets and complete known sentences work bidirectionally without a model',()=>{
  const trio=phrases.filter(p=>p.eng&&p.urd&&p.pus);
  assert.equal(trio.length,340);
  assert.equal(phrases.reduce((n,row)=>n+Object.values(row.aliases||{}).flat().length,0),123);
  for(const row of trio)for(const [from,fromKey] of [['en','eng'],['ur','urd'],['ps','pus']])
    for(const [to,toKey] of [['en','eng'],['ur','urd'],['ps','pus']])
      if(from!==to)assert.equal(matchPhrase(phrases,row[fromKey],from,to),row[toKey],row.eng+' '+from+'→'+to);
  assert.equal(matchPhrase(phrases,'  Good morning!  ','en','ps'),'سهار مو پخیر');
  assert.equal(matchPhrase(phrases,'آپ کا نام کیا ہے؟','ur','ps'),'ستاسو نوم څه دی؟');
  assert.equal(matchPhrase(phrases,'پانی','ur','ps'),'اوبه');
  assert.equal(matchPhrase(phrases,'زه ښه یم، مننه','ps','en'),'I am fine, thank you');
  assert.equal(matchPhrase(phrases,'Good morning. How are you?','en','ur'),'صبح بخیر آپ کیسے ہیں؟');
  assert.equal(matchPhrase(phrases,'سلامونه','ps','en'),'Hello');
  assert.equal(matchPhrase(phrases,'Aap kaise hain?','ur','ps'),'تاسو څنګه یاست؟');
  assert.equal(matchPhrase(phrases,"I'm sorry",'en','ur'),'مجھے افسوس ہے');
  assert.equal(matchPhrase(phrases,'Where shall we meet?','en','ps'),'موږ چېرته سره ووینو؟');
  assert.equal(matchPhrase(phrases,'میں راستے میں ہوں','ur','ps'),'زه په لاره کې یم');
  assert.equal(matchPhrase(phrases,'ستاسو پیغام مې ترلاسه کړ','ps','en'),'I received your message');
  assert.equal(matchPhrase(phrases,'Good morning. An unknown complex sentence.','en','ur'),null);
  assert.equal(matchPhrase([{eng:'bank',urd:'کنارہ'},{eng:'bank',urd:'بینک'}],'bank','en','ur'),null);
});
test('dictionary shards contain real entries and every shard is precached; meanings stay context-sensitive',()=>{
  const base=new URL('./dictionaries/',import.meta.url);
  const manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
  const shell=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
  const packs={};
  for(const [tag,pack] of Object.entries(manifest)){
    packs[tag]=pack.files.flatMap(name=>{
      assert.ok(shell.includes('web/dictionaries/'+name+'?v='),name);
      return JSON.parse(readFileSync(new URL(name,base),'utf8'));
    });
    assert.equal(packs[tag].length,pack.entries);
    assert.ok(packs[tag].every(([w,p,g])=>w&&p&&g.length&&g.every(v=>typeof v==='string')));
  }
  const dictionary=new OfflineDictionary(packs);
  assert.equal(manifest.ps.entries,1350);assert.equal(manifest.ur.entries,7286);
  assert.ok(dictionary.find('book','en','ps').some(r=>r.translation==='کتاب'));
  assert.ok(dictionary.find('کتاب','ur','en').some(r=>r.translation.includes('book')));
  assert.ok(dictionary.find('اوبه','ps','ur').some(r=>r.pivot&&r.translation==='پانی'));
  assert.deepEqual(dictionary.find('an unknown full sentence','en','ps'),[]);
  assert.ok(dictionary.find('illumination','en','ps',12,true).some(r=>r.translation==='چراغ'));
  assert.deepEqual(dictionary.find('illu','en','ps',12,true),[]);
});
test('document imports preserve UTF-8/16 and every character of long text; invalid/binary images fail visibly',()=>{
  const sample='اردو پښتو 😀';
  assert.equal(decodeText(new TextEncoder().encode(sample)),sample);
  assert.equal(decodeText(Buffer.from('\ufeff'+sample,'utf16le')),sample);
  assert.throws(()=>decodeText(Uint8Array.from([0xFF,0xFF,0xFF])),/not valid/);
  assert.throws(()=>decodeText(Uint8Array.from([97,0,98])),/binary/);
  const text=('سلامونه 😀 Good morning.\n').repeat(600);
  const parts=splitImportText(text);
  assert.ok(parts.length>1&&parts.every(x=>x.length<=4000));
  assert.equal(parts.join(''),text);
  assert.throws(()=>splitImportText('x'.repeat(120001)),/120,000/);
  assert.deepEqual(scaledPhotoDimensions(1000,500),[1000,500]);
  const [w,h]=scaledPhotoDimensions(8000,6000);
  assert.ok(w<=3000&&h<=3000&&w*h<=8_000_000);
  validatePhoto({size:100,type:'',name:'IMG_01.HEIC'});
  assert.throws(()=>validatePhoto({size:100,type:'application/pdf',name:'file.pdf'}),/photo/);
  assert.throws(()=>validatePhoto({size:31*1024*1024,type:'image/jpeg'}),/30 MB/);
});
function zipMain(xml,method=8,declaredSize=undefined){
  const name=Buffer.from('word/document.xml'),plain=Buffer.from(xml),data=method===8?deflateRawSync(plain):plain;
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(method,8);local.writeUInt32LE(data.length,18);local.writeUInt32LE(plain.length,22);local.writeUInt16LE(name.length,26);
  const directory=Buffer.alloc(46);directory.writeUInt32LE(0x02014b50,0);directory.writeUInt16LE(method,10);directory.writeUInt32LE(data.length,20);directory.writeUInt32LE(declaredSize??plain.length,24);directory.writeUInt16LE(name.length,28);
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(directory.length+name.length,12);end.writeUInt32LE(local.length+name.length+data.length,16);
  const archive=Buffer.concat([local,name,data,directory,name,end]);return archive.buffer.slice(archive.byteOffset,archive.byteOffset+archive.byteLength);
}
test('DOCX extraction handles stored and compressed document XML and rejects oversized or malformed archives',async()=>{
  const xml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>پښتو اردو</w:t></w:r></w:p></w:document>';
  assert.equal(await wordXml(zipMain(xml,0)),xml);
  assert.equal(await wordXml(zipMain(xml,8)),xml);
  await assert.rejects(wordXml(zipMain(xml,8,3*1024*1024)),/oversized/);
  await assert.rejects(wordXml(zipMain(xml,8,1)),/safe limit/);
  await assert.rejects(wordXml(new ArrayBuffer(10)),/Word document/);
});
test('file input controls remain real actionable system file pickers',()=>{
  const html=readFileSync(new URL('index.html',import.meta.url),'utf8');
  for(const id of ['photo','camera','document','recording','turn-audio-a','turn-audio-b']){
    const tag=html.match(new RegExp('<input\\b[^>]*id="'+id+'"[^>]*>'))?.[0];
    assert.ok(tag,id);assert.match(tag,/type="file"/);assert.doesNotMatch(tag,/\bhidden\b/);
    assert.match(tag,/aria-label=/);
  }
  assert.match(html,/<input[^>]*id="camera"[^>]*capture="environment"/);
});

test('universal file picker recognizes iOS filenames without MIME and rejects unknown formats',()=>{
  for(const [name,type,expected] of [['photo.HEIC','','photo'],['photo.JPG','application/octet-stream','photo'],['note.docx','','document'],['scan.PDF','','document'],['message.txt','','document'],['voice.m4a','','audio'],['video.MOV','','audio'],['clipboard','image/png','photo']]){
    assert.equal(importKind({name,type}),expected,name);
  }
  assert.throws(()=>importKind({name:'malware.exe',type:'application/octet-stream'}),/Unsupported file type/);
});

test('OCR mappings use selectable languages and preserve script choices',()=>{
  assert.equal(Object.keys(ocrTags).length,87);
  for(const tag of Object.keys(ocrTags))assert.ok(tags.includes(tag));
  assert.equal(ocrTags.pa,'pan');
  assert.equal(ocrTags.zh,'chi_sim');
  assert.equal(ocrTags.ps,'pus');
});

import {assess,secondaryPack} from './ocr.mjs';
test('mixed OCR and fragmented text safeguards',()=>{
  assert.equal(secondaryPack('eng'),'urd');
  assert.equal(secondaryPack('urd'),'eng');
  assert.equal(secondaryPack('chi_sim'),null);
  assert.equal(assess({text:'پانی',confidence:91}).review,false);
  assert.equal(assess({text:'Ministry of IT & Telecom\nhttps://portal-attestation.mofa.gov.pk/login',confidence:89}).review,false);
  assert.equal(assess({text:'AEN: db 3% Mini\n» *»\nFy ry ey & °\n7 & .\n/, HW) y/ 1 -\n4 a4 oY — / ™~ -',confidence:75}).review,true);
  assert.equal(assess({text:'Clear heading\nSU',confidence:89,blocks:[{paragraphs:[{lines:[{text:'SU',confidence:15}]}]}]}).review,true);
});

test('both entry points declare an unambiguous project manifest without base tag resolution',()=>{
  for(const file of ['../index.html','index.html']){
    const html=readFileSync(new URL(file,import.meta.url),'utf8');
    assert.ok(html.includes("navigator.serviceWorker.register('/BableTalk/sw.js'"));
    assert.match(html,/rel="manifest" href="\/BableTalk\/site\.webmanifest\?v=/);
  }
});

import {inkLines,prepareLine,decodeCTC,CHINESE_ASSET} from './chinese-ocr.mjs';
test('Chinese handwriting assets, CTC repeat handling, bounded preprocessing and offline shell',()=>{
  const dict=JSON.parse(readFileSync(new URL('chinese-characters.json',import.meta.url),'utf8'));
  assert.equal(dict.length,18383);
  assert.ok(dict.includes('你')&&dict.includes('好')&&dict.includes('國'));
  assert.equal(CHINESE_ASSET.bytes,16534782);
  const img={width:64,height:64,data:new Uint8ClampedArray(64*64*4).fill(255)};
  assert.deepEqual(inkLines(img).lines,[]);
  for(let y=20;y<44;y++)for(let x=14;x<50;x++)img.data.fill(0,(y*64+x)*4,(y*64+x)*4+3);
  const {lines,invert}=inkLines(img);assert.equal(lines.length,1);assert.equal(invert,false);
  const prepared=prepareLine(img,lines[0]);assert.deepEqual(prepared.dims,[1,3,48,320]);
  assert.ok(prepared.values.every(v=>v>=-1&&v<=1));
  assert.deepEqual(decodeCTC(new Float32Array([0,1,0,0,1,0,1,0,0,0,0,1]),[1,4,3],['你','好']),{text:'你好',confidence:1});
  const shell=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
  for(const file of ['chinese-ocr.mjs','chinese-worker.mjs','chinese-characters.json'])assert.match(shell,new RegExp('web/'+file.replace('.','\\.')+'\\?v='));
});
test('expanded offline Chinese phrases work with English, Urdu and Pashto, including Chinese punctuation',()=>{
  const rows=phrases.filter(row=>row.cmn);
  assert.equal(rows.length,240);
  for(const row of rows.filter(row=>row.eng&&row.urd&&row.pus)){
    for(const [tag,key] of [['en','eng'],['ur','urd'],['ps','pus']]){
      assert.equal(matchPhrase(phrases,row.cmn,'zh',tag),row[key],row.cmn);
      assert.equal(matchPhrase(phrases,row[key],tag,'zh'),row.cmn,row[key]);
    }
  }
  assert.equal(matchPhrase(phrases,'你 好！','zh','en'),'Hello');
  assert.equal(matchPhrase(phrases,'謝謝！','zh','en'),'Thank you');
  assert.equal(matchPhrase(phrases,'你好。谢谢！','zh','en'),'Hello Thank you');
  assert.equal(matchPhrase(phrases,'无法确定的随机文本','zh','en'),null);
});

import {reviewHint} from './translation.mjs';
test('dashboard has matching controls at both entry points with no duplicate IDs',()=>{
  const ids=path=>Array.from(readFileSync(new URL(path,import.meta.url),'utf8').matchAll(/\bid="([^"]+)"/g),m=>m[1]);
  const controls=ids('index.html');
  assert.equal(controls.length,new Set(controls).size);
  assert.deepEqual(ids('../index.html'),controls);
  assert.ok(controls.includes('translate-toggle'));
});
test('review detects date and number changes without rejecting localized digits',()=>{
  assert.match(reviewHint('Tomorrow afternoon','جمعرات کو','en','ur'),/weekday/);
  assert.equal(reviewHint('Thursday 42','جمعرات ۴۲','en','ur'),'');
  assert.match(reviewHint('5 tickets','۶ ٹکٹ','en','ur'),/numbers/);
  for(const tag of tags)assert.doesNotThrow(()=>reviewHint('Hello','سلام','en',tag));
});
test('HTTP 429 falls back only when a local engine is available',async()=>{
  const options={preset:()=>null,isOnline:()=>true,allowOnline:()=>true,
    fetcher:async()=>({ok:false,status:429}),local:async()=>({text:'local'})};
  await assert.rejects(translateWithPolicy('test','en','ur',{...options,hasPrepared:async()=>false}),/429/);
  assert.equal((await translateWithPolicy('test','en','ur',{...options,hasPrepared:async()=>true})).text,'local');
});
test('duplicate lines preserve spacing and share one request within each translation',async()=>{
  let calls=0;
  const fetcher=async()=>{calls++;return {ok:true,json:async()=>({responseStatus:200,responseData:{match:1,translatedText:'bonjour'}})};};
  assert.equal(await onlineTranslate('hello\n  hello\nhello','en','fr',{fetcher}),'bonjour\n  bonjour\nbonjour');
  assert.equal(calls,1);
});

import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {numberWords,reviewSchedule} from './study.mjs';
import {oneEdit,englishForms,visualEntries} from './library.mjs';
test('all expansion packs match catalog sizes, checksums, shapes and offline registration',()=>{
  const root=new URL('./dictionaries/library/',import.meta.url);
  const catalog=JSON.parse(readFileSync(new URL('catalog.json',root)));
  const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
  assert.equal(Object.keys(catalog).length,100);
  for(const [name,info] of Object.entries(catalog)){
    const bytes=readFileSync(new URL(name+'.bin',root));
    assert.equal(bytes.length,info.size,name);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),info.sha256,name);
    if(!info.wikdict&&!info.optional)assert.ok(sw.includes('library/'+name+'.bin?v='),name);
    const rows=JSON.parse(gunzipSync(bytes));
    if(name==='visual'){
      for(const [lang,count] of Object.entries(info.counts))assert.equal(Object.keys(rows[lang]).length,count);
      assert.ok(visualEntries(rows,'en','es').some(r=>r.original==='red apple'&&r.translation==='manzana roja'));
    }else{
      assert.equal(rows.length,info.entries,name);
      assert.ok(rows.every(r=>r.length>=3&&r[0]?.length&&r[2]?.length),name);
      if(name==='fa')assert.ok(rows.some(r=>r[0]==='دانشگاه'&&r[2].includes('university')));
      if(name==='zh')assert.ok(rows.some(r=>r[0]==='朋友'&&r[4]==='peng2 you5'));
    }
  }
  for(const tag of tags){
    if(['en','ur','ps'].includes(tag))continue;
    assert.ok(catalog[['hr','bs','sr'].includes(tag)?'sh':tag]?.entries>0,tag);
  }
});
test('spelling suggestions and possible English base forms are distinct from exact lookup',()=>{
  for(const [word,base] of [['children','child'],['running','run'],['studies','study'],['went','go']])assert.ok(englishForms(word).has(base));
  assert.ok(oneEdit('wtaer','water'));assert.ok(oneEdit('aple','apple'));
  assert.ok(!oneEdit('apple','applys'));assert.ok(!oneEdit('exact','exact'));
});
test('numbers support Persian digits, zero, sign, decimals and safe precision boundaries',()=>{
  assert.equal(numberWords('۱۲٫۰۵','en'),'twelve point zero five');
  assert.equal(numberWords('۱۲٫۰۵','fa'),'دوازده ممیز صفر پنج');
  assert.equal(numberWords('-1201','en'),'minus one thousand two hundred one');
  assert.equal(numberWords('0','fa'),'صفر');
  assert.equal(numberWords('1000000000000000','en'),'');
  assert.equal(numberWords('1e10','en'),'');
});
test('spaced reviews include a repeat, daily return, increasing delay and upper bound',()=>{
  assert.deepEqual(reviewSchedule({level:4},false,100),{level:0,due:60100});
  assert.deepEqual(reviewSchedule({level:0},true,0),{level:1,due:86400000});
  assert.equal(reviewSchedule({level:6},true,0).level,6);
});

test('warn about swapped quantities, currency and negation across scripts',()=>{
  assert.match(reviewHint('Pay 2 at 8','۸ بجے ۲ ادا کریں','en','ur'),/numbers/);
  assert.match(reviewHint('Do not pay $20','Paga 20 €','en','es'),/negation.*currency/);
  assert.equal(reviewHint('Do not pay','No pagues','en','es'),'');
});
test('Arabic vocalization retains distinct noun senses',()=>{
  const rows=JSON.parse(gunzipSync(readFileSync(new URL('./dictionaries/library/ar.bin',import.meta.url))));
  const gloss=head=>rows.find(([word,pos])=>word===head&&pos==='noun')[2].join(' ');
  assert.match(gloss('مَلِك'),/king/);
  assert.match(gloss('مَلَك'),/angel/);
  assert.doesNotMatch(gloss('مَلَك'),/king/);
});

test('unscored responses cannot stand in for exact matches',()=>{
  assert.throws(()=>selectExactTranslation({responseStatus:200,responseData:{translatedText:'bonjour'}},'Good night'),/exact-source/);
});

test('distinguish time references and word boundaries',()=>{
  assert.match(reviewHint('Before sunset','سورج نکلنے سے پہلے','en','ur'),/time references/);
  assert.equal(reviewHint('How much does this cost?', 'اس کی قیمت کتنی ہے؟','en','ur'),'');
  assert.equal(reviewHint('Tuesday','سه شنبه','en','ps'),'');
});

import {normalizeWord} from './library.mjs';
import {verifyFiles} from './verify-model.mjs';
test('Turkish and Azerbaijani capital I retain the correct distinction',()=>{
  for(const lang of ['tr','az']){
    assert.equal(normalizeWord('İ',lang),'i');
    assert.equal(normalizeWord('I',lang),'ı');
  }
});
test('model integrity rejects corrupted bytes offline and repairs only the missing file',async t=>{
  const cache=new Map();
  const url='https://huggingface.co/Xenova/test/resolve/rev/';
  const good='verified bytes',hash=createHash('sha256').update(good).digest('hex');
  cache.set(url+'one',good);cache.set(url+'two','broken');
  const previous={caches:globalThis.caches,self:globalThis.self};
  t.after(()=>Object.assign(globalThis,previous));
  globalThis.self={postMessage(){}};
  globalThis.caches={open:async()=>({
    match:key=>cache.has(key)?new Response(cache.get(key)):undefined,
    delete:key=>cache.delete(key),put:async(key,r)=>cache.set(key,await r.text())
  })};
  const calls=[];
  t.mock.method(globalThis,'fetch',async key=>{calls.push(key);return new Response(good);});
  const run=install=>verifyFiles('test','rev',{one:hash,two:hash},install);
  await assert.rejects(run(false),/damaged/);
  assert.deepEqual(calls,[]);
  await run(true);await run(false);
  assert.deepEqual(calls,[url+'two']);
});
