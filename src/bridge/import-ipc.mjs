import {invalid} from '../core/errors.mjs';
import {folders} from '../core/store.mjs';

// Copies chosen objects, and everything they refer to, from a database that is open in openLCA 2.
export function client(port){
  if(!Number.isInteger(port)||port<1024||port>65535)throw invalid('The port must lie between 1024 and 65535');
  let seq=0;
  return async(method,params)=>{
    const id=++seq;let data;
    try{
      const res=await fetch('http://127.0.0.1:'+port+'/',{method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),
        headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
      if(!res.ok)throw Error();
      data=await res.json();
    }catch{throw invalid('Cannot reach openLCA. Open a database there, start the IPC server and check the port.');}
    if(data?.id!==id)throw invalid('openLCA sent an unexpected answer');
    if(data.error)throw invalid('openLCA: '+data.error.message);
    return data.result;
  };
}
const list=async(rpc,type)=>{
  const rows=await rpc('data/get/descriptors',{'@type':type});
  if(!Array.isArray(rows))throw invalid('openLCA sent an unexpected answer');
  return rows.map(r=>({id:r['@id'],name:r.name||r['@id'],category:r.category||'',location:r.location})).sort((a,b)=>a.name.localeCompare(b.name));
};
export async function remoteList(port){
  const rpc=client(port);
  return {systems:await list(rpc,'ProductSystem'),processes:await list(rpc,'Process'),methods:await list(rpc,'ImpactMethod')};
}
// Contacts and sources are named in the data but are not needed for a calculation.
const follow=new Set(Object.keys(folders).filter(t=>!['Project','Result','Epd','Source','Actor','DQSystem','SocialIndicator'].includes(t)));
export function references(value,out=[]){
  if(Array.isArray(value))for(const v of value)references(v,out);
  else if(value&&typeof value==='object'){
    if(follow.has(value['@type'])&&typeof value['@id']==='string')out.push([value['@type'],value['@id']]);
    for(const v of Object.values(value))references(v,out);
  }
  return out;
}
export async function remoteFetch(port,roots,progress=()=>{},signal){
  const rpc=client(port),seen=new Set(),queue=[],objects=[];
  const add=(type,id)=>{const key=type+'|'+id;if(!seen.has(key)){seen.add(key);queue.push([type,id]);}};
  for(const r of roots){if(!follow.has(r.type))throw invalid('Choose systems, processes or methods');add(r.type,r.id);}
  while(queue.length){
    signal?.throwIfAborted();
    if(seen.size>200000)throw invalid('This selection is too large to copy over IPC. Export it from openLCA as JSON-LD instead.');
    for(const o of await Promise.all(queue.splice(0,4).map(([type,id])=>rpc('data/get',{'@type':type,'@id':id})))){
      if(!o?.['@id'])continue;
      objects.push(o);for(const [type,id] of references(o))add(type,id);
    }
    progress(objects.length,seen.size);
  }
  return objects;
}
