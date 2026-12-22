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
