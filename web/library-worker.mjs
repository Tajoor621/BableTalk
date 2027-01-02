import {inventory,unpack,normalizeWord,englishForms,oneEdit,visualEntries} from './library.mjs?v=20270102-2';
let visual,pack,rows;
async function search({a,b,text,exact=false,daily=false}){
  const meta=await inventory();
  const lang=a==='en'?b:b==='en'?a:null;
  const name=['hr','bs','sr'].includes(lang)?'sh':lang==='en'?'english':lang&&meta[lang]?lang:null;
  const key=normalizeWord(text,a),forms=!exact&&a==='en'?englishForms(key):new Set([key]);
  const matches=[],related=[],prefix=[],suggestions=new Set();
  const today=Math.floor(Date.now()/86400000);
  function consider(original,make){
    if(a==='ar'&&/[\u064b-\u0652]/u.test(text)&&original.normalize('NFC')!==text.trim().normalize('NFC'))return;
    const word=normalizeWord(original,a);
    if(!word)return;
    if(word===key){if(matches.length<24)matches.push(make());return;}
    if(exact)return;
    if(forms.has(word)&&related.length<10)related.push({...make(),form:true});
    else if(key.length>=2&&word.startsWith(key)&&prefix.length<12)prefix.push({...make(),prefix:true});
    else if(key.length>=4&&suggestions.size<8&&oneEdit(key,word))suggestions.add(original);
  }
  let warning;
  if(name){
    try{
    if(pack!==name){
      pack=null;rows=null;
      rows=await unpack(name);pack=name;
    }
    const wordnet=name==='english';
    const selected=daily?[rows[today%rows.length]]:rows;
    for(const [head,pos,meaning,extra,reading] of selected){
      if(meta[name].wikdict||meta[name].reverse){
        const make=original=>({original,pos,source:meta[name].wikdict?'WikDict':name==='sh'?'Wiktionary · shared Serbo-Croatian':'Wiktionary',
          translation:a==='en'?meaning.join('; '):head,definition:extra});
        if(daily)matches.push(make(a==='en'?head:meaning[0]));
        else if(a==='en')consider(head,()=>make(head));
        else for(const word of meaning)consider(word,()=>make(word));
        continue;
      }
      if(wordnet){
        head.forEach((original,i)=>{
          const make=()=>({original,pos,translation:meaning,source:'WordNet 3.1',definition:'',
            synonyms:head.filter(x=>x!==original),links:extra.filter(edge=>edge[0]===i)});
          if(daily){if(!i)matches.push(make());}else consider(original,make);
        });
        continue;
      }
      const source=name==='zh'?'CC-CEDICT':'Wiktionary';
      const make=original=>({original,pos,source,word:head,lang:name,reading,
        translation:a==='en'?head:meaning.join('; '),
        definition:[extra&&extra!==head?extra:'',reading||'',a==='en'?meaning.join('; '):''].filter(Boolean).join(' · ')});
      if(daily)matches.push(make(a==='en'?meaning[0]:head));
      else if(a==='en'){
        for(const original of meaning)consider(original,()=>make(original));
      }else{
        consider(head,()=>make(head));
        if(extra&&extra!==head)consider(extra,()=>make(extra));
      }
    }
    }catch(error){
      warning='Full pack unavailable. '+error.message;
    }
  }
  if(a!==b&&meta.visual.counts[a]&&meta.visual.counts[b]){
    visual??=await unpack('visual');
    const entries=visualEntries(visual,a,b);
    if(daily){
      if(!matches.length&&entries.length)matches.push(entries[today%entries.length]);
    }else for(const row of entries)consider(row.original,()=>row);
  }
  return {warning,rows:[...matches,...related,...prefix].slice(0,24),suggestions:matches.length?[]:[...suggestions]};
}
// Serialize requests so a language switch cannot replace data during a search.
let chain=Promise.resolve();
self.onmessage=({data})=>{
  chain=chain.then(async()=>{
    try{self.postMessage({id:data.id,...await search(data)});}
    catch(error){self.postMessage({id:data.id,error:error.message});}
  });
};
