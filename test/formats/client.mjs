import {openAsBlob} from 'node:fs';
import path from 'node:path';
// Sends files to a running app the way the window does.
export function client(app){
  const raw=(p,body,headers={})=>fetch('http://127.0.0.1:'+app.port+p,{method:'POST',headers:{'X-Key':app.secret,...headers},body});
  const api=async(m,a={})=>{const r=await raw('/api/'+m,JSON.stringify(a)),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  const wait=async(id,seen=()=>{})=>{for(;;){const v=await api('file.view',{id});seen(v);if(v.state==='failed')throw Error(v.error);if(v.state==='done')return v;await new Promise(f=>setTimeout(f,100));}};
  const send=async(files,options={},seen)=>{
    const {id}=await api('file.start');
    for(const f of files){const r=await raw('/file?id='+id,await openAsBlob(f),{'X-Name':encodeURIComponent(path.basename(f))});if(!r.ok)throw Error((await r.json()).error);}
    await api('file.open',{id,...options});return wait(id,seen);
  };
  const take=async format=>{const {id}=await api('file.export',{format});await wait(id);const r=await fetch('http://127.0.0.1:'+app.port+'/download?id='+id);if(!r.ok)throw Error('download '+r.status);return Buffer.from(await r.arrayBuffer());};
  return {raw,api,wait,send,take};
}
