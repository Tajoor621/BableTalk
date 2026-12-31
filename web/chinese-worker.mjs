import {CHINESE_ASSET,CHINESE_CACHE,inkLines,prepareLine,decodeCTC} from './chinese-ocr.mjs?v=20261231-1';
let ready=null;
const hex=buffer=>[...new Uint8Array(buffer)].map(b=>b.toString(16).padStart(2,'0')).join('');
async function verifiedModel(progress){
  let cache;
  try{cache=await caches.open(CHINESE_CACHE);}catch{}
  const check=async bytes=>bytes.byteLength===CHINESE_ASSET.bytes&&hex(await crypto.subtle.digest('SHA-256',bytes))===CHINESE_ASSET.sha256;
  let stored=await cache?.match(CHINESE_ASSET.url);
  if(stored){const bytes=await stored.arrayBuffer();if(await check(bytes))return bytes;await cache.delete(CHINESE_ASSET.url);}
  progress('Downloading Chinese handwriting model (16.5 MB)…');
  const response=await fetch(CHINESE_ASSET.url,{credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw new Error('Chinese model download returned HTTP '+response.status+'. Reconnect and try Prepare Chinese handwriting.');
  const bytes=await response.arrayBuffer();
  if(!await check(bytes))throw new Error('Chinese handwriting model failed its integrity check.');
  try{await cache?.put(CHINESE_ASSET.url,new Response(bytes));}catch{}
  return bytes;
}
// Pre-cache the exact runtime needed for subsequent offline app launches.
async function prepareRuntime(runtime,progress){
  let cache;
  try{cache=await caches.open('babletalk-runtime-v1');}catch{return;}
  for(const [name,sha] of [
    ['ort.wasm.min.mjs','6ef726f355b791129f7ddf3f62e7877a16b9b777abe87004b8ab306e6b9cf265'],
    ['ort-wasm-simd-threaded.mjs','30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8'],
    ['ort-wasm-simd-threaded.wasm','71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4']
  ]){
    const url=runtime+name;let response=await cache.match(url);
    if(!response||hex(await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer()))!==sha){
      await cache.delete(url);progress('Preparing Chinese OCR runtime…');
      response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'});
      if(!response.ok||hex(await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer()))!==sha)throw new Error('Chinese OCR runtime failed its integrity check.');
      try{await cache.put(url,response);}catch{}
    }
  }
}
async function prepare(progress){
  if(!ready)ready=(async()=>{
    progress('Loading local Chinese handwriting recognition…');
    const {runtime}=CHINESE_ASSET;
    const [ort,model,dict]=await Promise.all([
      prepareRuntime(runtime,progress).then(()=>import(runtime+'ort.wasm.min.mjs')),verifiedModel(progress),
      fetch(new URL('./chinese-characters.json?v=20261231-1',import.meta.url)).then(r=>{if(!r.ok)throw new Error('Chinese character dictionary unavailable. Reload the app.');return r.json();})
    ]);
    if(!Array.isArray(dict)||dict.length!==18383)throw new Error('Invalid Chinese character dictionary.');
    // iOS/PWA is not necessarily cross-origin isolated. One WASM thread only.
    ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths=runtime;
    const session=await ort.InferenceSession.create(model,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
    return {ort,session,dict};
  })().catch(error=>{ready=null;throw error;});
  return ready;
}
self.onmessage=async({data})=>{
  const {id,type,image}=data;
  const progress=text=>self.postMessage({id,type:'progress',text});
  try{
    const {ort,session,dict}=await prepare(progress);
    if(type==='prepare'){self.postMessage({id,type:'ready',text:'Chinese handwriting model ready.'});return;}
    if(type!=='recognize'||!image)throw new Error('Invalid recognition request.');
    const {lines,invert}=inkLines(image);
    if(!lines.length){self.postMessage({id,type:'result',text:{text:'',confidence:0,review:true}});return;}
    const texts=[],confidences=[];
    for(const [i,box] of lines.entries()){
      progress('Reading Chinese line '+(i+1)+' of '+lines.length+' locally…');
      const {values,dims}=prepareLine(image,box,invert);
      const input=new ort.Tensor('float32',values,dims);
      const result=await session.run({[session.inputNames[0]]:input});
      const output=result[session.outputNames[0]];
      const decoded=decodeCTC(output.data,output.dims,dict);
      if(decoded.text){texts.push(decoded.text);confidences.push(decoded.confidence);}
      input.dispose?.();output.dispose?.();
    }
    if(!texts.length){self.postMessage({id,type:'result',text:{text:'',confidence:0,review:true}});return;}
    const confidence=confidences.reduce((a,b)=>a+b,0)/confidences.length;
    self.postMessage({id,type:'result',text:{text:texts.join('\n'),confidence:Math.round(confidence*100),review:confidence<.8||texts.length!==lines.length}});
  }catch(error){self.postMessage({id,type:'error',text:error?.message||String(error)});}
};
