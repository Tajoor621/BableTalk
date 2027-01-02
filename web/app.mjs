import {wordbook,exactWords} from './wordbook.mjs?v=20270102-2';
import {secondaryPack,readPage,selectRegion} from './ocr.mjs?v=20270102-2';
import {tags,modelTags,languageName,phraseKeys,matchPhrase,normalizeLookup,ocrTags,speechTags,speechLocales} from './languages.mjs?v=20270102-2';
import {translateWithPolicy,reviewHint} from './translation.mjs?v=20270102-2';
import {JobHub,SerialQueue,abortable} from './operations.mjs?v=20270102-2';
import {loadDictionary} from './dictionary.mjs?v=20270102-2';
import {importDocument,normalizePhoto,splitImportText,importKind} from './imports.mjs?v=20270102-2';
const $=id=>document.getElementById(id);
const source=$('source'),target=$('target'),input=$('input'),output=$('output');
function expandTranslator(open=true){
  $('translation-panel').hidden=!open;
  $('translate-toggle').setAttribute('aria-expanded',String(open));
}
$('translate-toggle').onclick=()=>expandTranslator($('translation-panel').hidden);
function markWorkspace(){
  if(location.hash==='#translator-workspace')expandTranslator();
  for(const link of document.querySelectorAll('.tools a')){
    if(link.hash===location.hash)link.setAttribute('aria-current','location');
    else link.removeAttribute('aria-current');
  }
}
for(const link of document.querySelectorAll('a[href="#translator-workspace"]'))link.onclick=()=>expandTranslator();
window.addEventListener('hashchange',markWorkspace);
markWorkspace();
// The root page uses a web/ base for assets. Keep workspace links on this document.
for(const link of document.querySelectorAll('a[href^="#"]'))link.href=location.pathname+link.hash;
// Never restore consent from previous navigation or browser form history.
$('allow-online-translation').checked=false;
$('auto-voice-translation').checked=true;
$('turn-auto').checked=true;
$('turn-online').checked=false;
$('photo-online').checked=false;
$('voice-translation-mode').value='offline';
let phrases=[],turns=[],lastRecord=null,lastTurnRecord=null,capture=null,nextId=0,tesseract=null;
let liveCamera=null,printedSession=null,importedPhoto=false,turnDirection='a',phraseFollowMain=true;
let phraseLimit=24,dictionary=null,dictionaryError='',phraseError='',importedParts=[],importedIndex=0,importedName='';
const ASR_LIMIT=60,storageKey='BableTalk:pins:v1';
const statusIds={main:'status',turn:'turn-status',models:'model-status',dictionary:'dictionary-status'};
const DICTIONARY_LANGS=['en','ur','ps','fa','ar'];
function status(scope,message,error=false) {
  if(scope==='models'&&!$('setup-retry').hidden)$('status').textContent=message;
  if(scope==='main'){
    $('voice-status').textContent=capture?.scope==='main'||jobs.active(scope)?.voice?message:'';
    $('voice-status').classList.toggle('error',error);
  }
  const node=$(statusIds[scope]);node.textContent=message;node.classList.toggle('error',error);
}
$('prioritize-photo').onclick=()=>{
  if(jobs.active('main')?.waitingForPhoto)cancelScope('models');
};
function refreshControls(){
  $('prioritize-photo').hidden=!(jobs.active('main')?.waitingForPhoto && jobs.active('models'));
  for(const [scope,id] of [['main','cancel-main'],['turn','cancel-turn'],['models','cancel'],['dictionary','cancel-word']])$(id).hidden=!(jobs.active(scope)||capture?.scope===scope);
  const labels={'record-word':'Record word',dictate:'Live transcription (browser)',mic:'🎙 Record & transcribe','browser-mic':'Speak & translate (browser)','record-turn-a':'🎙 Record '+languageName($('turn-source').value||'en'),'record-turn-b':'🎙 Record '+languageName($('turn-target').value||'ur'),'browser-turn-a':'Speak '+languageName($('turn-source').value||'en')+' (browser)','browser-turn-b':'Speak '+languageName($('turn-target').value||'ur')+' (browser)'};
  for(const [id,label] of Object.entries(labels)){
    const button=$(id);button.disabled=!!capture&&capture.buttonId!==id;
    button.textContent=capture?.buttonId===id?(capture.pending?'Cancel microphone':'■ Stop '+(capture.kind==='browser'?'speaking':'recording')):label;
  }
}
const jobs=new JobHub(refreshControls),localQueue=new SerialQueue();
function run(scope,fn,importing=false){
  const priorImport=jobs.active(scope)?.importing;
  const job=jobs.start(scope);job.importing=importing;status(scope,'Working…');
  if(scope==='main'&&priorImport&&!importing)importStatus('Previous import cancelled.');
  if(importing)importStatus('Opening selected file…');
  return Promise.resolve().then(()=>{job.check();return fn(job);}).catch(error=>{
    if(job.current()){const message=error?.message||String(error);status(scope,message,true);if(job.importing)importStatus(message+(input.value?' Previously displayed content retained.':''),true);if(job.chinese){$('chinese-status').textContent=message;$('chinese-status').classList.add('error');}}
  }).finally(()=>jobs.finish(job));
}
function cancelScope(scope){
  if(scope==='main')closeCamera();
  if(capture?.scope===scope)stopCapture(true);
  const importing=jobs.active(scope)?.importing;
  jobs.cancel(scope);status(scope,'Cancelled. Ready for another task.');if(importing)importStatus('Import cancelled. Choose a file again.');refreshControls();
}
function importStatus(message,error=false){const n=$('import-status');n.hidden=false;n.textContent=message;n.classList.toggle('error',error);}
function tell(job,message,error=false){if(job.current()){status(job.scope,message,error);if(job.importing)importStatus(message,error);if(job.chinese){$('chinese-status').textContent=message;$('chinese-status').classList.toggle('error',error);}}}
const preparedHere=new Set();
function rememberReady(key){
  preparedHere.add(key);
  try{localStorage.setItem('BableTalk:prepared:'+key,'1');}catch{}
  modelSummary();
}
function modelSummary(){
  const {a,b}=pair('main');
  const labels=[];
  const supported=modelTags.includes(a)&&modelTags.includes(b);
  $('pair-info').textContent=(a===b?'Same language':supported?
    (translationWorker.ready?'M2M100 loaded':wasPrepared('translation')?'M2M100 will be checked on use':'Prepare M2M100 for free-form offline translation'):
    'M2M100 unavailable for this pair')+' · '+(ocrTags[a]?'Printed OCR':'No printed OCR')+' · '+
    (speechTags.includes(a)?'Whisper supported':'No Whisper support')+' · '+
    (a==='en'||b==='en'?'English dictionary lookup available':'Choose English on one side for full dictionary lookup');
  if(wasPrepared('translation'))labels.push('M2M100');
  if(wasPrepared('browser:'+a+':'+b))labels.push('browser translation');
  if(wasPrepared('ocr:'+(a==='zh'&&$('photo-kind').value==='chi_tra'?'chi_tra':ocrTags[a])))labels.push(languageName(a)+' OCR');
  for(const size of ['tiny','base'])if(wasPrepared('speech-'+size))labels.push('Whisper '+size);
  if(wasPrepared('chinese-handwriting'))labels.push('Chinese handwriting');
  if(wasPrepared('speech-pack:'+$('source-locale').value))labels.push('browser speech');
  $('model-summary').textContent=labels.length?'Previously prepared here · '+labels.join(', ')+'. Browser storage can be cleared.':'No model preparation recorded for these settings. Preset phrases need no model.';
}
for(const id of ['source-locale','photo-kind','engine'])$(id).addEventListener('change',modelSummary);

