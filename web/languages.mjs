// Meta M2M100 model card's supported language tags. UI names localized by Intl.
export const modelTags = 'af am ar ast az ba be bg bn br bs ca ceb cs cy da de el en es et fa ff fi fr fy ga gd gl gu ha he hi hr ht hu hy id ig ilo is it ja jv ka kk km kn ko lb lg ln lo lt lv mg mk ml mn mr ms my ne nl no ns oc or pa ps pl pt ro ru sd si sk sl so sq sr ss su sv sw ta th tl tn tr uk ur uz vi wo xh yi yo zh zu'.split(' ');
// Intersection of the language selector with Whisper's multilingual tokenizer.
export const speechTags = 'af am ar az ba be bg bn br bs ca cs cy da de el en es et fa fi fr gl gu ha he hi hr ht hu hy id is it ja jv ka kk km kn ko lb ln lo lt lv mg mk ml mn mr ms my ne nl no oc pa ps pl pt ro ru sd si sk sl so sq sr su sv sw ta th tl tr uk ur uz vi yi yo zh mt te'.split(' ');
export const tags = [...new Set([...modelTags, 'eo', 'mt', 'te'])];
export const phraseKeys = { en:'eng', ur:'urd', ar:'ara', zh:'cmn', ps:'pus', hi:'hin', es:'spa', fa:'fas' };
export const ocrTags = { en:'eng', ur:'urd', ar:'ara', zh:'chi_sim', ps:'pus', hi:'hin', es:'spa', fr:'fra', de:'deu', it:'ita', pt:'por', ru:'rus', ja:'jpn', ko:'kor', fa:'fas', tr:'tur', nl:'nld', bn:'ben', he:'heb', th:'tha', vi:'vie', uk:'ukr', pl:'pol', ta:'tam', te:'tel',
  af:'afr', am:'amh', az:'aze', be:'bel', bs:'bos', bg:'bul', ca:'cat',
  ceb:'ceb', cs:'ces', cy:'cym', da:'dan', el:'ell', eo:'epo', et:'est',
  fi:'fin', fy:'fry', gd:'gla', ga:'gle', gl:'glg', gu:'guj', ht:'hat',
  hr:'hrv', hu:'hun', hy:'hye', id:'ind', is:'isl', jv:'jav', kn:'kan',
  ka:'kat', kk:'kaz', km:'khm', lo:'lao', lv:'lav', lt:'lit', ml:'mal',
  mr:'mar', mk:'mkd', mt:'mlt', mn:'mon', ms:'msa', my:'mya', ne:'nep',
  no:'nor', or:'ori', pa:'pan', ro:'ron', si:'sin', sk:'slk', sl:'slv',
  sd:'snd', sq:'sqi', sr:'srp', su:'sun', sw:'swa', tl:'tgl', uz:'uzb',
  yi:'yid', br:'bre', yo:'yor', sv:'swe', oc:'oci', lb:'ltz'
};
const names = new Intl.DisplayNames(['en'], {type:'language'});
export function languageName(tag) { return tag==='ns'?'Northern Sotho':tag==='sh'?'Serbo-Croatian (shared)':tag === 'zh' ? 'Chinese (Simplified)' : names.of(tag) || tag; }
// Keep letters and word order intact. Only presentation differences are ignored.
export function normalizeLookup(value) {
  return String(value||'').normalize('NFKC').trim().replace(/[\u0640\u064b-\u065f\u0670]/gu,'')
    .replace(/[’‘]/gu,"'").replace(/[،,;؛:]+/gu,' ').replace(/[.!?。？！؟۔]+$/gu,'')
    .replace(/\s+/gu,' ').trim().toLowerCase();
}
export function phraseNormalize(value,source){
  const text=normalizeLookup(value);
  return source==='zh'?text.replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu,''):text;
}
const phraseIndexes=new WeakMap();
function phraseIndex(rows,source,target){
  let indexes=phraseIndexes.get(rows);
  if(!indexes){indexes=new Map();phraseIndexes.set(rows,indexes);}
  const key=source+':'+target;
  if(indexes.has(key))return indexes.get(key);
  const index=new Map();
  for(const row of rows){
    const original=row[phraseKeys[source]],to=row[phraseKeys[target]];
    if(!original||!to)continue;
    // Curated spelling, colloquial and Roman-script variants map to the
    // canonical target; a collision remains ambiguous instead of guessing.
    for(const variant of [original,...(row.aliases?.[phraseKeys[source]]||[])]){
      const from=phraseNormalize(variant,source);if(!from)continue;
      if(index.has(from)&&normalizeLookup(index.get(from))!==normalizeLookup(to))index.set(from,null);
      else if(!index.has(from))index.set(from,to);
    }
  }
  indexes.set(key,index);return index;
}
export function matchPhrase(rows,text,source,target) {
  if(!phraseKeys[source]||!phraseKeys[target]||!normalizeLookup(text))return null;
  const index=phraseIndex(rows,source,target);
  if(text.trim().includes('\n')){
    const lines=text.trim().split('\n').map(line=>line.trim()?matchPhrase(rows,line,source,target):'');
    return lines.includes(null)?null:lines.join('\n');
  }
  const exact=index.get(phraseNormalize(text,source));if(exact)return exact;
  // Translate a conversation of known sentences only if every complete sentence
  // matches. Never stitch individual dictionary words into invented grammar.
  const parts=text.trim().split(/(?<=[.!?。？！؟۔])\s+|(?<=[。？！])(?=\p{Script=Han})|\n+/u).filter(p=>p.trim());
  if(parts.length<2)return null;
  const translated=parts.map(part=>index.get(phraseNormalize(part,source)));
  return translated.every(Boolean)?translated.join(' '):null;
}
export function textChunks(text, max = 240) {
  if (!Number.isInteger(max) || max < 1) throw new Error('Invalid text chunk size.');
  const chars = Array.from(text.trim());
  const result = [];
  for (let start = 0; start < chars.length;) {
    let end = Math.min(start + max, chars.length);
    if (end < chars.length) {
      let split = end;
      while (split > start + max / 2 && !/\s|[.?!。？！؟۔]/u.test(chars[split - 1])) split--;
      if (split > start + max / 2) end = split;
    }
    const chunk = chars.slice(start, end).join('').trim();
    if (chunk) result.push(chunk);
    start = end;
  }
  return result;
}

// Speech locale preferences, not separate dialect-specific neural models.
export const regionalSpeech = {
  ps:[['ps-PK','Pakistan (Peshawar / northern Pashto)'],['ps-AF','Afghanistan (including Kandahar)']],
  ur:[['ur-PK','Pakistan Urdu'],['ur-IN','Indian Urdu']],
  ar:[['ar-SA','Saudi / Gulf Arabic'],['ar-AE','UAE Arabic'],['ar-EG','Egyptian Arabic'],['ar-IQ','Iraqi Arabic'],['ar-LB','Levantine Arabic'],['ar-MA','Moroccan Arabic'],['ar-DZ','Algerian Arabic'],['ar-TN','Tunisian Arabic']],
  fa:[['fa-IR','Iranian Persian'],['fa-AF','Afghan Persian / Dari']],
  zh:[['zh-CN','Mandarin (mainland China)'],['zh-TW','Mandarin (Taiwan)']],
  en:[['en-US','US English'],['en-GB','UK English'],['en-AU','Australian English'],['en-IN','Indian English'],['en-PK','Pakistani English'],['en-ZA','South African English']]
};
export function speechLocales(tag) { return regionalSpeech[tag] || [[tag,languageName(tag)]]; }
