import {createHash} from 'node:crypto';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {invalid} from '../core/errors.mjs';
import {readable} from '../files/paper.mjs';

// Reads from the Zotero that runs on this computer (version 7 or later). Nothing is written there, and nothing leaves the computer.
const key=/^[A-Z0-9]{8}$/,place=/^(user|groups\/\d{1,12})$/;
export const digest=data=>createHash('sha256').update(data).digest('hex');
const at=(library,rest='')=>{if(!place.test(library||'user'))throw invalid('This Zotero library does not exist');return '/api/'+(library&&library!=='user'?library:'users/0')+rest;};
const need=k=>{if(!key.test(k||''))throw invalid('This is not a Zotero item');return k;};

export class Zotero{
  constructor(port=23119){this.port=port;}
  async ask(where,{missing=false,text=false}={}){
    let r;
    try{r=await fetch('http://127.0.0.1:'+this.port+where,{redirect:'manual',signal:AbortSignal.timeout(30000),headers:{'Zotero-API-Version':'3'}});}
    catch{throw invalid('Zotero cannot be reached. Start Zotero 7 or later on this computer');}
    if(r.status===403)throw invalid('Zotero does not allow other programs to read it. In Zotero open Settings, Advanced, and allow other applications on this computer to communicate with Zotero');
    if(r.status===404&&missing)return null;if(!r.ok)throw invalid('Zotero sent an unexpected answer');
    try{return text?await r.text():await r.json();}catch{throw invalid('Zotero sent an unexpected answer');}
  }
  async libraries(){const g=await this.ask('/api/users/0/groups');return [{id:'user',name:''},...(Array.isArray(g)?g:[]).map(x=>({id:'groups/'+x.id,name:String(x.data?.name||x.id)}))];}
  async search(library,query){
    const rows=await this.ask(at(library,'/items/top?itemType=-note&limit=100&sort=dateModified&direction=desc'+(query?.trim()?'&q='+encodeURIComponent(query.trim().slice(0,200)):'')));
    return rows.filter(r=>!['note','annotation'].includes(r.data?.itemType)).slice(0,100).map(r=>describe(r.data));
  }
  async item(library,k){const r=await this.ask(at(library,'/items/'+need(k)),{missing:true});return r?.data&&!r.data.deleted?r.data:null;}
  // The files of an item. A PDF that stands on its own in Zotero is its own file.
  async files(library,data){
    const list=data.itemType==='attachment'?[data]:(await this.ask(at(library,'/items/'+data.key+'/children'),{missing:true})||[]).map(r=>r.data);
    return list.filter(a=>a?.itemType==='attachment'&&!a.deleted&&a.linkMode!=='linked_url').map(a=>({key:a.key,name:a.filename||path.basename(String(a.path||a.title||'').replace(/\\/g,'/')),title:a.title||'',type:a.contentType||''}));
  }
  async read(library,k,limit=1e8){
    const url=(await this.ask(at(library,'/items/'+need(k)+'/file/view/url'),{missing:true,text:true})||'').trim();if(!url.startsWith('file:'))return null;
    let file;try{file=fileURLToPath(url);}catch{return null;}
    // Only documents are taken over, whatever the answer says.
    if(!readable(file))return null;
    try{const s=await fs.stat(file);if(!s.isFile())return null;if(s.size>limit)throw invalid('This file is larger than 100 MB');const data=await fs.readFile(file);return {name:path.basename(file),data,sha256:digest(data)};}catch(e){if(e.statusCode)throw e;return null;}
  }
  // The file that belongs to a source: first the PDF, then another readable one.
  async best(library,data){const all=(await this.files(library,data)).filter(f=>readable(f.name));return all.find(f=>/\.pdf$/i.test(f.name))||all[0]||null;}
  // Is the link still good? The key of the item is tried first. After that a file counts as the same one if its digest is equal.
  async check(link){
    const {library,item,attachment,sha256}=link,data=await this.item(library,item),looked=new Set();
    if(data&&attachment){
      const a=(await this.files(library,data)).find(f=>f.key===attachment),f=a&&await this.read(library,attachment);
      if(f)return f.sha256===sha256?{state:'same',item:describe(data)}:{state:'changed',item:describe(data),found:{library,item,attachment,name:f.name}};
    }else if(data){const f=await this.best(library,data);return f?{state:'new-file',item:describe(data),found:{library,item,attachment:f.key,name:f.name}}:{state:'same',item:describe(data)};}
    if(!sha256)return {state:data?'same':'gone'};
    const same=async(lib,d)=>{for(const f of await this.files(lib,d)){const id=lib+'|'+f.key;if(looked.has(id)||!readable(f.name)||looked.size>=200)continue;looked.add(id);const r=await this.read(lib,f.key);if(r?.sha256===sha256)return {library:lib,item:d.key,attachment:f.key,name:r.name};}return null;};
    if(data){const found=await same(library,data);if(found)return {state:'moved',item:describe(data),found};}
    // An item can be merged with another one or moved to another library. Items with the same title or DOI come first.
    const libraries=[library,...(await this.libraries()).map(l=>l.id).filter(l=>l!==library)];
    for(const lib of libraries)for(const q of [link.doi,link.title].filter(Boolean)){
      const rows=await this.ask(at(lib,'/items/top?limit=25&qmode=everything&q='+encodeURIComponent(q)),{missing:true})||[];
      for(const r of rows.slice(0,25)){if(!r.data||r.data.deleted)continue;const found=await same(lib,r.data);if(found)return {state:'moved',item:describe(r.data),found};}
    }
    return {state:data?'file-gone':'gone',...(data&&{item:describe(data)})};
  }
}
const people=d=>{const l=(d.creators||[]).filter(c=>c.creatorType==='author');return (l.length?l:d.creators||[]).map(c=>c.lastName||c.name||'').filter(Boolean);};
const year=d=>+(/\b(1[5-9]|20)\d\d\b/.exec(d.date||'')?.[0])||undefined;
export const doi=d=>/10\.\d{4,9}\/\S+/.exec(d.DOI||/^DOI:\s*(\S+)/im.exec(d.extra||'')?.[1]||'')?.[0].toLowerCase()||'';
export function describe(d){const a=people(d);return {key:d.key,title:d.title||d.filename||d.key,by:a.length>2?a[0]+' et al.':a.join(' & '),year:year(d),kind:d.itemType,doi:doi(d)};}
// The reference as text: authors (year). title. journal, volume(issue), pages. publisher. DOI.
export function source(d){
  const info=describe(d),names=(d.creators||[]).filter((c,_,l)=>c.creatorType==='author'||!l.some(x=>x.creatorType==='author')).map(c=>c.name||[c.lastName,(c.firstName||'').split(/[\s.-]+/).filter(Boolean).map(n=>n[0]+'.').join(' ')].filter(Boolean).join(', '));
  const where=[d.publicationTitle||d.bookTitle||d.proceedingsTitle||'',d.volume?d.volume+(d.issue?'('+d.issue+')':''):'',d.pages||''].filter(Boolean).join(', ');
  const text=[(names.length>7?names.slice(0,6).join('; ')+'; et al.':names.join('; '))+(info.year?' ('+info.year+')':''),info.title,where,d.publisher||d.institution||d.university||'',info.doi?'https://doi.org/'+info.doi:''].map(t=>t.trim().replace(/\.$/,'')).filter(Boolean).join('. ');
  const url=info.doi?'https://doi.org/'+info.doi:/^https?:\/\//i.test(d.url||'')?d.url:'';
  return {name:([info.by,info.year].filter(Boolean).join(' ')+(info.by||info.year?', ':'')+info.title).slice(0,200),textReference:text,...(info.year&&{year:info.year}),...(url&&{url})};
}