function wasPrepared(key){if(preparedHere.has(key))return true;try{return localStorage.getItem('BableTalk:prepared:'+key)==='1';}catch{return false;}}
function showOutput(text){
  output.value=text;
  $('review-hint').textContent=reviewHint(input.value,text,source.value,target.value);
}
function clearOutput(){$('meaning-options').replaceChildren();$('setup-retry').hidden=true;showOutput('');$('reverse-result').hidden=true;$('back-text').textContent='';}
let results=[];
function updateExport(){
  $('save-all').disabled=!importedParts.length||!importedParts.every((part,i)=>!part.trim()||results[i]);
}
function setImportOrigin(photo){
  importedPhoto=photo;
  $('scan-warning').textContent='';
  $('text-consent').hidden=photo;
  $('image-consent').hidden=!photo;
}
function resetImported(){setImportOrigin(false);$('photo-translate').hidden=true;results=[];$('save-source').hidden=true;importedParts=[];importedIndex=0;importedName='';$('import-pages').hidden=true;}
function newInput(value,keepImport=false){expandTranslator();if(!keepImport)resetImported();input.value=value;clearOutput();}
function showImportPart(index){
  importedIndex=index;newInput(importedParts[index],true);showOutput(results[index]||"");updateExport();$('import-pages').hidden=importedParts.length<2;
  $('import-prev').disabled=index===0;$('import-next').disabled=index===importedParts.length-1;
  $('import-page-label').textContent='Part '+(index+1)+' of '+importedParts.length;
  importStatus(importedName+' · '+(importedParts.length>1?'Part '+(index+1)+' of '+importedParts.length+'. ':'')+'Text ready. Review it and tap Translate.');
}
function loadImported(parts,name,isPhoto=false){setImportOrigin(isPhoto);$('photo-translate').hidden=!isPhoto;results=[];$("save-source").hidden=false;importedParts=parts;importedName=name;showImportPart(0);}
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
  if(scope==='main'){
    results=[];updateExport();
    const a=source.value,b=target.value;
    $('photo-language').value=ocrTags[a]?a:'';$('chinese-options').hidden=a!=='zh';
    if(phraseFollowMain)syncPhrasePair(a,b);
    input.lang=a;output.lang=b;
    $('support').textContent=languageName(a)+' → '+languageName(b)+' · '+
      (ocrTags[a]?'Photo and scan OCR supported':'No photo or scan OCR for this source')+' · '+
      (speechTags.includes(a)?'Whisper supported':'Try browser speech instead of Whisper')+' · '+
      (a===b?'Same language':modelTags.includes(a)&&modelTags.includes(b)?'M2M100 supported':'M2M100 unavailable for this pair');
    resetLocale($('source-locale'),source.value);resetLocale($('target-locale'),target.value);modelSummary();phraseLimit=24;renderPhrases();renderDictionary();}
  else{
    const {a,b}=pair('turn');
    resetLocale($('turn-source-locale'),a);resetLocale($('turn-target-locale'),b);
    $('turn-info').textContent=[a,b].map(tag=>languageName(tag)+(speechTags.includes(tag)?' · Whisper':' · No Whisper')).join(' / ')+
      (modelTags.includes(a)&&modelTags.includes(b)?' · M2M100 supported':' · M2M100 unavailable');
    $('turn-a').textContent='Translate '+languageName(a)+' → '+languageName(b);
    $('turn-b').textContent='Translate '+languageName(b)+' → '+languageName(a);
    $('turn-offline').textContent=languageName(a)+' → '+languageName(b)+' offline';
    $('turn-offline-b').textContent=languageName(b)+' → '+languageName(a)+' offline';
    setTurnDirection(turnDirection);
  }
  refreshControls();
}
function syncPhrasePair(a,b){
  $('phrase-source').value=a;$('phrase-target').value=b;
  phraseLimit=24;
}
function phrasePair(){return {a:$('phrase-source').value,b:$('phrase-target').value};}
function setTurnDirection(direction){
  turnDirection=direction;
  const {a,b}=pair('turn',direction);
  $('turn-direction-a').setAttribute('aria-pressed',String(direction==='a'));
  $('turn-direction-b').setAttribute('aria-pressed',String(direction==='b'));
  $('turn-message-label').textContent='Message from speaker '+direction.toUpperCase()+' · '+languageName(a);
  $('turn-current').textContent='Translate '+languageName(a)+' → '+languageName(b);
  $('turn-input').lang=a;$('turn-dictionary-choices').hidden=true;$('turn-dictionary-choices').replaceChildren();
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
  open.onclick=()=>{cancelScope('main');selectPair('main',row.source,row.target);newInput(row.input);showOutput(row.output);status('main','Loaded for review.');input.focus();};
  const listen=document.createElement('button');listen.textContent='Listen to translation';listen.onclick=()=>speak(row.output,row.target,speechLocales(row.target)[0][0],removable?'main':'turn');
  actions.append(open,listen);
  if(removable){const remove=document.createElement('button');remove.textContent='Remove';remove.onclick=()=>{try{writePins(readPins().filter(p=>p.id!==row.id));renderPins();}catch(e){status('main',e.message,true);}};actions.append(remove);}
  entry.append(label,a,b);
  const hint=reviewHint(row.input,row.output,row.source,row.target);
  if(hint){
    const note=document.createElement('small');
    note.className='review';note.textContent=hint;entry.append(note);
  }
  entry.append(actions);parent.appendChild(entry);
}
function renderPins(){const parent=$('pins');parent.replaceChildren();const rows=readPins();if(!rows.length)parent.textContent='No pinned translations yet.';for(const row of rows)addEntry(parent,row,true);}
$('opposite').onchange=renderTurns;
function renderTurns(){
  const partner=$('partner');
  partner.hidden=!$('opposite').checked||!turns.length;
  partner.textContent=turns.at(-1)?.output||'';
  const parent=$('turns');parent.replaceChildren();for(const row of turns)addEntry(parent,row,false);}
