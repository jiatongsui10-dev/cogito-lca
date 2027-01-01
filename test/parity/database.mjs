// Compares a whole database, such as a licensed one, with openLCA's library. All files stay in the given folder.
// 1. node test/parity/database.mjs <database.sqlite> <folder> <words of the method>[|<words of another method>] [number of processes] [process ID …]
//    Options anywhere: --allocation=NONE|PHYSICAL|ECONOMIC|CAUSAL instead of the default of each process, --places for a regionalised calculation. Use a folder of its own for each choice.
// 2. java -cp <classes and libraries> Database <copy of the .zolca file> <folder>
// 3. node test/parity/database.mjs <folder>
import {mkdirSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {Store} from '../../src/core/store.mjs';
import {Engine} from '../../src/core/engine.mjs';
import {check,report} from './check.mjs';
const args=process.argv.slice(2),[from,...rest]=args.filter(a=>!a.startsWith('--')),allocation=args.find(a=>a.startsWith('--allocation='))?.slice(13)||'DEFAULT',regionalized=args.includes('--places');
if(!['DEFAULT','NONE','PHYSICAL','ECONOMIC','CAUSAL'].includes(allocation))throw Error('Unknown allocation '+allocation);
if(statSync(from).isDirectory()){
  const read=n=>readFileSync(path.join(from,n),'utf8').split('\n').filter(Boolean).map(l=>{const f=l.split('\t'),v=f.pop();return [f.join(' '),+v];});
  const ours=read('ours.tsv'),theirs=read('theirs.tsv');let bad=false;
  // Impacts must agree in every category, however small. A flow that is rounding noise next to the largest one of its process says nothing.
  for(const [name,limit,optional] of [['impact',1e-6],['flow',1e-6,true]]){
    const own=list=>list.filter(([k])=>k.split(' ')[1]===name),kind=k=>k.split(' ').slice(1).join(' ');
    // openLCA's solver can leave 1e-18 where a process is not needed at all. Such a value counts as the zero it stands for, if it is below 1e-12 of the largest one of its category.
    const most=new Map(),mine=new Map(own(ours));for(const [k,v] of mine)most.set(kind(k),Math.max(most.get(kind(k))||0,Math.abs(v)));let noise=0;
    const clean=own(theirs).map(([k,v])=>name==='impact'&&v&&mine.get(k)===0&&Math.abs(v)<=1e-12*most.get(kind(k))?(noise++,[k,0]):[k,v]);if(noise)console.log('  '+noise+' times rounding noise of openLCA instead of zero');
    const r=check(own(ours),clean,{limit,floor:1e-300,optional:()=>!!optional});
    console.log(report(from,name,r,[]));bad||=!r.ok;
    const by=[1e-12,1e-10,1e-8,1e-6].map(t=>r.rows.filter(x=>x.relative<=t).length+' within '+t);console.log('  '+by.join(', '));
    for(const x of r.rows.filter(x=>x.problem).slice(0,12))console.log('  '+x.problem+': '+x.key+(x.relative===undefined?'':' (relative difference '+x.relative.toExponential(1)+')'));
  }
  process.exitCode=bad?1:0;
}else{
  const [dir,words,count=20,...ids]=rest,s=new Store(from),e=new Engine(s),out=[];mkdirSync(dir,{recursive:true});
  const methods=words.split('|').map(w=>{const m=s.list('ImpactMethod',{query:w});if(!m.length)throw Error('No method matches '+w);const best=m.find(x=>x.name===w)||m.sort((a,b)=>a.name.length-b.name.length)[0];console.log('method',best.name);return best.id;});
  const all=s.list('Process').map(p=>p.id).sort(),picked=[...new Set([...ids,...Array.from({length:+count},(_,i)=>all[Math.floor((i+.5)*all.length/count)])])];let failed=0;
  for(const id of picked)for(const [k,method] of methods.entries())try{
    const t=performance.now(),r=e.calculate({target:{type:'Process',id},method,allocation,regionalized});
    for(const i of r.impacts)out.push([id,'impact',method,i.id,i.amount??NaN].join('\t'));
    const sum=new Map();if(!k)for(const f of r.inventory)sum.set(f.id,(sum.get(f.id)||0)+f.amount);for(const [f,v] of sum)out.push([id,'flow','-',f,v].join('\t'));
    console.log(r.check.processes+' processes, '+r.check.links+' links, '+Math.round(performance.now()-t)+' ms, '+r.check.solver+', residual '+r.check.residual.toExponential(1)+', gap '+r.check.gap.toExponential(1)+(r.warnings.length?', '+r.warnings.map(w=>w.code+' '+w.count).join(', '):''));
  }catch(x){failed++;console.log('FAILED '+id+': '+x.message);}
  writeFileSync(path.join(dir,'settings.txt'),allocation+' '+regionalized);writeFileSync(path.join(dir,'ours.tsv'),out.join('\n')+'\n');console.log(picked.length+' processes, '+failed+' failed, '+out.length+' values');s.close();
}
