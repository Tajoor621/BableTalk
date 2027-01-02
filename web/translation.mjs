// User content reaches MyMemory only through the explicit opt-in policy.
const encoder = new TextEncoder();
export function byteChunks(text, maximum=450) {
  if (!Number.isInteger(maximum)||maximum<4) throw new Error('Invalid byte limit.');
  const result=[];
  let part='', bytes=0;
  for(const character of text) {
    const size=encoder.encode(character).length;
    if(bytes+size>maximum) {
      // Prefer a word boundary without losing punctuation or spaces.
      const boundary=part.lastIndexOf(' ');
      if(boundary>part.length/2&&encoder.encode(part.slice(boundary+1)).length+size<=maximum) {
        result.push(part.slice(0,boundary+1));
        part=part.slice(boundary+1); bytes=encoder.encode(part).length;
      } else {result.push(part);part='';bytes=0;}
    }
    part+=character;bytes+=size;
  }
  if(part)result.push(part);
  return result;
}
function decodeEntities(text) {
  // Decode common HTML entities as text, without interpreting markup.
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(original,entity)=>{
    const names={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
    const normalized=entity.toLowerCase();
    if(normalized[0]!=='#') return names[normalized]??original;
    const value=normalized[1]==='x'?parseInt(normalized.slice(2),16):Number(normalized.slice(1));
    return value>0&&value<=0x10ffff&&!(value>=0xd800&&value<=0xdfff)?String.fromCodePoint(value):original;
  });
}

