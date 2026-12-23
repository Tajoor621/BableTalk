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
  if(data.responseData.match!=null&&Number(data.responseData.match)<0.99)throw new Error('No exact-source translation was provided. Try a complete sentence or a prepared offline model.');
  return value;
}
export async function onlineTranslate(text,source,target,{signal,fetcher=fetch,onProgress=()=>{},allowOnline=()=>true}={}) {
  const deadline=Date.now()+35000;
  const paragraphs=[];
  for(const paragraph of text.split('\n')) {
    const translated=[];
    for(const part of byteChunks(paragraph)) {
      if(signal?.aborted)throw new DOMException('Cancelled.','AbortError');
      if(!part.trim()) {translated.push(part);continue;}
      if(!allowOnline())throw new Error('Online translation is off. Enable it in settings or prepare an offline model.');
      const url=new URL('https://api.mymemory.translated.net/get');
      url.search=new URLSearchParams({q:part.trim(),langpair:source+'|'+target,mt:'1'});
      const timeout=new AbortController();
      const cancel=()=>timeout.abort();
      signal?.addEventListener('abort',cancel,{once:true});
      const remaining=deadline-Date.now();
      if(remaining<=0){signal?.removeEventListener('abort',cancel);throw new Error('Translation time limit reached. Try a shorter passage.');}
      const timer=setTimeout(cancel,Math.min(12000,remaining));
      try {
        onProgress('Requesting online translation…');
        const response=await fetcher(url,{signal:timeout.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
        if(!response.ok) throw new Error('Online translation service returned HTTP '+response.status+'. Use a prepared offline model or retry.');
        const data=await response.json();
        const value=selectExactTranslation(data,part.trim());
        translated.push(decodeEntities(value.trim())+(/\s$/.test(part)?' ':''));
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
      if(!hasPrepared())throw error;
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
