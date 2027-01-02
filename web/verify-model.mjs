export async function verifyFiles(repo,revision,checksums,install){
  const cache=await caches.open('transformers-cache');
  for(const [name,expected] of Object.entries(checksums)){
    const url='https://huggingface.co/Xenova/'+repo+'/resolve/'+revision+'/'+name;
    const valid=async response=>{
      const hash=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
      return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')===expected;
    };
    self.postMessage({type:'progress',text:'Checking '+name});
    const saved=await cache.match(url);
    if(saved&&await valid(saved))continue;
    if(saved)await cache.delete(url);
    if(!install)throw Error('Missing or damaged model file. Use Prepare translation to repair.');
    self.postMessage({type:'progress',text:'Downloading '+name});
    const timer=setInterval(()=>self.postMessage({type:'progress',text:'Downloading and checking '+name}),15000);
    try{
      const response=await fetch(url,{signal:AbortSignal.timeout(600000)});
      if(!response.ok)throw Error('Download failed for '+name+'. Reconnect and retry.');
      const bytes=await response.arrayBuffer();
      try{await cache.put(url,new Response(bytes));}
      catch{throw Error('Could not store '+name+'. Free storage space and retry in a regular browser window.');}
      const stored=await cache.match(url);
      if(!stored||!await valid(stored)){
        await cache.delete(url);
        throw Error('Model verification failed for '+name+'. Prepare again.');
      }
    }finally{clearInterval(timer);}
  }
}
