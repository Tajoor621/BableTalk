import {languageName,normalizeLookup} from './languages.mjs?v=20270102-2';
import {inventory,checkedCache,preparePack,resource,englishForms,oneEdit} from './library.mjs?v=20270102-2';
import {createStudy,numberWords} from './study.mjs?v=20270102-2';

const $=id=>document.getElementById(id);
const element=(tag,text,cls='')=>{
  const node=document.createElement(tag);
  node.className=cls;node.textContent=text;node.dir='auto';
  return node;
};
function button(text,action){
  const node=element('button',text);node.onclick=action;return node;
}
let worker,sequence=0,idle;
const pending=new Map();
function stop(){
  worker?.terminate();worker=null;
  for(const finish of [...pending.values()])finish({error:'Dictionary engine stopped. Retry your search.'});
}
function lookup(params){
  clearTimeout(idle);
  if(!worker){
    worker=new Worker(new URL('./library-worker.mjs?v=20270102-2',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>pending.get(data.id)?.(data);
    worker.onerror=stop;
  }
  return new Promise((resolve,reject)=>{
    const id=++sequence,timer=setTimeout(stop,30000);
    pending.set(id,data=>{
      clearTimeout(timer);pending.delete(id);
      if(!pending.size)idle=setTimeout(stop,60000);
      if(data.error)reject(Error(data.error));else resolve(data);
    });
    worker.postMessage({...params,id});
  });
}
export async function exactWords(dictionary,text,a,b,limit){
  const basic=a==='ar'&&/[\u064b-\u0652]/u.test(text)?[]:dictionary?.find(text,a,b,limit,true)||[];
  if(basic.length||a===b||!text.trim()||text.trim().length>80||text.trim().split(/\s+/).length>3)return basic;
  try{
    const {rows}=await lookup({text,a,b,exact:true});
    // CLDR captions are attached to visual concepts, not general translations.
    return rows.filter(r=>r.source!=='Unicode CLDR').slice(0,limit);
  }catch{return basic;}
}

export function wordbook({getDictionary,apply,read,download,pair,selected,phrasePair}){
  const from=$('word-from'),to=$('word-to'),query=$('dictionary-search'),results=$('dictionary-results');
  let follow=true,generation=0,delay,meta;
  const say=message=>$('dictionary-status').textContent=message;
  function speak(text,lang){read(text,lang,lang==='en'?$('word-accent').value:lang,'dictionary');}
  function open(a,b,text){
    follow=false;from.value=a;to.value=b;query.value=text;
    render();$('dictionary').scrollIntoView({block:'start'});query.focus({preventScroll:true});
  }
  const study=createStudy(open,speak,download);
  function card(row,a,b){
    const {original,translation}=row,entry=element('div','','entry');
    const info=element('small',[row.pos,row.form?'possible base form':row.prefix?'starts with your search':'',row.definition,row.pivot?'possible match via English':''].filter(Boolean).join(' · '));
    entry.append(element('span',original),element('strong',translation,'translation'),info);
    if(row.synonyms?.length||row.links?.length){
      const related=element('div','','small-actions');
      for(const word of row.synonyms||[])related.append(button('Synonym · '+word,()=>open(a,b,word)));
      for(const [,rel,word] of row.links||[])related.append(button((rel==='!'?'Antonym · ':'Family · ')+word,()=>open(a,b,word)));
      entry.append(related);
    }
    const actions=element('div','','small-actions');
    actions.append(button('Listen '+languageName(a),()=>speak(original,a)),
      button(a===b?'Read definition':'Listen '+languageName(b),()=>speak(translation,b)),
      button('Save word',()=>study.save(a,b,original,translation)),
      button('Use this meaning',()=>apply(a,b,original,translation)),
      button('Share',async()=>{
        const text=original+' — '+translation;
        try{if(navigator.share)await navigator.share({text});else download(text,'BableTalk-word.txt');}
        catch(e){if(e.name!=='AbortError')say(e.message);}
      }));
    const core=!row.source&&[a,b].some(t=>['ar','fa'].includes(t));
    const link=element('a',row.source||(core?'BableTalk draft':'Wiktionary'));
    link.href='./dictionaries/ATTRIBUTION.html';
    if(link.textContent==='Wiktionary'&&row.word)link.href='https://en.wiktionary.org/wiki/'+encodeURIComponent(row.word);
    link.rel='noopener noreferrer';link.target='_blank';actions.append(link);entry.append(actions);results.append(entry);
  }
  function coverage(a,b){
    if(!meta)return;
    const tag=a==='en'?b:b==='en'?a:null;
    let name=['hr','bs','sr'].includes(tag)?'sh':tag==='en'?'english':tag;
    const kinds=[];
    if(name==='sh')kinds.push('Shared Serbo-Croatian vocabulary · regional forms vary');
    if(meta[name]){
      kinds.push(meta[name].entries.toLocaleString()+' '+(name==='english'?'English senses':'bilingual entries'));
      if(meta[name].optional||meta[name].wikdict)kinds.push('first lookup downloads '+(meta[name].size/1e6).toFixed(1)+' MB if uncached');
    }
    if(['ps','ur','fa','ar'].includes(tag))kinds.push('core vocabulary');
    if(a!==b&&meta.visual.counts[a]&&meta.visual.counts[b])kinds.push('shared picture and name labels');
    if(a!==b&&[a,b].every(t=>['ps','ur','fa','ar'].includes(t)))kinds.push('possible matches via English');
    $('coverage').textContent=kinds.length?kinds.join(' · ')+'. Review the context before using a meaning.':'No direct pack. Choose English on one side for more coverage.';
  }
  function render(daily=false,submit=false){
    const id=++generation;
    clearTimeout(delay);
    if(follow){const {a,b}=pair();from.value=a;to.value=b;}
    const a=from.value,b=to.value,text=query.value.trim(),dict=getDictionary();
    coverage(a,b);
    results.replaceChildren();$('spelling').replaceChildren();
    if(!daily&&!text){say('');return;}
    if(submit)study.remember(a,b,text);
    if(!daily&&numberWords(text,'en')){
      for(const lang of ['en','fa'])card({original:text,translation:numberWords(text,lang),pos:languageName(lang),source:'BableTalk numbers'},'en',lang);
      say('Number in words · fractional digits read individually');return;
    }
    if(a===b&&a!=='en'){say('Use two languages or English definitions.');return;}
    say('Looking up locally…');
    delay=setTimeout(async()=>{
      const base=daily||(a==='ar'&&/[\u064b-\u0652]/u.test(text))?[]:dict?.find(text,a,b)||[];
      if(a==='en'&&!daily&&dict)for(const variant of [...englishForms(normalizeLookup(text))].slice(1)){
        for(const row of dict.find(variant,a,b,4,true))base.push({...row,form:true});
      }
      let extra=[],suggestions=[],warning='';
      try{
        const data=await lookup({text,a,b,daily});
        extra=data.rows;suggestions=data.suggestions;warning=data.warning||'';
      }catch(error){warning=error.message;}
      if(id!==generation)return;
      const key=normalizeLookup(text);
      if(!daily&&dict&&key.length>=4&&suggestions.length<6){
        const index=a==='en'?dict.indexes.get(b)?.english:dict.indexes.get(a)?.words;
        for(const word of index?.keys()||[]){
          if(oneEdit(key,word))suggestions.push(word);
          if(suggestions.length>=6)break;
        }
      }
      if(daily&&!extra.length&&dict){
        const pack=dict.indexes.get(a==='en'?b:a);
        const keys=[...(a==='en'?pack?.english:pack?.words)?.keys()||[]];
        if(keys.length)extra=dict.find(keys[Math.floor(Date.now()/86400000)%keys.length],a,b,1,true);
      }
      const rank=r=>normalizeLookup(r.original)===key?0:r.form?1:2;
      const rows=[...base,...extra].sort((x,y)=>rank(x)-rank(y));
      const unique=new Set();
      for(const row of rows){
        const k=row.original+'|'+row.translation+'|'+row.pos;
        if(unique.has(k)||unique.size>=24)continue;
        unique.add(k);card(row,a,b);
      }
      if(daily&&rows.length)query.value=rows[0].original;
      if(!daily&&suggestions.length&&!rows.some(r=>rank(r)===0)){
        $('spelling').append('Did you mean?');
        for(const word of new Set(suggestions))$('spelling').append(button(word,()=>open(a,b,word)));
      }
      say((unique.size?(daily?'Word of the day':unique.size+' results · '+languageName(a)+' → '+languageName(b)):'No matching entry for this pair.')+' '+warning);
    },submit||daily?0:200);
  }
  query.oninput=()=>render();
  query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)render(false,true);};
  $('search-now').onclick=()=>render(false,true);
  $('word-day').onclick=()=>render(true);
  $('english-definition').onclick=()=>open('en','en',query.value);
  $('word-follow').onclick=()=>{follow=true;render();};
  $('word-swap').onclick=()=>open(to.value,from.value,query.value);
  from.onchange=to.onchange=()=>{follow=false;render();};
  $('open-phrase-dictionary').onclick=()=>{const {a,b}=phrasePair();open(a,b,query.value);};
  $('lookup-selection').onclick=$('dictionary-use-input').onclick=()=>{
    const {a,b}=pair(),text=selected();
    open(a,b,text.length<=160?text:'');
    if(text.length>160)say('Select a word or short expression in Original first.');
  };
  let stamp=0;
  async function verify(){
    const pass=++stamp,box=document.createDocumentFragment();
    try{
      meta=await inventory();coverage(from.value,to.value);
      let ready=0;
      for(const [code,data] of Object.entries(meta)){
        let cached,failed=false;
        try{cached=await checkedCache(code,data);}catch{failed=true;}
        if(cached)ready++;
        const title=code==='english'?'English definitions':code==='visual'?'Picture & name labels':languageName(code)+' ↔ English';
        box.append(element('p',title+' · '+(data.entries||Object.values(data.counts).reduce((x,y)=>x+y,0)).toLocaleString()+' · '+(cached?'verified':failed?'damaged · prepare again':'not cached')));
      }
      if(pass!==stamp)return;
      $('pack-list').replaceChildren(box);
      $('library-state').textContent=ready+'/'+Object.keys(meta).length+' expansion packs verified';
    }catch(error){$('library-state').textContent=error.message;}
  }
  $('verify-library').onclick=verify;
  let downloading;
  $('install-library').onclick=async()=>{
    if(downloading){downloading.abort();return;}
    downloading=new AbortController();
    const control=$('install-library'),message=$('download-state');
    control.textContent='Stop download';
    try{
      const packs=Object.entries(await inventory());
      let done=0;
      for(const [name] of packs){
        downloading.signal.throwIfAborted();
        message.textContent='Checking '+languageName(name)+' · '+(++done)+' of '+packs.length;
        try{await preparePack(name,downloading.signal);}
        catch(error){
          if(!error.message.includes('verification failed'))throw error;
          await preparePack(name,downloading.signal);
        }
        if(!globalThis.caches||!await caches.match(resource(name+'.bin')))throw Error('Storage is unavailable or full. Free space and retry.');
      }
      message.textContent='Additional dictionaries ready offline.';
    }catch(error){
      message.textContent=downloading.signal.aborted?'Stopped. Prepared files kept.':'Preparation paused. '+error.message;
    }finally{
      downloading=null;control.textContent='Prepare all additional packs';await verify();
    }
  };
  $('verify-library').closest('details').ontoggle=event=>{if(event.target.open)void verify();};
  void verify();
  navigator.serviceWorker?.ready.then(verify);
  return {render,open};
}
