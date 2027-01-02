import {abortable} from './operations.mjs?v=20270102-2';

const MAX_TEXT=120000,MAX_XML=2*1024*1024;
const textExtensions=/\.(txt|md|csv|tsv|json|srt|vtt|log|text)$/i;
export function decodeText(buffer){
  const bytes=new Uint8Array(buffer);
  const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
  let text;
  try{text=new TextDecoder(encoding,{fatal:true}).decode(bytes);}
  catch{throw new Error('This text is not valid UTF-8 or UTF-16. Save it as UTF-8 and retry.');}
  if(text.includes('\0'))throw new Error('This looks like a binary file, not a text document.');
  return text;
}
export function splitImportText(text,limit=4000){
  if(!Number.isInteger(limit)||limit<2)throw new Error('Invalid text part size.');
  if(!text.trim())throw new Error('No readable text found in this file.');
  if(text.length>MAX_TEXT)throw new Error('This document has more than 120,000 characters. Choose a smaller excerpt.');
  const parts=[];
  for(let start=0;start<text.length;){
    let end=Math.min(start+limit,text.length);
    // Never cut a surrogate pair; prefer a nearby word or line boundary.
    if(end<text.length){
      if(/[\uD800-\uDBFF]/u.test(text[end-1]))end--;
      const lineEnd=text.lastIndexOf("\n",end-1)+1;
      if(lineEnd>start+Math.floor(limit*.65))end=lineEnd;
      let boundary=end;
      while(boundary>start+Math.floor(limit*.65)&&!/\s/u.test(text[boundary-1]))boundary--;
      if(boundary>start+Math.floor(limit*.65))end=boundary;
    }
    parts.push(text.slice(start,end));start=end;
  }
  return parts;
}
function ensure(condition,message='Invalid or unsupported Word document.'){
  if(!condition)throw new Error(message);
}
// Read only the main document XML. Do not extract attachments, execute macros,
// or decompress an unbounded ZIP. DOCX stores this entry using ZIP methods 0/8.
export async function wordXml(buffer){
  const view=new DataView(buffer),bytes=new Uint8Array(buffer),n=bytes.length;
  ensure(n>=22);
  let eocd=-1;
  for(let i=n-22;i>=Math.max(0,n-22-65535);i--){
    if(view.getUint32(i,true)===0x06054b50&&i+22+view.getUint16(i+20,true)===n){eocd=i;break;}
  }
  ensure(eocd>=0);
  ensure(view.getUint16(eocd+4,true)===0&&view.getUint16(eocd+6,true)===0);
  const entries=view.getUint16(eocd+10,true),size=view.getUint32(eocd+12,true);
  let at=view.getUint32(eocd+16,true);
  ensure(entries<5000&&at+size<=eocd);
  const stop=at+size;
  for(let i=0;i<entries;i++){
    ensure(at+46<=stop&&view.getUint32(at,true)===0x02014b50);
    const flags=view.getUint16(at+8,true),method=view.getUint16(at+10,true);
    const zipped=view.getUint32(at+20,true),plain=view.getUint32(at+24,true);
    const nameLen=view.getUint16(at+28,true),extra=view.getUint16(at+30,true),comment=view.getUint16(at+32,true);
    const local=view.getUint32(at+42,true);
    ensure(at+46+nameLen+extra+comment<=stop);
    const name=new TextDecoder().decode(bytes.subarray(at+46,at+46+nameLen));
    at+=46+nameLen+extra+comment;
    if(name!=='word/document.xml')continue;
    ensure(!(flags&1)&&(method===0||method===8)&&plain<=MAX_XML&&zipped<=MAX_XML,'Encrypted or oversized Word document. Choose a smaller unprotected DOCX.');
    ensure(local+30<=stop&&view.getUint32(local,true)===0x04034b50);
    const offset=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);
    ensure(offset+zipped<=stop);
    const data=bytes.slice(offset,offset+zipped);
    if(method===0){ensure(data.length===plain);return decodeText(data);}
    if(typeof DecompressionStream==='undefined')throw new Error('DOCX decompression is not supported in this browser. Export as TXT.');
    let reader;
    try{reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();}
    catch{throw new Error('This browser cannot open compressed Word files. Export as TXT.');}
    const chunks=[];let total=0;
    try{
      while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;ensure(total<=plain&&total<=MAX_XML,'Word document expanded beyond its safe limit.');chunks.push(value);}
    }finally{await reader.cancel().catch(()=>{});}
    ensure(total===plain);
    const result=new Uint8Array(total);let pos=0;
    for(const chunk of chunks){result.set(chunk,pos);pos+=chunk.length;}
    return decodeText(result);
  }
  throw new Error('No main Word document found. Choose a valid DOCX file.');
}
export function wordText(xml){
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error('Unsupported Word XML.');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.querySelector('parsererror'))throw new Error('Invalid Word document XML.');
  const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const paragraphs=Array.from(doc.getElementsByTagNameNS(ns,'p'));
  return paragraphs.map(p=>Array.from(p.getElementsByTagNameNS(ns,'t')).map(t=>t.textContent).join('')).join('\n');
}
let pdfLibrary;
async function pdfText(buffer,job,progress,readScan){
  if(!pdfLibrary)pdfLibrary=import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs').catch(error=>{pdfLibrary=null;throw error;});
  let pdf;
  try{
    const lib=await abortable(pdfLibrary,job.signal,30000,'PDF reader download timed out. Try again connected, or export as TXT.');
    job.check();
    lib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs';
    const task=lib.getDocument({data:new Uint8Array(buffer),isEvalSupported:false,disableFontFace:true,useSystemFonts:false,disableAutoFetch:true,disableStream:true});
    try{
      pdf=await abortable(task.promise,job.signal,30000,'PDF opening timed out.');
      if(pdf.numPages>30)throw new Error('Choose a PDF excerpt of no more than 30 pages.');
      const pages=[];
      for(let page=1;page<=pdf.numPages;page++){
        job.check();progress('Reading PDF page '+page+' of '+pdf.numPages+'…');
        const p=await abortable(pdf.getPage(page),job.signal,15000,'PDF page could not be opened.');
        const content=await abortable(p.getTextContent(),job.signal,20000,'PDF text extraction timed out.');
        let text=content.items.map(i=>typeof i.str==='string'?i.str+(i.hasEOL?'\n':' '):'').join('').trim();
        if((job.forceOCR||!/[\p{L}]{2}/u.test(text))&&readScan){
          const original=text;
          progress('Scanning PDF page '+page+'…');
          const size=p.getViewport({scale:1});
          const [width,height]=scaledPhotoDimensions(size.width*3,size.height*3);
          const viewport=p.getViewport({scale:Math.min(width/size.width,height/size.height)});
          const canvas=document.createElement('canvas');
          canvas.width=width;canvas.height=height;
          const render=p.render({canvasContext:canvas.getContext('2d'),viewport});
          try{
            await abortable(render.promise,job.signal,30000,'Scan rendering timed out.');
            job.check();
            text=(await readScan(canvas,page))||original;
          }catch(error){
            job.check();
            throw new Error('PDF page '+page+': '+error.message);
          }finally{render.cancel();canvas.width=canvas.height=1;}
        }
        pages.push(text);
        p.cleanup();
      }
      const text=pages.join('\n\n');
      if(!text.trim()&&readScan)throw new Error('No readable text in the PDF. Check the source language and scan quality.');
      if(!text.trim())throw new Error('This PDF has no selectable text. Use Photo OCR on a screenshot of a page.');
      return text;
    }finally{await task.destroy().catch(()=>{});}
  }catch(e){job.check();throw new Error(e.message||'PDF reader unavailable. Try TXT or DOCX.');}
}
export async function importDocument(file,job,progress=()=>{},readScan){
  if(!file?.size)throw new Error('Choose a nonempty document.');
  const name=file.name||'';
  const pdf=/\.pdf$/i.test(name)||file.type==='application/pdf';
  const word=/\.docx$/i.test(name)||file.type==='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if(file.size>(pdf||word?15*1024*1024:512*1024))throw new Error('Choose a PDF/DOCX up to 15 MB, or a text file up to 512 KB.');
  progress('Reading '+(name||'document')+' locally…');
  const data=await abortable(file.arrayBuffer(),job.signal,10000,'File could not be read. Re-select it.');
  job.check();
  if(pdf)return splitImportText(await pdfText(data,job,progress,readScan));
  if(word)return splitImportText(wordText(await abortable(wordXml(data),job.signal,15000,'Word extraction timed out.')));
  if(!textExtensions.test(name)&&!file.type.startsWith('text/')&&file.type!=='application/json')throw new Error('Choose TXT, CSV, MD, JSON, SRT, VTT, selectable PDF or DOCX.');
  return splitImportText(decodeText(data));
}
export function validatePhoto(file){
  if(!file?.size||file.size>30*1024*1024)throw new Error('Choose a nonempty photo up to 30 MB.');
  if(!file.type.startsWith('image/')&&!/\.(jpe?g|png|webp|gif|bmp|heic|heif|avif|tiff?)$/i.test(file.name||''))throw new Error('Choose a photo or camera image.');
}
export function scaledPhotoDimensions(width,height){
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)throw new Error('The photo has invalid dimensions.');
  const scale=Math.min(1,3000/Math.max(width,height),Math.sqrt(8_000_000/(width*height)));
  return [Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale))];
}
export async function normalizePhoto(file,job,progress=()=>{},select=null){
  validatePhoto(file);progress('Opening and correcting photo orientation…');
  let bitmap,url,image;
  try{
    if(typeof createImageBitmap==='function'){
      try{bitmap=await abortable(createImageBitmap(file,{imageOrientation:'from-image'}),job.signal,12000,'Image decoding timed out.');}
      catch{job.check();}
    }
    if(!bitmap){
      url=URL.createObjectURL(file);
      image=new Image();
      const ready=new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('This photo format cannot be decoded. On iPhone choose a JPEG/PNG or Camera → Formats → Most Compatible.'));});
      image.src=url;
      await abortable(ready,job.signal,12000,'Photo decoding timed out. Try a smaller JPEG.');
    }
    job.check();
    const [width,height]=scaledPhotoDimensions(bitmap?.width||image.naturalWidth,bitmap?.height||image.naturalHeight);
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw new Error('Photo processing is unavailable in this browser.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.drawImage(bitmap||image,0,0,width,height);
    if(select)return await select(canvas,job.signal);
    const blob=await abortable(new Promise((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(new Error('Could not prepare image for OCR.')),'image/png')),job.signal,12000,'Photo conversion timed out.');
    canvas.width=canvas.height=1;return blob;
  }finally{bitmap?.close();if(url)URL.revokeObjectURL(url);}
}

// The universal picker does not rely on an accept filter or a MIME type
// assigned by the iOS Files provider. Route known extensions when MIME is absent.
export function importKind(file){
  const type=(file.type||'').toLowerCase(),name=file.name||'';
  if(type.startsWith('image/')||/\.(jpe?g|png|webp|gif|bmp|tiff?|heic|heif|avif)$/i.test(name))return 'photo';
  if(type.startsWith('audio/')||type.startsWith('video/')||/\.(wav|mp3|m4a|mp4|aac|ogg|opus|webm|flac|mov)$/i.test(name))return 'audio';
  if(type.startsWith('text/')||['application/pdf','application/json','application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(type)||textExtensions.test(name)||/\.(pdf|docx)$/i.test(name))return 'document';
  throw new Error('Unsupported file type. Choose a photo, audio recording, PDF with selectable text, DOCX or plain text.');
}
