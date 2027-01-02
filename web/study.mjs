import {languageName,tags} from './languages.mjs?v=20270102-2';
const words={
  en:['zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen','_ _ twenty thirty forty fifty sixty seventy eighty ninety','_ thousand million billion trillion'],
  fa:['صفر یک دو سه چهار پنج شش هفت هشت نه ده یازده دوازده سیزده چهارده پانزده شانزده هفده هجده نوزده','_ _ بیست سی چهل پنجاه شصت هفتاد هشتاد نود','_ هزار میلیون میلیارد تریلیون']
};
export function numberWords(value,language){
  const input=value.trim().replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)%16)).replace('٫','.');
  if(!/^-?\d{1,15}(?:\.\d{1,15})?$/.test(input)||!Object.hasOwn(words,language))return '';
  const fa=language==='fa',join=fa?' و ':' ';
  const [units,tens,scale]=words[language].map(list=>list.split(' '));
  const [digits,fraction]=input.replace('-','').split('.');
  const parts=[];
  for(let n=Number(digits),k=0;n;n=Math.floor(n/1000),k++){
    const chunk=n%1000,h=Math.floor(chunk/100),r=chunk%100;
    if(!chunk)continue;
    const group=[];
    if(h)group.push(fa?'_ صد دویست سیصد چهارصد پانصد ششصد هفتصد هشتصد نهصد'.split(' ')[h]:units[h]+' hundred');
    if(r)group.push(r<20?units[r]:tens[Math.floor(r/10)]+(r%10?(fa?join:'-')+units[r%10]:''));
    parts.unshift(group.join(join)+(k?' '+scale[k]:''));
  }
  return (input.startsWith('-')?(fa?'منفی ':'minus '):'')+(parts.join(join)||units[0])+
    (fraction?(fa?' ممیز ':' point ')+[...fraction].map(d=>units[Number(d)]).join(' '):'');
}
export function reviewSchedule(card,known,now){
  const level=known?Math.min(6,card.level+1):0;
  return {level,due:now+[60000,86400000,259200000,604800000,1209600000,2592000000,5184000000][level]};
}
const $=id=>document.getElementById(id);
function button(text,action){
  const el=document.createElement('button');el.textContent=text;el.onclick=action;return el;
}
export function createStudy(open,speak,download){
  const key='BableTalk:study:v1';
  let cards=[],history=[];
  const say=text=>$('study-status').textContent=text;
  try{
    const value=JSON.parse(localStorage.getItem(key)||'{}');
    if(Array.isArray(value.cards))cards=value.cards;
    if(Array.isArray(value.history))history=value.history;
    $('track-history').checked=value.track===true;
  }catch{say('Storage unavailable. Changes may last only for this session.');}
  function persist(message){
    say(message);
    try{localStorage.setItem(key,JSON.stringify({cards,history,track:$('track-history').checked}));}
    catch{say('Device storage unavailable. Export your words before closing.');}
    render();
  }
  function render(){
    const filter=$('folder-filter'),previous=filter.value;
    filter.replaceChildren(new Option('All folders',''));
    for(const name of new Set(cards.map(c=>c.folder)))filter.add(new Option(name,name));
    filter.value=[...filter.options].some(o=>o.value===previous)?previous:'';
    const list=$('word-list'),recent=$('recent-words');
    list.replaceChildren();recent.replaceChildren();
    for(const c of history)recent.append(button(c.word+' · '+c.a+' → '+c.b,()=>open(c.a,c.b,c.word)));
    const subset=cards.filter(c=>!filter.value||c.folder===filter.value);
    for(const c of subset){
      const group=document.createElement('div');group.className='small-actions';
      group.append(button(c.word+' · '+c.folder,()=>open(c.a,c.b,c.word)),button('Remove',()=>{
        cards=cards.filter(item=>item!==c);persist('Word removed.');
      }));
      list.append(group);
    }
    const due=subset.filter(c=>c.due<=Date.now()).sort((x,y)=>x.due-y.due);
    $('deck-count').textContent=subset.length+' saved · '+due.length+' due';
    const review=$('review-card');review.replaceChildren();
    const c=due[0]||subset.slice().sort((x,y)=>x.due-y.due)[0];
    if(!c)return;
    const front=document.createElement('strong');front.dir='auto';front.textContent=c.word;
    const pair=document.createElement('small');pair.textContent=languageName(c.a)+' → '+languageName(c.b)+(due.length?'':' · Next review '+new Date(c.due).toLocaleString());
    const reveal=button('Show answer',()=>{
      const answer=document.createElement('p');answer.dir='auto';answer.textContent=c.translation;
      const grade=known=>{Object.assign(c,reviewSchedule(c,known,Date.now()));persist('Review scheduled.');};
      reveal.replaceWith(answer,button('Listen to answer',()=>speak(c.translation,c.b)),button('Again',()=>grade(false)),button('Know it',()=>grade(true)));
    });
    review.append(pair,front,button('Listen',()=>speak(c.word,c.a)),reveal);
  }
  $('folder-filter').onchange=render;
  $('track-history').onchange=()=>persist('History preference saved.');
  $('clear-history').onclick=()=>{history=[];persist('History cleared.');};
  $('restore-words').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file)return;
    try{
      if(file.size>5000000)throw Error();
      const incoming=JSON.parse(await file.text());
      if(!Array.isArray(incoming)||incoming.length>10000)throw Error();
      const identity=c=>JSON.stringify([c.a,c.b,c.word,c.translation,c.folder]);
      const seen=new Set(cards.map(identity)),added=[];
      for(const c of incoming){
        if(!tags.includes(c.a)||!tags.includes(c.b)||
          ![c.word,c.translation,c.folder].every(x=>typeof x==='string'&&x.trim()&&x.length<=4000)||
          !Number.isInteger(c.level)||c.level<0||c.level>6||
          !Number.isSafeInteger(c.due)||c.due<0||c.due>8640000000000000)throw Error();
        if(seen.has(identity(c)))continue;
        seen.add(identity(c));
        const {a,b,word,translation,folder,due,level}=c;
        added.push({a,b,word,translation,folder,due,level});
      }
      cards=added.concat(cards);
      persist('Restored '+added.length+' new cards.');
    }catch{say('Choose a valid BableTalk word backup up to 5 MB and 10,000 cards.');}
  };
  $('export-words').onclick=()=>cards.length?download(JSON.stringify(cards,null,2),'BableTalk-words.json'):say('Save a word first.');
  render();
  return {
    remember(a,b,word){
      if(!$('track-history').checked||!word||word.length>120)return;
      history=[{a,b,word},...history.filter(c=>c.word!==word||c.a!==a||c.b!==b)].slice(0,30);
      persist('');
    },
    save(a,b,word,translation){
      const folder=$('word-folder').value.trim()||'Favorites';
      if(cards.some(c=>c.word===word&&c.translation===translation&&c.folder===folder&&c.a===a&&c.b===b)){say('Already in '+folder+'.');return;}
      cards.unshift({a,b,word,translation,folder,due:0,level:0});persist('Saved in '+folder+'.');
    }
  };
}
