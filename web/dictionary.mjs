import {normalizeLookup} from './languages.mjs?v=20261224-13';

// A dictionary is a lookup aid, not an engine that guesses sentence grammar.
export class OfflineDictionary {
  constructor(packs){
    this.indexes=new Map();
    for(const [lang,rows] of Object.entries(packs)){
      const words=new Map(),english=new Map();
      const add=(map,key,row)=>{if(!key)return;if(!map.has(key))map.set(key,[]);map.get(key).push(row);};
      for(const [word,pos,glosses] of rows){
        const row={lang,word,pos,glosses};
        add(words,normalizeLookup(word),row);
        for(const gloss of glosses)add(english,normalizeLookup(gloss),row);
      }
      this.indexes.set(lang,{words,english});
    }
  }
  find(text,source,target,limit=20,exactOnly=false){
    const key=normalizeLookup(text);
    if(!key||source===target)return [];
    const from=this.indexes.get(source),to=this.indexes.get(target);
    if(source==='en'&&to)return this.matches(to.english,key,limit,exactOnly).map(r=>({original:r.glosses.find(g=>normalizeLookup(g)===key)||r.glosses.find(g=>normalizeLookup(g).startsWith(key))||text.trim(),translation:r.word,definition:r.glosses.join('; '),pos:r.pos,lang:r.lang,word:r.word}));
    if(!from)return [];
    const rows=this.matches(from.words,key,limit,exactOnly);
    if(target==='en')return rows.map(r=>({original:r.word,translation:r.glosses.join('; '),definition:'English meanings',pos:r.pos,lang:r.lang,word:r.word}));
    if(!to)return [];
    // Cross-language lookup uses only identical English gloss and POS, and is
    // explicitly marked as a possible match rather than an asserted equivalent.
    const results=[],seen=new Set();
    for(const row of rows){
      if(normalizeLookup(row.word)!==key)continue;
      for(const gloss of row.glosses)for(const candidate of to.english.get(normalizeLookup(gloss))||[]){
        if(candidate.pos!==row.pos||seen.has(candidate.word+'|'+gloss))continue;
        seen.add(candidate.word+'|'+gloss);
        results.push({original:row.word,translation:candidate.word,definition:gloss,pos:row.pos,lang:candidate.lang,word:candidate.word,pivot:true});
        if(results.length>=limit)return results;
      }
    }
    return results;
  }
  matches(index,key,limit,exactOnly){
    const exact=index.get(key);
    if(exact?.length)return [...new Set(exact)].slice(0,limit);
    if(exactOnly||key.length<2)return [];
    const rows=[];
    for(const [word,items] of index){
      if(word.startsWith(key))for(const row of items){
        if(!rows.includes(row))rows.push(row);
        if(rows.length>=limit)return rows;
      }
    }
    return rows;
  }
}
export async function loadDictionary(fetcher=fetch){
  const base=new URL('./dictionaries/',import.meta.url);
  const version=new URL(import.meta.url).search;
  const get=async path=>{
    const response=await fetcher(new URL(path+version,base));
    if(!response.ok)throw new Error('Offline dictionary is not downloaded. Reconnect once and reload.');
    return response.json();
  };
  const manifest=await get('manifest.json');
  // Core Persian and Arabic packs are listed in a separate manifest, so rebuilding the Kaikki
  // packs never removes them. Overlapping language codes are rejected rather than merged silently.
  const core=await get('core-manifest.json');
  for(const lang of Object.keys(core))if(lang in manifest)throw new Error('Dictionary manifests overlap for '+lang+'.');
  const packs={};
  await Promise.all(Object.entries({...manifest,...core}).map(async([lang,pack])=>{
    const rows=(await Promise.all(pack.files.map(get))).flat();
    if(rows.length!==pack.entries)throw new Error('Dictionary pack is incomplete. Reload while connected.');
    packs[lang]=rows;
  }));
  return new OfflineDictionary(packs);
}
