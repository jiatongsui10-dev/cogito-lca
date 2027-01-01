import JSZip from 'jszip';
import {invalid} from '../core/errors.mjs';

// Reads the cells of a CSV text or an Excel workbook. Only stored values are read; nothing in the file is run.
const most=20000;
export function readText(text){
  text=text.replace(/^\ufeff/,'');
  const head=text.slice(0,20000).replace(/"[^"]*"/g,''),by=['\t',';',','].map(d=>[d,head.split('\n').slice(0,20).filter(l=>l.includes(d)).length*1000+head.split(d).length]).sort((a,b)=>b[1]-a[1])[0][0];
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else quoted=false;}else cell+=c;}
    else if(c==='"'&&!cell)quoted=true;
    else if(c===by){row.push(cell);cell='';}
    else if(c==='\n'){row.push(cell.replace(/\r$/,''));rows.push(row);row=[];cell='';if(rows.length>most)throw invalid('This table has more than '+most+' rows');}
    else cell+=c;
  }
  if(cell||row.length){row.push(cell.replace(/\r$/,''));rows.push(row);}
  return rows.map(r=>r.map(c=>c.trim()));
}
const decode=s=>s.replace(/&(?:#(\d+)|#x([\da-f]+)|(lt|gt|amp|quot|apos));/gi,(m,d,h,n)=>n?{lt:'<',gt:'>',amp:'&',quot:'"',apos:"'"}[n.toLowerCase()]:String.fromCodePoint(d?+d:parseInt(h,16)));
const texts=xml=>[...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g,'').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m=>decode(m[1])).join('');
const attribute=(tag,name)=>{const m=new RegExp('(?:^|\\s)'+name+'="([^"]*)"').exec(tag);return m?decode(m[1]):undefined;};
export async function readWorkbook(buffer){
  let zip;try{zip=await JSZip.loadAsync(buffer);}catch{throw invalid('This file is not a readable Excel workbook');}
  const part=async n=>{
    const f=zip.file(n);if(!f)return '';
    if((f._data?.uncompressedSize||0)>2e8)throw invalid('This workbook is too large');
    return f.async('string');
  };
  const book=await part('xl/workbook.xml');if(!book)throw invalid('This file is not a readable Excel workbook');
  const links=new Map([...(await part('xl/_rels/workbook.xml.rels')).matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/g)].map(m=>[attribute(m[1],'Id'),attribute(m[1],'Target')]));
  const shared=[...(await part('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m=>texts(m[1]));
  const sheets=[];
  for(const m of book.matchAll(/<(?:\w+:)?sheet\s([^>]*)>/g)){
    const target=links.get(attribute(m[1],'r:id'))||'',xml=await part(target.startsWith('/')?target.slice(1):'xl/'+target),rows=[];
    for(const r of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)){
      const at=(+attribute(r[1],'r')||rows.length+1)-1,row=[];
      if(at>=most)throw invalid('This table has more than '+most+' rows');
      for(const c of (r[2]||'').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)){
        const name=/^[A-Z]+/.exec(attribute(c[1],'r')||''),col=name?[...name[0]].reduce((a,x)=>a*26+x.charCodeAt(0)-64,0)-1:row.length;
        if(col>=200)continue;
        const type=attribute(c[1],'t'),v=/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(c[2]||'')?.[1];
        const value=type==='inlineStr'?texts(c[2]||''):v===undefined?'':type==='s'?shared[+v]??'':type==='str'||type==='e'||type==='b'?decode(v):Number(v);
        while(row.length<col)row.push('');row[col]=typeof value==='string'?value.trim():value;
      }
      while(rows.length<at)rows.push([]);rows[at]=row;
    }
    if(rows.some(r=>r.length))sheets.push({name:attribute(m[1],'name')||'',rows});
  }
  if(!sheets.length)throw invalid('This workbook is empty');
  return sheets;
}
export async function readSheet(buffer,name=''){
  if(buffer[0]===0x50&&buffer[1]===0x4b)return readWorkbook(buffer);
  if(buffer[0]===0xd0&&buffer[1]===0xcf)throw invalid('This is an old Excel file. Save it as .xlsx first');
  let text;
  if(buffer[0]===0xff&&buffer[1]===0xfe)text=new TextDecoder('utf-16le').decode(buffer);
  else try{text=new TextDecoder('utf-8',{fatal:true}).decode(buffer);}catch{text=new TextDecoder('gb18030').decode(buffer);}
  if(text.includes('\0'))throw invalid('This file is not a table');
  return [{name,rows:readText(text)}];
}
