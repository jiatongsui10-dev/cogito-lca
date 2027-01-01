import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {invalid} from '../core/errors.mjs';
import {readSheet} from './sheet.mjs';

// The text of a paper, page by page, and the check whether a number really stands where someone says it does.
// Everything happens on this computer.
const home=path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
export const readerFile=name=>({'pdf.min.mjs':path.join(home,'build/pdf.min.mjs'),'pdf.worker.min.mjs':path.join(home,'build/pdf.worker.min.mjs')}[name]||(/^(cmaps|standard_fonts)\/[\w.-]+$/.test(name)&&!name.includes('..')?path.join(home,name):null));
// In the desktop app the reader takes itself for a web page. So it is told where its parts are, and gets its files from here.
const setup={disableFontFace:true,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,useSystemFonts:false,useWorkerFetch:false,isEvalSupported:false,verbosity:0,
  BinaryDataFactory:class{async fetch({kind,filename}){return new Uint8Array(await readFile(path.join(home,{cMapUrl:'cmaps',standardFontDataUrl:'standard_fonts',wasmUrl:'wasm'}[kind],path.basename(filename))));}}};
export const readable=name=>/\.(pdf|txt|md|csv|tsv|xlsx)$/i.test(name||'');

export async function pagesOf(data){
  // Without a drawing library the reader warns about pictures, which are not needed for the text.
  const warn=console.warn;console.warn=()=>{};let lib;try{lib=await import('pdfjs-dist/legacy/build/pdf.mjs');lib.GlobalWorkerOptions.workerSrc=pathToFileURL(path.join(home,'legacy/build/pdf.worker.mjs')).href;}finally{console.warn=warn;}
  let doc;
  try{doc=await lib.getDocument({data:new Uint8Array(data),...setup}).promise;}
  catch(e){throw invalid(e?.name==='PasswordException'?'This PDF is protected by a password':'This PDF cannot be read');}
  try{
    if(doc.numPages>2000)throw invalid('This PDF has more than 2,000 pages');
    const labels=await doc.getPageLabels().catch(()=>null),pages=[];
    for(let n=1;n<=doc.numPages;n++){
      const page=await doc.getPage(n),{items}=await page.getTextContent();let text='',last=null,spaced=false;
      for(const i of items){
        if(i.str===undefined)continue;
        // The columns of a table are far apart. A tab keeps them separate.
        if(i.str.trim()){
          if(last&&text&&!text.endsWith('\n')){
            const size=Math.abs(i.transform[3])||Math.abs(i.transform[0])||10,same=Math.abs(i.transform[5]-last.transform[5])<size*.6,gap=i.transform[4]-(last.transform[4]+last.width);
            text=text.trimEnd()+(!same&&!spaced?'\n':gap>size*1.2?'\t':gap>size*.18||spaced?' ':'');
          }
          text+=i.str;last=i;spaced=/\s$/.test(i.str);
        }else if(i.str)spaced=true;
        if(i.hasEOL){text=text.trimEnd()+'\n';spaced=false;}
      }
      pages.push({page:n,label:labels?.[n-1]&&labels[n-1]!==String(n)?labels[n-1]:'',text:text.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim()});page.cleanup();
    }
    return pages;
  }finally{await doc.loadingTask.destroy();}
}
const plain=text=>{const out=[];let part='';for(const l of text.split(/\r?\n/)){if(part.length+l.length>6000){out.push(part);part='';}part+=l+'\n';}out.push(part);return out.map((text,i)=>({page:i+1,label:'',text}));};
const known=new Map();
export async function readPaper(store,id){
  const f=store.attached(id,true);if(!f)throw invalid('Attach the paper to this source first');
  if(!readable(f.name))throw invalid('Only PDF, text, CSV and Excel files can be read');
  const data=Buffer.from(f.data),digest=createHash('sha256').update(data).digest('hex');
  if(!known.has(digest)){
    const pages=/\.pdf$/i.test(f.name)?await pagesOf(data):/\.(xlsx|csv|tsv)$/i.test(f.name)?tables(await readSheet(data,f.name)):plain(data.toString('utf8'));
    known.set(digest,pages);while(known.size>6)known.delete(known.keys().next().value);
  }
  return {name:f.name,digest,pages:known.get(digest)};
}
const tables=s=>s.map((x,i)=>({page:i+1,label:x.name||'',text:x.rows.map(r=>r.join('\t')).join('\n')}));

// Papers break lines, hyphenate and use other signs for minus and quotes. Spaces say nothing, so they are left out.
const even=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[‐‑‒–—−﹣－]/g,'-').replace(/[“”„«»]/g,'"').replace(/[‘’‚′]/g,"'").replace(/\u00ad/g,'').replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu,'$1').replace(/\s+/g,'');
// All numbers in a text: 1,234.5 and 0,5 and 1.2 × 10−3 and 1.2E-03.
export function numbers(text,comma=false){
  const t=String(text||'').normalize('NFKC').replace(/[‐‑‒–—−]/g,'-'),out=[];
  for(const m of t.matchAll(/(?<![\p{L}\d.,])(\d{1,3}(?:[, \u202f]\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?|\.\d+)(?:\s*[x×·*]\s*10\s*\^?\s*(-?\s*\d+)|e([+-]?\d+))?/giu)){
    const raw=m[1],power=+(m[2]||m[3]||'0').replace(/\s/g,'');
    // 1,150 can be a thousand or, in some languages, a little more than one. The first is the rule here.
    const thousands=/^\d{1,3}(?:[, \u202f]\d{3})+(?:\.\d+)?$/.test(raw)&&!(comma&&/^\d+,\d{3}$/.test(raw));
    out.push((thousands?+raw.replace(/[, \u202f]/g,''):+raw.replace(',','.'))*10**power);
  }
  return out;
}
const near=(a,b,e)=>Math.abs(a-b)<=e*Math.max(Math.abs(a),Math.abs(b));
// verified: the quote is on the page, it holds the original number, and the amount follows from it.
export function judge(row,pages){
  const v=row.evidence;if(!v)return {state:'none',problems:['no-evidence']};
  const problems=[],quote=even(v.quote),page=pages.find(p=>p.page===v.page);
  if(!quote||quote.length<4)problems.push('no-quote');
  else if(!page||!even(page.text).includes(quote)){const other=pages.find(p=>even(p.text).includes(quote));problems.push(other?'other-page:'+other.page:'quote-missing');}
  const o=v.original;
  if(!o||typeof o.amount!=='number')problems.push('no-original');
  else{
    const has=comma=>numbers(v.quote,comma).some(n=>near(n,Math.abs(o.amount),1e-9));
    if(quote&&!has())problems.push(has(true)?'number-ambiguous':'number-missing');
    if(typeof row.amount==='number'&&!near(o.amount*(o.factor??1),row.amount,2e-3))problems.push('amount-differs');
    if((o.factor??1)===1&&o.unit&&row.unit&&even(o.unit)!==even(row.unit))problems.push('unit-differs');
    if((o.factor??1)!==1&&!o.note)problems.push('no-conversion');
  }
  return {state:problems.length?'doubtful':'verified',problems};
}
