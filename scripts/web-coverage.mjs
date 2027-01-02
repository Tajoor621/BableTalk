// Recompute selector coverage from actual shipped resources. Counts do not measure accuracy.
import {readFileSync,writeFileSync} from 'node:fs';
import {tags,modelTags,speechTags,ocrTags,phraseKeys,languageName,matchPhrase} from '../web/languages.mjs';
import {reviewHint} from '../web/translation.mjs';
import {LANGS} from './language-review.mjs';
const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url)));
const catalog=read('web/dictionaries/library/catalog.json');
const core=read('web/dictionaries/manifest.json');
const phrases=read('src/translate/phrases.json');
function csv(name,rows){
  const quote=value=>'"'+String(value).replaceAll('"','""')+'"';
  writeFileSync(new URL('../docs/'+name+'.csv',import.meta.url),rows.map(row=>row.map(quote).join(',')).join('\n')+'\n');
}
csv('WEB_COVERAGE',[
  ['Language','Tag','M2M100','Whisper','Printed OCR','Presets','English lookup pack','Entries','Install'],
  ...tags.map(tag=>{
    const key=tag==='en'?'english':['hr','bs','sr'].includes(tag)?'sh':tag;
    const pack=catalog[key]||core[key];
    return [languageName(tag),tag,modelTags.includes(tag),speechTags.includes(tag),ocrTags[tag]||'',
      phrases.filter(row=>row[phraseKeys[tag]]).length,key,pack.entries,pack.optional||pack.wikdict?'Optional':'Base'];
  })
]);
const screen=[];
let pairs=0;
for(const row of phrases){
  const langs=Object.entries(phraseKeys).filter(([,key])=>row[key]);
  for(const [a,source] of langs){
    if(LANGS.includes(source)){
      screen.push([a,row.eng,row[source],reviewHint(row.eng,row[source],'en',a)]);
    }
    for(const [b,target] of langs){
      if(a===b)continue;
      if(matchPhrase(phrases,row[source],a,b)!==row[target])throw Error('Preset mismatch '+row.eng+' '+a+' → '+b);
      pairs++;
    }
  }
}
csv('PRESET_SCREEN',[['Language','English','Draft','Automated review hint (blank does not imply approval)'],...screen]);
console.log(tags.length,'languages,',pairs,'directed lookups,',screen.length,'drafts screened,',screen.filter(r=>r[3]).length,'hints');
