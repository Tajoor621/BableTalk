/* eslint-env serviceworker */
/* BableTalk's offline web app. Never cache user text, audio or image input. */
const SHELL = 'babletalk-shell-v30';
const RUNTIME = 'babletalk-runtime-v1';
const root = new URL('./', self.location.href);
const files = ['web/verify-model.mjs?v=20270102-2','web/library.mjs?v=20270102-2','web/library-worker.mjs?v=20270102-2','web/study.mjs?v=20270102-2','web/wordbook.mjs?v=20270102-2','web/dictionaries/library/catalog.json?v=20270102-2','web/dictionaries/library/visual.bin?v=20270102-2','web/dictionaries/library/english.bin?v=20270102-2','web/dictionaries/library/zh.bin?v=20270102-2','web/dictionaries/library/fa.bin?v=20270102-2','web/dictionaries/library/ar.bin?v=20270102-2','web/dictionaries/library/ht.bin?v=20270102-2','web/dictionaries/library/fy.bin?v=20270102-2','web/dictionaries/library/ilo.bin?v=20270102-2','web/dictionaries/library/ln.bin?v=20270102-2','web/dictionaries/library/mg.bin?v=20270102-2','web/dictionaries/library/yi.bin?v=20270102-2','web/dictionaries/library/ss.bin?v=20270102-2','web/dictionaries/library/eo.bin?v=20270102-2','web/dictionaries/library/tl.bin?v=20270102-2','web/dictionaries/library/oc.bin?v=20270102-2','web/dictionaries/library/su.bin?v=20270102-2','web/dictionaries/library/ceb.bin?v=20270102-2','web/dictionaries/library/ff.bin?v=20270102-2','web/dictionaries/library/hi.bin?v=20270102-2','web/dictionaries/library/UNICODE.txt','web/dictionaries/library/WORDNET.txt','web/card.json','web/phrase.json','assets/maskable.png','./','index.html','about.html','assets/site.css','assets/favicon-32.png','assets/icon-192.png','assets/icon-512.png','assets/apple-touch-icon.png','site.webmanifest?v=20270102-2','web/','web/?v=20270102-2','web/index.html','web/styles.css?v=20270102-2','web/app.mjs?v=20270102-2','web/ocr.mjs?v=20270102-2','web/chinese-ocr.mjs?v=20270102-2','web/chinese-worker.mjs?v=20270102-2','web/chinese-characters.json?v=20270102-2','web/model-worker.mjs?v=20270102-2','web/speech-worker.mjs?v=20270102-2','web/languages.mjs?v=20270102-2','web/translation.mjs?v=20270102-2','web/operations.mjs?v=20270102-2','src/translate/phrases.json?v=20270102-2','web/dictionary.mjs?v=20270102-2','web/imports.mjs?v=20270102-2','web/dictionaries/manifest.json?v=20270102-2','web/dictionaries/core-manifest.json?v=20270102-2','web/dictionaries/core-fa-01.json?v=20270102-2','web/dictionaries/core-ar-01.json?v=20270102-2','web/dictionaries/ATTRIBUTION.html','web/dictionaries/ps-01.json?v=20270102-2','web/dictionaries/ps-02.json?v=20270102-2','web/dictionaries/ur-01.json?v=20270102-2','web/dictionaries/ur-02.json?v=20270102-2','web/dictionaries/ur-03.json?v=20270102-2','web/dictionaries/ur-04.json?v=20270102-2','web/dictionaries/ur-05.json?v=20270102-2','web/dictionaries/ur-06.json?v=20270102-2','web/dictionaries/ur-07.json?v=20270102-2','web/dictionaries/ur-08.json?v=20270102-2','web/dictionaries/ur-09.json?v=20270102-2','web/dictionaries/ur-10.json?v=20270102-2','web/dictionaries/ur-11.json?v=20270102-2','web/dictionaries/ur-12.json?v=20270102-2','web/dictionaries/ur-13.json?v=20270102-2'];
const shellUrls = new Set(files.map(path => new URL(path, root).href));
self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll([...shellUrls])).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async()=>{
    for(const name of await caches.keys()){
      if(name.startsWith('babletalk-shell-') && name!==SHELL) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
function runtimeResource(url) {
  if(url.href.startsWith(new URL('web/vendor/ocr-6/',root).href))return true;
  // Immutable, versioned library/runtime files only. Model weights use
  // Transformers.js Cache Storage and OCR traineddata uses its own IndexedDB.
  return url.origin==='https://cdn.jsdelivr.net' && (
    url.pathname.startsWith('/npm/@huggingface/transformers@3.7.2/') ||
    /^\/npm\/onnxruntime-web@[0-9][^/]*\/dist\//.test(url.pathname) ||
    url.pathname.startsWith('/npm/tesseract.js@6.0.1/') ||
    url.pathname.startsWith('/npm/pdfjs-dist@4.10.38/') ||
    url.pathname.startsWith('/npm/tesseract.js-core@6.0.0/') ||
    /^\/npm\/@tesseract\.js-data\/[a-z_]+@1\.0\.0\//.test(url.pathname)
  );
}
self.addEventListener('fetch', event => {
  const request=event.request;
  if(request.method!=='GET')return;
  const url = new URL(request.url);
  if (request.mode==='navigate' && url.origin===root.origin && url.pathname.startsWith(root.pathname)) {
    event.respondWith((async()=>{
      try {const response=await fetch(request,{cache:'no-cache'});if(response.ok)return response;throw new Error('Navigation failed');}
      catch {return await caches.match(request) || await caches.match(new URL('web/?v=20270102-2',root).href) || Response.error();}
    })());
  } else if (shellUrls.has(url.href)) {
    event.respondWith((async()=>{
      const cache=await caches.open(SHELL);
      const cached=await cache.match(request);
      if(cached)return cached;
      const response=await fetch(request);
      if(response.ok)await cache.put(request,response.clone()).catch(()=>{});
      return response;
    })());
  } else if (runtimeResource(url)) {
    event.respondWith((async()=>{
      const cache=await caches.open(RUNTIME);
      const cached=await cache.match(request);
      if(cached)return cached;
      const response=await fetch(request);
      // Do not let cache quota failures break online use.
      if (response.ok || response.type==='opaque') await cache.put(request,response.clone()).catch(()=>{});
      return response;
    })());
  }
});

// One-use handoff. Never put content in navigation URLs, storage or logs.
const shares=new Map();
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='POST'||request.url!==new URL('web/share',root).href)return;
  event.respondWith((async()=>{
    const destination=new URL('web/',root);
    try{
      if(shares.size>=4)throw new Error();
      const data=await request.formData();
      const file=data.get('file');
      const text=['title','text','url'].map(key=>data.get(key)).filter(v=>typeof v==='string'&&v).join('\n');
      if(data.getAll('file').length>1||file?.size>20000000||text.length>120000||(!file&&!text))throw new Error();
      const id=crypto.randomUUID();
      shares.set(id,{text,file:file instanceof File?file:null});
      setTimeout(()=>shares.delete(id),60000);
      destination.hash='share-'+id;
    }catch{destination.hash='share-error';}
    return Response.redirect(destination,303);
  })());
});
self.addEventListener('message',event=>{
  if(event.data?.type!=='read-share'||!event.source?.url.startsWith(new URL('web/',root).href))return;
  const id=event.data.id;
  event.ports[0]?.postMessage(shares.get(id)||null);
  shares.delete(id);
});
self.addEventListener('widgetinstall',event=>{
  if(event.widget.definition.tag!=='travel-phrases')return;
  event.waitUntil((async()=>{
    const read=async path=>{
      const url=new URL(path,root).href;
      return (await caches.match(url)||await fetch(url)).text();
    };
    await self.widgets.updateByTag('travel-phrases',{template:await read('web/card.json'),data:await read('web/phrase.json')});
  })());
});
