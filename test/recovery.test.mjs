// Drills: what is left after a crash, a damaged file, a full disk or a broken-off step. The service runs as a program of its own and is killed.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import {DatabaseSync} from 'node:sqlite';
import {startServer} from '../src/server.mjs';import {Store,format} from '../src/core/store.mjs';import {explain} from '../src/core/backup.mjs';
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'recovery-')),main=path.join(import.meta.dirname,'../src/main.mjs'),wait=ms=>new Promise(r=>setTimeout(r,ms));
const caller=(port,key)=>async(m,a={},headers={})=>{const r=await fetch('http://127.0.0.1:'+port+(m.startsWith('/')?m:'/api/'+m),{method:'POST',headers:{'X-Key':key,...headers},body:Buffer.isBuffer(a)?a:JSON.stringify(a)}),j=await r.json();if(!r.ok)throw Error(j.error);return j;};
const alive=new Set();process.on('exit',()=>{for(const p of alive)p.kill('SIGKILL');});test.after(()=>{for(const p of alive)p.kill('SIGKILL');});
async function program(dir){
  const p=spawn(process.execPath,['--no-warnings',main],{env:{...process.env,COGITO_LCA_DATA:dir,COGITO_LCA_PORT:'0'},stdio:['ignore','pipe','ignore']});alive.add(p);const url=await new Promise((ok,no)=>{p.once('exit',()=>no(Error('did not start')));p.stdout.on('data',d=>{const m=/http\S+/.exec(d);if(m)ok(new URL(m[0]));});});
  return {call:caller(url.port,url.searchParams.get('key')),kill:()=>new Promise(r=>{p.once('exit',r);p.kill('SIGKILL');})};
}
const sound=f=>{const d=new DatabaseSync(f);try{return Object.values(d.prepare('PRAGMA integrity_check').get())[0];}finally{d.close();}},flow=(i,name='Flow '+i)=>({object:{'@type':'Parameter',name,parameterScope:'GLOBAL_SCOPE',isInputParameter:true,value:i,'@id':'p'+i}});

