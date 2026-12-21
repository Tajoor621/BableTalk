// Meta M2M100 model card's supported language tags. UI names localized by Intl.
export const modelTags = 'af am ar ast az ba be bg bn br bs ca ceb cs cy da de el en es et fa ff fi fr fy ga gd gl gu ha he hi hr ht hu hy id ig ilo is it ja jv ka kk km kn ko lb lg ln lo lt lv mg mk ml mn mr ms my ne nl no ns oc or pa ps pl pt ro ru sd si sk sl so sq sr ss su sv sw ta th tl tn tr uk ur uz vi wo xh yi yo zh zu'.split(' ');
// Intersection of the language selector with Whisper's multilingual tokenizer.
export const speechTags = 'af am ar az ba be bg bn br bs ca cs cy da de el en es et fa fi fr gl gu ha he hi hr ht hu hy id is it ja ka kk km kn ko lb ln lo lt lv mg mk ml mn mr ms my ne nl no oc pa ps pl pt ro ru sd si sk sl so sq sr su sv sw ta th tl tr uk ur uz vi yi yo zh mt te'.split(' ');
export const tags = [...new Set([...modelTags, 'eo', 'mt', 'te'])];
export const phraseKeys = { en:'eng', ur:'urd', ar:'ara', zh:'cmn', ps:'pus', hi:'hin', es:'spa', fa:'fas' };
export const ocrTags = { en:'eng', ur:'urd', ar:'ara', zh:'chi_sim', ps:'pus', hi:'hin', es:'spa', fr:'fra', de:'deu', it:'ita', pt:'por', ru:'rus', ja:'jpn', ko:'kor', fa:'fas', tr:'tur', nl:'nld', bn:'ben', he:'heb', th:'tha', vi:'vie', uk:'ukr', pl:'pol', ta:'tam', te:'tel' };
const names = new Intl.DisplayNames(['en'], {type:'language'});
export function languageName(tag) { return tag === 'zh' ? 'Chinese (Simplified)' : names.of(tag) || tag; }
export function matchPhrase(rows, text, source, target) {
  const normalize = value => String(value || '').normalize('NFKC').trim().toLocaleLowerCase();
  if (!phraseKeys[source] || !phraseKeys[target] || !normalize(text)) return null;
  const row = rows.find(item => normalize(item[phraseKeys[source]]) === normalize(text));
  return row?.[phraseKeys[target]] || null;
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
  en:[['en-US','US English'],['en-GB','UK English'],['en-AU','Australian English'],['en-IN','Indian English'],['en-PK','Pakistani English'],['en-ZA','South African English']]
};
export function speechLocales(tag) { return regionalSpeech[tag] || [[tag,languageName(tag)]]; }
