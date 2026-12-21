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
  assert.equal(manifest.start_url,'/BableTalk/web/');
  const html=readFileSync(new URL('index.html',import.meta.url),'utf8');
  const script=readFileSync(new URL('app.mjs',import.meta.url),'utf8');
  const ids=[...script.matchAll(/\$\('([^']+)'\)/g)].map(m=>m[1]);
  for(const id of ids)assert.ok(html.includes('id="'+id+'"'), 'Missing control: '+id);
});
