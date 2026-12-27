// Recognition language is independent of the translation direction.
export function secondaryPack(lang) {
  if (lang==='eng') return 'urd';
  return ['urd','pus','ara','fas'].includes(lang) ? 'eng' : null;
}
export function assess(data) {
  const text=(data.text||'').replace(/[\u200e\u200f]/g,'').replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu,'').trim();
  const weak=data.blocks?.some(block=>(block.paragraphs||[]).some(p=>
    (p.lines||[]).some(line=>{
      if(!line.text.trim())return false;
      if(line.confidence<40)return true;
      // Connected Nastaliq can yield plausible but incorrect individual words.
      if(!/\p{Script=Arabic}/u.test(line.text))return false;
      const words=(line.words||[]).filter(w=>/\p{L}/u.test(w.text));
      return words.length>=3 && (line.confidence<78 ||
        words.filter(w=>w.confidence<60).length>=words.length/4);
    })))||false;
  const lines=text.split(/\n+/).filter(line=>line.trim());
  const letters=text.match(/[\p{L}\p{N}]/gu)?.length||0;
  const chars=text.replace(/\s/g,'').length;
  const broken=lines.filter(line=>{
    const tokens=line.trim().split(/\s+/);
    return !/[\p{L}\p{N}]/u.test(line) ||
      (!/\p{Script=Han}/u.test(line) && tokens.length>=4 && tokens.filter(t=>t.length===1).length>tokens.length/2);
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

// Keep the original photo local. Only the selected pixels reach recognition.
export function selectRegion(source,signal){
  const dialog=document.getElementById('region-picker');
  const view=dialog.querySelector('canvas');
  const invert=dialog.querySelector('input');
  const context=view.getContext('2d');
  const scale=Math.min(1,1100/Math.max(source.width,source.height));
  view.width=Math.max(1,Math.round(source.width*scale));
  view.height=Math.max(1,Math.round(source.height*scale));
  let box=[0,0,1,1],start;
  function paint(){
    context.drawImage(source,0,0,view.width,view.height);
    const [x,y,w,h]=box;
    context.fillStyle='rgba(0,0,0,.55)';
    context.beginPath();
    context.rect(0,0,view.width,view.height);
    context.rect(x*view.width,y*view.height,w*view.width,h*view.height);
    context.fill('evenodd');
    context.strokeStyle='#00ffe1';
    context.lineWidth=3;
    context.strokeRect(x*view.width,y*view.height,w*view.width,h*view.height);
  }
  function point(event){
    const bounds=view.getBoundingClientRect();
    const clamp=v=>Math.max(0,Math.min(1,v));
    return [clamp((event.clientX-bounds.left)/bounds.width),clamp((event.clientY-bounds.top)/bounds.height)];
  }
  return new Promise((resolve,reject)=>{
    function finish(error,value){
      signal.removeEventListener('abort',cancel);
      dialog.oncancel=view.onpointerdown=view.onpointermove=view.onlostpointercapture=null;
      dialog.querySelector('button').onclick=dialog.querySelector('[data-close]').onclick=null;
      dialog.close();
      view.width=view.height=1;
      if(error)reject(error);else resolve(value);
    }
    function cancel(){finish(new Error('Selection cancelled.'));}
    if(signal.aborted)return cancel();
    signal.addEventListener('abort',cancel,{once:true});
    view.onpointerdown=e=>{
      if(!e.isPrimary)return;
      view.setPointerCapture(e.pointerId);
      start=point(e);
    };
    view.onpointermove=e=>{
      if(!start||!e.isPrimary)return;
      const [x,y]=point(e),[a,b]=start;
      box=[Math.min(x,a),Math.min(y,b),Math.abs(x-a),Math.abs(y-b)];
      paint();
    };
    view.onlostpointercapture=()=>{start=null;};
    dialog.oncancel=dialog.querySelector('[data-close]').onclick=cancel;
    dialog.querySelector('button').onclick=()=>{
      const [x,y,w,h]=box;
      const width=w*source.width,height=h*source.height;
      if(width<10||height<10){
        dialog.querySelector('small').textContent='Draw a larger box around the text.';
        return;
      }
      try{
        const out=document.createElement('canvas');
        const factor=Math.min(3,2400/Math.max(width,height),Math.sqrt(4000000/(width*height)));
        const margin=24;
        out.width=Math.round(width*factor)+2*margin;
        out.height=Math.round(height*factor)+2*margin;
        const ctx=out.getContext('2d');
        ctx.fillStyle='white';ctx.fillRect(0,0,out.width,out.height);
        ctx.drawImage(source,x*source.width,y*source.height,width,height,margin,margin,out.width-2*margin,out.height-2*margin);
        const pixels=ctx.getImageData(margin,margin,out.width-2*margin,out.height-2*margin);
        const data=pixels.data;
        for(let i=0;i<data.length;i+=4){
          const luma=.299*data[i]+.587*data[i+1]+.114*data[i+2];
          data[i]=data[i+1]=data[i+2]=128+1.6*(invert.checked?127-luma:luma-128);
        }
        ctx.putImageData(pixels,margin,margin);
        finish(null,out);
      }catch(error){finish(error);}
    };
    invert.checked=false;
    dialog.querySelector('small').textContent='Drag around one text block or use the entire image.';
    paint();
    dialog.showModal();
  });
}
