// Compares two lists of [key, value] strictly. Every key must be on both sides once, and every value must be a finite number.
// Only a key that "optional" accepts may be on one side alone, and only if its value is zero.
// On its own it compares ours.tsv with theirs.tsv and writes check.csv, check.json and check.txt: node test/parity/check.mjs <folder>
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export function check(ours,theirs,{limit=1e-8,floor=1e-9,optional=()=>false}={}){
  const rows=[],index=list=>{const m=new Map();for(const [k,v] of list){if(m.has(k))rows.push({key:k,ours:v,theirs:m.get(k),problem:'duplicate'});m.set(k,v);}return m;},a=index(ours),b=index(theirs);
  for(const key of new Set([...a.keys(),...b.keys()])){
    const x=a.get(key),y=b.get(key),row={key,ours:x,theirs:y,problem:''};rows.push(row);
    const one=x===undefined?y:y===undefined?x:null;
    if(one!==null){if(!Number.isFinite(one)||!optional(key)||Math.abs(one)>1e-12)row.problem=x===undefined?'only in openLCA':'only in ours';continue;}
    if(!Number.isFinite(x)||!Number.isFinite(y)){row.problem='not a number';continue;}
    row.relative=Math.abs(x-y)/Math.max(floor,Math.abs(x),Math.abs(y));if(row.relative>limit)row.problem='differs';
  }
  const compared=rows.filter(r=>r.relative!==undefined),failed=rows.filter(r=>r.problem);
  return {ok:compared.length>0&&!failed.length,compared:compared.length,failed:failed.length,worst:compared.reduce((m,r)=>Math.max(m,r.relative),0),limit,rows};
}
export const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
export function report(dir,name,result,inputs){
  const {rows,...head}=result,text=(result.ok?'PASS':'FAIL')+' '+name+': '+head.compared+' values compared, '+head.failed+' problems, largest relative difference '+head.worst;
  const sources=Object.fromEntries(inputs.filter(f=>existsSync(f)).map(f=>[path.basename(f),digest(f)]));
  writeFileSync(path.join(dir,name+'.csv'),['key,ours,openLCA,relative difference,problem',...rows.map(r=>['"'+String(r.key).replaceAll('"','""')+'"',r.ours??'',r.theirs??'',r.relative??'',r.problem].join(','))].join('\n'));
  writeFileSync(path.join(dir,name+'.json'),JSON.stringify({name,...head,inputs:sources,problems:rows.filter(r=>r.problem).slice(0,200)},null,1));
  writeFileSync(path.join(dir,name+'.txt'),[text,...rows.filter(r=>r.problem).slice(0,20).map(r=>'  '+r.problem+': '+r.key+' ours='+r.ours+' openLCA='+r.theirs),...Object.entries(sources).map(([f,d])=>'  sha256 '+d+' '+f)].join('\n')+'\n');
  return text;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const dir=process.argv[2],file=n=>path.join(dir,n),read=n=>readFileSync(file(n),'utf8').split('\n').filter(Boolean).map(l=>{const f=l.split('\t'),v=f.pop();return [f.join(' '),v.trim()===''?NaN:+v];});
  const r=check(read('ours.tsv'),read('theirs.tsv'),{optional:k=>/ (flow|direct|upstream|place|tag|link|dq|cost) /.test(k)});
  report(dir,'check',r,['data.zip','ours.tsv','theirs.tsv'].map(file));console.log(readFileSync(file('check.txt'),'utf8').trimEnd());process.exitCode=r.ok?0:1;
}
