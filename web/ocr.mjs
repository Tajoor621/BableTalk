// Recognition language is independent of the translation direction.
export function secondaryPack(lang) {
  if (lang==='eng') return 'urd';
  return ['urd','pus','ara','fas'].includes(lang) ? 'eng' : null;
}
export function assess(data) {
  const text=(data.text||'').replace(/[\u200e\u200f]/g,'').trim();
  const weak=data.blocks?.some(block=>block.paragraphs.some(p=>
    p.lines.some(line=>line.text.trim() && line.confidence<40)))||false;
  const lines=text.split(/\n+/).filter(line=>line.trim());
  const letters=text.match(/[\p{L}\p{N}]/gu)?.length||0;
  const chars=text.replace(/\s/g,'').length;
  const broken=lines.filter(line=>{
    const tokens=line.trim().split(/\s+/);
    return !/[\p{L}\p{N}]/u.test(line) ||
      (tokens.length>=4 && tokens.filter(t=>t.length===1).length>tokens.length/2);
  }).length;
  const confidence=Number(data.confidence)||0;
  const noise=!letters || letters<chars*.58 || (lines.length>=3 && broken>=lines.length*.3);
  const score=confidence-(noise?50:0)-(weak?15:0)+Math.min(12,Math.log2(letters+1)*2);
  return {text,confidence,score,review:noise||weak||confidence<55};
}
export async function readPage(engine,image,check,live){
  async function pass(mode){
    await engine.setParameters({tessedit_pageseg_mode:mode});
    check();
    const {data}=await engine.recognize(image,{},{blocks:true,text:true});
    check();
    return assess(data);
  }
  // Automatic page layout handles separate headings and columns.
  let best=await pass('3');
  if(!best.text || best.review || (!live && best.confidence<75)){
    const alternate=await pass(best.text?'11':'6');
    if(alternate.text && (!best.text || alternate.score>best.score))best=alternate;
  }
  return best;
}
