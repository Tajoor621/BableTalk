// Dictionary resources are same-origin, compressed, and never contain a query.
import {normalizeLookup} from './languages.mjs?v=20270102-2';
export const normalizeWord=(s,tag)=>normalizeLookup(tag==='tr'||tag==='az'?s.toLocaleLowerCase(tag):s).replace(/[كي]/g,c=>c==='ك'?'ک':'ی').replace(/\u200c/g,' ');
export const root=new URL('./dictionaries/library/',import.meta.url);
export const version=new URL(import.meta.url).search;
export const resource=name=>new URL(name+version,root);
let catalog;
export async function inventory(){
  if(!catalog){
    const r=await fetch(resource('catalog.json'));
    if(!r.ok)throw Error('Dictionary catalog unavailable. Connect once to prepare dictionaries.');
    catalog=await r.json();
  }
  return catalog;
}
const CACHE='babletalk-lexicons-1';
async function valid(bytes,info){
  if(bytes.byteLength!==info.size)return false;
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')===info.sha256;
}
export async function checkedCache(name,info){
  if(!globalThis.caches)return;
  const url=resource(name+'.bin');
  // A release can reuse an older optional pack only after checking its digest.
  const optional=info.optional||info.wikdict;
  const cache=optional?await caches.open(CACHE):null;
  const stored=await caches.match(url)||await cache?.match(url,{ignoreSearch:true});
  if(!stored)return;
  const bytes=await stored.arrayBuffer();
  if(await valid(bytes,info)){
    if(cache&&!await cache.match(url))await cache.put(url,new Response(bytes));
    return bytes;
  }
  // Remove only the bad entry, including a damaged preinstalled shell copy.
  for(const key of await caches.keys()){
    if(key===CACHE||key.startsWith('babletalk-shell-'))await (await caches.open(key)).delete(url,{ignoreSearch:true});
  }
  throw Error('Dictionary verification failed. Reconnect and retry.');
}
export async function preparePack(name,signal){
  const info=(await inventory())[name];
  if(!info)throw Error('Unknown pack.');
  const stored=await checkedCache(name,info);
  if(stored)return stored;
  const url=resource(name+'.bin');
  const response=await fetch(url,{signal,cache:'reload'});
  if(!response.ok)throw Error('Reconnect and prepare the offline dictionaries.');
  const bytes=await response.arrayBuffer();
  if(!await valid(bytes,info))throw Error('Dictionary verification failed. Reconnect and retry.');
  if(globalThis.caches)await (await caches.open(CACHE)).put(url,new Response(bytes)).catch(()=>{});
  return bytes;
}
export async function unpack(name){
  const bytes=await preparePack(name);
  if(!globalThis.DecompressionStream)throw Error('Update your browser to open compressed dictionaries.');
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
export function englishForms(key){
  const forms=new Set([key]);
  const irregular={went:'go',gone:'go',ran:'run',wrote:'write',written:'write',spoke:'speak',spoken:'speak',bought:'buy',brought:'bring',took:'take',taken:'take',ate:'eat',eaten:'eat',drank:'drink',drunk:'drink',saw:'see',seen:'see',gave:'give',given:'give',was:'be',were:'be',been:'be',had:'have',did:'do',done:'do',children:'child',women:'woman',men:'man',feet:'foot',mice:'mouse',teeth:'tooth',better:'good',best:'good'};
  if(Object.hasOwn(irregular,key))forms.add(irregular[key]);
  if(/(ies|ied)$/.test(key))forms.add(key.slice(0,-3)+'y');
  if(key.length>3&&key.endsWith('s'))forms.add(key.slice(0,-1));
  if(/(ches|shes|xes|oes|sses)$/.test(key))forms.add(key.slice(0,-2));
  if(/(ing|ed)$/.test(key)){
    const stem=key.replace(/(ing|ed)$/,'');
    forms.add(stem);forms.add(stem+'e');
    if(/([b-df-hj-np-tv-z])\1$/.test(stem))forms.add(stem.slice(0,-1));
  }
  return forms;
}
export function oneEdit(a,b){
  if(a.length>b.length)return oneEdit(b,a);
  if(b.length-a.length>1||a===b)return false;
  let i=0;while(i<a.length&&a[i]===b[i])i++;
  if(a.length!==b.length)return a.slice(i)===b.slice(i+1);
  return a.slice(i+1)===b.slice(i+1)||
    (a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
}
export function visualEntries(data,a,b){
  const dest=data[b]||{},rows=[];
  for(const [concept,original] of Object.entries(data[a]||{})){
    if(!dest[concept])continue;
    const pos=/^[A-Z]{2}$/.test(concept)?'place':/^[a-z]{2}$/.test(concept)?'language':'picture';
    rows.push({original,translation:dest[concept],pos,definition:pos==='picture'?concept:'',source:'Unicode CLDR'});
  }
  return rows;
}