// Translation memories may return a similar but different source sentence as
// responseData. Never prefer a fuzzy match over a translation of the actual text.
const normalizeSource=text=>String(text??'').normalize('NFC').trim().replace(/\s+/gu,' ');
const validText=value=>typeof value==='string'&&!!value.trim()&&!/MYMEMORY WARNING|INVALID (SOURCE|TARGET) LANGUAGE|QUERY LENGTH LIMIT|NO QUERY SPECIFIED/i.test(value);
export function selectExactTranslation(data,sourceText) {
  const value=data.responseData?.translatedText;
  if(Number(data.responseStatus)!==200||data.quotaFinished===true||!validText(value))throw new Error('Online translator could not translate this pair or its free quota is exhausted. Use a prepared offline model or retry.');
  const matches=Array.isArray(data.matches)?data.matches:[];
  if(matches.length){
    const exact=matches.filter(m=>normalizeSource(m.segment)===normalizeSource(sourceText)&&validText(m.translation));
    // Reliable exact human memory entries are useful; otherwise prefer the
    // provider's neural translation of the actual submitted sentence.
    const trusted=exact.filter(m=>m['created-by']!=='MT!'&&Number(m.quality)>=85&&Number(m.match)>=0.99)
      .sort((a,b)=>Number(b.quality)-Number(a.quality));
    const neural=exact.find(m=>m['created-by']==='MT!'||m.reference==='Machine Translation.'||m.model==='neural');
    const best=trusted[0]||neural||exact.sort((a,b)=>(Number(b.quality)||0)-(Number(a.quality)||0))[0];
    if(best)return best.translation;
    throw new Error('The service returned only similar sentences, not a translation of your actual text. Try rephrasing or use a prepared offline model.');
  }
  if(!(Number(data.responseData.match)>=0.99&&Number(data.responseData.match)<=1))throw new Error('No exact-source translation was provided. Try a complete sentence or a prepared offline model.');
  return value;
}
export async function onlineTranslate(text,source,target,{signal,fetcher=fetch,onProgress=()=>{},allowOnline=()=>true}={}) {
  const completed=new Map();
  const paragraphs=[];
  for(const paragraph of text.split('\n')) {
    const translated=[];
    for(const part of byteChunks(paragraph)) {
      if(signal?.aborted)throw new DOMException('Cancelled.','AbortError');
      if(!part.trim()) {translated.push(part);continue;}
      if(!allowOnline())throw new Error('Online translation is off. Enable it in settings or prepare an offline model.');
      const query=part.trim();
      if(completed.has(query)){
        translated.push(part.replace(query,()=>completed.get(query)));
        continue;
      }
      const url=new URL('https://api.mymemory.translated.net/get');
      url.search=new URLSearchParams({q:part.trim(),langpair:source+'|'+target,mt:'1'});
      const timeout=new AbortController();
      const cancel=()=>timeout.abort();
      signal?.addEventListener('abort',cancel,{once:true});
      const timer=setTimeout(cancel,12000);
      try {
        onProgress('Requesting online translation…');
        const response=await fetcher(url,{signal:timeout.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
        if(response.status===429)throw new Error('MyMemory request limit reached (HTTP 429). Your text is still here. Prepare an offline model or retry later.');
        if(!response.ok) throw new Error('Online translation service returned HTTP '+response.status+'. Use a prepared offline model or retry.');
        const data=await response.json();
        if(Number(data.responseStatus)===429||data.quotaFinished===true)throw new Error('MyMemory could not translate because the free quota was reached. Prepare an offline model or retry later.');
        const value=decodeEntities(selectExactTranslation(data,query).trim());
        completed.set(query,value);
        translated.push(part.replace(query,()=>value));
      } catch(error) {
        if(signal?.aborted)throw new DOMException('Cancelled.','AbortError');
        if(timeout.signal.aborted)throw new Error('Online translation timed out. Check your connection or use a prepared offline model.');
        if(error instanceof TypeError)throw new Error('Cannot reach the online translation service. Check your connection, try Safari, or use a prepared offline model.');
        throw error;
      } finally {clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
    }
    paragraphs.push(translated.join(''));
  }
  return paragraphs.join('\n').trim();
}

// Shared routing for text, reverse checks, conversation and recognized speech.
// No online call is permitted without a current opt-in, even between chunks.
export async function translateWithPolicy(text,source,target,{
  mode='auto',allowOnline=()=>false,isOnline=()=>navigator.onLine,
  preset,local,hasPrepared=()=>false,signal,check=()=>{},onProgress=()=>{},fetcher=fetch
}){
  text=text.trim();
  if(!text)throw new Error('Enter or import text first.');
  if(source===target)return {text,engine:'Same language'};
  const phrase=preset(text,source,target);
  if(phrase)return {text:phrase,engine:'Offline preset phrase'};
  if(mode==='auto'&&allowOnline()&&isOnline()){
    try{
      const value=await onlineTranslate(text,source,target,{signal,fetcher,onProgress,allowOnline});
      check();return {text:value,engine:'MyMemory · online translation'};
    }catch(error){
      check();
      if(!await hasPrepared())throw error;
      check();
      onProgress('Online service unavailable; trying prepared local translation…');
    }
  }
  try{return await local(text,source,target);}
  catch(error){
    check();
    if(mode==='auto'&&!allowOnline())throw new Error('Online translation is off. Enable it in settings or prepare an offline model. '+error.message);
    throw error;
  }
}

// Review hints never rewrite names, dates or numbers in the user's translation.
const weekdays=new Map();
function days(text,lang){
  if(!weekdays.has(lang)){
    if(!Intl.DateTimeFormat.supportedLocalesOf([lang]).length)return null;
    const formatter=new Intl.DateTimeFormat(lang,{weekday:'long',timeZone:'UTC'});
    weekdays.set(lang,Array.from({length:7},(_,i)=>formatter.format(Date.UTC(2023,0,i+1)).toLowerCase()));
  }
  if(lang==='ps')text=text.replace(/سه شنبه/gu,'سه‌شنبه');
  const tokens=new Set(text.toLowerCase().match(/[\p{L}\p{M}\u200c]+/gu));
  if(lang==='ps')return ['یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه','شنبه'].map((day,i)=>
    tokens.has(day)||(i!==6&&tokens.has(weekdays.get(lang)[i]))).join();
  return weekdays.get(lang).map(day=>['zh','ja'].includes(lang)?text.includes(day):tokens.has(day)).join();
}
function digits(text){
  return text.normalize('NFKC').replace(/[٠-٩۰-۹०-९০-৯]/gu,d=>{
    const n=d.codePointAt(0);
    return String(n-(n>=2534?2534:n>=2406?2406:n>=1776?1776:1632));
  }).match(/\p{Nd}+/gu)?.join()||'';
}
const negatives={
  en:/\b(?:no|never|not|cannot|\w+n['’]t)\b/iu,
  ur:/(?:^|\s)(?:نہیں|نہ|مت)(?=$|[\s\p{P}])/u,fa:/نیست|نمی|هرگز/u,ar:/(?:^|\s)(?:لا|لن|لم|ليس|ليست)(?:\s|$)/u,
  es:/\b(?:no|nunca|jamás)\b/iu,fr:/\b(?:pas|jamais|aucun)\b/iu,
  de:/\b(?:nicht|nie|kein\w*)\b/iu,hi:/(?:^|\s)(?:नहीं|मत)(?=$|[\s\p{P}])/u,zh:/不|没|無|无/u
};
export function reviewHint(input,output,from,to){
  if(!output||from===to)return '';
  const hints=[];
  if(negatives[from]&&negatives[to]&&negatives[from].test(input)!==negatives[to].test(output))hints.push('negation');
  if(from==='en'&&to==='ur'){
    const times=[[/\bsunset\b/i,/غروب|ڈوب|ڈھل/u],[/\bsunrise\b/i,/طلوع|نکل/u],
      [/\btomorrow\b/i,/کل|اگلے دن/u],[/\btoday\b/i,/آج/u]];
    if(times.some(([src,dst])=>src.test(input)&&!dst.test(output)))hints.push('time references');
  }
  const currency=s=>(s.match(/\p{Sc}|\b(?:USD|EUR|GBP|AED|INR|PKR)\b/gu)||[]).join();
  if(currency(input)!==currency(output))hints.push('currency');
  const a=days(input,from),b=days(output,to);
  if(a&&b&&a!==b)hints.push('weekday names');
  if(digits(input)!==digits(output))hints.push('numbers');
  if(input.trim()===output.trim()&&/\p{L}/u.test(input))hints.push('unchanged text');
  return hints.length?'Check '+hints.join(' and ')+' against the original.':'';
}