function renderPhrases(){
  const parent=$('phrases');parent.replaceChildren();
  const {a:from,b:to}=phrasePair(),a=phraseKeys[from],b=phraseKeys[to],query=normalizeLookup($('phrase-search').value),category=$('phrase-category').value;
  const rows=phrases.filter(row=>row[a]&&row[b]&&(!category||row.category===category)&&normalizeLookup([row.category,row.eng,row[a],row[b],...(row.aliases?.[a]||[]),...(row.aliases?.[b]||[])].join(' ')).includes(query));
  $('phrase-count').textContent=phraseError|| (phrases.length?rows.length+' offline '+(rows.length===1?'entry':'entries')+' · '+languageName(from)+' → '+languageName(to):'Loading offline phrases…');
  $('phrase-more').hidden=rows.length<=phraseLimit;
  if(!rows.length&&phrases.length)parent.textContent=!a||!b
    ?'No preset phrases for this pair. Use Translate with a prepared model or allow online translation.'
    :'No matching phrases. Choose another pair, category or search.';
  const fragment=document.createDocumentFragment();
  for(const row of rows.slice(0,phraseLimit)){
    const card=document.createElement('div');card.className='entry';
    const title=document.createElement('small');title.textContent=row.category;
    const original=document.createElement('span');original.dir='auto';original.textContent=row[a];
    const translated=document.createElement('span');translated.dir='auto';translated.className='translation';translated.textContent=row[b];
    const actions=document.createElement('div');actions.className='small-actions';
    const use=document.createElement('button');use.textContent='Use in translator';use.onclick=()=>{
      cancelScope('main');selectPair('main',from,to);newInput(row[a]);output.value=row[b];status('main','Offline preset phrase · review the wording.');$('translator-workspace').scrollIntoView({block:'start'});
    };
    const listen=document.createElement('button');listen.textContent='Listen';listen.onclick=()=>speak(row[b],to,speechLocales(to)[0][0],'dictionary');
    const talk=document.createElement('button');talk.textContent='Add to conversation';talk.onclick=()=>{
      if(capture?.scope==='turn')stopCapture(true);jobs.cancel('turn');
      const current=pair('turn');
      if(!((current.a===from&&current.b===to)||(current.a===to&&current.b===from)))selectPair('turn',from,to);
      turns.push({source:from,target:to,input:row[a],output:row[b]});renderTurns();
      status('turn','Offline preset phrase added.');$('conversation-workspace').scrollIntoView({block:'start'});
    };
    actions.append(use,listen,talk);card.append(title,original,translated,actions);fragment.appendChild(card);
  }
  parent.append(fragment);
}
function renderDictionary(){book.render();}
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
        try{worker.postMessage({id,type,...payload},payload.samples?[payload.samples.buffer]:payload.image?[payload.image.data.buffer]:[]);}catch(error){done(reject,error);}
      });
      job.check();this.ready=true;return result;
    }catch(error){
      this.close();
      if(this===translationWorker&&job.current()){
        preparedHere.delete('translation');
        try{localStorage.removeItem('BableTalk:prepared:translation');}catch{}
        modelSummary();
      }
      throw error;
    }
  }
}
const translationWorker=new LocalWorker('./model-worker.mjs?v=20270102-2'),speechWorker=new LocalWorker('./speech-worker.mjs?v=20270102-2'),chineseWorker=new LocalWorker('./chinese-worker.mjs?v=20270102-2');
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
async function browserReady(job,a,b){
  if(translatorKey===a+':'+b)return true;
  const api=window.Translator;
  if(!api?.availability||!api?.create)return false;
  try{
    const state=await abortable(api.availability({sourceLanguage:a,targetLanguage:b}),job.signal,2000);
    return state==='available';
  }catch{job.check();return false;}
}
async function localTranslation(job,text,a,b){
  const choice=$('engine').value;
  if(choice==='phrases')throw new Error('No exact offline phrase. Use online Translate or prepare a local model.');
  // No unprepared job needs to wait behind a lengthy OCR/ASR/model download.
  const hasTranslation=translationWorker.ready||wasPrepared('translation');
  const hasBrowser=choice==='auto'&&await browserReady(job,a,b);
  if(choice!=='browser'&&!hasBrowser&&!hasTranslation)throw new Error('Offline model not ready. Prepare the offline model or enable online translation. No download was started.');
  return localQueue.run(job,async()=>{
    if(choice==='browser'||hasBrowser){
      try{const engine=await browserEngine(job,a,b);const textOut=await abortable(engine.translate(text),job.signal,15000,'Browser translation timed out.');if(!textOut?.trim())throw new Error('No translation returned.');return {text:textOut,engine:'Browser local translation'};}catch(e){job.check();if(choice==='browser')throw e;}
    }
    if(!modelTags.includes(a)||!modelTags.includes(b))throw new Error('This language pair is not supported by M2M100. Try online Translate.');
    if(!translationWorker.ready&&!wasPrepared('translation'))throw new Error('Offline model not ready. Use Translate with internet, or prepare the offline model. No download was started.');
    await releasePrinted();chineseWorker.close();speechWorker.close();speechQuality='';
    tell(job,'Loading prepared offline translation model…');
    const value=await translationWorker.request(job,'translate',{text,source:a,target:b});
    if(!value?.trim())throw new Error('Local model returned no translation.');
    rememberReady('translation');return {text:value,engine:'M2M100 · local model'};
  });
}
async function translateText(job,text,a,b,mode='auto'){
  await abortable(phraseReady,job.signal,8000,'').catch(()=>{});job.check();
  try{return await translateWithPolicy(text,a,b,{
    mode,allowOnline:()=>$(job.scope==='turn'?'turn-online':job.photo?'photo-online':'allow-online-translation').checked,
    preset:(value,from,to)=>matchPhrase(phrases,value,from,to),
    local:(value,from,to)=>localTranslation(job,value,from,to),
    hasPrepared:async()=>{
      const choice=$('engine').value;
      if(choice==='phrases')return false;
      if(choice!=='browser'&&modelTags.includes(a)&&modelTags.includes(b)&&(translationWorker.ready||wasPrepared('translation')))return true;
      return choice!=='model'&&await browserReady(job,a,b);
    },
    signal:job.signal,check:()=>job.check(),onProgress:message=>tell(job,message)
  });}catch(error){
    job.check();
    if(text.trim()&&text.trim().length<=80&&a!==b){
      if(!dictionary&&DICTIONARY_LANGS.includes(a)&&DICTIONARY_LANGS.includes(b)){
        await abortable(dictionaryReady,job.signal,5000).catch(()=>{});job.check();
      }
      const rows=await exactWords(dictionary,text,a,b,12);job.check();
      const options=[...new Set(rows.flatMap(row=>row.translation.split(/;\s+/)).filter(Boolean))];
      if(options.length){
        const engine='Offline dictionary · review context';
        if(options.length===1&&job.scope!=='turn'&&(a==='en'||b==='en'))return {text:options[0],engine};
        if(job.reverse)throw Error('Multiple reverse meanings. Check the original in Dictionary.');
        const turn=job.scope==='turn';
        const box=$(turn?'turn-dictionary-choices':'meaning-options');
        box.hidden=false;box.replaceChildren();
        for(const value of options){
          const button=document.createElement('button');button.textContent=value;button.dir='auto';
          button.onclick=()=>{
            if(!button.isConnected||(turn?$('turn-input'):input).value!==text)return;
            box.replaceChildren();
            run(job.scope,next=>{
              const result={text:value,engine:'Offline dictionary meaning selected · review context'};
              if(turn)addTurn(next,text,a,b,result);else showMain(next,text,result);
            });
          };
          box.append(button);
        }
        throw Error('Offline dictionary · Choose the intended dictionary meaning before continuing.');
      }
    }
    if(!job.reverse&&job.scope==='main'&&modelTags.includes(a)&&modelTags.includes(b)&&!translationWorker.ready){
      $('setup-retry').hidden=false;
    }
    if(/Online translation is off/.test(error.message)){
    const option=job.scope==='turn'?'Allow MyMemory for conversation':job.photo?'Allow MyMemory to translate extracted photo and handwriting text online':'Allow online translation by MyMemory';
    throw new Error(error.message+' To opt in, check “'+option+'”.');
  }throw error;}
}
function showMain(job,text,result){job.check();showOutput(result.text);if(importedParts.length){results[importedIndex]=result.text;updateExport();}tell(job,result.engine+' · review the translation.'+(text.trim().split(/\s+/u).length===1&&result.engine.startsWith('MyMemory')?' Single words can be ambiguous; add context.':''));}
function addTurn(job,text,a,b,result){job.check();turns.push({source:a,target:b,input:text,output:result.text});renderTurns();$('turn-input').value='';setTurnDirection(turnDirection);tell(job,'Conversation turn added · '+result.engine+'.');}
async function translateConversation(job,text,a,b,mode){
  const result=await translateText(job,text,a,b,mode);
  addTurn(job,text,a,b,result);
}
function translateMain(mode='auto'){
  expandTranslator();
  closeCamera();
  if(capture?.scope==='main')stopCapture(true);
  const text=input.value,{a,b}=pair('main');
  return run('main',async job=>{
    job.photo=importedPhoto;clearOutput();
    if(text.length>4000&&!importedParts.length){
      loadImported(splitImportText(text),'Long text');
      return translateParts(job,mode,a,b);
    }
    showMain(job,text,await translateText(job,text,a,b,mode));
  });
}
function translateTurn(direction,mode='auto'){
  if(capture?.scope==='turn')stopCapture(true);
  setTurnDirection(direction);const text=$('turn-input').value,{a,b}=pair('turn',direction);
  return run('turn',job=>translateConversation(job,text,a,b,mode));
}
async function prepareModel(job){
  const choice=$('engine').value,{a,b}=pair('main');
  if(choice==='phrases'){tell(job,'Preset phrases require no download.');return;}
  if(a===b)throw new Error('Select two different languages.');
  if(choice!=='browser'&&(!modelTags.includes(a)||!modelTags.includes(b)))throw new Error('M2M100 does not support this pair. Choose the browser translator or enable online translation.');
  tell(job,'Preparing offline model. Online text and conversation remain available.');
  await localQueue.run(job,async()=>{
    if(choice==='browser'){await browserEngine(job,a,b,true);}
    else{await releasePrinted();chineseWorker.close();speechWorker.close();speechQuality='';translationWorker.close();await translationWorker.request(job,'prepare');rememberReady('translation');}
  });tell(job,'Offline translation model ready.');
}
const ocrRoot=new URL('./vendor/ocr-6/',import.meta.url).href;
async function getOcr(){
  if(!tesseract)tesseract=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=ocrRoot+'tesseract.min.js';
    const timer=setTimeout(()=>{script.remove();reject(new Error('Photo engine download timed out.'));},30000);
    script.onload=()=>{clearTimeout(timer);if(window.Tesseract?.createWorker)resolve(window.Tesseract);else {script.remove();reject(new Error('Photo engine failed to initialize. Retry while connected.'));}};script.onerror=()=>{clearTimeout(timer);script.remove();reject(new Error('Photo engine download failed.'));};document.head.append(script);
  }).catch(e=>{tesseract=null;throw e;});
  return tesseract;
}
async function releasePrinted(owner){
  const active=printedSession;
  if(!active||(owner&&active.job!==owner))return;
  printedSession=null;
  await abortable(active.engine.terminate(),null,5000,'Photo engine cleanup timed out.').catch(()=>{});
}
function imagePixels(canvas){
  if(!canvas?.getContext)throw new Error('No image pixels available.');
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  return ctx.getImageData(0,0,canvas.width,canvas.height);
}
async function ocr(job,tag,file,scan,forceInk=false){
  const mode=tag==='zh'?$('photo-kind').value:'';
  const handwriting=tag==='zh'&&(forceInk||mode==='handwriting');
  const lang=mode==='chi_tra'?'chi_tra':ocrTags[tag];
  if(!lang)throw new Error('Photo recognition is unavailable for '+languageName(tag)+'. Choose the language printed in the image.');
  const selector=$('select-region').checked?selectRegion:handwriting?canvas=>canvas:null;
  const image=file?await normalizePhoto(file,job,message=>tell(job,message),selector):scan;
  job.check();job.waitingForPhoto=true;refreshControls();
  tell(job,'Waiting for the photo engine. Other controls remain available.');
  return localQueue.run(job,async()=>{
    job.waitingForPhoto=false;refreshControls();
    translationWorker.close();speechWorker.close();speechQuality='';
    let keep=false,reading,creating;
    try{
      if(handwriting){
        job.chinese=true;await releasePrinted();job.check();
        chineseWorker.owner=job;
        tell(job,'Loading local Chinese handwriting recognition…');
        if(!image){
          await chineseWorker.request(job,'prepare');rememberReady('chinese-handwriting');
          tell(job,'Chinese handwriting model prepared. Draw a line or choose a photo.');return;
        }
        const pixels=imagePixels(image);
        reading=await chineseWorker.request(job,'recognize',{image:pixels});
        rememberReady('chinese-handwriting');job.check();
      }else{
        chineseWorker.close();
        const extra=$('mixed-print').checked?secondaryPack(lang):null,packs=extra?[lang,extra]:[lang],key=packs.join('+');
        if(!printedSession||printedSession.key!==key||printedSession.job!==job){
          await releasePrinted();job.check();
          tell(job,'Loading '+languageName(tag)+' photo recognition. First use may need a language download.');
          const lib=await abortable(getOcr(),job.signal,35000);job.check();
          if(!lib?.createWorker)throw new Error('Photo engine could not start. Reconnect and retry.');
          const bundled=packs.every(code=>['eng','urd','pus'].includes(code));
          const langPath=bundled?ocrRoot:extra?undefined:
            'https://cdn.jsdelivr.net/npm/@tesseract.js-data/'+lang+'@1.0.0/4.0.0_best_int';
          creating=lib.createWorker(packs,1,{
            workerPath:ocrRoot+'worker.min.js',workerBlobURL:false,
            corePath:ocrRoot.slice(0,-1),langPath,
            errorHandler:()=>tell(job,'Photo engine error. Retry with a smaller photo or check the language download.',true),
            logger:m=>tell(job,m.status+' · '+Math.round((m.progress||0)*100)+'%')
          });
          const engine=await abortable(creating,job.signal,120000,'Photo model timed out. Reconnect and retry.');
          // A late creation after cancellation must not keep its worker alive.
          printedSession={key,job,engine};creating=null;job.check();rememberReady('ocr:'+lang);
        }
        if(!image){tell(job,languageName(tag)+' photo recognition model prepared.');return;}
        tell(job,'Reading photo text…');
        reading=await abortable(readPage(printedSession.engine,image,()=>job.check(),!!job.live),job.signal,90000,'Photo recognition timed out. Try a smaller, sharper photo.');job.check();
      }
      const {text,review}=reading;
      keep=!!job.live;
      if(scan){
        if(!job.live&&(!text||review))job.reviewPages.push(job.pdfPage);
        return job.live&&review?'':text;
      }
      job.review=review;
      if(!text)throw new Error('No readable text found. Try a sharper photo, better light or the correct source language.');
      loadImported(splitImportText(text),file.name||'Camera photo',true);
      tell(job,(handwriting?'Chinese handwriting recognized':'Photo text recognized')+' · confidence '+Math.round(reading.confidence)+'%. '+(importedParts.length>1?'Use Previous/Next for '+importedParts.length+' parts. ':'')+'Review it and tap Translate.');
    }catch(error){
      job.check();
      if(!navigator.onLine&&!wasPrepared(handwriting?'chinese-handwriting':'ocr:'+lang))throw new Error('Recognition model may not be prepared offline. Reconnect and use Prepare '+(handwriting?'Chinese handwriting':'photo OCR for '+languageName(tag))+'. '+error.message);
      throw error;
    }finally{
      if(creating)creating.then(engine=>abortable(engine.terminate(),null,5000).catch(()=>{}),()=>{});
      if(!keep)await releasePrinted(job);
      if(handwriting&&job.signal.aborted&&chineseWorker.owner===job)chineseWorker.close();
    }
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
    await releasePrinted();chineseWorker.close();translationWorker.close();
    if(type==='prepare'||speechQuality!==quality){speechWorker.close();speechQuality=quality;}
    tell(job,type==='prepare'?'Preparing Whisper '+quality+'…':'Transcribing with Whisper '+quality+'… First use downloads the model.');
    const text=await speechWorker.request(job,type,{quality,...payload});rememberReady('speech-'+quality);return text;
  });
}
function speechSpec(scope,direction='a'){
  if(scope==='dictionary')return {scope,a:$('word-from').value,b:$('word-to').value,quality:$('speech-engine').value};
  return {scope,direction,...pair(scope,direction),quality:$('speech-engine').value,auto:$(scope==='turn'?'turn-auto':'auto-voice-translation').checked,mode:scope==='turn'?'auto':$('voice-translation-mode').value};}
