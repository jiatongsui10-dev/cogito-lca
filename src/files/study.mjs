import {createHash} from 'node:crypto';
import JSZip from 'jszip';
import {folders} from '../core/store.mjs';
import {Engine} from '../core/engine.mjs';
import {automatic,withLinks} from '../core/links.mjs';
import {invalid} from '../core/errors.mjs';

// A package with one project and what it needs, so that others can calculate it again. It is an openLCA JSON-LD package with a list of its contents.
function* references(v){
  if(Array.isArray(v)){for(const x of v)yield* references(x);return;}
  if(!v||typeof v!=='object')return;
  if(v['@id']&&Object.hasOwn(folders,v['@type']||''))yield v['@type']+'|'+v['@id'];
  for(const x of Object.values(v))if(x&&typeof x==='object')yield* references(x);
}
export function contents(store,id){
  const project=store.need('Project',id),{complete}=withLinks(store),engine=new Engine(store),systems=new Map(),used=new Set(),found=new Map();
  // Only processes the systems really use belong to the study, not every supplier that is named somewhere.
  const system=id=>{
    if(systems.has(id))return;const old=store.get('ProductSystem',id);if(!old)return;
    let o=automatic(old)?complete(old):old;if(automatic(old)&&o.processLinks?.length){o={...o,linking:'given'};delete o.overrides;delete o.linksDigest;}
    systems.set(id,o);const list=automatic(o)?engine.links(id).nodes.map(n=>({type:n.type,id:n.process})):[...(o.processes||[]).map(p=>({type:p['@type'],id:p['@id']})),...(o.processLinks||[]).map(l=>({type:l.provider['@type'],id:l.provider['@id']})),{type:'Process',id:o.refProcess['@id']}];
    for(const n of list)if(n.type==='ProductSystem')system(n.id);else used.add(n.type+'|'+n.id);
  };
  for(const v of project.variants||[])system(v.productSystem?.['@id']);
  const queue=['Project|'+id,...[...systems.keys()].map(k=>'ProductSystem|'+k),...used,...store.all('Parameter').filter(p=>p.parameterScope!=='PROCESS_SCOPE').map(p=>'Parameter|'+p['@id'])],seen=new Set(queue);
  for(let i=0;i<queue.length;i++){
    const at=queue[i].indexOf('|'),type=queue[i].slice(0,at),key=queue[i].slice(at+1),o=type==='ProductSystem'?systems.get(key):store.get(type,key);if(!o)continue;
    found.set(queue[i],o);
    for(const r of references(o))if(!seen.has(r)&&(!/^(Process|ProductSystem|Result)\|/.test(r))){seen.add(r);queue.push(r);}
  }
  return found;
}
const top=o=>(o.category||'').split('/')[0];
export function overview(store,id){
  const all=[...contents(store,id).values()],by=new Map();
  for(const o of all)if(o['@type']==='Process')by.set(top(o),(by.get(top(o))||0)+1);
  return {objects:all.length,folders:[...by].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count)};
}
export async function writeStudy(store,{id,leave=[],software=''}){
  const all=contents(store,id),zip=new JSZip(),left=new Set(leave),out=o=>o['@type']==='Process'&&left.has(top(o)),list=[];
  if(!all.size)throw invalid('This project is empty');
  // Flows that only left-out processes use go with them. Whoever has the background database has them too.
  const kept=left.size?new Set():null;
  if(kept){const start=[...all.values()].filter(o=>o['@type']!=='Process'&&['Project','ProductSystem','ImpactMethod','Parameter','Result'].includes(o['@type'])||o['@type']==='Process'&&!out(o));for(const o of start)kept.add(o['@type']+'|'+o['@id']);
    for(let i=0;i<start.length;i++)for(const r of references(start[i]))if(!kept.has(r)&&all.has(r)&&!out(all.get(r))){kept.add(r);start.push(all.get(r));}}
  zip.file('olca-schema.json','{"version":2}');zip.file('openlca.json','{"schemaVersion":2}');
  for(const [key,o] of all){
    const text=JSON.stringify(o),included=!kept||kept.has(key);list.push({type:o['@type'],id:o['@id'],name:o.name,version:o.version||'',sha256:createHash('sha256').update(text).digest('hex'),included});
    if(included)zip.file(folders[o['@type']]+'/'+o['@id']+'.json',text);
  }
  zip.file('study.json',JSON.stringify({format:'cogito-lca-study',version:1,software,project:id,name:all.get('Project|'+id).name,created:new Date().toISOString(),dataSets:list},null,1));
  zip.file('README.txt','This package holds the study "'+all.get('Project|'+id).name+'".\r\n\r\nOpen it in Cogito LCA, open the project and choose "Compare with the recorded result".\r\n'+(kept?'Some data sets are not included, for example because of their licence. study.json lists them. Add this package to a database that has them.\r\n':'')+'The files are openLCA 2 JSON-LD, so openLCA can read them too.\r\n');
  return {data:await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}),included:list.filter(x=>x.included).length,left:list.filter(x=>!x.included).length};
}
