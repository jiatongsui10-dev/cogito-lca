import {readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {writeXmile} from '../core/xmile.mjs';

// What openLCA keeps in files beside its tables: attached files of sources, positions in the diagrams of product systems, and system dynamics models.
const W=196,H=52,GAP=14,num=Number.isFinite,far=2147483647,round=Math.round;
export function readDiagram(data,system){
  const root=system.refProcess?.['@id'],in_=new Set([root,...(system.processes||[]).map(p=>p['@id'])]),placed=x=>x&&num(x.x)&&num(x.y)&&x.x!==far&&x.y!==far;
  const all=(Array.isArray(data?.nodes)?data.nodes:[]).filter(n=>placed(n)&&in_.has(n.id)),notes=(Array.isArray(data?.['sticky-notes'])?data['sticky-notes']:[]).filter(placed);
  if(!all.length&&!notes.length)return null;
  // openLCA's boxes are 250 wide. The reference process stays where this program puts it. Boxes are of one size here, so all distances grow until none covers another.
  const at=all.find(n=>n.id===root)||all[0]||notes[0];let scale=1/1.3;
  if(all.length<=600)for(let i=0;i<all.length;i++)for(let j=0;j<i;j++){const dx=Math.abs(all[i].x-all[j].x),dy=Math.abs(all[i].y-all[j].y),need=Math.min(dx?(W+GAP)/dx:9,dy?(H+GAP)/dy:9);if(need>scale)scale=Math.min(3,need);}
  const place=n=>[round((n.x-at.x)*scale),round((n.y-at.y)*scale)];
  return {nodes:Object.fromEntries(all.map(n=>[n.id,place(n)])),...(notes.length&&{notes:notes.map((n,i)=>{const [x,y]=place(n);return {id:'note-'+(i+1),x,y,text:[n.title,n.content].map(t=>String(t||'').trim()).filter(Boolean).join('\n').slice(0,1000)};}).filter(n=>n.text)}),shown:all.map(n=>n.id)};
}
export function writeDiagram(system){
  const nodes=Object.entries(system.layout?.nodes||{}),notes=system.layout?.notes||[],root=system.refProcess?.['@id'];if(!nodes.length&&!notes.length)return null;
  if(root&&!nodes.some(([id])=>id===root))nodes.push([root,[0,0]]);
  const on=new Set(nodes.map(n=>n[0])),suppliers=new Map();for(const l of system.processLinks||[]){const p=l.process?.['@id'];if(on.has(p)){if(!suppliers.has(p))suppliers.set(p,[]);suppliers.get(p).push(l.provider?.['@id']);}}
  const box=(x,y)=>({x:round(x*1.3)+2000,y:round(y*1.3)+2000,width:250,minimized:true});
  return {nodes:nodes.map(([id,[x,y]])=>({id,...box(x,y),expandedLeft:(suppliers.get(id)||[]).every(s=>on.has(s)),expandedRight:true})),
    'sticky-notes':notes.map(n=>{const [title,...rest]=n.text.split('\n');return {title:title.slice(0,80),content:rest.length?rest.join('\n'):title.length>80?n.text:'',...box(n.x,n.y),minimized:false};})};
}
const plain=id=>/^[^/\\:*?"<>|\x00-\x1f]{1,120}$/.test(id)&&!/^\.+$/.test(id);
// Writes the list that the converter adds to a backup or package. Attached files are only part of it if the person wants so.
export function besides(store,folder,{format,files,complete}){
  const at=format==='zolca'?'_olca_/':'bin/',list=[];
  for(const s of store.all('ProductSystem')){const d=(s.layout?.nodes||s.layout?.notes)&&plain(s['@id'])&&writeDiagram(complete(s));if(d)list.push({path:at+'product_systems/'+s['@id']+'/layout.json',text:JSON.stringify(d)});}
  if(format==='zolca')for(const m of store.all('SdModel'))list.push({path:at+'sd-models/'+m['@id']+'/'+m.name.replace(/[<>:"/\\|?*]/g,'_').slice(0,200)+'.xmile',text:writeXmile(m)});
  let n=0;if(files)for(const {source} of store.db.prepare('SELECT source FROM files').all()){
    const f=plain(source)&&store.get('Source',source)&&store.attached(source,true);if(!f)continue;const own='attached-'+n++;writeFileSync(path.join(folder,own),f.data);list.push({path:at+'sources/'+source+'/'+fileName(f.name),file:own});
  }
  if(list.length)writeFileSync(path.join(folder,'beside.ndjson'),list.map(x=>JSON.stringify(x)).join('\n'));return n;
}
export const fileName=n=>path.basename(String(n).replace(/\\/g,'/')).replace(/[<>:"|?*\x00-\x1f]/g,'_').replace(/^\.+$/,'file')||'file';
// Takes over what the converter found. touched says whether the data set itself came from the file just read.
export function takeBeside(store,found,{folder,touched}){
  const out={files:0,diagrams:0,problems:[]},by=new Map();
  for(const d of found.layouts){if(!touched('ProductSystem',d.id))continue;const s=store.get('ProductSystem',d.id),layout=s&&readDiagram(d.data,s);if(layout){store.write({...s,layout});out.diagrams++;}}
  for(const f of found.files){if(!by.has(f.id))by.set(f.id,[]);by.get(f.id).push(f);}
  for(const [id,list] of by){
    const s=store.get('Source',id),old=s&&store.attached(id);if(!s||old&&!touched('Source',id))continue;
    const main=list.find(f=>f.name===s.externalFile)||list[0],data=readFileSync(path.join(folder,main.path));
    if(data.length>1e9){out.problems.push(['An attached file is too large and was left out: '+main.name,1]);continue;}
    store.attach(id,{name:fileName(main.name).slice(-200),data});out.files++;if(list.length>1)out.problems.push(['A source has several files here, and one can be kept: '+s.name+', kept '+main.name,1]);
  }
  const gone=store.all('Source').filter(s=>s.externalFile&&touched('Source',s['@id'])&&!store.attached(s['@id']));
  if(gone.length)out.problems.push(['Sources name a file that was not with the data. Attach it yourself if you need it. For example: '+gone.slice(0,5).map(s=>s.name+', '+s.externalFile).join('; '),gone.length]);
  return out;
}