async function completeTranscript(job,spec,text){
  job.check();job.voice=true;text=text.trim();if(!text)throw new Error('No speech recognized. Try again.');
  if(spec.scope==='main')newInput(text);else{
    setTurnDirection(spec.direction);
    const draft=$('turn-input');
    if(draft.value.trim()&&draft.value!==text){draft.value+='\n'+text;tell(job,'Transcript appended to draft. Review before translating.');return;}
    draft.value=text;
  }
  tell(job,'Transcript ready. '+(spec.auto?'Translating the recognized words…':'Review the transcript and tap Translate.'));
  if(!spec.auto)return;
  try{if(spec.scope==='turn')await translateConversation(job,text,spec.a,spec.b,spec.mode);else{const result=await translateText(job,text,spec.a,spec.b,spec.mode);showMain(job,text,result);}}
  catch(e){job.check();tell(job,'Transcript saved. Translation failed: '+e.message+' Tap Translate to retry.',true);}
}
function transcribe(spec,blob,importing=false){
  if(capture?.scope===spec.scope)stopCapture(true);
  return run(spec.scope,async job=>{
    job.voice=true;
    if(!speechTags.includes(spec.a))throw new Error('Whisper does not support this speech language.');
    tell(job,'Decoding the recording…');
    const samples=await audioSamples(blob,job);job.check();
    const text=await localSpeech(job,'transcribe',spec.quality,{language:spec.a,samples});
    if(spec.scope==='dictionary'){
      job.check();
      if(!text.trim())throw Error('No speech recognized. Try again.');
      book.open(spec.a,spec.b,text.trim());
    }else await completeTranscript(job,spec,text);
  },importing);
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
  clearTimeout(item.debounce);clearTimeout(item.timer);item.stream?.getTracks().forEach(track=>track.stop());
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
  closeCamera();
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
      if(scope!=='dictionary')saveRecording(spec,blob);
      void transcribe(spec,blob);
    };
    recorder.start();item.pending=false;refreshControls();status(scope,'Recording. Tap Stop recording when finished.');
    item.timer=setTimeout(()=>{if(capture===item)stopCapture();},ASR_LIMIT*1000);
  }catch(error){if(capture===item){endCapture(item);status(scope,error.name==='NotAllowedError'?'Microphone permission denied. Allow it in browser settings and retry.':error.message,true);}}
}
function recognitionClass(){return window.SpeechRecognition||window.webkitSpeechRecognition;}
function browserVoice(buttonId,scope,direction='a'){
  closeCamera();
  if(capture){if(capture.buttonId===buttonId)stopCapture();return;}
  const spec=speechSpec(scope,direction),Recognition=recognitionClass();
  if(!Recognition){status(scope,'Browser speech is unavailable. Use Record & transcribe, or your keyboard microphone.',true);return;}
  // The explicitly labelled browser speech button may send audio to the OS/browser service.
  const item=beginCapture(buttonId,spec,'browser');if(!item)return;
  let recognition;try{recognition=new Recognition();}catch(e){endCapture(item);status(scope,e.message,true);return;}
  item.recognition=recognition;recognition.lang=spec.locale;const live=buttonId==='dictate';recognition.continuous=live;recognition.interimResults=true;
  if('processLocally' in recognition)recognition.processLocally=false;
  let final='',interim='',failed=false;
  recognition.onresult=e=>{
    if(capture!==item)return;
    final='';interim='';for(let i=0;i<e.results.length;i++){const r=e.results[i];if(r.isFinal)final+=r[0].transcript+' ';else interim+=r[0].transcript+' ';}
    tellBrowser((final+interim).trim());
    if(live && final.trim() && final!==item.previous){
      item.previous=final;
      clearTimeout(item.debounce);
      item.debounce=setTimeout(()=>{
        if(capture===item){item.submitted=final;void run(scope,job=>completeTranscript(job,spec,final));}
      },650);
    }
  };
  function tellBrowser(text){status(scope,text?'Recognized: '+text:'Listening…');}
  recognition.onerror=e=>{
    if(capture!==item)return;if(final.trim()){recognition.onend();return;}failed=true;item.discard=true;endCapture(item);
    status(scope,'Browser speech: '+e.error+'. Try Record & transcribe for local speech, or use the keyboard microphone.',true);
  };
  recognition.onend=()=>{
    if(capture!==item)return;endCapture(item);if(failed||item.discard)return;
    const text=final.trim();if(live&&text&&item.submitted===final)return;if(!text){status(scope,'No final speech recognized. Try again or record locally.',true);return;}
    void run(scope,job=>completeTranscript(job,spec,text));
  };
  if('processLocally' in recognition&&wasPrepared('speech-pack:'+spec.locale))recognition.processLocally=true;
  try{recognition.start();item.pending=false;refreshControls();status(scope,recognition.processLocally?'Listening on this device…':'Listening through browser speech service…');item.timer=setTimeout(()=>{if(capture===item){stopCapture();}},65000);}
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
for(const id of ['phrase-source','phrase-target','word-from','word-to'])for(const tag of ordered){const option=document.createElement('option');option.value=tag;option.textContent=languageName(tag);$(id).append(option);}
const noPhoto=document.createElement('option');noPhoto.value='';noPhoto.textContent='Choose image language';$('photo-language').append(noPhoto);
for(const tag of ordered.filter(t=>ocrTags[t])){const option=document.createElement('option');option.value=tag;option.textContent=languageName(tag);$('photo-language').append(option);}
const book=wordbook({
  getDictionary:()=>dictionary,read:speak,download,phrasePair,pair:()=>pair('main'),
  selected:()=>input.value.slice(input.selectionStart,input.selectionEnd).trim()||input.value.trim(),
  apply(a,b,original,meaning){
    cancelScope('main');selectPair('main',a,b);newInput(original);showOutput(meaning);
    status('main','Selected dictionary meaning · review context.');input.focus();
  }
});
selectPair('main','en','ur');selectPair('turn','en','ur');
for(const select of [source,target])select.onchange=()=>{closeCamera();if(capture?.scope==='main')stopCapture(true);jobs.cancel('main');clearOutput();updatePair('main');status('main','');};
for(const select of [$('turn-source'),$('turn-target')])select.onchange=()=>{if(capture?.scope==='turn')stopCapture(true);jobs.cancel('turn');updatePair('turn');status('turn','');};
input.oninput=()=>{if(capture?.scope==='main')stopCapture(true);if(jobs.active('main')?.importing)importStatus('Import cancelled because the source text was edited.');jobs.cancel('main');clearOutput();if(importedParts.length){importedParts[importedIndex]=input.value;delete results[importedIndex];updateExport();}status('main','Ready to translate.');};
$('turn-input').oninput=()=>{if(capture?.scope==='turn')stopCapture(true);jobs.cancel('turn');setTurnDirection(turnDirection);status('turn','Ready for a new turn.');};
$('swap').onclick=()=>{closeCamera();if(capture?.scope==='main')stopCapture(true);jobs.cancel('main');const {a,b}=pair('main'),old=output.value;
  if(importedParts.length){status('main','Document languages kept. Change the selectors explicitly or clear the document to swap.');return;}
  selectPair('main',b,a);
  if(old)newInput(old);
  else clearOutput();
  status('main','Languages swapped.');};
$('swap-turn').onclick=()=>{if(capture?.scope==='turn')stopCapture(true);jobs.cancel('turn');const {a,b}=pair('turn');selectPair('turn',b,a);setTurnDirection(turnDirection==='a'?'b':'a');status('turn','Conversation direction swapped.');};
$('turn-copy-pair').onclick=()=>{if(capture?.scope==='turn')stopCapture(true);jobs.cancel('turn');selectPair('turn',source.value,target.value);status('turn','Copied translator languages.');};
$('clear').onclick=()=>{cancelScope('main');newInput('');status('main','');};
$('translate').onclick=()=>translateMain();$('translate-offline').onclick=()=>translateMain('offline');
$('turn-current').onclick=()=>translateTurn(turnDirection);
for(const d of ['a','b'])$('turn-direction-'+d).onclick=()=>{if(capture?.scope==='turn')stopCapture(true);jobs.cancel('turn');setTurnDirection(d);};
$('turn-a').onclick=()=>translateTurn('a');$('turn-b').onclick=()=>translateTurn('b');
$('turn-offline').onclick=()=>translateTurn('a','offline');$('turn-offline-b').onclick=()=>translateTurn('b','offline');
$('dictate').onclick=()=>browserVoice('dictate','main');
$('record-word').onclick=()=>recordVoice('record-word','dictionary');
$('cancel-word').onclick=()=>cancelScope('dictionary');
for(const id of ['word-from','word-to','dictionary-search','word-follow','word-swap','english-definition','word-day','search-now','open-phrase-dictionary','lookup-selection','dictionary-use-input']){
  $(id).addEventListener($(id).matches('input,select')?'input':'click',()=>{
    if(capture?.scope==='dictionary'||jobs.active('dictionary'))cancelScope('dictionary');
  },true);
}
$('mic').onclick=()=>recordVoice('mic','main');$('browser-mic').onclick=()=>browserVoice('browser-mic','main');
$('record-turn-a').onclick=()=>recordVoice('record-turn-a','turn','a');$('record-turn-b').onclick=()=>recordVoice('record-turn-b','turn','b');
$('browser-turn-a').onclick=()=>browserVoice('browser-turn-a','turn','a');$('browser-turn-b').onclick=()=>browserVoice('browser-turn-b','turn','b');
$('retry-record').onclick=()=>{if(lastRecord){const {spec,blob}=lastRecord;cancelScope('main');selectPair('main',spec.a,spec.b);void transcribe({...spec,quality:$('speech-engine').value,auto:$('auto-voice-translation').checked,mode:$('voice-translation-mode').value},blob);}};
$('retry-turn').onclick=()=>{if(lastTurnRecord){const {spec,blob}=lastTurnRecord;cancelScope('turn');selectPair('turn',spec.direction==='a'?spec.a:spec.b,spec.direction==='a'?spec.b:spec.a);setTurnDirection(spec.direction);void transcribe({...spec,quality:$('speech-engine').value,auto:$('turn-auto').checked},blob);}};
$('retry-record-current').onclick=()=>{if(lastRecord){const {blob}=lastRecord;cancelScope('main');void transcribe(speechSpec('main'),blob);}};
$('retry-turn-current').onclick=()=>{if(lastTurnRecord){const {spec,blob}=lastTurnRecord;cancelScope('turn');setTurnDirection(spec.direction);void transcribe(speechSpec('turn',spec.direction),blob);}};
$('save-source').onclick=()=>download(importedParts.join(''),'BableTalk-'+source.value+'.txt');
$('save-output').onclick=()=>simpleAction('main',()=>download(currentRow().output,'BableTalk-'+target.value+'.txt'));
$('save-all').onclick=()=>download(importedParts.map((part,i)=>part.trim()
  ?part.match(/^\s*/)[0]+results[i]+part.match(/\s*$/)[0]:part).join(''),'BableTalk-full-'+target.value+'.txt');
$('translate-all').onclick=()=>{
  closeCamera();
  if(capture?.scope==='main')stopCapture(true);
  const {a,b}=pair('main');
  const mode=$(importedPhoto?'photo-online':'allow-online-translation').checked?'auto':'offline';
  return run('main',job=>translateParts(job,mode,a,b));
};
async function translateParts(job,mode,a,b){
    job.photo=importedPhoto;job.importing=true;
    for(const [i,part] of importedParts.entries()){
      job.check();
      if(!part.trim()||results[i])continue;
      showImportPart(i);
      try{
        const result=await translateText(job,part,a,b,mode);
        showMain(job,part,result);
      }catch(error){
        job.check();
        throw new Error('Stopped at part '+(i+1)+'. '+error.message+' Tap Translate all parts to resume.');
      }
    }
    tell(job,'All parts translated. Review with Previous and Next or save the full translation.');
}
$('reverse').onclick=()=>{let row;try{row=currentRow();}catch(e){status('main',e.message,true);return;}return run('main',async job=>{job.photo=importedPhoto;job.reverse=true;const result=await translateText(job,row.output,row.target,row.source);job.check();$('back-text').textContent=result.text;$('reverse-result').hidden=false;tell(job,'Reverse translation is a review aid.');});};
$('setup-retry').onclick=()=>{
  const text=input.value,{a,b}=pair('main'),part=importedIndex,doc=importedParts;
  $('engine').value='model';
  return run('models',async job=>{
    try{await prepareModel(job);}catch(error){
      if(job.current())status('main','Preparation failed. '+error.message,true);
      throw error;
    }
    job.check();
    if(input.value===text&&a===source.value&&b===target.value&&part===importedIndex&&doc===importedParts&&!jobs.active('main'))return translateMain('offline');
  });
};
$('prepare').onclick=()=>run('models',prepareModel);
$('prepare-ocr').onclick=()=>{const tag=source.value;return run('models',job=>ocr(job,tag));};
$('prepare-chinese').onclick=()=>run('models',job=>{job.chinese=true;tell(job,'Preparing Chinese handwriting…');return ocr(job,'zh',null,null,true);});
$('prepare-whisper').onclick=()=>run('models',async job=>{await localSpeech(job,'prepare',$('speech-engine').value);tell(job,'Whisper speech model ready.');});
$('prepare-speech').onclick=()=>run('models',prepareSpeech);
$('persist').onclick=()=>run('models',async job=>{const granted=await navigator.storage?.persist?.(),estimate=await navigator.storage?.estimate?.();tell(job,(granted?'Persistent storage granted.':'Browser may evict files.')+(estimate?' Approx. '+Math.round((estimate.quota-estimate.usage)/1024/1024)+' MB free.':''));});
$('cancel-main').onclick=()=>cancelScope('main');$('cancel-turn').onclick=()=>cancelScope('turn');$('cancel').onclick=()=>cancelScope('models');
function onFile(id,handle){
  const control=$(id);
  control.addEventListener('change',()=>{const file=control.files?.[0];control.value='';if(file)handle(file);});
}
// Camera preview is separate from picker capture. A late permission response
// must not reopen the camera or leave a stream running after cancellation.
function closeCamera(){
  const item=liveCamera;liveCamera=null;
  if(item?.scan?.current())jobs.cancel('main');

  $('scan-stop').hidden=true;
  $('scan-loop').disabled=true;
  $('scan-result').textContent='';
  if(item){clearTimeout(item.debounce);clearTimeout(item.timer);item.stream?.getTracks().forEach(track=>track.stop());}
  $('camera-video').srcObject=null;$('camera-panel').hidden=true;$('camera-capture').disabled=true;
}
async function openCamera(){
  closeCamera();
  if(capture){importStatus('Stop recording before opening the camera.',true);return;}
  if(!navigator.mediaDevices?.getUserMedia){importStatus('Live camera unavailable here. Try the camera picker or open directly in Safari or Chrome.',true);return;}
  const item={};liveCamera=item;$('camera-panel').hidden=false;
  importStatus('Allow camera access to read a photo. No image is uploaded.');
  item.timer=setTimeout(()=>{if(liveCamera===item){closeCamera();importStatus('Camera permission timed out. Try the camera picker or browser settings.',true);}},30000);
  try{
    let stream;
    try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});}
    catch(error){if(error.name!=='OverconstrainedError'||liveCamera!==item)throw error;stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});}
    if(liveCamera!==item){stream.getTracks().forEach(track=>track.stop());return;}
    item.stream=stream;const video=$('camera-video');video.muted=true;video.playsInline=true;video.srcObject=stream;
    await abortable(video.play(),null,15000,'Camera preview could not start.');
    if(liveCamera!==item)return;
    clearTimeout(item.timer);
    importStatus('Point the camera at clear text, then tap Capture & read text.');
    $('camera-capture').disabled=false;
    $('scan-loop').disabled=false;
    for(const track of stream.getVideoTracks())track.addEventListener('ended',()=>{if(liveCamera===item){closeCamera();importStatus('Camera stopped. Reopen it or choose a photo.',true);}},{once:true});
  }catch(error){
    if(liveCamera===item){closeCamera();importStatus('Camera unavailable: '+(error.name==='NotAllowedError'?'permission denied':error.message)+'. Allow access in browser settings, use the camera picker or open directly in Safari or Chrome.',true);}
  }
}
$('scan-loop').onclick=()=>{
  const item=liveCamera,video=$('camera-video');
  if(!item||!video.videoWidth)return;
  const {a,b}=pair('main');
  $('scan-loop').disabled=true;
  $('camera-capture').disabled=true;$('scan-stop').hidden=false;
  void run('main',async job=>{
    job.check();
    item.scan=job;job.live=true;
    const frame=document.createElement('canvas');
    const scale=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
    frame.width=Math.round(video.videoWidth*scale);
    frame.height=Math.round(video.videoHeight*scale);
    const context=frame.getContext('2d');
    let last='';
    while(item===liveCamera&&job.current()){
      context.drawImage(video,0,0,frame.width,frame.height);
      const text=await ocr(job,a,null,frame);
      job.check();
      if(!text){
        last='';
        $('scan-result').textContent='Hold steady over clear text…';
      }else if(text!==last){
        last=text;
        loadImported(splitImportText(text),'Live camera scan',true);
        $('scan-result').textContent=input.value;
        try{
          const result=await translateText(job,input.value,a,b,'offline');job.check();
          showMain(job,input.value,result);$('scan-result').textContent=result.text;
        }catch(error){
          job.check();$('scan-result').textContent=text+'\n'+error.message;
          tell(job,'Text recognized. Offline translation unavailable; continuing to scan. Stop scanning to review or translate.',true);
        }
      }
      await new Promise(resolve=>setTimeout(resolve,1500));
    }
  },true).finally(async()=>{
    if(item.scan){await releasePrinted(item.scan);if(chineseWorker.owner===item.scan)chineseWorker.close();}
    if(liveCamera===item){
      $('scan-stop').hidden=true;$('scan-loop').disabled=false;
      $('camera-capture').disabled=false;
    }
  });
};
$('scan-stop').onclick=()=>{if(liveCamera?.scan?.current()){jobs.cancel('main');importStatus('Scanning stopped. Review the recognized text or take a photo.');}};
function capturePhoto(){
  const item=liveCamera,video=$('camera-video');if(!item)return;
  if(!video.videoWidth||!video.videoHeight){importStatus('Camera is not ready yet. Wait a moment and try again.');return;}
  const canvas=document.createElement('canvas'),scale=Math.min(1,3000/Math.max(video.videoWidth,video.videoHeight));
  canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
  $('camera-capture').disabled=true;
  try{
    canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
    canvas.toBlob(blob=>{
      if(liveCamera!==item)return;
      closeCamera();
      if(!blob){importStatus('Could not capture a photo. Try the camera picker.',true);return;}
      void importPhoto(new File([blob],'Camera photo.jpg',{type:'image/jpeg'}));
    },'image/jpeg',.92);
  }catch(error){closeCamera();importStatus('Camera capture failed. Try the camera picker.',true);}
}
function importPhoto(file,forceInk=false){
  closeCamera();if(capture?.scope==='main')stopCapture(true);
  const {a,b}=pair('main');
  return run('main',async job=>{
    job.photo=true;
    await ocr(job,a,file,null,forceInk);
    job.check();
    if(job.review){
      tell(job,'Photo text recognized with low confidence. Review and correct the text, then tap Translate extracted text. Crop a clear text area or retake in better light.',true);
      return;
    }
    // Release the OCR queue before requesting the shared translation engine.
    const text=input.value;
    try{
      const result=await translateText(job,text,a,b);
      showMain(job,text,result);
      tell(job,(forceInk||a==='zh'&&$('photo-kind').value==='handwriting'?'Chinese handwriting recognized':'Photo text recognized')+' · '+result.engine+'. Review the translation.');
    }catch(error){
      job.check();
      tell(job,'Photo text recognized. '+error.message+' Review the text and tap Translate to retry.',true);
    }
  },true);
}
function importTextFile(file){
  closeCamera();if(capture?.scope==='main')stopCapture(true);
  return run('main',async job=>{
    const tag=source.value;
    job.forceOCR=$('force-ocr').checked;job.reviewPages=[];
    const parts=await importDocument(file,job,message=>tell(job,message),(canvas,page)=>{
      job.pdfPage=page;
      return ocr(job,tag,null,canvas);
    });
    job.check();
    loadImported(parts,file.name);
    const warning=job.reviewPages.length?' Low confidence or blank scan on PDF pages '+job.reviewPages.join(', ')+'. Check for missing text.':'';
    $('scan-warning').textContent=warning;
    tell(job,'Document imported locally.'+warning+' Review and tap Translate.',!!warning);
  },true);
}
function importAny(file){
  try{
    const kind=importKind(file);
    if(kind==='photo')return importPhoto(file);
    if(kind==='document')return importTextFile(file);
    closeCamera();if(capture?.scope==='main')stopCapture(true);
    const spec=speechSpec('main');saveRecording(spec,file);return transcribe(spec,file,true);
  }catch(error){importStatus(error.message,true);}
}
$('photo-language').onchange=()=>{if(!$('photo-language').value)return;source.value=$('photo-language').value;source.dispatchEvent(new Event('change'));};
$('chinese-handwriting').onclick=()=>{cancelScope('main');source.value='zh';source.dispatchEvent(new Event('change'));$('photo-kind').value='handwriting';$('ink').open=true;$('ink').scrollIntoView({block:'nearest'});};
$('photo-kind').onchange=()=>{closeCamera();jobs.cancel('main');importStatus('Chinese recognition mode changed. Choose an image or write on the pad.');};
$('photo-translate').onclick=()=>translateMain();
$('live-camera').onclick=openCamera;$('camera-capture').onclick=capturePhoto;
$('camera-close').onclick=()=>{closeCamera();importStatus('Camera closed. Choose a photo or reopen the camera.');};
for(const id of ['photo','camera'])onFile(id,importPhoto);
onFile('document',importTextFile);onFile('any-file',importAny);
const drop=$('file-drop');
drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('drag-over');});
drop.addEventListener('dragleave',()=>drop.classList.remove('drag-over'));
drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('drag-over');const file=e.dataTransfer?.files?.[0];if(file)void importAny(file);});
$('translator-workspace').addEventListener('paste',e=>{
  const file=[...(e.clipboardData?.files||[])].find(f=>f.type.startsWith('image/'))||[...(e.clipboardData?.items||[])].find(i=>i.kind==='file'&&i.type.startsWith('image/'))?.getAsFile();
  if(file){e.preventDefault();void importPhoto(file);}
});
$('import-prev').onclick=()=>{if(importedIndex>0){jobs.cancel('main');showImportPart(importedIndex-1);}};
$('import-next').onclick=()=>{if(importedIndex+1<importedParts.length){jobs.cancel('main');showImportPart(importedIndex+1);}};
for(const [id,scope,direction] of [['recording','main','a'],['turn-audio-a','turn','a'],['turn-audio-b','turn','b']])onFile(id,file=>{closeCamera();const spec=speechSpec(scope,direction);saveRecording(spec,file);void transcribe(spec,file,scope==='main');});
$('stop-speech').onclick=stopSpeech;
window.addEventListener('pagehide',closeCamera);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&liveCamera){closeCamera();importStatus('Camera closed when the app went into the background.');}if(document.hidden&&capture){const scope=capture.scope;stopCapture(true);status(scope,'Recording stopped when the app went into the background.');}});
$('speak-source').onclick=()=>speak(input.value,source.value,$('source-locale').value);$('speak-target').onclick=()=>speak(output.value,target.value,$('target-locale').value);
async function simpleAction(scope,fn){try{await fn();}catch(e){status(scope,e.message,true);}}
$('copy').onclick=()=>simpleAction('main',async()=>{const row=currentRow();if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable. Select and copy the translation manually.');await navigator.clipboard.writeText(row.output);status('main','Copied.');});
$('share').onclick=()=>simpleAction('main',async()=>{const row=currentRow(),text=row.input+'\n\n'+row.output;if(navigator.share)await navigator.share({title:'BableTalk translation',text});else download(text,'BableTalk-translation.txt');});
$('large').onclick=()=>{const on=output.classList.toggle('large');$('large').setAttribute('aria-pressed',String(on));};
$('pin').onclick=()=>simpleAction('main',()=>{const row=currentRow();let pins=readPins().filter(p=>!(p.source===row.source&&p.target===row.target&&p.input===row.input&&p.output===row.output));pins.unshift({...row,id:crypto.randomUUID()});writePins(pins);renderPins();status('main','Pinned on this device.');});
$('add-turn').onclick=()=>simpleAction('turn',()=>{turns.push(currentRow());renderTurns();status('turn','Existing translation added.');});
$('clear-turns').onclick=()=>{cancelScope('turn');turns=[];renderTurns();$('turn-input').value='';status('turn','Conversation cleared.');};
$('export-turns').onclick=()=>{if(turns.length)download(turns.map(t=>languageName(t.source)+' → '+languageName(t.target)+'\n'+t.input+'\n'+t.output).join('\n\n'),'BableTalk-conversation.txt');else status('turn','No conversation turns to export.',true);};
function updatePhraseSelection(){phraseLimit=24;renderPhrases();renderDictionary();}
for(const id of ['phrase-source','phrase-target'])$(id).onchange=()=>{phraseFollowMain=false;updatePhraseSelection();};
$('phrase-follow').onclick=()=>{phraseFollowMain=true;syncPhrasePair(source.value,target.value);updatePhraseSelection();};
$('phrase-conversation').onclick=()=>{phraseFollowMain=false;const {a,b}=pair('turn');syncPhrasePair(a,b);updatePhraseSelection();};
$('phrase-swap').onclick=()=>{phraseFollowMain=false;const {a,b}=phrasePair();syncPhrasePair(b,a);updatePhraseSelection();};
$('phrase-search').oninput=()=>{phraseLimit=24;renderPhrases();};
$('phrase-category').onchange=()=>{phraseLimit=24;renderPhrases();};
$('phrase-more').onclick=()=>{phraseLimit+=24;renderPhrases();};
renderPins();renderTurns();
const phraseReady=fetch('../src/translate/phrases.json?v=20270102-2').then(r=>{if(!r.ok)throw new Error('Phrasebook failed to load.');return r.json();}).then(v=>{
  phrases=v;
  for(const name of [...new Set(v.map(row=>row.category))]){const option=document.createElement('option');option.value=name;option.textContent=name;$('phrase-category').append(option);}
  renderPhrases();
}).catch(e=>{phraseError=e.message+' Reconnect and reload.';renderPhrases();});
const dictionaryReady=loadDictionary().then(value=>{dictionary=value;renderDictionary();}).catch(e=>{dictionaryError=e.message;renderDictionary();});
function network(){$('network').textContent=navigator.onLine?'Device online':'Offline';}
window.addEventListener('online',network);window.addEventListener('offline',network);network();
let installPrompt;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;});
$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true;}};
window.addEventListener('appinstalled',()=>{$('install').hidden=true;});
if('serviceWorker' in navigator){const controlled=!!navigator.serviceWorker.controller;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(controlled)status('models','BableTalk has an update. Reload after finishing current work.');});window.bableRegistration?.then(result=>{if(result?.error)status('models','Offline shell setup failed: '+result.error.message,true);});}

