import {verifyFiles} from './verify-model.mjs?v=20270102-2';
import { speechTags } from './languages.mjs?v=20270102-2';
const checksums={
  "tiny": {
    "onnx/decoder_model_merged_quantized.onnx": "6c0c125986b007d2e3734bec84c18bda0152071b90b87fadac6d7764499927a0",
    "onnx/encoder_model_quantized.onnx": "fd9d995b9dcb0520f0dbf6cf68651af639fc385f594d9d876e69ca2802dc438e",
    "generation_config.json": "68ac791fcb4999461a313472125042934656240ba1cba7d1c2627fcbb19ac24c",
    "tokenizer_config.json": "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce",
    "config.json": "2b2e4e519084e0ea028b19b153f95202735a971870d6844aa26e559edd292e94",
    "preprocessor_config.json": "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d",
    "tokenizer.json": "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566"
  },
  "base": {
    "onnx/decoder_model_merged_quantized.onnx": "a6beb6baabb66f00b6a686d828c95ffca6146d51900cbad0266cad38f64cf861",
    "onnx/encoder_model_quantized.onnx": "3e345e977b55620a37c0c2b2af0644e019afdfad562dcf71eb929bb7274285f9",
    "preprocessor_config.json": "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d",
    "tokenizer_config.json": "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce",
    "config.json": "d1d347fdb422e6347c2f843a90d375aa67ea3f4b3e20d2c3075f9a9f6243685b",
    "tokenizer.json": "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566",
    "generation_config.json": "3bba359e33fdd6dc1c10f71846a477d339b0242f462f70ea1dd73274caa38d05"
  }
};
let pipelinePromise;
async function prepare(quality) {
  if (!pipelinePromise) pipelinePromise=(async()=>{
    const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js');
    env.allowLocalModels=false;
    env.useBrowserCache=true;
    env.backends.onnx.wasm.numThreads=1;
    env.backends.onnx.wasm.proxy=false;
    const base=quality==='base';
    const revision=base?'64da57285918e20ea79ea5c88eed7197933abaa8':'5332fcc35e32a33b86612b9a57a89be7906102b1';
    const name=base?'base':'tiny';
    await verifyFiles('whisper-'+name,revision,checksums[name],true);
    return pipeline('automatic-speech-recognition','Xenova/whisper-'+name,{
      revision,
      dtype:'q8',
      device:'wasm',
      progress_callback:p=>{
        if(p.status==='initiate')self.postMessage({type:'progress',text:'Preparing speech '+(p.file||'model')+'…'});
        if(p.status==='progress')self.postMessage({type:'progress',text:'Loading speech '+p.file+' · '+Math.round(p.progress||0)+'%'});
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
    const result=await transcriber(samples,{language:language==='jv'?'jw':language,task:'transcribe',chunk_length_s:25,stride_length_s:4,max_new_tokens:448});
    const text=result.text?.trim();
    if(!text)throw new Error('No speech was recognised. Try again with clear speech.');
    self.postMessage({id,type:'result',text});
  }catch(error){self.postMessage({id,type:'error',text:error.message||String(error)});}
};
