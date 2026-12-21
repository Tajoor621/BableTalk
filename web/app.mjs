import { tags, modelTags, languageName, phraseKeys, matchPhrase, ocrTags, speechTags, speechLocales } from './languages.mjs?v=20261221-2';
import { onlineTranslate } from './translation.mjs?v=20261221-2';
const $ = id => document.getElementById(id);
const source = $('source'), target = $('target'), input = $('input'), output = $('output');
let phrases = [], turns = [], busy = false, generation = 0, worker = null, task = null, nextId = 0;
let translator = null, translatorKey = '', modelLoaded = false, recognizer = null, tesseract = null, ocrWorker = null;
let ocrGeneration = 0;
let speechWorker=null,speechTask=null,speechModelKey='',recording=null,translationPrepared=false,onlineController=null;
let lastRecord=null,lastTurnRecord=null;
const ASR_LIMIT=60;
const status = (message, error = false, model = false) => {
  const node = $(model ? 'model-status' : 'status');
  if(!model) { $('turn-status').textContent=message; $('turn-status').classList.toggle('error',error); }
  node.textContent = message;
  node.classList.toggle('error', error);
};
const storageKey = 'BableTalk:pins:v1';
const locks = ['source','target','source-locale','target-locale','input','translate','translate-online','swap','swap-turn','prepare','prepare-ocr','prepare-speech','prepare-whisper','speech-engine','engine','camera','photo','document','recording','clear','mic','reverse','pin','add-turn','browser-mic','online-speech','turn-input','record-turn-a','record-turn-b','turn-a','turn-b','turn-online','turn-online-b','retry-record','retry-turn','clear-turns'];
function setBusy(value) {
  busy = value;
  locks.forEach(id => { $(id).disabled = value; });
  $('cancel').hidden = !value;
  document.querySelectorAll('label.button').forEach(label=>label.classList.toggle('disabled',value));
}
async function run(fn, model = false) {
  if (busy || recognizer || recording) return;
  const op = ++generation;
  setBusy(true);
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
  $('turn-online').textContent='Translate '+languageName(source.value)+' → '+languageName(target.value)+' online';
  $('turn-online-b').textContent='Translate '+languageName(target.value)+' → '+languageName(source.value)+' online';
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
async function browserEngine(a,b,op) {
  if (!window.Translator?.availability || !window.Translator?.create) throw new Error('Built-in translation is unavailable. Prepare M2M100 or use the native app.');
  const key = a+':'+b;
  if (translator && key===translatorKey) return translator;
  const options={sourceLanguage:a,targetLanguage:b};
  const readiness=await window.Translator.availability(options);
  if (op!==generation) throw new Error('Cancelled.');
  if (readiness==='unavailable') throw new Error('Built-in translator does not support this pair. Try M2M100.');
  const result=await window.Translator.create({...options,monitor(monitor) {
    monitor.addEventListener('downloadprogress',e=>{ if(op===generation) status('Browser model download · '+Math.round(e.loaded*100)+'%',false,true); });
  }});
  if (op!==generation) { result.destroy?.(); throw new Error('Cancelled.'); }
  translator?.destroy?.(); translator=result; translatorKey=key;
  return result;
}
function modelRequest(type,payload={}) {
  return new Promise((resolve,reject)=>{
    if(task) { reject(new Error('Model is busy.')); return; }
    if(!worker) {
      worker=new Worker('./model-worker.mjs?v=20261221-2',{type:'module'});
      worker.onmessage=({data})=>{
        if(data.type==='progress') { status(data.text,false,true);status(data.text);return; }
        if(!task || data.id!==task.id) return;
        const current=task; task=null;
        if(data.type==='error') current.reject(new Error(data.text));
        else { modelLoaded=true; translationPrepared=true; current.resolve(data.text); }
      };
      worker.onerror=event=>{
        const current=task; task=null; worker?.terminate(); worker=null; modelLoaded=false;
        current?.reject(new Error(event.message || 'Local model worker failed. Check connection, storage and memory.'));
      };
    }
    task={id:++nextId,resolve,reject};
    worker.postMessage({id:task.id,type,...payload});
  });
}
async function prepareModel() {
  if (!modelTags.includes(source.value) || !modelTags.includes(target.value)) throw new Error('M2M100 does not support this pair.');
  releaseSpeechWorker();
  status('Preparing the multilingual model. Keep this page open; the initial download is large.',false,true);
  await modelRequest('prepare');
  status('M2M100 loaded. Models are cached when browser storage permits; test with airplane mode.',false,true);
}
async function translateText(text,a,b,op,mode=$('engine').value) {
  text=text.trim();
  if(!text) throw new Error('Enter or import text first.');
  if(a===b) return {text,engine:'Same language'};
  const phrase=matchPhrase(phrases,text,a,b);
  if((mode==='auto'||mode==='phrases')&&phrase) return {text:phrase,engine:'Offline preset phrase'};
  if(mode==='phrases') throw new Error('No exact preset phrase. Choose a neural engine for free-form text.');
  if(mode==='online'){
    if(!navigator.onLine)throw new Error('Online translation requires a connection. Use Translate for the local model.');
    const controller=new AbortController();onlineController=controller;
    try{
      const value=await onlineTranslate(text,a,b,{signal:controller.signal,onProgress:message=>{if(op===generation)status(message);}});
      return {text:value,engine:'MyMemory · online translation'};
    }finally{if(onlineController===controller)onlineController=null;}
  }
  let browserError;
  if(mode==='browser'||(mode==='auto'&&!translationPrepared)){
    try{
      status('Checking browser translation support…');
      const engine=await browserEngine(a,b,op);
      if(op!==generation)throw new Error('Cancelled.');
      const result=await engine.translate(text);
      if(!result?.trim())throw new Error('Built-in translation returned no text.');
      return {text:result,engine:'Browser built-in local translator'};
    }catch(error){
      if(mode==='browser'||op!==generation)throw error;
      browserError=error;
    }
  }
  if(!modelTags.includes(a)||!modelTags.includes(b))throw new Error((browserError?browserError.message+' ':'')+'The local multilingual model does not support this pair. Try Translate online.');
  if(op!==generation)throw new Error('Cancelled.');
  releaseSpeechWorker();
  status(modelLoaded?'Translating locally…':'Loading M2M100. First use may download hundreds of MB; see progress below. Cancel or use Translate online for a quicker connection.');
  try{
    const value=await modelRequest('translate',{text,source:a,target:b});
    if(op===generation)status('Local translation model ready.',false,true);
    return {text:value,engine:'M2M100 · local model'};
  }catch(error){
    if(op!==generation)throw error;
    throw new Error('Local translation failed: '+error.message+'. Retry with a stable connection or use Translate online (if appropriate).');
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
  speechWorker?.terminate();speechWorker=null;speechModelKey='';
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
      speechWorker=new Worker('./speech-worker.mjs?v=20261221-2',{type:'module'});
      speechWorker.onmessage=({data})=>{
        if(data.type==='progress'){status(data.text,false,true);status(data.text);return;}
        if(!speechTask||data.id!==speechTask.id)return;
        const pending=speechTask;speechTask=null;
        if(data.type==='error')pending.reject(new Error(data.text));
        else{pending.resolve(data.text);}
      };
      speechWorker.onerror=e=>{
        const pending=speechTask;speechTask=null;releaseSpeechWorker();
        pending?.reject(new Error(e.message||'Local speech worker failed. Check browser memory and model availability.'));
      };
    }
    speechTask={id:++nextId,resolve,reject};
    const data={id:speechTask.id,type,quality,...payload};
    speechWorker.postMessage(data,payload.samples?[payload.samples.buffer]:[]);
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
  status('Decoding audio and preparing speech model if needed…');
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
  if(busy||recognizer)return;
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
        void run(op2=>transcribeAudio(blob,op2,tag,conversation?'turn':'input'));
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
  if(busy) return;
  if(recognizer) {recognizer.stop();return;}
  const Recognition=recognitionClass();
  if(!Recognition) {status('Speech recognition is not available in this browser.',true);return;}
  stopSpeech();
  const recognition=new Recognition(); recognition.lang=$('source-locale').value; recognition.continuous=false; recognition.interimResults=false;
  const online=$('online-speech').checked;
  if(!online && !('processLocally' in recognition)) {status('This browser cannot guarantee local dictation. Use the native app or explicitly enable browser-managed recognition.',true);return;}
  if('processLocally' in recognition) recognition.processLocally=!online;
  recognizer=recognition;
  const originalSource=source.value;
  locks.forEach(id=>$(id).disabled=true);
  $('browser-mic').disabled=false;
  $('browser-mic').textContent='Stop dictation';
  recognition.onresult=e=>{ if(recognizer===recognition&&source.value===originalSource){newInput(Array.from(e.results).map(r=>r[0].transcript).join(' '));status('Review the recognised words.');} };
  recognition.onerror=e=>status('Speech recognition: '+e.error+'. Local speech may require a downloaded pack.',true);
  function done(){ if(recognizer===recognition)recognizer=null; setBusy(false); $('browser-mic').textContent='Browser dictation'; }
  recognition.onend=done;
  try {recognition.start();status(online?'Listening using browser-managed speech…':'Listening on this device…');} catch(e){done();status(e.message,true);}
}
function swap(useTranslation) {
  if(busy || recognizer || recording) return;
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
for(const select of [source,target]) select.onchange=()=>{clearOutput();updatePair();status('');};
input.oninput=clearOutput;
$('swap').onclick=()=>swap(true);$('swap-turn').onclick=()=>swap(false);
$('clear').onclick=()=>{newInput('');status('');};
function translateMain(mode) {
  return run(async op=>{clearOutput();const result=await translateText(input.value,source.value,target.value,op,mode);if(op===generation){output.value=result.text;status(result.engine+' · review the translation.');}});
}
$('translate').onclick=()=>translateMain();
$('translate-online').onclick=()=>translateMain('online');
async function translateTurn(direction,mode){
  if(busy||recognizer||recording)return;
  await run(async op=>{
    const text=$('turn-input').value.trim();
    if(!text)throw new Error('Type or record a conversation message first.');
    const a=direction==='a'?source.value:target.value,b=direction==='a'?target.value:source.value;
    const result=await translateText(text,a,b,op,mode);
    if(op!==generation)return;
    turns.push({source:a,target:b,input:text,output:result.text});renderTurns();
    $('turn-input').value='';updateTurnControls();
    status('Conversation turn added · '+result.engine+'.');
  });
}
$('turn-a').onclick=()=>translateTurn('a');
$('turn-b').onclick=()=>translateTurn('b');
$('turn-online').onclick=()=>translateTurn('a','online');
$('turn-online-b').onclick=()=>translateTurn('b','online');
$('retry-record').onclick=()=>{if(lastRecord)void run(op=>transcribeAudio(lastRecord.blob,op,source.value,'input'));};
$('retry-turn').onclick=()=>{if(lastTurnRecord)void run(op=>transcribeAudio(lastTurnRecord.blob,op,lastTurnRecord.tag,'turn'));};
$('record-turn-a').onclick=()=>localDictate('record-turn-a','a');
$('record-turn-b').onclick=()=>localDictate('record-turn-b','b');
$('reverse').onclick=()=>run(async op=>{const row=currentRow(),result=await translateText(row.output,row.target,row.source,op);if(op===generation){$('back-text').textContent=result.text;$('reverse-result').hidden=false;status('Reverse translation is only a review aid.');}});
$('prepare').onclick=()=>run(async op=>{
  const choice=$('engine').value;
  if(choice==='phrases') {status('Preset phrasebook requires no model.',false,true);return;}
  if(choice==='model') {await prepareModel();return;}
  if(source.value===target.value){status('Select two different languages to prepare a pair.',false,true);return;}
  try {await browserEngine(source.value,target.value,op);status('Browser language pair ready. Verify offline.',false,true);}
  catch(error){if(choice==='auto'&&op===generation){await prepareModel();return;}throw error;}
},true);
$('prepare-ocr').onclick=()=>run(async op=>{const engine=await createOcr(source.value,op);try{status('Photo OCR prepared for '+languageName(source.value)+'. Verify offline.',false,true);}finally{if(ocrWorker===engine){ocrWorker=null;await engine.terminate();}}},true);
$('prepare-speech').onclick=()=>run(prepareSpeech,true);
$('prepare-whisper').onclick=()=>run(prepareWhisper,true);
$('persist').onclick=()=>run(async()=>{const granted=await navigator.storage?.persist?.();const estimate=await navigator.storage?.estimate?.();status((granted?'Persistent storage granted.':'Browser may evict files.')+(estimate?' Approx. '+Math.round((estimate.quota-estimate.usage)/1024/1024)+' MB free for this site.':''),false,true);},true);
$('cancel').onclick=()=>{
  ++generation; ++ocrGeneration;onlineController?.abort();onlineController=null;
  task?.reject(new Error('Cancelled.'));task=null;
  speechTask?.reject(new Error('Cancelled.'));speechTask=null;releaseSpeechWorker();
  if(recording){
    const capture=recording;capture.discard=true;
    if(capture.recorder.state!=='inactive')capture.recorder.stop();
    finishCapture(capture);
  }
  worker?.terminate();worker=null;modelLoaded=false;
  if(ocrWorker){void ocrWorker.terminate();ocrWorker=null;}
  setBusy(false);status('Cancelled.');status('Cancelled.',false,true);
};
for(const id of ['photo','camera']) $(id).onchange=()=>{const file=$(id).files[0];$(id).value='';void run(op=>usePhoto(file,op));};
$('document').onchange=()=>{const file=$('document').files[0];$('document').value='';void run(async op=>{if(!file)return;if(file.size>262144)throw new Error('Choose a text file up to 256 KB.');const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());if(op!==generation)return;if(Array.from(text).length>4000)throw new Error('Use a text excerpt of up to 4,000 characters.');newInput(text);status('Text imported.');});};
$('mic').onclick=()=>void localDictate();
$('browser-mic').onclick=dictate;
$('recording').onchange=()=>{const file=$('recording').files[0];$('recording').value='';if(file)void run(op=>transcribeAudio(file,op));};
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
fetch('../src/translate/phrases.json?v=20261221-2').then(response=>{if(!response.ok)throw new Error('Phrasebook failed to load.');return response.json();}).then(value=>{phrases=value;renderPhrases();}).catch(error=>status(error.message,true));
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
  navigator.serviceWorker.register('../sw.js?v=20261221-2',{updateViaCache:'none'}).catch(e=>status('Offline shell setup failed: '+e.message,true,true));
}
