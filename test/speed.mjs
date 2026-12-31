// Measures the speed targets of release 1.0 on the database of scale.mjs: node test/scale.mjs <folder> 60000, then node test/speed.mjs <folder> [part].
// Parts: search, inventory, large, simulation, stop. Prints the machine first, because the numbers mean nothing without it.
import os from 'node:os';import {readFileSync,statSync} from 'node:fs';import path from 'node:path';
import {startServer} from '../src/server.mjs';import {client} from './formats/client.mjs';
const [dir,part]=process.argv.slice(2),want=n=>!part||part===n;let failed=0;
const id=(k,i)=>k+'0000000-0000-4000-8000-'+String(i).padStart(12,'0'),ms=async run=>{const t=performance.now(),r=await run();return [performance.now()-t,r];},pause=t=>new Promise(f=>setTimeout(f,t));
const verdict=(ok,text)=>{if(!ok)failed++;console.log((ok?'PASS ':'FAIL ')+text);},at=(l,q)=>l.slice().sort((a,b)=>a-b)[Math.ceil(q*l.length)-1];
// The peak since the start of the program, which on Linux the system keeps.
const peak=()=>{try{return Math.round(+/VmHWM:\s+(\d+)/.exec(readFileSync('/proc/self/status','utf8'))[1]/1024);}catch{return Math.round(process.memoryUsage().rss/1e6);}};
console.log(os.cpus()[0].model+', '+os.cpus().length+' cores, '+Math.round(os.totalmem()/1e9)+' GB memory, '+os.type()+' '+os.release()+', Node '+process.versions.node+', database '+Math.round(statSync(path.join(dir,'databases','big.sqlite')).size/1e6)+' MB');
const app=await startServer({dir}),{api}=client(app);
try{
  const [opened]=await ms(()=>api('db.open',{name:'big'})),{counts}=await api('state');console.log('open: '+Math.round(opened)+' ms');
  const target={type:'ProductSystem',id:id('9',1)},ask={target,method:id('f',1)};
  if(want('search')){
    const n=Object.values(counts).reduce((a,b)=>a+(+b||0),0),words=['steel','copper','electricity','heat','transport','cement','nickel','lithium','wheat','plastic','paper','aluminium','glass','ammonia','diesel','timber'],acts=['production','market','treatment','processing','import'];
    const queries=Array.from({length:100},(_,i)=>i%4===3?String(1000+i*517):i%4===2?words[i%16].slice(0,4):acts[i%5]+' '+words[(i*7)%16]);
    for(const [what,call] of [['all kinds of data',q=>api('find',{query:q})],['processes',q=>api('list',{type:'Process',query:q,limit:200})]]){
      await call('warm').catch(e=>console.log(e.message));const took=[];for(const q of queries)took.push((await ms(()=>call(q)))[0]);
      verdict(at(took,.95)<=500,'search in '+n+' objects, '+what+': 95% of 100 searches within '+Math.round(at(took,.95))+' ms, median '+Math.round(at(took,.5))+' ms, longest '+Math.round(at(took,1))+' ms (target 500)');
    }
  }
  if(want('inventory')){
    const {object:p}=await api('get',{type:'Process',id:id('c',9)}),flows=await api('list',{type:'Flow',query:'Substance',limit:1000}),model=p.exchanges.find(e=>!e.isQuantitativeReference);
    const o={...p,'@id':undefined,name:'Long inventory '+Date.now(),lastChange:undefined,exchanges:[p.exchanges[0],...flows.map((f,i)=>({...model,internalId:i+2,isInput:false,defaultProvider:undefined,amount:i+1,uncertainty:undefined,flow:{'@type':'Flow','@id':f.id,name:f.name,flowType:'ELEMENTARY_FLOW'}}))]};
    const [write,{object:saved}]=await ms(()=>api('save',{object:o}));saved.exchanges[500].amount=12345;saved.exchanges.splice(700,1);
    await api('save',{object:saved,lastChange:saved.lastChange});const {object:back}=await api('get',{type:'Process',id:saved['@id']});
    verdict(back.exchanges.length===1000&&back.exchanges.every((e,i)=>e.flow['@id']===saved.exchanges[i].flow['@id']&&e.amount===saved.exchanges[i].amount),'inventory of 1,001 rows: one changed, one removed, 1,000 rows come back in the same order; saving takes '+Math.round(write)+' ms');
    await api('remove',{type:'Process',id:saved['@id']});
  }
  if(want('large')){
    const [first,r]=await ms(()=>api('calculate',ask)),[second]=await ms(()=>api('calculate',ask));
    verdict(r.check.processes>=10000&&r.status==='valid','system of '+r.check.processes+' processes and '+r.check.links+' links: first '+Math.round(first)+' ms, again '+Math.round(second)+' ms, '+r.check.solver+', residual '+r.check.residual.toExponential(1)+', peak memory '+peak()+' MB');
  }
  if(want('stop')){
    const run=await api('runs.start',{kind:'uncertainty',args:{...ask,category:id('e',0),runs:1000}});let v;
    for(let i=0;i<600;i++){await pause(100);v=await api('runs.view',{id:run.id});if(v.done>0||v.state!=='running')break;}
    const [took,end]=await ms(async()=>{await api('runs.stop',{id:run.id});for(;;){v=await api('runs.view',{id:run.id});if(v.state!=='running')return v;await pause(20);}});
    verdict(took<=1000&&end.state==='done','stop a simulation of the large system: over after '+Math.round(took)+' ms with '+(end.result?.runs??0)+' finished runs kept (target 1,000)');
  }
  if(want('simulation')){
    const name='Speed cases';if(!(await api('state')).databases.includes(name))await api('db.create',{name,content:'cases'});else await api('db.open',{name});
    const s=(await api('list',{type:'ProductSystem',query:'black mass'}))[0],args={target:{type:'ProductSystem',id:s.id},method:'case-method',regionalized:true,runs:10000};
    const go=async()=>{const {id:r}=await api('runs.start',{kind:'uncertainty',args});for(;;){const v=await api('runs.view',{id:r});if(v.state!=='running')return v;await pause(100);}};
    const [took,a]=await ms(go),b=await go();
    verdict(a.state==='done'&&a.result.runs===10000&&a.result.failed===0&&JSON.stringify(a.result)===JSON.stringify(b.result),'10,000 runs of the black mass case: '+Math.round(took)+' ms, '+a.result.runs+' finished, '+a.result.failed+' failed, the same seed gives the same result');
  }
}finally{app.close();}
console.log('peak memory '+peak()+' MB');process.exitCode=failed?1:0;
