import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {modelTags,tags,speechTags,matchPhrase,textChunks,languageName} from './languages.mjs';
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
  for(const id of ids)assert.ok(html.includes('id="'+id+'"'), 'Missing control: '+id);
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
    calls.push([url,options]);return {ok:true,json:async()=>({responseStatus:200,responseData:{translatedText:url.searchParams.get('q')==='First'?'لومړی':'دوهم'}})};
  }});
  assert.equal(result,'لومړی\nدوهم');
  assert.equal(calls.length,2);
  assert.equal(calls[0][0].searchParams.get('langpair'),'en|ps');
  assert.equal(calls[0][1].cache,'no-store');
  assert.equal(calls[0][1].credentials,'omit');
});
test('online translation rejects quota and provider errors instead of displaying warning as translated text',async()=>{
  for(const data of [
    {responseStatus:429,responseData:{translatedText:'MYMEMORY WARNING'}},
    {responseStatus:200,quotaFinished:true,responseData:{translatedText:'Quota exceeded'}},
    {responseStatus:200,responseData:{translatedText:''}}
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
  for(const path of ['languages.mjs','translation.mjs','operations.mjs','model-worker.mjs','speech-worker.mjs','sw.js'])assert.ok(app.includes(path+'?v='+version),path);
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
test('privacy default is opt-in, voice translation off, and offline voice mode selected',()=>{
  const html=readFileSync(new URL('index.html',import.meta.url),'utf8');
  for(const id of ['allow-online-translation','auto-voice-translation']){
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
    fetcher:async url=>{urls.push(url.href);return {ok:true,json:async()=>({responseStatus:200,responseData:{translatedText:'online result'}})};}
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
    allowOnline:()=>allow,fetcher:async()=>{calls++;allow=false;return {ok:true,json:async()=>({responseStatus:200,responseData:{translatedText:'first'}})};}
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
  t.mock.method(globalThis,'fetch',async url=>{requests.push(url.href);return {ok:true,json:async()=>({responseStatus:200,responseData:{translatedText:'network'}})};});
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
