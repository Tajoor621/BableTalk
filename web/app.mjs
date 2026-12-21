import { tags, modelTags, languageName, phraseKeys, matchPhrase, ocrTags, speechTags, speechLocales } from './languages.mjs?v=20261221-5';
import { onlineTranslate } from './translation.mjs?v=20261221-5';
const $ = id => document.getElementById(id);
const source = $('source'), target = $('target'), input = $('input'), output = $('output');
let phrases = [], turns = [], busy = false, interruptible = false, generation = 0, worker = null, task = null, nextId = 0;
let translator = null, translatorKey = '', modelLoaded = false, recognizer = null, tesseract = null, ocrWorker = null;
let ocrGeneration = 0;
let speechWorker=null,speechTask=null,speechModelKey='',recording=null,onlineController=null,speechReady=false;
let lastRecord=null,lastTurnRecord=null;
const ASR_LIMIT=60;
const status = (message, error = false, model = false) => {
  const node = $(model ? 'model-status' : 'status');
  if(!model) { $('turn-status').textContent=message; $('turn-status').classList.toggle('error',error); }
  node.textContent = message;
  node.classList.toggle('error', error);
};
const storageKey = 'BableTalk:pins:v1';
const locks = ['source','target','source-locale','target-locale','input','translate','translate-offline','swap','swap-turn','prepare','prepare-ocr','prepare-speech','prepare-whisper','speech-engine','engine','camera','photo','document','recording','clear','mic','reverse','pin','add-turn','browser-mic','online-speech','turn-input','record-turn-a','record-turn-b','turn-a','turn-b','turn-offline','turn-offline-b','retry-record','retry-turn','clear-turns'];
// Expensive downloads / transcription are optional and preemptible. Text input
// and a new translation must remain usable even while a model is preparing.
const interruptControls=new Set(['source','target','source-locale','target-locale','input','translate','translate-offline','swap','swap-turn','clear','mic','browser-mic','turn-input','record-turn-a','record-turn-b','turn-a','turn-b','turn-offline','turn-offline-b','retry-record','retry-turn']);
function setBusy(value, canInterrupt=false) {
  busy = value; interruptible=value&&canInterrupt;
  locks.forEach(id => { $(id).disabled = value && !(interruptible&&interruptControls.has(id)); });
  for(const id of ['cancel','cancel-main','cancel-turn']) $(id).hidden = !value;
  document.querySelectorAll('label.button').forEach(label=>label.classList.toggle('disabled',value));
}
function cancelOperation(message='Cancelled.') {
  ++generation; ++ocrGeneration;
  onlineController?.abort();onlineController=null;
  if(task){const pending=task;task=null;releaseTranslationWorker();pending.reject(new Error('Cancelled.'));}
  if(speechTask){const pending=speechTask;speechTask=null;releaseSpeechWorker();pending.reject(new Error('Cancelled.'));}
  if(recording){
    const capture=recording;capture.discard=true;
    if(capture.recorder.state!=='inactive')capture.recorder.stop();
    finishCapture(capture);
  }
  if(recognizer){const previous=recognizer;recognizer=null;previous.abort?.();$('browser-mic').textContent='Browser dictation';}
  if(ocrWorker){void ocrWorker.terminate();ocrWorker=null;}
  setBusy(false);status(message);status(message,false,true);
}
function interruptWork() {
  if(busy&&interruptible){cancelOperation('Previous operation stopped.');return true;}
  return !busy&&!recognizer&&!recording;
}
async function run(fn, model = false, optional = model) {
  if (!interruptWork()) return;
  const op = ++generation;
  setBusy(true,optional);
  status('', false, model);
  try { await fn(op); } catch (error) {
    if (op === generation) status(error?.message || String(error), true, model);
  } finally { if (op === generation) setBusy(false); }
}
function clearOutput() {
  output.value = '';
  $('reverse-result').hidden = true;
  $('back-text').textContent = '';
}
function newInput(value) { input.value = value.slice(0, 4000); clearOutput(); }
function resetLocale(select,tag) {
  const previous=select.value; select.replaceChildren();
  for(const [locale,label] of speechLocales(tag)) {const option=document.createElement('option');option.value=locale;option.textContent=label;select.append(option);}
  if([...select.options].some(o=>o.value===previous))select.value=previous;
}
function updatePair() {
  resetLocale($('source-locale'),source.value);resetLocale($('target-locale'),target.value);
  renderPhrases();updateTurnControls();
}
function selectPair(a,b) { source.value=a;target.value=b;updatePair(); }
function updateTurnControls(){
  if(!recording){
    $('record-turn-a').textContent='🎙 Speaker A · '+languageName(source.value);
    $('record-turn-b').textContent='🎙 Speaker B · '+languageName(target.value);
  }
  $('turn-a').textContent='Translate '+languageName(source.value)+' → '+languageName(target.value);
  $('turn-b').textContent='Translate '+languageName(target.value)+' → '+languageName(source.value);
  $('turn-offline').textContent='Translate '+languageName(source.value)+' → '+languageName(target.value)+' offline';
  $('turn-offline-b').textContent='Translate '+languageName(target.value)+' → '+languageName(source.value)+' offline';
}
function readPins() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(value) ? value.filter(p => p && tags.includes(p.source) && tags.includes(p.target) && typeof p.input === 'string' && typeof p.output === 'string') : [];
  } catch { return []; }
}
function writePins(rows) { localStorage.setItem(storageKey, JSON.stringify(rows)); }
function addEntry(parent, row, removable) {
  const entry = document.createElement('div'); entry.className = 'entry';
  const label = document.createElement('small'); label.textContent = languageName(row.source) + ' → ' + languageName(row.target);
  const a = document.createElement('p'); a.dir = 'auto'; a.textContent = row.input;
  const b = document.createElement('p'); b.dir = 'auto'; b.className = 'translation'; b.textContent = row.output;
  const actions = document.createElement('div'); actions.className = 'small-actions';
  const open = document.createElement('button'); open.textContent = 'Open';
  open.onclick = () => { if (!busy && !recognizer && !recording) { selectPair(row.source,row.target); newInput(row.input); output.value = row.output; status('Loaded for review.'); } };
  actions.append(open);
  const listen=document.createElement('button');listen.textContent='Listen to translation';
  listen.onclick=()=>speak(row.output,row.target,row.target===target.value?$('target-locale').value:row.target);
  actions.append(listen);
  if (removable) {
    const remove = document.createElement('button'); remove.textContent = 'Remove';
    remove.onclick = () => { try { writePins(readPins().filter(p => p.id !== row.id)); renderPins(); } catch (e) { status(e.message,true); } };
    actions.append(remove);
  }
  entry.append(label,a,b,actions); parent.appendChild(entry);
}
function renderPins() {
  const parent = $('pins'); parent.replaceChildren();
  const rows = readPins();
  if (!rows.length) parent.textContent = 'No pinned translations yet.';
  for (const row of rows) addEntry(parent,row,true);
}
function renderTurns() {
  const parent = $('turns'); parent.replaceChildren();
  for (const row of turns) addEntry(parent,row,false);
}
function renderPhrases() {
  const parent = $('phrases'); parent.replaceChildren();
  const a = phraseKeys[source.value], b = phraseKeys[target.value];
  const query = $('phrase-search').value.trim().toLowerCase();
  const rows = phrases.filter(row => row[a] && row[b] && (row.category+' '+row[a]+' '+row[b]).toLowerCase().includes(query));
  if (!rows.length) parent.textContent = 'No preset phrases for this language pair or search.';
  for (const row of rows) {
    const button = document.createElement('button'); button.className = 'entry';
    const title = document.createElement('small'); title.textContent = row.category;
    const original = document.createElement('span'); original.dir='auto'; original.textContent = row[a];
    const translated = document.createElement('span'); translated.dir='auto'; translated.className='translation'; translated.textContent = row[b];
    button.append(title,original,translated);
    button.onclick = () => { if (!busy && !recognizer && !recording) { newInput(row[a]); output.value=row[b]; status('Offline preset phrase.'); } };
    parent.appendChild(button);
  }
}
function currentRow() {
  if (!input.value.trim() || !output.value.trim()) throw new Error('Complete a translation first.');
  return {source:source.value,target:target.value,input:input.value,output:output.value};
}
function stopSpeech() { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); }
function speak(text, tag,locale=tag) {
  if(recording||recognizer){status('Stop recording before playing speech.',true);return;}
  if (!text.trim()) { status('No text to speak.',true); return; }
  if (!('speechSynthesis' in window)) { status('Speech playback is unavailable in this browser.',true); return; }
  const voices=speechSynthesis.getVoices().filter(v=>v.localService && v.lang.toLowerCase().split('-')[0]===tag);
  const voice=voices.find(v=>v.lang.toLowerCase()===locale.toLowerCase())||voices[0];
  if (!voice) { status('No matching local voice. Install a voice in your device settings.',true); return; }
  stopSpeech();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang=voice.lang; utterance.voice=voice; utterance.rate=Number($('rate').value);
  utterance.onerror = e => { if (!['canceled','interrupted'].includes(e.error)) status('Speech playback failed: '+e.error,true); };
  speechSynthesis.speak(utterance);
}
function withTimeout(promise,milliseconds,message) {
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),milliseconds);})]).finally(()=>clearTimeout(timer));
}
async function browserEngine(a,b,op,allowDownload=true) {
  if (!window.Translator?.availability || !window.Translator?.create) throw new Error('Built-in translation is unavailable. Prepare M2M100 or use the native app.');
  const key = a+':'+b;
  if (translator && key===translatorKey) return translator;
  const options={sourceLanguage:a,targetLanguage:b};
  const readiness=await withTimeout(window.Translator.availability(options),2000,'The browser did not report an available local translation engine.');
  if (op!==generation) throw new Error('Cancelled.');
  if (!allowDownload&&readiness!=='available') throw new Error('Built-in translator is not prepared for this pair. Choose an offline model or use Translate with internet.');
  if (readiness==='unavailable') throw new Error('Built-in translator does not support this pair. Try M2M100.');
  const result=await window.Translator.create({...options,monitor(monitor) {
    monitor.addEventListener('downloadprogress',e=>{ if(op===generation) status('Browser model download · '+Math.round(e.loaded*100)+'%',false,true); });
  }});
  if (op!==generation) { result.destroy?.(); throw new Error('Cancelled.'); }
  translator?.destroy?.(); translator=result; translatorKey=key;rememberReady('browser:'+key);
  return result;
}
function modelRequest(type,payload={}) {
  return new Promise((resolve,reject)=>{
    if(task) { reject(new Error('Model is busy.')); return; }
    if(!worker) {
      worker=new Worker('./model-worker.mjs?v=20261221-5',{type:'module'});
      const activeWorker=worker;
      worker.onmessage=({data})=>{
        if(worker!==activeWorker)return;
        if(data.type==='progress') { if(task){status(data.text,false,true);status(data.text+' · You can translate online without waiting.');}return; }
        if(!task || data.id!==task.id) return;
        const current=task; task=null;
        if(data.type==='error') current.reject(new Error(data.text));
        else { modelLoaded=true;rememberReady('translation');current.resolve(data.text); }
      };
      worker.onerror=event=>{
        if(worker!==activeWorker)return;
        const current=task; task=null; worker?.terminate(); worker=null; modelLoaded=false;
        current?.reject(new Error(event.message || 'Local model worker failed. Check connection, storage and memory.'));
      };
    }
    task={id:++nextId,resolve,reject};
    try{worker.postMessage({id:task.id,type,...payload});}catch(error){task=null;releaseTranslationWorker();reject(error);}
  });
}
function rememberReady(key) {try{localStorage.setItem('BableTalk:prepared:'+key,'1');}catch{}}
function wasPrepared(key) {try{return localStorage.getItem('BableTalk:prepared:'+key)==='1';}catch{return false;}}
async function prepareModel(op) {
  releaseSpeechWorker();
  status('Preparing offline translation. You may stop this download with Cancel or Translate.',false,true);
  await modelRequest('prepare');
  if(op!==generation)return;
  status('M2M100 loaded. Models are cached when browser storage permits; test with airplane mode.',false,true);
}
// Ordinary Translate never starts a weight download. A known phrase works
// without a connection; otherwise send only the explicitly submitted text.
async function translateText(text,a,b,op,mode='auto') {
  text=text.trim();
  if(!text) throw new Error('Enter or import text first.');
  if(a===b) return {text,engine:'Same language'};
  const phrase=matchPhrase(phrases,text,a,b);
  if(phrase) return {text:phrase,engine:'Offline preset phrase'};
  if(mode==='auto'&&navigator.onLine){
    const controller=new AbortController();onlineController=controller;
    try{
      const value=await onlineTranslate(text,a,b,{signal:controller.signal,onProgress:message=>{if(op===generation)status(message);}});
      return {text:value,engine:'MyMemory · online translation'};
    }finally{if(onlineController===controller)onlineController=null;}
  }
  // Offline is explicit (or the device is disconnected). Only already available
  // models may be used; model installation is handled by Prepare offline model.
  const choice=$('engine').value;
  if(choice==='phrases')throw new Error('No exact offline phrase. Connect to the internet and tap Translate, or prepare an offline model.');
  if(choice==='browser'||(choice==='auto'&&(translatorKey===a+':'+b||wasPrepared('browser:'+a+':'+b)))){
    try{
      const engine=await browserEngine(a,b,op,false);
      if(op!==generation)throw new Error('Cancelled.');
      const result=await withTimeout(engine.translate(text),10000,'Local browser translation timed out. Use Translate with internet or a prepared model.');
      if(!result?.trim())throw new Error('Built-in translation returned no text.');
      return {text:result,engine:'Browser built-in local translator'};
    }catch(error){if(op!==generation||choice==='browser')throw error;}
  }
  if(!modelTags.includes(a)||!modelTags.includes(b))throw new Error('The local multilingual model does not support this pair. Connect and use Translate.');
  if(!modelLoaded&&(navigator.onLine||!wasPrepared('translation')))throw new Error('Offline model not ready. Use Translate with internet, or tap Prepare offline model below. No download was started.');
  if(op!==generation)throw new Error('Cancelled.');
  releaseSpeechWorker();
  status('Translating using the prepared local model…');
  try{
    const value=await modelRequest('translate',{text,source:a,target:b,offline:!navigator.onLine});
    if(op===generation)status('Local translation model ready.',false,true);
    return {text:value,engine:'M2M100 · local model'};
  }catch(error){
    if(op!==generation)throw error;
    throw new Error('Local translation failed: '+error.message+'. Reconnect and use Translate or prepare the offline model again.');
  }
}
async function getOcr() {
  if(!tesseract) {
    tesseract=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';
      script.onload=()=>resolve(window.Tesseract);
      script.onerror=()=>{script.remove();reject(new Error('Photo engine download failed. Connect to the internet first.'));};
      document.head.append(script);
    }).catch(error=>{tesseract=null;throw error;});
  }
  return tesseract;
}
async function createOcr(tag,op) {
  const lang=ocrTags[tag];
  if(!lang) throw new Error('Photo recognition is not available for this source language.');
  const lib=await getOcr();
  if(op!==generation) throw new Error('Cancelled.');
  const thisOcr=++ocrGeneration;
  const engine=await lib.createWorker(lang,1,{
    workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js',
    corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0',
    langPath:'https://cdn.jsdelivr.net/npm/@tesseract.js-data/'+lang+'@1.0.0/4.0.0_best_int',
    logger:m=>{ if(op===generation) status(m.status+' · '+Math.round((m.progress||0)*100)+'%',false,true); },
  });
  if(op!==generation || thisOcr!==ocrGeneration) {await engine.terminate();throw new Error('Cancelled.');}
  ocrWorker=engine;
  return engine;
}
async function usePhoto(file,op) {
  if(!file) return;
  if(!file.type.startsWith('image/') || file.size>15*1024*1024) throw new Error('Choose an image up to 15 MB.');
  const engine=await createOcr(source.value,op);
  try {
    const {data}=await engine.recognize(file);
    if(op!==generation) return;
    if(!data.text.trim()) throw new Error('No readable text found. Use a clear, well-lit photo.');
    newInput(data.text); status('Photo recognised on this device. Review the source text before translating.');
  } finally { if(ocrWorker===engine) {ocrWorker=null;await engine.terminate();} }
}
function releaseSpeechWorker() {
  speechWorker?.terminate();speechWorker=null;speechModelKey='';speechReady=false;
}
function releaseTranslationWorker() {
  worker?.terminate();worker=null;modelLoaded=false;
}
function speechRequest(type, payload={}) {
  return new Promise((resolve,reject)=>{
    if(speechTask){reject(new Error('Speech model is busy.'));return;}
    releaseTranslationWorker();
    const quality=$('speech-engine').value;
    if(speechWorker&&speechModelKey!==quality)releaseSpeechWorker();
    if(!speechWorker){
      speechModelKey=quality;
      speechWorker=new Worker('./speech-worker.mjs?v=20261221-5',{type:'module'});
      const activeWorker=speechWorker;
      speechWorker.onmessage=({data})=>{
        if(speechWorker!==activeWorker)return;
        if(data.type==='progress'){if(speechTask){status(data.text,false,true);status(data.text+' · Translate or Cancel to stop.');}return;}
        if(!speechTask||data.id!==speechTask.id)return;
        const pending=speechTask;speechTask=null;
        if(data.type==='error')pending.reject(new Error(data.text));
        else{speechReady=true;rememberReady('speech-'+quality);pending.resolve(data.text);}
      };
      speechWorker.onerror=e=>{
        if(speechWorker!==activeWorker)return;
        const pending=speechTask;speechTask=null;releaseSpeechWorker();
        pending?.reject(new Error(e.message||'Local speech worker failed. Check browser memory and model availability.'));
      };
    }
    speechTask={id:++nextId,resolve,reject};
    const data={id:speechTask.id,type,quality,...payload};
    try{speechWorker.postMessage(data,payload.samples?[payload.samples.buffer]:[]);}catch(error){speechTask=null;releaseSpeechWorker();reject(error);}
  });
}
async function prepareWhisper(op) {
  if(!speechTags.includes(source.value))throw new Error('Whisper speech is unavailable for this language.');
  status('Preparing local multilingual Whisper…',false,true);
  await speechRequest('prepare');
  if(op===generation)status('Whisper speech model loaded. Verify with a short offline recording.',false,true);
}
async function audioSamples(blob) {
  if(!blob?.size||blob.size>20*1024*1024)throw new Error('Choose an audio recording up to 20 MB and 60 seconds.');
  const Audio=window.AudioContext||window.webkitAudioContext;
  const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  if(!Audio||!Offline)throw new Error('This browser cannot decode audio locally.');
  const ctx=new Audio();
  try{
    const buffer=await ctx.decodeAudioData(await blob.arrayBuffer());
    if(!Number.isFinite(buffer.duration)||buffer.duration<0.1||buffer.duration>ASR_LIMIT+0.1)throw new Error('Choose a recording between 0.1 and 60 seconds.');
    const offline=new Offline(1,Math.min(16000*ASR_LIMIT,Math.ceil(buffer.duration*16000)),16000);
    const sourceNode=offline.createBufferSource();sourceNode.buffer=buffer;sourceNode.connect(offline.destination);sourceNode.start();
    const rendered=await offline.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  }finally{await ctx.close();}
}
async function transcribeAudio(file,op,tag=source.value,destination='input') {
  if(!speechTags.includes(tag))throw new Error('Whisper speech is unavailable for the selected language.');
  status('Decoding audio and transcribing. First speech-model preparation may take time; Translate or Cancel will stop it.');
  const samples=await audioSamples(file);
  if(op!==generation)return;
  const result=await speechRequest('transcribe',{language:tag,samples});
  if(op!==generation)return;
  if(destination==='turn'){
    $('turn-input').value=result.slice(0,4000);
    status('Conversation transcript ready. Review, then translate in the selected direction.');
  }else{newInput(result);status('Whisper transcript · review recognition before translating.');}
}
function finishCapture(capture) {
  clearTimeout(capture.timer);
  capture.stream.getTracks().forEach(track=>track.stop());
  if(recording===capture){
    recording=null;setBusy(false);$('mic').textContent='🎙 Record voice';updateTurnControls();
  }
}
async function localDictate(buttonId='mic',direction='a') {
  if(recording){if(recording.buttonId===buttonId&&recording.recorder.state!=='inactive')recording.recorder.stop();return;}
  if(!interruptWork())return;
  const conversation=buttonId!=='mic';
  const tag=conversation&&direction==='b'?target.value:source.value;
  if(!speechTags.includes(tag)){status('Whisper speech is unavailable for this language.',true);return;}
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status('This browser does not support local microphone recording. Try an audio file or browser dictation.',true);return;}
  stopSpeech();
  const op=++generation;setBusy(true);status('Requesting microphone permission…');
  let stream;
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
    if(op!==generation){stream.getTracks().forEach(track=>track.stop());return;}
    const recorder=new MediaRecorder(stream);
    const capture={recorder,stream,chunks:[],timer:0,discard:false,buttonId};
    recording=capture;
    recorder.ondataavailable=e=>{if(e.data.size)capture.chunks.push(e.data);};
    recorder.onerror=e=>{const active=recording===capture;capture.discard=true;finishCapture(capture);if(active)status(e.error?.message||'Microphone recording failed.',true);};
    recorder.onstop=()=>{
      const discard=capture.discard||recording!==capture;
      const blob=new Blob(capture.chunks,{type:recorder.mimeType||capture.chunks[0]?.type||'audio/webm'});
      finishCapture(capture);
      if(!discard){
        const prior=conversation?lastTurnRecord:lastRecord;
        if(prior)URL.revokeObjectURL(prior.url);
        const item={blob,tag,direction,url:URL.createObjectURL(blob)};
        if(conversation)lastTurnRecord=item;else lastRecord=item;
        $(conversation?'turn-audio':'record-audio').src=item.url;
        $(conversation?'turn-preview':'record-preview').hidden=false;
        if(speechReady&&speechModelKey===$('speech-engine').value)void run(op2=>transcribeAudio(blob,op2,tag,conversation?'turn':'input'),false,true);
        else status('Recording ready. Play it back or tap Transcribe recording to prepare the speech model. You can still type and translate immediately.');
      }
    };
    recorder.start();
    capture.timer=setTimeout(()=>{if(recorder.state!=='inactive')recorder.stop();},ASR_LIMIT*1000);
    $(buttonId).disabled=false;$(buttonId).textContent='■ Stop recording';
    status('Recording locally (up to 60 seconds). Tap Stop recording when finished.');
  }catch(e){
    if(recording?.stream===stream){recording.discard=true;finishCapture(recording);}
    stream?.getTracks().forEach(track=>track.stop());
    if(op===generation){setBusy(false);status(e.name==='NotAllowedError'?'Microphone permission denied. Allow microphone access in browser settings, then try again.':e.message,true);}
  }
}
function recognitionClass() { return window.SpeechRecognition || window.webkitSpeechRecognition; }
async function prepareSpeech() {
  const Recognition=recognitionClass();
  if(!Recognition?.available || !Recognition?.install) throw new Error('This browser does not support installable local speech packs. Use native BableTalk for offline speech.');
  const opts={langs:[$('source-locale').value],processLocally:true};
  const available=await Recognition.available(opts);
  if(available==='unavailable') throw new Error('Local speech recognition is unsupported for this language.');
  if(available!=='available' && !await Recognition.install(opts)) throw new Error('Speech pack installation failed.');
  status('Local speech pack ready. Test in airplane mode.',false,true);
}
function dictate() {
  if(recognizer) {recognizer.stop();return;}
  if(!interruptWork())return;
  const Recognition=recognitionClass();
  if(!Recognition) {status('Speech recognition is not available in this browser.',true);return;}
  stopSpeech();
  const recognition=new Recognition(); recognition.lang=$('source-locale').value; recognition.continuous=false; recognition.interimResults=false;
  const online=$('online-speech').checked;
  if(!online && !('processLocally' in recognition)) {status('This browser cannot guarantee local dictation. Use the native app or explicitly enable browser-managed recognition.',true);return;}
  if('processLocally' in recognition) recognition.processLocally=!online;
  recognizer=recognition;
  const originalSource=source.value;
  setBusy(true);
  $('browser-mic').disabled=false;
  $('browser-mic').textContent='Stop dictation';
  recognition.onresult=e=>{ if(recognizer===recognition&&source.value===originalSource){newInput(Array.from(e.results).map(r=>r[0].transcript).join(' '));status('Review the recognised words.');} };
  recognition.onerror=e=>{if(recognizer===recognition)status('Speech recognition: '+e.error+'. Local speech may require a downloaded pack.',true);};
  function done(){if(recognizer!==recognition)return;recognizer=null;setBusy(false);$('browser-mic').textContent='Browser dictation';}
  recognition.onend=done;
  try {recognition.start();status(online?'Listening using browser-managed speech…':'Listening on this device…');} catch(e){done();status(e.message,true);}
}
function swap(useTranslation) {
  if(!interruptWork())return;
  const a=source.value,b=target.value,old=output.value;
  selectPair(b,a); newInput(useTranslation ? old||input.value : ''); status('');
}
function download(text,filename) {
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
for(const tag of [...['ps','ur','ar','fa','en'],...tags.filter(t=>!['ps','ur','ar','fa','en'].includes(t)).sort((a,b)=>languageName(a).localeCompare(languageName(b)))]) {
  for(const select of [source,target]) { const option=document.createElement('option');option.value=tag;option.textContent=languageName(tag);select.append(option); }
}
selectPair('en','ur');
for(const select of [source,target]) select.onchange=()=>{if(busy&&interruptible)cancelOperation();clearOutput();updatePair();status('');};
input.oninput=()=>{if(busy&&interruptible)cancelOperation('Previous operation stopped. Ready to translate.');clearOutput();};
$('turn-input').oninput=()=>{if(busy&&interruptible)cancelOperation('Previous operation stopped. Ready to translate.');};
$('swap').onclick=()=>swap(true);$('swap-turn').onclick=()=>swap(false);
$('clear').onclick=()=>{if(!interruptWork())return;newInput('');status('');};
function translateMain(mode='auto') {
  return run(async op=>{clearOutput();const result=await translateText(input.value,source.value,target.value,op,mode);if(op===generation){output.value=result.text;status(result.engine+' · review the translation.'+(input.value.trim().split(/\s+/u).length===1&&result.engine.startsWith('MyMemory')?' Single words can have multiple meanings; use a sentence for context.':''));}},false,true);
}
$('translate').onclick=()=>translateMain();
$('translate-offline').onclick=()=>translateMain('offline');
async function translateTurn(direction,mode='auto'){
  await run(async op=>{
    const text=$('turn-input').value.trim();
    if(!text)throw new Error('Type or record a conversation message first.');
    const a=direction==='a'?source.value:target.value,b=direction==='a'?target.value:source.value;
    const result=await translateText(text,a,b,op,mode);
    if(op!==generation)return;
    turns.push({source:a,target:b,input:text,output:result.text});renderTurns();
    $('turn-input').value='';updateTurnControls();
    status('Conversation turn added · '+result.engine+'.');
  },false,true);
}
$('turn-a').onclick=()=>translateTurn('a');
$('turn-b').onclick=()=>translateTurn('b');
$('turn-offline').onclick=()=>translateTurn('a','offline');
$('turn-offline-b').onclick=()=>translateTurn('b','offline');
$('retry-record').onclick=()=>{if(lastRecord)void run(op=>transcribeAudio(lastRecord.blob,op,lastRecord.tag,'input'),false,true);};
$('retry-turn').onclick=()=>{if(lastTurnRecord)void run(op=>transcribeAudio(lastTurnRecord.blob,op,lastTurnRecord.tag,'turn'),false,true);};
$('record-turn-a').onclick=()=>localDictate('record-turn-a','a');
$('record-turn-b').onclick=()=>localDictate('record-turn-b','b');
$('reverse').onclick=()=>run(async op=>{const row=currentRow(),result=await translateText(row.output,row.target,row.source,op);if(op===generation){$('back-text').textContent=result.text;$('reverse-result').hidden=false;status('Reverse translation is only a review aid.');}},false,true);
$('prepare').onclick=()=>run(async op=>{
  const choice=$('engine').value;
  if(choice==='phrases'){status('Preset phrasebook requires no download.',false,true);return;}
  if(choice==='browser'){
    if(source.value===target.value)throw new Error('Select two different languages.');
    await browserEngine(source.value,target.value,op,true);
    status('Browser language pair ready. Verify offline.',false,true);return;
  }
  await prepareModel(op);
},true);
$('prepare-ocr').onclick=()=>run(async op=>{const engine=await createOcr(source.value,op);try{status('Photo OCR prepared for '+languageName(source.value)+'. Verify offline.',false,true);}finally{if(ocrWorker===engine){ocrWorker=null;await engine.terminate();}}},true);
$('prepare-speech').onclick=()=>run(prepareSpeech,true);
$('prepare-whisper').onclick=()=>run(prepareWhisper,true);
$('persist').onclick=()=>run(async()=>{const granted=await navigator.storage?.persist?.();const estimate=await navigator.storage?.estimate?.();status((granted?'Persistent storage granted.':'Browser may evict files.')+(estimate?' Approx. '+Math.round((estimate.quota-estimate.usage)/1024/1024)+' MB free for this site.':''),false,true);},true);
for(const id of ['cancel','cancel-main','cancel-turn']) $(id).onclick=()=>cancelOperation();
for(const id of ['photo','camera']) $(id).onchange=()=>{const file=$(id).files[0];$(id).value='';void run(op=>usePhoto(file,op),false,true);};
$('document').onchange=()=>{const file=$('document').files[0];$('document').value='';void run(async op=>{if(!file)return;if(file.size>262144)throw new Error('Choose a text file up to 256 KB.');const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());if(op!==generation)return;if(Array.from(text).length>4000)throw new Error('Use a text excerpt of up to 4,000 characters.');newInput(text);status('Text imported.');});};
$('mic').onclick=()=>void localDictate();
$('browser-mic').onclick=dictate;
$('recording').onchange=()=>{const file=$('recording').files[0];$('recording').value='';if(file)void run(op=>transcribeAudio(file,op),false,true);};
$('stop-speech').onclick=stopSpeech;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && recording){const capture=recording;capture.discard=true;if(capture.recorder.state!=='inactive')capture.recorder.stop();}
});
$('speak-source').onclick=()=>speak(input.value,source.value,$('source-locale').value);$('speak-target').onclick=()=>speak(output.value,target.value,$('target-locale').value);
$('copy').onclick=()=>run(async()=>{const row=currentRow();await navigator.clipboard.writeText(row.output);status('Copied.');});
$('share').onclick=()=>run(async()=>{const row=currentRow(),text=row.input+'\n\n'+row.output;if(navigator.share){await navigator.share({title:'BableTalk translation',text});}else download(text,'BableTalk-translation.txt');});
$('large').onclick=()=>{const on=output.classList.toggle('large');$('large').setAttribute('aria-pressed',String(on));};
$('pin').onclick=()=>run(async()=>{const row=currentRow();let pins=readPins().filter(p=>!(p.source===row.source&&p.target===row.target&&p.input===row.input&&p.output===row.output));pins.unshift({...row,id:crypto.randomUUID()});writePins(pins);renderPins();status('Pinned on this device.');});
$('add-turn').onclick=()=>{if(busy||recognizer||recording)return;try{turns.push(currentRow());renderTurns();status('Turn added. Use Reply in other language.');}catch(e){status(e.message,true);}};
$('clear-turns').onclick=()=>{turns=[];renderTurns();};$('export-turns').onclick=()=>{if(turns.length)download(turns.map(t=>languageName(t.source)+' → '+languageName(t.target)+'\n'+t.input+'\n'+t.output).join('\n\n'),'BableTalk-conversation.txt');};
$('phrase-search').oninput=renderPhrases;renderPins();renderTurns();
fetch('../src/translate/phrases.json?v=20261221-5').then(response=>{if(!response.ok)throw new Error('Phrasebook failed to load.');return response.json();}).then(value=>{phrases=value;renderPhrases();}).catch(error=>status(error.message,true));
function network(){ $('network').textContent=navigator.onLine?'Device online':'Offline'; }
window.addEventListener('online',network);window.addEventListener('offline',network);network();
let installPrompt;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;});
$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true;}};
window.addEventListener('appinstalled',()=>{$('install').hidden=true;});
if('serviceWorker' in navigator) {
  const controlled=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(controlled)status('BableTalk has an update. Reload after finishing your current work.',false,true);
  });
  navigator.serviceWorker.register('../sw.js?v=20261221-5',{updateViaCache:'none'}).catch(e=>status('Offline shell setup failed: '+e.message,true,true));
}
