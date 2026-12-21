import { tags, modelTags, languageName, phraseKeys, matchPhrase, ocrTags, speechTags } from './languages.mjs';
const $ = id => document.getElementById(id);
const source = $('source'), target = $('target'), input = $('input'), output = $('output');
let phrases = [], turns = [], busy = false, generation = 0, worker = null, task = null, nextId = 0;
let translator = null, translatorKey = '', modelLoaded = false, recognizer = null, tesseract = null, ocrWorker = null;
let ocrGeneration = 0;
let speechWorker=null,speechTask=null,speechPrepared=false,recording=null,translationPrepared=false;
const ASR_LIMIT=60;
const status = (message, error = false, model = false) => {
  const node = $(model ? 'model-status' : 'status');
  node.textContent = message;
  node.classList.toggle('error', error);
};
const storageKey = 'BableTalk:pins:v1';
const locks = ['source','target','input','translate','swap','swap-turn','prepare','prepare-ocr','prepare-speech','prepare-whisper','speech-engine','engine','camera','photo','document','recording','clear','mic','reverse','pin','add-turn'];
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
function selectPair(a, b) { source.value = a; target.value = b; renderPhrases(); }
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
function speak(text, tag) {
  if(recording||recognizer){status('Stop recording before playing speech.',true);return;}
  if (!text.trim()) { status('No text to speak.',true); return; }
  if (!('speechSynthesis' in window)) { status('Speech playback is unavailable in this browser.',true); return; }
  const voice = speechSynthesis.getVoices().find(v=>v.localService && v.lang.toLowerCase().split('-')[0]===tag);
  if (!voice) { status('No matching local voice. Install a voice in your device settings.',true); return; }
  stopSpeech();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang=voice.lang; utterance.voice=voice; utterance.rate=Number($('rate').value);
  utterance.onerror = e => { if (!['canceled','interrupted'].includes(e.error)) status('Speech playback failed: '+e.error,true); };
  speechSynthesis.speak(utterance);
}
async function browserEngine(a,b,op) {
  if (!('Translator' in window)) throw new Error('Built-in translation is unavailable. Prepare M2M100 or use the native app.');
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
      worker=new Worker('./model-worker.mjs',{type:'module'});
      worker.onmessage=({data})=>{
        if(data.type==='progress') { status(data.text,false,true); return; }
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
async function translateText(text,a,b,op) {
  if(!text.trim()) throw new Error('Enter or import text first.');
  if(a===b) return {text,engine:'Same language'};
  const choice=$('engine').value;
  const phrase=matchPhrase(phrases,text,a,b);
  if((choice==='auto'||choice==='phrases')&&phrase) return {text:phrase,engine:'Offline preset phrase'};
  if(choice==='phrases') throw new Error('No exact preset phrase. Choose a neural engine for free-form text.');
  if(choice==='model' || (choice==='auto'&&translationPrepared)) {
    if(!translationPrepared) throw new Error('Prepare M2M100 first. Initial download is large.');
    releaseSpeechWorker();
    if(!modelTags.includes(a)||!modelTags.includes(b)) throw new Error('M2M100 does not support this pair.');
    return {text:await modelRequest('translate',{text,source:a,target:b}),engine:'M2M100 · local model'};
  }
  const engine=await browserEngine(a,b,op);
  const result=await engine.translate(text);
  if(!result?.trim()) throw new Error('Translation returned no text.');
  return {text:result,engine:'Browser built-in local translator'};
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
  speechWorker?.terminate();speechWorker=null;
}
function releaseTranslationWorker() {
  worker?.terminate();worker=null;modelLoaded=false;
}
function speechRequest(type, payload={}) {
  return new Promise((resolve,reject)=>{
    if(speechTask){reject(new Error('Speech model is busy.'));return;}
    releaseTranslationWorker();
    if(!speechWorker){
      speechWorker=new Worker('./speech-worker.mjs',{type:'module'});
      speechWorker.onmessage=({data})=>{
        if(data.type==='progress'){status(data.text,false,true);return;}
        if(!speechTask||data.id!==speechTask.id)return;
        const pending=speechTask;speechTask=null;
        if(data.type==='error')pending.reject(new Error(data.text));
        else{speechPrepared=true;pending.resolve(data.text);}
      };
      speechWorker.onerror=e=>{
        const pending=speechTask;speechTask=null;releaseSpeechWorker();
        pending?.reject(new Error(e.message||'Local speech worker failed. Check browser memory and model availability.'));
      };
    }
    speechTask={id:++nextId,resolve,reject};
    const data={id:speechTask.id,type,...payload};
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
async function transcribeAudio(file,op) {
  if(!speechPrepared)throw new Error('Prepare Whisper speech in Offline models first.');
  const tag=source.value;
  if(!speechTags.includes(tag))throw new Error('Whisper speech is unavailable for the selected language.');
  status('Decoding and transcribing locally…');
  const samples=await audioSamples(file);
  if(op!==generation)return;
  const result=await speechRequest('transcribe',{language:tag,samples});
  if(op===generation){newInput(result);status('Whisper transcript · review recognition before translating.');}
}
function finishCapture(capture) {
  clearTimeout(capture.timer);
  capture.stream.getTracks().forEach(track=>track.stop());
  if(recording===capture){
    recording=null;setBusy(false);$('mic').textContent='Dictate';
  }
}
async function localDictate() {
  if(recording){if(recording.recorder.state!=='inactive')recording.recorder.stop();return;}
  if(busy||recognizer)return;
  if(!speechPrepared){status('Prepare Whisper speech in Offline models first.',true);return;}
  if(!speechTags.includes(source.value)){status('Whisper speech is unavailable for this language.',true);return;}
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status('This browser does not support local microphone recording. Try an audio file or native BableTalk.',true);return;}
  stopSpeech();
  const op=++generation;setBusy(true);status('Requesting microphone permission…');
  let stream;
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:true});
    if(op!==generation){stream.getTracks().forEach(track=>track.stop());return;}
    const recorder=new MediaRecorder(stream);
    const capture={recorder,stream,chunks:[],timer:0,discard:false};
    recording=capture;
    recorder.ondataavailable=e=>{if(e.data.size)capture.chunks.push(e.data);};
    recorder.onerror=e=>{const active=recording===capture;capture.discard=true;finishCapture(capture);if(active)status(e.error?.message||'Microphone recording failed.',true);};
    recorder.onstop=()=>{
      const discard=capture.discard||recording!==capture;
      const blob=new Blob(capture.chunks,{type:recorder.mimeType||'audio/webm'});
      finishCapture(capture);
      if(!discard)void run(op2=>transcribeAudio(blob,op2));
    };
    recorder.start();
    capture.timer=setTimeout(()=>{if(recorder.state!=='inactive')recorder.stop();},ASR_LIMIT*1000);
    $('mic').disabled=false;$('mic').textContent='Stop recording';
    status('Recording locally (up to 60 seconds). Tap Stop recording when finished.');
  }catch(e){
    stream?.getTracks().forEach(track=>track.stop());
    if(op===generation){setBusy(false);status(e.message,true);}
  }
}
function recognitionClass() { return window.SpeechRecognition || window.webkitSpeechRecognition; }
async function prepareSpeech() {
  const Recognition=recognitionClass();
  if(!Recognition?.available || !Recognition?.install) throw new Error('This browser does not support installable local speech packs. Use native BableTalk for offline speech.');
  const opts={langs:[source.value],processLocally:true};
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
  const recognition=new Recognition(); recognition.lang=source.value; recognition.continuous=false; recognition.interimResults=false;
  const online=$('online-speech').checked;
  if(!online && !('processLocally' in recognition)) {status('This browser cannot guarantee local dictation. Use the native app or explicitly enable browser-managed recognition.',true);return;}
  if('processLocally' in recognition) recognition.processLocally=!online;
  recognizer=recognition;
  const originalSource=source.value;
  locks.forEach(id=>$(id).disabled=true);
  $('mic').disabled=false;
  $('mic').textContent='Stop dictation';
  recognition.onresult=e=>{ if(source.value===originalSource){newInput(Array.from(e.results).map(r=>r[0].transcript).join(' '));status('Review the recognised words.');} };
  recognition.onerror=e=>status('Speech recognition: '+e.error+'. Local speech may require a downloaded pack.',true);
  function done(){ if(recognizer===recognition)recognizer=null; setBusy(false); $('mic').textContent='Dictate'; }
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
for(const tag of tags.slice().sort((a,b)=>languageName(a).localeCompare(languageName(b)))) {
  for(const select of [source,target]) { const option=document.createElement('option');option.value=tag;option.textContent=languageName(tag);select.append(option); }
}
selectPair('en','ur');
for(const select of [source,target]) select.onchange=()=>{clearOutput();renderPhrases();status('');};
input.oninput=clearOutput;
$('swap').onclick=()=>swap(true);$('swap-turn').onclick=()=>swap(false);
$('clear').onclick=()=>{newInput('');status('');};
$('translate').onclick=()=>run(async op=>{clearOutput();const result=await translateText(input.value,source.value,target.value,op);if(op===generation){output.value=result.text; status(result.engine+' · review the translation.');}});
$('reverse').onclick=()=>run(async op=>{const row=currentRow(),result=await translateText(row.output,row.target,row.source,op);if(op===generation){$('back-text').textContent=result.text;$('reverse-result').hidden=false;status('Reverse translation is only a review aid.');}});
$('prepare').onclick=()=>run(async op=>{
  const choice=$('engine').value;
  if(choice==='phrases') {status('Preset phrasebook requires no model.',false,true);return;}
  if(choice==='model') {await prepareModel();return;}
  if(source.value===target.value){status('Select two different languages to prepare a pair.',false,true);return;}
  try {await browserEngine(source.value,target.value,op);status('Browser language pair ready. Verify offline.',false,true);}
  catch(error){if(choice==='auto')throw new Error(error.message+' Select M2M100 and Prepare to download the larger model.');throw error;}
},true);
$('prepare-ocr').onclick=()=>run(async op=>{const engine=await createOcr(source.value,op);try{status('Photo OCR prepared for '+languageName(source.value)+'. Verify offline.',false,true);}finally{if(ocrWorker===engine){ocrWorker=null;await engine.terminate();}}},true);
$('prepare-speech').onclick=()=>run(prepareSpeech,true);
$('prepare-whisper').onclick=()=>run(prepareWhisper,true);
$('persist').onclick=()=>run(async()=>{const granted=await navigator.storage?.persist?.();const estimate=await navigator.storage?.estimate?.();status((granted?'Persistent storage granted.':'Browser may evict files.')+(estimate?' Approx. '+Math.round((estimate.quota-estimate.usage)/1024/1024)+' MB free for this site.':''),false,true);},true);
$('cancel').onclick=()=>{
  ++generation; ++ocrGeneration;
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
$('mic').onclick=()=>{if($('speech-engine').value==='whisper'||recording)void localDictate();else dictate();};
$('recording').onchange=()=>{const file=$('recording').files[0];$('recording').value='';if(file)void run(op=>transcribeAudio(file,op));};
$('stop-speech').onclick=stopSpeech;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && recording){const capture=recording;capture.discard=true;if(capture.recorder.state!=='inactive')capture.recorder.stop();}
});
$('speak-source').onclick=()=>speak(input.value,source.value);$('speak-target').onclick=()=>speak(output.value,target.value);
$('copy').onclick=()=>run(async()=>{const row=currentRow();await navigator.clipboard.writeText(row.output);status('Copied.');});
$('share').onclick=()=>run(async()=>{const row=currentRow(),text=row.input+'\n\n'+row.output;if(navigator.share){await navigator.share({title:'BableTalk translation',text});}else download(text,'BableTalk-translation.txt');});
$('large').onclick=()=>{const on=output.classList.toggle('large');$('large').setAttribute('aria-pressed',String(on));};
$('pin').onclick=()=>run(async()=>{const row=currentRow();let pins=readPins().filter(p=>!(p.source===row.source&&p.target===row.target&&p.input===row.input&&p.output===row.output));pins.unshift({...row,id:crypto.randomUUID()});writePins(pins);renderPins();status('Pinned on this device.');});
$('add-turn').onclick=()=>{if(busy||recognizer||recording)return;try{turns.push(currentRow());renderTurns();status('Turn added. Use Reply in other language.');}catch(e){status(e.message,true);}};
$('clear-turns').onclick=()=>{turns=[];renderTurns();};$('export-turns').onclick=()=>{if(turns.length)download(turns.map(t=>languageName(t.source)+' → '+languageName(t.target)+'\n'+t.input+'\n'+t.output).join('\n\n'),'BableTalk-conversation.txt');};
$('phrase-search').oninput=renderPhrases;renderPins();renderTurns();
fetch('../src/translate/phrases.json').then(response=>{if(!response.ok)throw new Error('Phrasebook failed to load.');return response.json();}).then(value=>{phrases=value;renderPhrases();}).catch(error=>status(error.message,true));
function network(){ $('network').textContent=navigator.onLine?'Device online':'Offline'; }
window.addEventListener('online',network);window.addEventListener('offline',network);network();
let installPrompt;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;});
$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true;}};
window.addEventListener('appinstalled',()=>{$('install').hidden=true;});
if('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js').catch(e=>status('Offline shell setup failed: '+e.message,true,true));