test('killed while saving: everything confirmed is there, and nothing half',async t=>{
  const dir=temp();t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}));let first=await program(dir);await first.call('db.create',{name:'Work',content:'demo'});let n=0;
  for(let round=0;round<4;round++){
    const confirmed=[];let on=true;const writer=(async()=>{while(on){const i=n++;try{await first.call('operations',{operations:[{op:'create_flow',key:'a',name:'k_'+i,flowType:'product'},{op:'create_flow',key:'b',name:'m_'+i,flowType:'product'}]});confirmed.push(i);}catch{return;}}})();
    for(let k=0;k<2000&&confirmed.length<3;k++)await wait(10);await wait(20+round*70);await first.kill();on=false;await writer;assert.ok(confirmed.length>2,'saved '+confirmed.length);assert.equal(sound(path.join(dir,'databases/Work.sqlite')),'ok');
    first=await program(dir);const have=new Set((await first.call('list',{type:'Flow'})).map(p=>p.name));for(const i of confirmed)assert.ok(have.has('k_'+i)&&have.has('m_'+i),'lost '+i);
    for(const x of have)if(/^k_/.test(x))assert.ok(have.has('m_'+x.slice(2)),'half of '+x);
  }
  // Killed while a large file is read into the open database.
  await first.kill();
});
test('killed during an import, a new database or a backup: no half database and no half backup',async t=>{
  const dir=temp();t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}));const {default:JSZip}=await import('jszip'),zip=new JSZip();for(let i=0;i<60000;i++)zip.file('parameters/q'+i+'.json',JSON.stringify({'@type':'Parameter','@id':'q'+i,name:'q'+i,parameterScope:'GLOBAL_SCOPE',isInputParameter:true,value:i,description:'x'.repeat(300)}));
  const data=await zip.generateAsync({type:'nodebuffer'});let p=await program(dir);await p.call('db.create',{name:'Work',content:'demo'});await p.call('operations',{operations:[{op:'create_flow',key:'a',name:'mine',flowType:'product'}]});
  for(const into of [true,false]){
    const {id}=await p.call('file.start');await p.call('/file?id='+id,data,{'X-Name':'big.zip'});await p.call('file.open',{id,into,mode:'keep'});let seen;for(let i=0;i<200;i++){seen=await p.call('file.view',{id});if(seen.done>2000||seen.state!=='running')break;await wait(10);}
    assert.equal(seen.state,'running');await p.kill();p=await program(dir);const s=await p.call('state');assert.deepEqual(s.databases,['Work']);assert.equal(s.database,'Work');assert.equal(s.counts.Parameter||0,0);
  }
  assert.ok(!fs.existsSync(path.join(dir,'temp')));
  assert.deepEqual((await p.call('backups.list',{name:'Work'})).rows.map(r=>r.kind),['import']);
  p.call('backups.make',{name:'Work'}).catch(()=>{});await wait(15);await p.kill();fs.writeFileSync(path.join(dir,'databases/Half.part'),'x');fs.writeFileSync(path.join(dir,'backups/Work/20260101T000000000_1_own.sqlite.part'),'x');
  p=await program(dir);assert.deepEqual((await p.call('state')).databases,['Work']);assert.ok(!fs.existsSync(path.join(dir,'databases/Half.part')));assert.ok(!fs.readdirSync(path.join(dir,'backups/Work')).some(f=>f.endsWith('.part')));
  for(const b of (await p.call('backups.list',{name:'Work'})).rows)assert.equal(sound(path.join(dir,'backups/Work',b.file)),'ok');await p.kill();
});
test('a damaged database is named, the others open, and a backup brings the work back',async t=>{
  const dir=temp();let s=await startServer({dir}),call=caller(s.port,s.secret);t.after(async()=>{await s.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});});
  await call('db.create',{name:'Good',content:'demo'});await call('db.create',{name:'Bad',content:'demo'});const total=async()=>(await call('calculate',{target:{type:'ProductSystem',id:(await call('list',{type:'ProductSystem'}))[0].id},method:'demo-indicators'})).impacts.map(i=>i.amount),before=await total();
  await call('operations',{operations:[{op:'create_flow',key:'a',name:'mine',flowType:'product'}]});await call('backups.make',{name:'Bad'});await s.close();
  const f=path.join(dir,'databases/Bad.sqlite'),raw=fs.readFileSync(f);
  // The start of the file, a part in the middle, and a file that ends too early.
  for(const [what,data] of [['start',Buffer.concat([Buffer.alloc(4096,7),raw.subarray(4096)])],['cut',raw.subarray(0,Math.floor(raw.length/3))],['text',Buffer.from('This is no database')]]){
    for(const x of ['-wal','-shm'])fs.rmSync(f+x,{force:true});fs.writeFileSync(f,data);s=await startServer({dir});call=caller(s.port,s.secret);const st=await call('state');
    if(what!=='cut'){assert.equal(st.database,'');assert.equal(st.broken.name,'Bad',what);assert.match(st.broken.error,/damaged/);await assert.rejects(call('db.open',{name:'Bad'}),/"Bad" is damaged/);}
    else await assert.rejects((async()=>{await call('db.open',{name:'Bad'});for(const k of ['Flow','Process','Parameter','UnitGroup','ImpactMethod'])for(const r of await call('list',{type:k}))await call('get',{type:k,id:r.id});})(),/damaged/);
    await call('db.open',{name:'Good'});assert.deepEqual(await total(),before);
    if(what==='cut')await assert.rejects(call('backups.make',{name:'Bad'}),/damaged/);
    const [b]=(await call('backups.list',{name:'Bad'})).rows,to='Back '+what;await call('backups.restore',{name:'Bad',file:b.file,to});const now=await call('state');assert.equal(now.database,to);assert.equal(now.broken,null);assert.deepEqual(await total(),before);assert.ok((await call('list',{type:'Flow'})).find(p=>p.name==='mine'));
    // Its history came along, so the last step can still be taken back.
    await call('undo',{batch:(await call('history'))[0].id});assert.ok(!(await call('list',{type:'Flow'})).some(p=>p.name==='mine'));await call('db.open',{name:'Good'});if(what!=='text'){const set=JSON.parse(fs.readFileSync(path.join(dir,'settings.json')));set.database='Bad';fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify(set));await s.close();}
  }
});
test('a full disk refuses the change and keeps the database',()=>{
  const f=path.join(temp(),'a.sqlite'),s=new Store(f),add=(i,size)=>s.commit('x','person',[{type:'Parameter',id:'p'+i,object:{...flow(i).object,description:'x'.repeat(size)}}]);add(1,10);const pages=s.db.prepare('PRAGMA page_count').get().page_count;s.db.exec('PRAGMA max_page_count='+(pages+3));
  let error;try{add(2,1e5);}catch(e){error=explain(e,'a');}assert.match(error?.message||'',/not enough free disk space/);assert.equal(error.statusCode,400);assert.equal(s.get('Parameter','p2'),null);assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM batches').get().n,1);
  s.db.exec('PRAGMA max_page_count=1000000');add(2,1e5);assert.ok(s.get('Parameter','p2'));s.close();assert.equal(sound(f),'ok');
});
test('a database from a newer version stays as it is',()=>{
  const f=path.join(temp(),'a.sqlite');new Store(f).close();const d=new DatabaseSync(f);assert.equal(d.prepare('PRAGMA user_version').get().user_version,format);d.exec('PRAGMA user_version=99');d.close();const hash=fs.readFileSync(f).toString('base64');assert.throws(()=>new Store(f),/newer version/);assert.equal(fs.readFileSync(f).toString('base64'),hash);
});
test('daily backups: only after edits, the last seven stay, own ones are not touched',async t=>{
  const dir=temp(),s=await startServer({dir}),call=caller(s.port,s.secret);t.after(async()=>{await s.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});});await call('db.create',{name:'A',content:'demo'});const rows=async()=>(await call('backups.list',{name:'A'})).rows,edit=i=>call('operations',{operations:[{op:'create_flow',key:'a',name:'e'+i,flowType:'product'}]});
  const older=()=>{for(const f of fs.readdirSync(path.join(dir,'backups/A')))if(/_daily/.test(f)){const d=new Date(Date.parse(f.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3}).*/,'$1-$2-$3T$4:$5:$6.$7Z'))-864e5).toISOString().replace(/[-:.Z]/g,'');fs.renameSync(path.join(dir,'backups/A',f),path.join(dir,'backups/A',d+f.slice(18)));}};
  await s.daily();assert.equal((await rows()).length,0);await edit(0);await call('backups.make',{name:'A'});await s.daily();assert.equal((await rows()).length,1);
  fs.rmSync(path.join(dir,'backups/A',(await rows())[0].file));for(let i=1;i<=9;i++){await edit(i);await s.daily();await s.daily();older();}let r=await rows();assert.equal(r.filter(b=>b.kind==='daily').length,7);await s.daily();assert.equal((await rows()).length,7);
  await call('backups.make',{name:'A'});await call('backups.daily',{on:false});await edit(20);older();await s.daily();assert.equal((await rows()).length,8);
  await call('db.rename',{name:'A',to:'B'});assert.equal((await call('backups.list',{name:'B'})).rows.length,8);await assert.rejects(call('backups.restore',{name:'B',file:'../../settings.json',to:'C'}),/no longer exists/);await call('db.remove',{name:'B'});assert.ok(!fs.existsSync(path.join(dir,'backups/B')));
});
