// Product systems with very many links: what stands beside them stays quick to find, and older files give the same results.
import fs from 'node:fs';import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/core/store.mjs';import {Engine} from '../src/core/engine.mjs';import {demo} from '../src/core/sample.mjs';import {complete} from '../src/core/model.mjs';import {startServer} from '../src/server.mjs';import {client} from './formats/client.mjs';
const method='demo-indicators',ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name});
// Windows refuses to delete a file that is open, so what is open closes first.
function folder(t,close){const dir=mkdtempSync(path.join(tmpdir(),'cogito-large-'));t.after(async()=>{await close();rmSync(dir,{recursive:true,force:true,maxRetries:5});});return dir;}
// The table as it was up to 0.18.0.
function old(file){const db=new DatabaseSync(file);db.exec(`CREATE TABLE objects(type TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,category TEXT NOT NULL DEFAULT '',extra TEXT NOT NULL DEFAULT '',json TEXT NOT NULL,PRIMARY KEY(type,id)) WITHOUT ROWID;CREATE INDEX by_name ON objects(type,name);CREATE INDEX by_category ON objects(type,category,name,id,extra)`);db.close();return file;}
// Fixed links, as a system from openLCA has them. Links for other processes do no harm, and make it large.
function fixed(s,id,more=0){
  const e=new Engine(s),auto=s.all('ProductSystem')[0],o={...auto,'@id':id,name:id,linking:'given',processes:[auto.refProcess],processLinks:[]};const r=complete(e,o,{linking:'PREFER',preferred:'UNIT_PROCESS',cutoff:0});
  o.processLinks=[...r.links,...Array.from({length:more},(_,i)=>({...r.links[0],process:{'@type':'Process','@id':'elsewhere-'+i,name:'A process of another system'}}))];o.processes.push(...r.processes);s.write(o);s.bump();return o;
}
const impacts=(e,id)=>e.calculate({target:{type:'ProductSystem',id},method}).impacts.map(i=>i.amount);

test('a huge product system does not slow down the search for other objects',t=>{
  const s=new Store(path.join(folder(t,()=>s.close()),'a.db'));demo(s);const auto=impacts(new Engine(s),s.all('ProductSystem')[0]['@id']);const big=fixed(s,'big',20000);for(let i=0;i<60;i++)s.write({...big,'@id':'big'+i});
  const mass=s.list('FlowProperty').find(p=>p.name==='Mass').id,start=performance.now();for(let i=0;i<500;i++)assert.equal(s.referenceUnit(mass).name,'kg');
  // It takes about 5 ms. Where the large texts are read along, it took 640 ms on the same computer.
  const took=performance.now()-start;assert.ok(took<250,took+' ms');const e=new Engine(s);for(const id of ['big','big7'])impacts(e,id).forEach((v,k)=>assert.ok(Math.abs(v-auto[k])<=1e-12*Math.abs(auto[k]),v+' ≠ '+auto[k]));
});
test('systems leave the memory and come back with the same result, and an edited one counts at once',t=>{
  const s=new Store(path.join(folder(t,()=>s.close()),'a.db'));demo(s);const names=['s1','s2','s3','s4'];for(const n of names)fixed(s,n,20000);
  const e=new Engine(s);e.most=50000;const first=impacts(e,'s1'),seen=()=>[...e.kinds.get('ProductSystem').values()].reduce((n,x)=>n+(x?.suppliers.count||0),0);for(const n of names){assert.deepEqual(impacts(e,n),first);assert.ok(seen()<=5e4);}assert.deepEqual(impacts(e,'s1'),first);
  const o=s.get('ProductSystem','s1');o.processLinks=o.processLinks.slice(1,2);s.commit('Test','person',[{type:'ProductSystem',id:'s1',object:o}]);assert.notDeepEqual(impacts(e,'s1'),first);
});
test('a database of an older version works as it is, and compacting brings it into the present form',async t=>{
  const dir=folder(t,()=>app?.close());let app;app=await startServer({dir});const {api}=client(app);await api('db.create',{name:'New',content:'demo'});await api('db.create',{name:'Other',content:'nothing'});
  const made=path.join(dir,'databases','Old.sqlite'),s=new Store(old(made));demo(s);fixed(s,'fixed');const before=impacts(new Engine(s),'fixed'),rows=s.db.prepare('SELECT * FROM objects ORDER BY type,id').all();s.close();
  const layout=()=>{const db=new DatabaseSync(made,{readOnly:true});try{return {old:/WITHOUT ROWID/.test(db.prepare("SELECT sql FROM sqlite_master WHERE name='objects'").get().sql),sound:db.prepare('PRAGMA integrity_check').get().integrity_check,rows:db.prepare('SELECT * FROM objects ORDER BY type,id').all(),indexes:db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='objects' AND sql IS NOT NULL ORDER BY name").all().map(r=>r.name)};}finally{db.close();}};
  const total=async()=>(await api('calculate',{target:{type:'ProductSystem',id:'fixed'},method})).impacts.map(i=>i.amount);
  await api('db.open',{name:'Old'});assert.deepEqual(await total(),before);assert.ok(layout().old);
  await api('db.compact',{name:'Old'});const now=layout();assert.ok(!now.old);assert.equal(now.sound,'ok');assert.deepEqual(now.rows,rows);assert.deepEqual(now.indexes,['by_category','by_name']);assert.deepEqual(await total(),before);
  await api('operations',{operations:[{op:'create_flow',key:'a',name:'mine',flowType:'product'}]});assert.ok((await api('list',{type:'Flow'})).some(f=>f.name==='mine'));
});
test('an older database stays whole when compacting breaks off halfway, and the next attempt succeeds',t=>{
  const s=new Store(old(path.join(folder(t,()=>s.close()),'a.db')));demo(s);const rows=()=>s.db.prepare('SELECT * FROM objects ORDER BY type,id').all(),before=rows(),real=s.transaction;let n=0;
  s.transaction=fn=>{if(++n===2)throw Error('disk full');return real.call(s,fn);};assert.throws(()=>s.renew(),/disk full/);s.transaction=real;
  assert.deepEqual(rows(),before);assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='fresh_objects'").get().n,0);
  // What a power cut leaves behind must not stand in the way.
  s.db.exec('CREATE TABLE fresh_objects(x)');assert.ok(s.renew());assert.deepEqual(rows(),before);assert.ok(!s.renew());
});
test('compacting does not start without enough free disk space',async t=>{
  let app;const dir=folder(t,()=>app?.close());app=await startServer({dir});const {api}=client(app);await api('db.create',{name:'New',content:'demo'});
  const size=(await api('db.details'))[0].size,real=fs.statfsSync;t.after(()=>{fs.statfsSync=real;});
  fs.statfsSync=()=>({bavail:size*2,bsize:1});await assert.rejects(api('db.compact',{name:'New'}),/not enough free disk space/);
  fs.statfsSync=real;assert.ok((await api('db.compact',{name:'New'})).after>0);
});
