// What an acceptance stands for: the exact content of the program and of its checks.
import {createHash} from 'node:crypto';import {existsSync,readFileSync,readdirSync} from 'node:fs';import path from 'node:path';
const parts=['src','web','desktop','converter','test','package.json','package-lock.json','LICENSE'],out=new Set(['converter/cache','converter/dist']);
export function fingerprint(root){
  const h=createHash('sha256'),walk=rel=>{
    if(out.has(rel))return;const full=path.join(root,rel);if(!existsSync(full))return;
    const list=(()=>{try{return readdirSync(full,{withFileTypes:true});}catch(e){if(e.code!=='ENOTDIR'&&e.code!=='ENOENT')throw e;return null;}})();
    if(list)for(const n of list.map(d=>d.name).sort())walk(rel+'/'+n);
    else{const data=readFileSync(full);h.update(rel+'\0'+data.length+'\0');h.update(data);}
  };
  for(const p of parts)walk(p);return h.digest('hex');
}
export const file=(root,key)=>path.join(root,'acceptance',key.slice(0,16)+'.json');
export function accepted(root){
  const key=fingerprint(root),f=file(root,key);
  if(!existsSync(f))return {ok:false,why:'This state of the program has not been accepted.'};
  const r=JSON.parse(readFileSync(f,'utf8'));
  return r.source===key&&r.verdict==='VERIFIED'?{ok:true,record:r}:{ok:false,why:'The acceptance of this state ended with '+r.verdict+'.'};
}
