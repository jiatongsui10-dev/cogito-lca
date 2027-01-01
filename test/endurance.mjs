// Load test of the whole program: edits, calculations, simulations, imports, exports, backups, idle time, sleep and wake, and sudden ends.
// node test/endurance.mjs <folder> [hours] [number that sets the order of the steps]. Everything the program confirmed is written down here and looked up again. A crash or a lost change fails the test.
// Every line of <folder>/endurance.jsonl is one round. On Windows there is no sleep and wake, because a program cannot be paused from outside there.
import {execFileSync,spawn} from 'node:child_process';import {appendFileSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync,existsSync} from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {client} from './formats/client.mjs';
const [folder,hours=1,order=11]=process.argv.slice(2);if(!folder)throw Error('Name a folder');
const root=fileURLToPath(new URL('..',import.meta.url)),data=path.join(folder,'data'),log=path.join(folder,'endurance.jsonl'),windows=process.platform==='win32',length=hours*3600e3;mkdirSync(data,{recursive:true});
// Only the time in which the computer was awake counts. A gap between two looks is time asleep.
let active=0,slept=0,seen=Date.now();const look=()=>{const d=Date.now()-seen;seen+=d;if(d>60000)slept+=d;else active+=Math.max(0,d);return active;};setInterval(look,2000).unref();
const pause=ms=>new Promise(f=>setTimeout(f,ms)),problems=[],counts={},times={};let state=+order,p,c,expected=true,output='';
const random=()=>{state=state+0x6d2b79f5|0;let t=Math.imul(state^state>>>15,state|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;},pick=l=>l[Math.floor(random()*l.length)];
const problem=text=>{problems.push(text);console.log('PROBLEM '+text);};
async function begin(){
  expected=false;const mine=p=spawn(process.execPath,['--no-warnings','src/main.mjs'],{cwd:root,env:{...process.env,HOME:data,USERPROFILE:data,COGITO_LCA_DATA:data},stdio:['ignore','pipe','pipe']});
  mine.stderr.on('data',d=>{output=(output+d).slice(-4000);problem('The program wrote an error: '+String(d).slice(0,300));});
  mine.on('exit',(code,signal)=>{if(p===mine&&!expected)problem('The program ended by itself with '+(code??signal));});
  const url=new URL(await new Promise((ok,no)=>{let t='';mine.stdout.on('data',d=>{t+=d;const m=/http:\/\/\S+/.exec(t);if(m)ok(m[0]);});mine.on('exit',()=>no(Error('The program did not start: '+output)));}));
  c=client({port:url.port,secret:url.searchParams.get('key')});
}
const stop=signal=>new Promise(f=>{expected=true;p.once('exit',f);p.kill(signal);});
process.on('exit',()=>p?.kill('SIGKILL'));
// What was confirmed: the amount of one row of each process, and how many processes there must be.
const book=new Map();let made=0,processes=[];
const api=(m,a)=>c.api(m,a),system=async()=>(await api('list',{type:'ProductSystem'}))[Math.floor(random()*3)].id,row=o=>o.exchanges.find(e=>!e.isQuantitativeReference&&!e.amountFormula&&e.flow.flowType!=='ELEMENTARY_FLOW')||o.exchanges.find(e=>!e.isQuantitativeReference&&!e.amountFormula);
const run=async(kind,args)=>{const {id}=await api('runs.start',{kind,args});for(;;){const v=await api('runs.view',{id});if(v.state==='failed')throw Error(v.error);if(v.state==='done')return v.result;await pause(100);}};
const base=new Map();let open=null;
const steps={
  async edit(){const id=pick(processes),{object:o}=await api('get',{type:'Process',id}),e=row(o),was=e.amount;e.amount=+(was*(1+(random()-.5)*.02)).toPrecision(12);open={id,amount:e.amount};await api('save',{object:o,lastChange:o.lastChange});book.set(id,{at:e.internalId,amount:e.amount});open=null;},
  async create(){const {object:o}=await api('get',{type:'Process',id:pick(processes)});delete o['@id'];delete o.lastChange;o.name='Copy '+ ++made;const r=await api('save',{object:o}),e=row(r.object);book.set(r.object['@id'],{at:e.internalId,amount:e.amount});},
  async calculate(){const target={type:'ProductSystem',id:await system()},r=await api('calculate',{target,method:'case-method',regionalized:random()<.5});if(r.impacts.some(i=>!Number.isFinite(i.amount)))throw Error('a total is missing');const cat=r.impacts[0].id;await api('contributions',{result:r.id,category:cat,limit:20});await api('sankey',{result:r.id,category:cat});},
  async project(){const {object}=await api('get',{type:'Project',id:pick(['case-black-mass','case-routes'])});const r=await api('project.run',{object});if(r.variants.some(v=>v.status==='failed'))throw Error('a variant failed');},
  async simulate(){const r=await run('uncertainty',{target:{type:'ProductSystem',id:await system()},method:'case-method',runs:2000});if(r.runs!==2000||r.failed)throw Error(r.failed+' runs failed');},
  async stopped(){const {id}=await api('runs.start',{kind:'uncertainty',args:{target:{type:'ProductSystem',id:await system()},method:'case-method',runs:100000}});await pause(300);await api('runs.stop',{id});for(let v;(v=await api('runs.view',{id})).state==='running';)await pause(50);},
  async search(){for(const q of ['lithium','water','transport','sulf','x'])await api('find',{query:q});},
  async exchange(){const format=pick(['jsonld','jsonld','zolca']),file=path.join(folder,'pass.'+(format==='zolca'?'zolca':'zip'));writeFileSync(file,await c.take(format));const v=await c.send([file]),n=v.result.database;await api('calculate',{target:{type:'ProductSystem',id:await system()},method:'case-method'});await api('db.open',{name:'Load'});await api('db.remove',{name:n});},
  async merge(){const file=path.join(folder,'merge.zip');writeFileSync(file,await c.take('jsonld'));await c.send([file],{into:true});},
  async backup(){await api('backups.make',{name:'Load'});const b=await api('backups.list',{name:'Load'});for(const x of b.rows.filter(x=>x.kind==='own').slice(3))await api('backups.remove',{name:'Load',file:x.file});},
  async restore(){const b=(await api('backups.list',{name:'Load'})).rows[0];if(!b)return;await api('backups.restore',{name:'Load',file:b.file,to:'Restored'});if((await api('list',{type:'Process'})).length<base.get('processes'))throw Error('the backup lacks processes');await api('db.open',{name:'Load'});await api('db.remove',{name:'Restored'});},
  async copy(){await api('db.copy',{name:'Load',to:'Twin'});await api('db.remove',{name:'Twin'});},
  async compact(){await api('db.compact',{name:'Load'});},
  async refuse(){const {object:o}=await api('get',{type:'Process',id:pick(processes)});const e=row(o);e.amountFormula='1 / unknown_x';await api('save',{object:o,lastChange:o.lastChange}).then(()=>{throw Error('a bad formula was saved');},()=>{});},
  async together(){const id=await system();await Promise.all([api('calculate',{target:{type:'ProductSystem',id},method:'case-method'}),steps.search(),steps.edit(),api('state')]);},
  async idle(){await pause(5000+random()*15000);},
  async sleep(){if(windows)return;const s=steps.calculate();s.catch(()=>{});p.kill('SIGSTOP');await pause(5000+random()*25000);p.kill('SIGCONT');
    // The program drops connections that were idle for long. A browser then asks again, and so does this.
    await s.catch(e=>{if(e.message!=='fetch failed')throw e;return steps.calculate();});},
  async restart(){await stop('SIGTERM');await begin();},
  async kill(){const s=steps.edit().catch(()=>{});await pause(random()*40);await stop('SIGKILL');await s;await begin();await verify();}
};
const weights={edit:30,create:4,calculate:14,project:5,simulate:3,stopped:2,search:5,exchange:2,merge:1,backup:2,restore:1,copy:1,compact:1,refuse:2,together:6,idle:6,sleep:1,restart:.5,kill:.7},total=Object.values(weights).reduce((a,b)=>a+b);
const choose=()=>{let x=random()*total;for(const [k,w] of Object.entries(weights))if((x-=w)<0)return k;return 'edit';};
async function verify(){
  for(const [id,x] of book){
    const o=(await api('get',{type:'Process',id}).catch(()=>null))?.object,now=o?.exchanges.find(e=>e.internalId===x.at)?.amount;if(now===x.amount)continue;
    // An edit that was under way at a sudden end may be saved although the answer never came. Any other difference is a loss.
    if(!(open?.id===id&&open.amount===now))problem('Lost: '+id+' has '+now+' instead of '+x.amount);book.set(id,{at:x.at,amount:now});
  }
  open=null;const n=(await api('list',{type:'Process'})).length,due=base.get('processes')+made;if(n!==due){problem(n+' processes instead of '+due);made=n-base.get('processes');}
}
const use=()=>{if(windows)try{return {memory:Math.round(+execFileSync('tasklist',['/FI','PID eq '+p.pid,'/FO','CSV','/NH'],{encoding:'utf8',windowsHide:true}).split('","').at(-1).replace(/\D/g,'')/1024)};}catch{return {};}try{const s=readFileSync('/proc/'+p.pid+'/status','utf8');return {memory:Math.round(+/VmRSS:\s+(\d+)/.exec(s)[1]/1024),threads:+/Threads:\s+(\d+)/.exec(s)[1],handles:readdirSync('/proc/'+p.pid+'/fd').length};}catch{return {};}};
if(existsSync(path.join(data,'databases')))throw Error('Use an empty folder');
await begin();await api('db.create',{name:'Load',content:'cases'});await api('operations',{operations:[{op:'create_flow',name:'Marker',flowType:'product',property:'Mass'}]});processes=(await api('list',{type:'Process'})).map(x=>x.id);
processes=(await Promise.all(processes.map(async id=>row((await api('get',{type:'Process',id})).object)?id:null))).filter(Boolean);base.set('processes',(await api('list',{type:'Process'})).length);
const machine=os.cpus()[0].model+', '+os.cpus().length+' cores, '+Math.round(os.totalmem()/1e9)+' GB, '+os.type()+' '+os.release()+', Node '+process.versions.node;console.log(machine);appendFileSync(log,JSON.stringify({machine,at:new Date().toISOString(),hours:+hours,order:+order})+'\n');
for(let round=1;look()<length;round++){
  for(let i=0;i<60&&look()<length;i++){
    const k=choose(),t=performance.now();try{await steps[k]();}catch(e){
      problem(k+' in step '+(i+1)+' of round '+round+': '+e.message);if(p.exitCode!==null||p.signalCode)await begin();
      // A step that broke off may have left another database open. The check needs the right one.
      await api('db.open',{name:'Load'}).catch(e=>problem('back to the database: '+e.message));for(const name of ['Restored','Twin'])await api('db.remove',{name}).catch(()=>{});
    }
    counts[k]=(counts[k]||0)+1;const ms=performance.now()-t;(times[k]??=[]).push(ms);if(times[k].length>4000)times[k].shift();
  }
  await verify().catch(e=>problem('verify: '+e.message));
  const line={round,minutes:Math.round(look()/6e4*10)/10,...use(),steps:Object.values(counts).reduce((a,b)=>a+b,0),confirmed:book.size,problems:problems.length};appendFileSync(log,JSON.stringify(line)+'\n');console.log(JSON.stringify(line));
}
const at=(l,q)=>Math.round(l.slice().sort((a,b)=>a-b)[Math.floor(q*(l.length-1))]);
const last={finished:new Date().toISOString(),hours:Math.round(look()/36e3)/100,asleep:Math.round(slept/36e3)/100,counts,times:Object.fromEntries(Object.entries(times).map(([k,l])=>[k,{median:at(l,.5),p95:at(l,.95),longest:at(l,1)}])),problems};
appendFileSync(log,JSON.stringify(last)+'\n');console.log((problems.length?'FAIL ':'PASS ')+last.hours+' hours awake, '+(last.asleep?last.asleep+' hours asleep left out, ':'')+Object.values(counts).reduce((a,b)=>a+b,0)+' steps, '+problems.length+' problems');
expected=true;p.kill();for(const f of ['pass.zip','pass.zolca','merge.zip'])rmSync(path.join(folder,f),{force:true});process.exit(problems.length?1:0);
