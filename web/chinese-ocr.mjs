// PP-OCRv5_mobile_rec (PaddlePaddle, Apache-2.0); text-line recognition.
// The separate pinned model was trained for printed and handwritten Chinese.
// This code bounds input, finds horizontal ink lines, and decodes CTC output.
export const CHINESE_ASSET = Object.freeze({
  url:'https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/resolve/ed152b8b495f84de93cda5709d768548a9127622/inference.onnx',
  sha256:'da72dc72ca4dc220df0dfde68c1dedc31c58d3e76a25871122e5056227d50092',
  bytes:16534782,
  runtime:'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/',
});
export const CHINESE_CACHE='babletalk-chinese-rec-v1';
const luma=(r,g,b)=>.299*r+.587*g+.114*b;
export function inkLines(image){
  const {width:w,height:h,data}=image;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<2||h<2||w*h>8_000_000||data?.length!==w*h*4)throw new Error('Choose a valid, bounded image.');
  let border=0,n=0;
  for(let x=0;x<w;x++){for(const y of [0,h-1]){const i=(y*w+x)*4;border+=luma(data[i],data[i+1],data[i+2]);n++;}}
  for(let y=0;y<h;y++){for(const x of [0,w-1]){const i=(y*w+x)*4;border+=luma(data[i],data[i+1],data[i+2]);n++;}}
  const background=border/n,invert=background<110,threshold=invert?Math.min(210,background+40):Math.max(45,background-40);
  const isInk=i=>data[i+3]>100&&(invert?luma(data[i],data[i+1],data[i+2])>threshold:luma(data[i],data[i+1],data[i+2])<threshold);
  const rows=[];
  let minX=w,maxX=-1,minY=h,maxY=-1;
  for(let y=0;y<h;y++){
    let left=w,right=-1,count=0;
    for(let x=0;x<w;x++)if(isInk((y*w+x)*4)){left=Math.min(left,x);right=x;count++;}
    if(count>=Math.max(2,Math.ceil(w*.0015))){rows.push({y,left,right});minX=Math.min(minX,left);maxX=Math.max(maxX,right);minY=Math.min(minY,y);maxY=y;}
  }
  if(!rows.length||maxX-minX<4||maxY-minY<4)return {lines:[],invert};
  // Close gaps inside strokes, not between well-separated lines.
  const gap=Math.max(4,Math.min(22,Math.round((maxY-minY+1)*.035)));
  const groups=[];
  for(const r of rows){
    const last=groups.at(-1);
    if(last&&r.y-last.bottom<=gap){last.bottom=r.y;last.left=Math.min(last.left,r.left);last.right=Math.max(last.right,r.right);}
    else groups.push({top:r.y,bottom:r.y,left:r.left,right:r.right});
  }
  const useful=groups.filter(g=>g.bottom-g.top>=3&&g.right-g.left>=4);
  if(useful.length>12)throw new Error('Too many text lines or background marks. Select a smaller, clear handwritten region.');
  return {invert,lines:useful.map(g=>{
    const pad=Math.max(4,Math.round((g.bottom-g.top+1)*.12));
    const x=Math.max(0,g.left-pad),y=Math.max(0,g.top-pad);
    return {x,y,w:Math.min(w,g.right+pad+1)-x,h:Math.min(h,g.bottom+pad+1)-y};
  })};
}
export function prepareLine(image,box,invert=false){
  // Match the official BGR RecResizeImg (H=48, variable W, zero padding).
  const h=48,scaledWidth=Math.max(1,Math.ceil(h*box.w/box.h));
  if(scaledWidth>1600)throw new Error('This line is too long. Crop it into shorter sections.');
  const w=Math.max(320,Math.ceil(scaledWidth/32)*32),plane=h*w,values=new Float32Array(3*plane);
  const {width,data}=image;
  for(let y=0;y<h;y++)for(let x=0;x<scaledWidth;x++){
    const sx=box.x+Math.min(box.w-1,Math.max(0,((x+.5)*box.w/scaledWidth)-.5));
    const sy=box.y+Math.min(box.h-1,Math.max(0,((y+.5)*box.h/h)-.5));
    const x0=Math.floor(sx),y0=Math.floor(sy),x1=Math.min(box.x+box.w-1,x0+1),y1=Math.min(box.y+box.h-1,y0+1),fx=sx-x0,fy=sy-y0;
    for(let c=0;c<3;c++){
      const channel=2-c;
      const a=data[(y0*width+x0)*4+channel],b=data[(y0*width+x1)*4+channel],d=data[(y1*width+x0)*4+channel],e=data[(y1*width+x1)*4+channel];
      let v=(a*(1-fx)+b*fx)*(1-fy)+(d*(1-fx)+e*fx)*fy;
      if(invert)v=255-v;
      values[c*plane+y*w+x]=(v-127.5)/127.5;
    }
  }
  return {values,dims:[1,3,h,w]};
}
export function decodeCTC(data,dims,characters){
  const [batch,steps,classes]=dims;
  if(batch!==1||!Number.isInteger(steps)||steps<1||data.length!==steps*classes||![characters.length+1,characters.length+2].includes(classes))throw new Error('Recognition model/dictionary dimensions do not match.');
  const labels=['',...characters,...(classes===characters.length+2?[' ']:[])];
  let last=-1,text='',sum=0,count=0;
  for(let t=0;t<steps;t++){
    const at=t*classes;let id=0,score=data[at];
    for(let j=1;j<classes;j++)if(data[at+j]>score){id=j;score=data[at+j];}
    if(id!==0&&id!==last){text+=labels[id];sum+=score;count++;}
    last=id;
  }
  return {text:text.trim(),confidence:count?sum/count:0};
}