const pad=$('pad'),ink=pad.getContext('2d');
let pen=null,marked=false;
function erasePad(){
  ink.fillStyle='white';
  ink.fillRect(0,0,pad.width,pad.height);
  marked=false;
}
erasePad();
$('erase-pad').onclick=erasePad;
function drawPoint(e){
  const box=pad.getBoundingClientRect();
  const x=(e.clientX-box.left)*pad.width/box.width;
  const y=(e.clientY-box.top)*pad.height/box.height;
  ink.lineWidth=9;
  ink.lineCap='round';
  ink.beginPath();
  ink.moveTo(pen?.x??x,pen?.y??y);
  ink.lineTo(x,y);
  ink.stroke();
  pen={x,y,id:e.pointerId};
  marked=true;
}
pad.onpointerdown=e=>{
  if(pen)return;
  pad.setPointerCapture(e.pointerId);
  drawPoint(e);
};
pad.onpointermove=e=>{if(pen?.id===e.pointerId)drawPoint(e);};
pad.onlostpointercapture=e=>{if(pen?.id===e.pointerId)pen=null;};
$('read-pad').onclick=()=>{
  if(!marked)return importStatus('Write on the pad first.',true);
  pad.toBlob(blob=>{
    if(blob)void importPhoto(new File([blob],'Handwriting.png',{type:'image/png'}),source.value==='zh');
    else importStatus('Unable to read the drawing. Try again.',true);
  });
};

