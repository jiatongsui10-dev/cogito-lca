// Calculates processes and product systems of a real database and checks what must hold for each of them. Works on a copy that the acceptance made.
// Usage: node test/accept/database.mjs <copy.sqlite> [number of targets]. Prints counts only, no content of the database.
import {Store} from '../../src/core/store.mjs';import {Engine} from '../../src/core/engine.mjs';import {processes} from '../../src/core/analysis.mjs';
const [file,count=20]=process.argv.slice(2),s=new Store(file),e=new Engine(s),spread=(l,n)=>l.length<=n?l:Array.from({length:n},(_,i)=>l[Math.floor((i+.5)*l.length/n)]);
const methods=s.list('ImpactMethod').map(m=>m.id),targets=[...spread(s.list('ProductSystem'),+count).map(x=>({type:'ProductSystem',id:x.id})),...spread(s.list('Process'),+count).map(x=>({type:'Process',id:x.id}))];
if(!methods.length||!targets.length){console.log('INCONCLUSIVE: the database holds no impact method or nothing to calculate');process.exit(2);}
// The method with the most categories that have a result says most.
const near=(a,b)=>Math.abs(a-b)<=1e-7*Math.max(Math.abs(a),Math.abs(b),1e-300),seen={},why={};let bad=0,values=0;
for(const [n,target] of targets.entries()){
  const method=methods[n%methods.length];
  try{
    const one=e.calculate({target,method}),two=e.calculate({target,method,amount:one.amount*2});seen[one.status]=(seen[one.status]||0)+1;for(const w of one.warnings)why[w.code]=(why[w.code]||0)+1;
    for(const [k,i] of one.impacts.entries()){
      if(i.amount===null)continue;values++;
      if(!near(i.amount*2,two.impacts[k].amount)){bad++;console.log('target '+n+', category '+k+': twice the amount is not twice the result');}
      if(k<3){const rows=processes(e,{result:one.id,category:i.id,limit:1e9}).rows,sum=rows.reduce((a,r)=>a+r.direct,0),size=rows.reduce((a,r)=>a+Math.abs(r.direct),0);if(Math.abs(sum-i.amount)>1e-9*size){bad++;console.log('target '+n+', category '+k+': the processes do not add up to the result');}}
    }
  }catch(x){if(!x.statusCode)throw x;seen.refused=(seen.refused||0)+1;}
}
s.close();const text=o=>Object.entries(o).map(([k,v])=>v+' '+k).join(', ')||'none';
if(!values){console.log('INCONCLUSIVE: nothing could be calculated ('+text(seen)+')');process.exit(2);}
console.log(targets.length+' models calculated: '+text(seen)+'. Warnings: '+text(why)+'. '+values+' values checked, '+bad+' wrong');process.exitCode=bad?1:0;
