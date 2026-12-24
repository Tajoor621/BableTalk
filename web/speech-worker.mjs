import { speechTags } from './languages.mjs?v=20261224-11';
let pipelinePromise;
async function prepare(quality) {
  if (!pipelinePromise) pipelinePromise=(async()=>{
    const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js');
    env.allowLocalModels=false;
    env.useBrowserCache=true;
    env.backends.onnx.wasm.numThreads=1;
    env.backends.onnx.wasm.proxy=false;
    const base=quality==='base';
    return pipeline('automatic-speech-recognition',base?'Xenova/whisper-base':'Xenova/whisper-tiny',{
      revision:base?'64da57285918e20ea79ea5c88eed7197933abaa8':'5332fcc35e32a33b86612b9a57a89be7906102b1',
      dtype:'q8',
      device:'wasm',
      progress_callback:p=>{
        if(p.status==='initiate')self.postMessage({type:'progress',text:'Preparing speech '+(p.file||'model')+'…'});
        if(p.status==='progress')self.postMessage({type:'progress',text:'Downloading speech '+p.file+' · '+Math.round(p.progress||0)+'%'});
      },
    });
  })().catch(error=>{pipelinePromise=null;throw error;});
  return pipelinePromise;
}
self.onmessage=async({data})=>{
  const {id,type,language,samples,quality}=data;
  try{
    if(type==='prepare'){await prepare(quality);self.postMessage({id,type:'ready'});return;}
    if(type!=='transcribe')throw new Error('Unknown speech task.');
    if(!speechTags.includes(language))throw new Error('Whisper does not support the selected speech language.');
    if(!(samples instanceof Float32Array)||samples.length<1600||samples.length>16000*61)throw new Error('Choose speech between 0.1 and 60 seconds.');
    const peak=samples.reduce((max,v)=>Math.max(max,Math.abs(v)),0);
    if(!Number.isFinite(peak)||peak<0.0001)throw new Error('No audible recording was found.');
    const transcriber=await prepare(quality);
    self.postMessage({type:'progress',text:'Recognizing speech on this device…'});
    const result=await transcriber(samples,{language,task:'transcribe',chunk_length_s:25,stride_length_s:4,max_new_tokens:448});
    const text=result.text?.trim();
    if(!text)throw new Error('No speech was recognised. Try again with clear speech.');
    self.postMessage({id,type:'result',text});
  }catch(error){self.postMessage({id,type:'error',text:error.message||String(error)});}
};