// Installed entry points use the same input validation as the file picker.
const noteKey='BableTalk:note:1';
try{$('draft').value=localStorage.getItem(noteKey)||'';}catch{}
function storeNote(remove){
  try{
    if(remove){localStorage.removeItem(noteKey);$('draft').value='';}
    else localStorage.setItem(noteKey,$('draft').value);
    $('note-state').textContent=remove?'Note deleted.':'Saved on this device.';
  }catch{$('note-state').textContent='Device storage unavailable. Copy your note before closing.';}
}
$('save-note').onclick=()=>storeNote(false);
$('remove-note').onclick=()=>storeNote(true);
function receiveText(text){
  cancelScope('main');
  if(text.length>4000)loadImported(splitImportText(text),'Shared text');else newInput(text);
  input.focus();
  status('main','Review the text and tap Translate.');
}
$('use-note').onclick=()=>receiveText($('draft').value);
function openNote(){
  $('new-note').open=true;
  $('draft').focus();
}
window.addEventListener('hashchange',()=>{if(location.hash==='#new-note')openNote();});
window.addEventListener('pageshow',()=>{if(location.hash==='#new-note')openNote();});
const action=new URL(location.href).searchParams.get('action');
if(action!==null){
  const route=new Map([['web+babletalk:translate','translator-workspace'],['web+babletalk:conversation','conversation-workspace'],['web+babletalk:phrases','phrasebook-workspace']]).get(action);
  history.replaceState(null,'',location.pathname+(route?'#'+route:''));
  if(route)$(route).scrollIntoView();
  else importStatus('Unknown BableTalk action.',true);
}
window.launchQueue?.setConsumer?.(async launch=>{
  if(!launch.files?.length)return;
  try{
    if(launch.files.length!==1)throw new Error('Open one file at a time.');
    await importAny(await launch.files[0].getFile());
  }catch(error){importStatus(error.message,true);}
});
if(location.hash.startsWith('#share-')){
  const id=location.hash.slice(7);
  history.replaceState(null,'',location.pathname);
  const channel=new MessageChannel();
  const failed=()=>{channel.port1.close();importStatus('Share expired or too large. Paste text or choose one file up to 20 MB.',true);};
  const timer=setTimeout(failed,5000);
  channel.port1.onmessage=({data})=>{
    clearTimeout(timer);
    channel.port1.close();
    if(data?.file)void importAny(data.file);
    else if(data?.text)receiveText(data.text);
    else failed();
  };
  navigator.serviceWorker?.controller?.postMessage({type:'read-share',id},[channel.port2]);
}
