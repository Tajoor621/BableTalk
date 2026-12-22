import {tags,modelTags,languageName,phraseKeys,matchPhrase,ocrTags,speechTags,speechLocales} from './languages.mjs?v=20261222-1';
import {onlineTranslate} from './translation.mjs?v=20261222-1';
import {JobHub,SerialQueue,abortable} from './operations.mjs?v=20261222-1';
const $=id=>document.getElementById(id);
const source=$('source'),target=$('target'),input=$('input'),output=$('output');
let phrases=[],turns=[],lastRecord=null,lastTurnRecord=null,capture=null,nextId=0,tesseract=null;
const ASR_LIMIT=60,storageKey='BableTalk:pins:v1';
const statusIds={main:'status',turn:'turn-status',models:'model-status'};
function status(scope,message,error=false) {
  const node=$(statusIds[scope]);node.textContent=message;node.classList.toggle('error',error);
}
function refreshControls(){
  for(const [scope,id] of [['main','cancel-main'],['turn','cancel-turn'],['models','cancel']])$(id).hidden=!(jobs.active(scope)||capture?.scope===scope);
  const labels={mic:'🎙 Record & transcribe','browser-mic':'Speak & translate (browser)','record-turn-a':'🎙 Record '+languageName($('turn-source').value||'en'),'record-turn-b':'🎙 Record '+languageName($('turn-target').value||'ur'),'browser-turn-a':'Speak '+languageName($('turn-source').value||'en')+' (browser)','browser-turn-b':'Speak '+languageName($('turn-target').value||'ur')+' (browser)'};
  for(const [id,label] of Object.entries(labels)){
    const button=$(id);button.disabled=!!capture&&capture.buttonId!==id;
    button.textContent=capture?.buttonId===id?(capture.pending?'Cancel microphone':'■ Stop '+(capture.kind==='browser'?'speaking':'recording')):label;
  }
}
const jobs=new JobHub(refreshControls),localQueue=new SerialQueue();
function run(scope,fn){
  const job=jobs.start(scope);status(scope,'Working…');
  return Promise.resolve().then(()=>{job.check();return fn(job);}).catch(error=>{
    if(job.current())status(scope,error?.message||String(error),true);
  }).finally(()=>jobs.finish(job));
}
function cancelScope(scope){
  if(capture?.scope===scope)stopCapture(true);
  jobs.cancel(scope);status(scope,'Cancelled. Ready for another task.');refreshControls();
}
function tell(job,message,error=false){if(job.current())status(job.scope,message,error);}
function rememberReady(key){try{localStorage.setItem('BableTalk:prepared:'+key,'1');}catch{}}
function wasPrepared(key){try{return localStorage.getItem('BableTalk:prepared:'+key)==='1';}catch{return false;}}
function clearOutput(){output.value='';$('reverse-result').hidden=true;$('back-text').textContent='';}
function newInput(value){input.value=value.slice(0,4000);clearOutput();}
function resetLocale(select,tag){
  const previous=select.value;select.replaceChildren();
  for(const [locale,label] of speechLocales(tag)){const option=document.createElement('option');option.value=locale;option.textContent=label;select.append(option);}
  if([...select.options].some(o=>o.value===previous))select.value=previous;
}
function pair(scope,direction='a'){
  const a=scope==='main'?source.value:$('turn-source').value,b=scope==='main'?target.value:$('turn-target').value;
  return direction==='a'?{a,b,locale:$(scope==='main'?'source-locale':'turn-source-locale').value}:{a:b,b:a,locale:$('turn-target-locale').value};
}
function updatePair(scope){
  if(scope==='main'){resetLocale($('source-locale'),source.value);resetLocale($('target-locale'),target.value);renderPhrases();}
  else{
    const {a,b}=pair('turn');
    resetLocale($('turn-source-locale'),a);resetLocale($('turn-target-locale'),b);
    $('turn-a').textContent='Translate '+languageName(a)+' → '+languageName(b);
    $('turn-b').textContent='Translate '+languageName(b)+' → '+languageName(a);
    $('turn-offline').textContent=languageName(a)+' → '+languageName(b)+' offline';
    $('turn-offline-b').textContent=languageName(b)+' → '+languageName(a)+' offline';
  }
  refreshControls();
}
function selectPair(scope,a,b){
  if(scope==='main'){source.value=a;target.value=b;}else{$('turn-source').value=a;$('turn-target').value=b;}
  updatePair(scope);
}
function readPins(){try{
  const value=JSON.parse(localStorage.getItem(storageKey)||'[]');
  return Array.isArray(value)?value.filter(p=>p&&tags.includes(p.source)&&tags.includes(p.target)&&typeof p.input==='string'&&typeof p.output==='string'):[];
}catch{return [];}}
function writePins(rows){localStorage.setItem(storageKey,JSON.stringify(rows));}
function addEntry(parent,row,removable){
  const entry=document.createElement('div');entry.className='entry';
  const label=document.createElement('small');label.textContent=languageName(row.source)+' → '+languageName(row.target);
  const a=document.createElement('p');a.dir='auto';a.textContent=row.input;
  const b=document.createElement('p');b.dir='auto';b.className='translation';b.textContent=row.output;
  const actions=document.createElement('div');actions.className='small-actions';
  const open=document.createElement('button');open.textContent='Open';
  open.onclick=()=>{jobs.cancel('main');selectPair('main',row.source,row.target);newInput(row.input);output.value=row.output;status('main','Loaded for review.');};
  const listen=document.createElement('button');listen.textContent='Listen to translation';listen.onclick=()=>speak(row.output,row.target,speechLocales(row.target)[0][0],removable?'main':'turn');
  actions.append(open,listen);
  if(removable){const remove=document.createElement('button');remove.textContent='Remove';remove.onclick=()=>{try{writePins(readPins().filter(p=>p.id!==row.id));renderPins();}catch(e){status('main',e.message,true);}};actions.append(remove);}
  entry.append(label,a,b,actions);parent.appendChild(entry);
}
function renderPins(){const parent=$('pins');parent.replaceChildren();const rows=readPins();if(!rows.length)parent.textContent='No pinned translations yet.';for(const row of rows)addEntry(parent,row,true);}
function renderTurns(){const parent=$('turns');parent.replaceChildren();for(const row of turns)addEntry(parent,row,false);}
function renderPhrases(){
  const parent=$('phrases');parent.replaceChildren();
  const a=phraseKeys[source.value],b=phraseKeys[target.value],query=$('phrase-search').value.trim().toLowerCase();
  const rows=phrases.filter(row=>row[a]&&row[b]&&(row.category+' '+row[a]+' '+row[b]).toLowerCase().includes(query));
  if(!rows.length)parent.textContent='No preset phrases for this language pair or search.';
  for(const row of rows){
    const button=document.createElement('button');button.className='entry';
    const title=document.createElement('small');title.textContent=row.category;
    const original=document.createElement('span');original.dir='auto';original.textContent=row[a];
    const translated=document.createElement('span');translated.dir='auto';translated.className='translation';translated.textContent=row[b];
    button.append(title,original,translated);button.onclick=()=>{jobs.cancel('main');newInput(row[a]);output.value=row[b];status('main','Offline preset phrase.');};parent.appendChild(button);
  }
}
function currentRow(){if(!input.value.trim()||!output.value.trim())throw new Error('Complete a translation first.');return {source:source.value,target:target.value,input:input.value,output:output.value};}
function stopSpeech(){window.speechSynthesis?.cancel();}
function speak(text,tag,locale=tag,scope='main'){
  if(capture){status(scope,'Stop recording before playing speech.',true);return;}
  if(!text.trim()){status(scope,'No text to speak.',true);return;}
  if(!window.speechSynthesis||!window.SpeechSynthesisUtterance){status(scope,'Speech playback is unavailable in this browser.',true);return;}
  const voices=speechSynthesis.getVoices().filter(v=>v.lang.toLowerCase().split('-')[0]===tag);
  const voice=voices.find(v=>v.localService&&v.lang.toLowerCase()===locale.toLowerCase())||voices.find(v=>v.localService);
  if(!voice){status(scope,'No matching installed local voice. Add a voice in your device settings.',true);return;}
  stopSpeech();const utterance=new SpeechSynthesisUtterance(text);utterance.lang=voice.lang;utterance.voice=voice;utterance.rate=Number($('rate').value);
  utterance.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))status(scope,'Speech playback failed: '+e.error,true);};
  speechSynthesis.speak(utterance);
}
// Per-engine request lifecycle. A cancelled/failed worker is always discarded,
// no pending promise or message handler is permitted to lock the following task.
class LocalWorker {
  constructor(path){this.path=path;this.worker=null;this.ready=false;}
  close(){this.worker?.terminate();this.worker=null;this.ready=false;}
  async request(job,type,payload={}){
    job.check();
    if(!this.worker)this.worker=new Worker(this.path,{type:'module'});
    const worker=this.worker,id=++nextId;
    let timer;
    try{
      const result=await new Promise((resolve,reject)=>{
        const done=(fn,value)=>{clearTimeout(timer);job.signal.removeEventListener('abort',cancel);worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;fn(value);};
        const cancel=()=>done(reject,new DOMException('Cancelled.','AbortError'));
        job.signal.addEventListener('abort',cancel,{once:true});
        const timeout=()=>done(reject,new Error('The local engine stopped responding. Retry, try the smaller speech model, or use online translation.'));
        const arm=()=>{clearTimeout(timer);timer=setTimeout(timeout,90000);};
        arm();
        worker.onmessage=({data})=>{
          if(data.type==='progress'){arm();tell(job,data.text);return;}
          if(data.id!==id)return;
          if(data.type==='error')done(reject,new Error(data.text));else done(resolve,data.text);
        };
        worker.onerror=e=>done(reject,new Error(e.message||'Local model could not start. Check browser memory and connection.'));
        worker.onmessageerror=()=>done(reject,new Error('Local model returned an invalid message.'));
        try{worker.postMessage({id,type,...payload},payload.samples?[payload.samples.buffer]:[]);}catch(error){done(reject,error);}
      });
      job.check();this.ready=true;return result;
    }catch(error){this.close();throw error;}
  }
}
const translationWorker=new LocalWorker('./model-worker.mjs?v=20261222-1'),speechWorker=new LocalWorker('./speech-worker.mjs?v=20261222-1');
let speechQuality='',translator=null,translatorKey='';
async function browserEngine(job,a,b,allowDownload=false){
  const API=window.Translator,key=a+':'+b;
  if(!API?.availability||!API?.create)throw new Error('Built-in translation is unavailable in this browser.');
  if(translator&&translatorKey===key)return translator;
  const options={sourceLanguage:a,targetLanguage:b};
  const available=await abortable(API.availability(options),job.signal,2500,'Browser translator availability check timed out.');
  if(available==='unavailable'||(!allowDownload&&available!=='available'))throw new Error('Browser translation is not prepared for this pair.');
  const creating=API.create({...options,signal:job.signal,monitor(m){m.addEventListener('downloadprogress',e=>tell(job,'Browser model download · '+Math.round(e.loaded*100)+'%'));}});
  const result=await abortable(creating,job.signal,allowDownload?180000:10000,'Browser translator did not start.');
  job.check();translator?.destroy?.();translator=result;translatorKey=key;rememberReady('browser:'+key);return result;
}
async function localTranslation(job,text,a,b){
  const choice=$('engine').value;
  if(choice==='phrases')throw new Error('No exact offline phrase. Use online Translate or prepare a local model.');
  return localQueue.run(job,async()=>{
    if(choice==='browser'||(choice==='auto'&&(translatorKey===a+':'+b||wasPrepared('browser:'+a+':'+b)))){
      try{const engine=await browserEngine(job,a,b);const textOut=await abortable(engine.translate(text),job.signal,15000,'Browser translation timed out.');if(!textOut?.trim())throw new Error('No translation returned.');return {text:textOut,engine:'Browser local translation'};}catch(e){job.check();if(choice==='browser')throw e;}
    }
    if(!modelTags.includes(a)||!modelTags.includes(b))throw new Error('This language pair is not supported by M2M100. Try online Translate.');
    if(!translationWorker.ready&&!wasPrepared('translation'))throw new Error('Offline model not ready. Use Translate with internet, or prepare the offline model. No download was started.');
    speechWorker.close();speechQuality='';
    tell(job,'Loading prepared offline translation model…');
    const value=await translationWorker.request(job,'translate',{text,source:a,target:b});
    if(!value?.trim())throw new Error('Local model returned no translation.');
    rememberReady('translation');return {text:value,engine:'M2M100 · local model'};
  });
}
async function translateText(job,text,a,b,mode='auto'){
  text=text.trim();if(!text)throw new Error('Enter or import text first.');if(a===b)return {text,engine:'Same language'};
  const preset=matchPhrase(phrases,text,a,b);if(preset)return {text:preset,engine:'Offline preset phrase'};
  if(mode==='auto'&&navigator.onLine){
    try{const value=await onlineTranslate(text,a,b,{signal:job.signal,onProgress:message=>tell(job,message)});job.check();return {text:value,engine:'MyMemory · online translation'};}
    catch(e){job.check();if(!translationWorker.ready&&!wasPrepared('translation')&&!wasPrepared('browser:'+a+':'+b))throw e;tell(job,'Online service unavailable; trying prepared local translation…');}
  }
  return localTranslation(job,text,a,b);
}
function showMain(job,text,result){job.check();output.value=result.text;tell(job,result.engine+' · review the translation.'+(text.trim().split(/\s+/u).length===1&&result.engine.startsWith('MyMemory')?' Single words can be ambiguous; add context.':''));}
function addTurn(job,text,a,b,result){job.check();turns.push({source:a,target:b,input:text,output:result.text});renderTurns();$('turn-input').value='';tell(job,'Conversation turn added · '+result.engine+'.');}
function translateMain(mode='auto'){
  if(capture?.scope==='main')stopCapture(true);
  const text=input.value,{a,b}=pair('main');
  return run('main',async job=>{clearOutput();const result=await translateText(job,text,a,b,mode);showMain(job,text,result);});
}
function translateTurn(direction,mode='auto'){
  if(capture?.scope==='turn')stopCapture(true);
  const text=$('turn-input').value,{a,b}=pair('turn',direction);
  return run('turn',async job=>{const result=await translateText(job,text,a,b,mode);addTurn(job,text,a,b,result);});
}
async function prepareModel(job){
  const choice=$('engine').value,{a,b}=pair('main');
  if(choice==='phrases'){tell(job,'Preset phrases require no download.');return;}
  tell(job,'Preparing offline model. Online text and conversation remain available.');
  await localQueue.run(job,async()=>{
    if(choice==='browser'){if(a===b)throw new Error('Select two different languages.');await browserEngine(job,a,b,true);}
    else{speechWorker.close();speechQuality='';await translationWorker.request(job,'prepare');rememberReady('translation');}
  });tell(job,'Offline translation model ready.');
}
async function getOcr(){
  if(!tesseract)tesseract=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';
    const timer=setTimeout(()=>{script.remove();reject(new Error('Photo engine download timed out.'));},30000);
    script.onload=()=>{clearTimeout(timer);resolve(window.Tesseract);};script.onerror=()=>{clearTimeout(timer);script.remove();reject(new Error('Photo engine download failed.'));};document.head.append(script);
  }).catch(e=>{tesseract=null;throw e;});
  return tesseract;
}
async function ocr(job,tag,file){
  const lang=ocrTags[tag];if(!lang)throw new Error('Photo recognition is unavailable for this language.');
  if(file&&(!file.type.startsWith('image/')||file.size>15*1024*1024))throw new Error('Choose an image up to 15 MB.');
  return localQueue.run(job,async()=>{
    translationWorker.close();speechWorker.close();speechQuality='';
    const lib=await abortable(getOcr(),job.signal,35000);job.check();
    const creating=lib.createWorker(lang,1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0',langPath:'https://cdn.jsdelivr.net/npm/@tesseract.js-data/'+lang+'@1.0.0/4.0.0_best_int',logger:m=>tell(job,m.status+' · '+Math.round((m.progress||0)*100)+'%')});
    let engine;try{engine=await abortable(creating,job.signal,120000,'Photo model timed out.');job.check();if(!file){tell(job,'Photo recognition model prepared.');return;}const {data}=await abortable(engine.recognize(file),job.signal,90000,'Photo recognition timed out.');job.check();const text=data.text?.trim();if(!text)throw new Error('No readable text found.');newInput(text);tell(job,'Photo text recognized. Review it and tap Translate.');}
    finally{if(engine)await engine.terminate();else creating.then(e=>e.terminate(),()=>{});}
  });
}
async function audioSamples(blob,job){
  if(!blob?.size||blob.size>20*1024*1024)throw new Error('Choose an audio recording up to 20 MB and 60 seconds.');
  // OfflineAudioContext avoids the autoplay/suspended live AudioContext on iOS.
  const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  if(!Offline)throw new Error('This browser cannot decode recorded audio. Try Safari or an audio file.');
  const decode=new Offline(1,1,16000);
  const buffer=await abortable(decode.decodeAudioData(await blob.arrayBuffer()),job.signal,20000,'Audio decoding timed out. Try a short MP4/WAV recording.');
  if(!Number.isFinite(buffer.duration)||buffer.duration<0.1||buffer.duration>ASR_LIMIT+0.5)throw new Error('Choose speech between 0.1 and 60 seconds.');
  const offline=new Offline(1,Math.min(16000*ASR_LIMIT,Math.ceil(buffer.duration*16000)),16000);
  const node=offline.createBufferSource();node.buffer=buffer;node.connect(offline.destination);node.start();
  const rendered=await abortable(offline.startRendering(),job.signal,20000,'Audio resampling timed out.');
  return new Float32Array(rendered.getChannelData(0));
}
async function localSpeech(job,type,quality,payload={}){
  tell(job,'Waiting for the local speech engine. Online translation and other controls remain available.');
  return localQueue.run(job,async()=>{
    translationWorker.close();
    if(speechQuality!==quality){speechWorker.close();speechQuality=quality;}
    tell(job,type==='prepare'?'Preparing Whisper '+quality+'…':'Transcribing with Whisper '+quality+'… First use downloads the model.');
    const text=await speechWorker.request(job,type,{quality,...payload});rememberReady('speech-'+quality);return text;
  });
}
function speechSpec(scope,direction='a'){return {scope,direction,...pair(scope,direction),quality:$('speech-engine').value,auto:$('auto-voice-translation').checked,mode:$('voice-translation-mode').value};}
async function completeTranscript(job,spec,text){
  job.check();text=text.trim().slice(0,4000);if(!text)throw new Error('No speech recognized. Try again.');
  if(spec.scope==='main')newInput(text);else $('turn-input').value=text;
  tell(job,'Transcript ready. '+(spec.auto?'Translating the recognized words…':'Review the transcript and tap Translate.'));
  if(!spec.auto)return;
  try{const result=await translateText(job,text,spec.a,spec.b,spec.mode);if(spec.scope==='main')showMain(job,text,result);else addTurn(job,text,spec.a,spec.b,result);}
  catch(e){job.check();tell(job,'Transcript saved. Translation failed: '+e.message+' Tap Translate to retry.',true);}
}
function transcribe(spec,blob){
  if(capture?.scope===spec.scope)stopCapture(true);
  return run(spec.scope,async job=>{
    if(!speechTags.includes(spec.a))throw new Error('Whisper does not support this speech language.');
    tell(job,'Decoding the recording…');
    const samples=await audioSamples(blob,job);job.check();
    const text=await localSpeech(job,'transcribe',spec.quality,{language:spec.a,samples});
    await completeTranscript(job,spec,text);
  });
}
function saveRecording(spec,blob){
  const current=spec.scope==='main'?lastRecord:lastTurnRecord;
  if(current)URL.revokeObjectURL(current.url);
  const item={spec,blob,url:URL.createObjectURL(blob)};
  if(spec.scope==='main')lastRecord=item;else lastTurnRecord=item;
  $(spec.scope==='main'?'record-audio':'turn-audio').src=item.url;
  $(spec.scope==='main'?'record-preview':'turn-preview').hidden=false;
}
function endCapture(item){
  clearTimeout(item.timer);item.stream?.getTracks().forEach(track=>track.stop());
  if(capture===item){capture=null;refreshControls();}
}
function stopCapture(discard=false){
  const item=capture;if(!item)return;
  if(discard||item.pending){item.discard=true;item.recognition?.abort?.();if(item.recorder&&item.recorder.state!=='inactive'){try{item.recorder.stop();}catch{}}endCapture(item);return;}
  if(item.kind==='browser'){try{item.recognition.stop();clearTimeout(item.timer);item.timer=setTimeout(()=>{if(capture===item){item.recognition.onend?.();item.recognition.abort?.();}},6000);}catch{endCapture(item);status(item.scope,'Speech recognition stopped.');}return;}
  if(item.recorder?.state!=='inactive'){try{item.recorder.stop();}catch(e){endCapture(item);status(item.scope,e.message,true);}}
}
function beginCapture(buttonId,spec,kind){
  if(capture){if(capture.buttonId===buttonId)stopCapture();else status(spec.scope,'Finish the current microphone recording first.',true);return null;}
  jobs.cancel(spec.scope);stopSpeech();
  const item={buttonId,scope:spec.scope,spec,kind,pending:true,discard:false,timer:0};
  capture=item;refreshControls();return item;
}
async function recordVoice(buttonId,scope,direction='a'){
  const spec=speechSpec(scope,direction);
  if(capture){if(capture.buttonId===buttonId)stopCapture();return;}
  if(!speechTags.includes(spec.a)){status(scope,'Local speech model does not support this language.',true);return;}
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status(scope,'Microphone recording unavailable. Open in Safari/Chrome or use an audio file.',true);return;}
  const item=beginCapture(buttonId,spec,'local');if(!item)return;
  status(scope,'Allow microphone access to record.');
  item.timer=setTimeout(()=>{if(capture===item){item.discard=true;endCapture(item);status(scope,'Microphone permission timed out. Check browser permissions and try again.',true);}},30000);
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
    if(capture!==item){stream.getTracks().forEach(track=>track.stop());return;}
    item.stream=stream;clearTimeout(item.timer);
    const mime=['audio/mp4','audio/webm;codecs=opus','audio/webm'].find(t=>MediaRecorder.isTypeSupported?.(t));
    const recorder=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);item.recorder=recorder;
    const chunks=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    recorder.onerror=e=>{if(capture===item){item.discard=true;endCapture(item);status(scope,e.error?.message||'Microphone recording failed.',true);}};
    recorder.onstop=()=>{
      const discard=item.discard||capture!==item;endCapture(item);if(discard)return;
      const blob=new Blob(chunks,{type:recorder.mimeType||chunks[0]?.type||'audio/mp4'});
      if(!blob.size){status(scope,'No audio captured. Speak for a few seconds and try again.',true);return;}
      saveRecording(spec,blob);void transcribe(spec,blob);
    };
    recorder.start();item.pending=false;refreshControls();status(scope,'Recording. Tap Stop recording when finished.');
    item.timer=setTimeout(()=>{if(capture===item)stopCapture();},ASR_LIMIT*1000);
  }catch(error){if(capture===item){endCapture(item);status(scope,error.name==='NotAllowedError'?'Microphone permission denied. Allow it in browser settings and retry.':error.message,true);}}
}
function recognitionClass(){return window.SpeechRecognition||window.webkitSpeechRecognition;}
function browserVoice(buttonId,scope,direction='a'){
  if(capture){if(capture.buttonId===buttonId)stopCapture();return;}
  const spec=speechSpec(scope,direction),Recognition=recognitionClass();
  if(!Recognition){status(scope,'Browser speech is unavailable. Use Record & transcribe, or your keyboard microphone.',true);return;}
  // The explicitly labelled browser speech button may send audio to the OS/browser service.
  const item=beginCapture(buttonId,spec,'browser');if(!item)return;
  let recognition;try{recognition=new Recognition();}catch(e){endCapture(item);status(scope,e.message,true);return;}
  item.recognition=recognition;recognition.lang=spec.locale;recognition.continuous=false;recognition.interimResults=true;
  if('processLocally' in recognition)recognition.processLocally=false;
  let final='',interim='',failed=false;
  recognition.onresult=e=>{
    if(capture!==item)return;
    final='';interim='';for(let i=0;i<e.results.length;i++){const r=e.results[i];if(r.isFinal)final+=r[0].transcript+' ';else interim+=r[0].transcript+' ';}
    tellBrowser((final+interim).trim());
  };
  function tellBrowser(text){status(scope,text?'Recognized: '+text:'Listening…');}
  recognition.onerror=e=>{
    if(capture!==item)return;if(final.trim()){recognition.onend();return;}failed=true;item.discard=true;endCapture(item);
    status(scope,'Browser speech: '+e.error+'. Try Record & transcribe for local speech, or use the keyboard microphone.',true);
  };
  recognition.onend=()=>{
    if(capture!==item)return;endCapture(item);if(failed||item.discard)return;
    const text=final.trim();if(!text){status(scope,'No final speech recognized. Try again or record locally.',true);return;}
    void run(scope,job=>completeTranscript(job,spec,text));
  };
  if('processLocally' in recognition&&wasPrepared('speech-pack:'+spec.locale))recognition.processLocally=true;
  try{recognition.start();item.pending=false;refreshControls();status(scope,'Listening through browser speech service…');item.timer=setTimeout(()=>{if(capture===item){item.discard=true;recognition.abort?.();endCapture(item);status(scope,'Speech recognition timed out. Try recording locally.',true);}},65000);}
  catch(error){endCapture(item);status(scope,error.message,true);}
}
async function prepareSpeech(job){
  const Recognition=recognitionClass();if(!Recognition?.available||!Recognition?.install)throw new Error('This browser does not offer downloadable speech packs. Use Whisper for local recording.');
  const options={langs:[$('source-locale').value],processLocally:true};
  const available=await abortable(Recognition.available(options),job.signal,5000,'Speech pack availability timed out.');
  if(available==='unavailable')throw new Error('Local speech pack unavailable for this language.');
  if(available!=='available'&&!await abortable(Recognition.install(options),job.signal,120000,'Speech pack installation timed out.'))throw new Error('Speech pack installation failed.');
  job.check();rememberReady('speech-pack:'+options.langs[0]);tell(job,'Local speech pack ready. Browser speech will use it for this region where supported.');
}
function download(text,filename){
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
// All controls are bound once. Editing one workspace never cancels another.
const ordered=[...['ps','ur','ar','fa','en'],...tags.filter(t=>!['ps','ur','ar','fa','en'].includes(t)).sort((a,b)=>languageName(a).localeCompare(languageName(b)))];
for(const tag of ordered)for(const select of [source,target,$('turn-source'),$('turn-target')]){const option=document.createElement('option');option.value=tag;option.textContent=languageName(tag);select.append(option);}
selectPair('main','en','ur');selectPair('turn','en','ur');
for(const select of [source,target])select.onchange=()=>{if(capture?.scope==='main')stopCapture(true);jobs.cancel('main');clearOutput();updatePair('main');status('main','');};
for(const select of [$('turn-source'),$('turn-target')])select.onchange=()=>{if(capture?.scope==='turn')stopCapture(true);jobs.cancel('turn');updatePair('turn');status('turn','');};
input.oninput=()=>{if(capture?.scope==='main')stopCapture(true);jobs.cancel('main');clearOutput();status('main','Ready to translate.');};
$('turn-input').oninput=()=>{if(capture?.scope==='turn')stopCapture(true);jobs.cancel('turn');status('turn','Ready for a new turn.');};
$('swap').onclick=()=>{if(capture?.scope==='main')stopCapture(true);jobs.cancel('main');const {a,b}=pair('main'),old=output.value||input.value;selectPair('main',b,a);newInput(old);};
$('swap-turn').onclick=()=>{if(capture?.scope==='turn')stopCapture(true);jobs.cancel('turn');const {a,b}=pair('turn');selectPair('turn',b,a);$('turn-input').value='';status('turn','Conversation direction swapped.');};
$('turn-copy-pair').onclick=()=>{if(capture?.scope==='turn')stopCapture(true);jobs.cancel('turn');selectPair('turn',source.value,target.value);status('turn','Copied translator languages.');};
$('clear').onclick=()=>{cancelScope('main');newInput('');status('main','');};
$('translate').onclick=()=>translateMain();$('translate-offline').onclick=()=>translateMain('offline');
$('turn-a').onclick=()=>translateTurn('a');$('turn-b').onclick=()=>translateTurn('b');
$('turn-offline').onclick=()=>translateTurn('a','offline');$('turn-offline-b').onclick=()=>translateTurn('b','offline');
$('mic').onclick=()=>recordVoice('mic','main');$('browser-mic').onclick=()=>browserVoice('browser-mic','main');
$('record-turn-a').onclick=()=>recordVoice('record-turn-a','turn','a');$('record-turn-b').onclick=()=>recordVoice('record-turn-b','turn','b');
$('browser-turn-a').onclick=()=>browserVoice('browser-turn-a','turn','a');$('browser-turn-b').onclick=()=>browserVoice('browser-turn-b','turn','b');
$('retry-record').onclick=()=>{if(lastRecord){selectPair('main',lastRecord.spec.a,lastRecord.spec.b);void transcribe({...lastRecord.spec,quality:$('speech-engine').value,auto:$('auto-voice-translation').checked,mode:$('voice-translation-mode').value},lastRecord.blob);}};
$('retry-turn').onclick=()=>{if(lastTurnRecord){const s=lastTurnRecord.spec;selectPair('turn',s.direction==='a'?s.a:s.b,s.direction==='a'?s.b:s.a);void transcribe({...s,quality:$('speech-engine').value,auto:$('auto-voice-translation').checked,mode:$('voice-translation-mode').value},lastTurnRecord.blob);}};
$('reverse').onclick=()=>{let row;try{row=currentRow();}catch(e){status('main',e.message,true);return;}return run('main',async job=>{const result=await translateText(job,row.output,row.target,row.source);job.check();$('back-text').textContent=result.text;$('reverse-result').hidden=false;tell(job,'Reverse translation is a review aid.');});};
$('prepare').onclick=()=>run('models',prepareModel);
$('prepare-ocr').onclick=()=>run('models',job=>ocr(job,source.value));
$('prepare-whisper').onclick=()=>run('models',async job=>{await localSpeech(job,'prepare',$('speech-engine').value);tell(job,'Whisper speech model ready.');});
$('prepare-speech').onclick=()=>run('models',prepareSpeech);
$('persist').onclick=()=>run('models',async job=>{const granted=await navigator.storage?.persist?.(),estimate=await navigator.storage?.estimate?.();tell(job,(granted?'Persistent storage granted.':'Browser may evict files.')+(estimate?' Approx. '+Math.round((estimate.quota-estimate.usage)/1024/1024)+' MB free.':''));});
$('cancel-main').onclick=()=>cancelScope('main');$('cancel-turn').onclick=()=>cancelScope('turn');$('cancel').onclick=()=>cancelScope('models');
for(const id of ['photo','camera'])$(id).onchange=()=>{const file=$(id).files[0];$(id).value='';if(file)void run('main',job=>ocr(job,source.value,file));};
$('document').onchange=()=>{const file=$('document').files[0];$('document').value='';if(file)void run('main',async job=>{if(file.size>262144)throw new Error('Choose a text file up to 256 KB.');const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());job.check();if(Array.from(text).length>4000)throw new Error('Use a text excerpt of up to 4,000 characters.');newInput(text);tell(job,'Text imported.');});};
for(const [id,scope,direction] of [['recording','main','a'],['turn-audio-a','turn','a'],['turn-audio-b','turn','b']])$(id).onchange=()=>{const file=$(id).files[0];$(id).value='';if(file){const spec=speechSpec(scope,direction);saveRecording(spec,file);void transcribe(spec,file);}};
$('stop-speech').onclick=stopSpeech;
document.addEventListener('visibilitychange',()=>{if(document.hidden&&capture){const scope=capture.scope;stopCapture(true);status(scope,'Recording stopped when the app went into the background.');}});
$('speak-source').onclick=()=>speak(input.value,source.value,$('source-locale').value);$('speak-target').onclick=()=>speak(output.value,target.value,$('target-locale').value);
async function simpleAction(scope,fn){try{await fn();}catch(e){status(scope,e.message,true);}}
$('copy').onclick=()=>simpleAction('main',async()=>{const row=currentRow();if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable. Select and copy the translation manually.');await navigator.clipboard.writeText(row.output);status('main','Copied.');});
$('share').onclick=()=>simpleAction('main',async()=>{const row=currentRow(),text=row.input+'\n\n'+row.output;if(navigator.share)await navigator.share({title:'BableTalk translation',text});else download(text,'BableTalk-translation.txt');});
$('large').onclick=()=>{const on=output.classList.toggle('large');$('large').setAttribute('aria-pressed',String(on));};
$('pin').onclick=()=>simpleAction('main',()=>{const row=currentRow();let pins=readPins().filter(p=>!(p.source===row.source&&p.target===row.target&&p.input===row.input&&p.output===row.output));pins.unshift({...row,id:crypto.randomUUID()});writePins(pins);renderPins();status('main','Pinned on this device.');});
$('add-turn').onclick=()=>simpleAction('turn',()=>{turns.push(currentRow());renderTurns();status('turn','Existing translation added.');});
$('clear-turns').onclick=()=>{cancelScope('turn');turns=[];renderTurns();$('turn-input').value='';status('turn','Conversation cleared.');};
$('export-turns').onclick=()=>{if(turns.length)download(turns.map(t=>languageName(t.source)+' → '+languageName(t.target)+'\n'+t.input+'\n'+t.output).join('\n\n'),'BableTalk-conversation.txt');else status('turn','No conversation turns to export.',true);};
$('phrase-search').oninput=renderPhrases;renderPins();renderTurns();
fetch('../src/translate/phrases.json?v=20261222-1').then(r=>{if(!r.ok)throw new Error('Phrasebook failed to load.');return r.json();}).then(v=>{phrases=v;renderPhrases();}).catch(e=>status('main',e.message,true));
function network(){$('network').textContent=navigator.onLine?'Device online':'Offline';}
window.addEventListener('online',network);window.addEventListener('offline',network);network();
let installPrompt;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;});
$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true;}};
window.addEventListener('appinstalled',()=>{$('install').hidden=true;});
if('serviceWorker' in navigator){const controlled=!!navigator.serviceWorker.controller;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(controlled)status('models','BableTalk has an update. Reload after finishing current work.');});navigator.serviceWorker.register('../sw.js?v=20261222-1',{updateViaCache:'none'}).catch(e=>status('models','Offline shell setup failed: '+e.message,true));}
