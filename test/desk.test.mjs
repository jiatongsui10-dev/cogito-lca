import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';import {once} from 'node:events';import {Worker} from 'node:worker_threads';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {Store} from '../src/core/store.mjs';
import {Desk} from '../src/core/desk.mjs';
import {demo} from '../src/core/sample.mjs';

async function setup(t){
  const dir=mkdtempSync(path.join(tmpdir(),'lca-desk-')),app=await startServer({dir});t.after(()=>app.close());
  const api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  await api('db.create',{name:'d',content:'demo'});const [p]=await api('list',{type:'Process',query:'boiler'}),[m]=await api('list',{type:'ImpactMethod'});
  return {dir,api,setup:{target:{type:'Process',id:p.id},method:m.id}};
}
test('a calculation next to the app sees every edit, and its results answer later questions',async t=>{
  const {api,setup:s}=await setup(t),a=await api('calculate',s),category=a.impacts.find(i=>i.amount).id;
  const {object:o}=await api('get',s.target);for(const e of o.exchanges)if(!e.isQuantitativeReference){e.amount*=2;delete e.amountFormula;}
  await api('save',{object:o,expected:o.lastChange||''});const b=await api('calculate',s);
  assert.ok(Math.abs(b.impacts[0].amount-a.impacts[0].amount)>1e-9);assert.ok(b.revision>a.revision);
  const [x,y]=await Promise.all([a,b].map(r=>api('contributions',{result:r.id,category})));
  assert.ok(Math.abs(x.total-a.impacts.find(i=>i.id===category).amount)<1e-9);assert.ok(Math.abs(y.total-b.impacts.find(i=>i.id===category).amount)<1e-9);
  await api('undo',{batch:(await api('history'))[0].id});assert.equal((await api('calculate',s)).impacts[0].amount,a.impacts[0].amount);
  assert.ok((await api('scenario.save',{setup:s,name:'kept'})).id);assert.equal((await api('scenario.list')).length,1);
  await assert.rejects(api('contributions',{result:'x',category}),/no longer in memory/);
});
test('a database can be copied, compacted, renamed and deleted while calculations run',async t=>{
  const {dir,api,setup:s}=await setup(t),file=n=>path.join(dir,'databases',n+'.sqlite'),before=(await api('calculate',s)).impacts;
  const [,,c]=await Promise.all([api('calculate',s),api('list',{type:'Flow'}),api('db.copy',{name:'d',to:'e'})]);assert.deepEqual(c.databases,['d','e']);assert.ok(!existsSync(file('e')+'.part'));
  await assert.rejects(api('db.copy',{name:'d',to:'E'}),/already exists/);
  const [r]=await Promise.all([api('db.compact',{name:'d'}),assert.rejects(api('db.compact',{name:'e'}),/copied or compacted/)]);assert.ok(r.after>0);
  await api('db.compact',{name:'e'});await api('db.open',{name:'e'});assert.deepEqual((await api('calculate',s)).impacts,before);
  const late=api('calculate',s).then(()=>'',e=>e.message);await api('db.rename',{name:'e',to:'f'});assert.match(await late,/^$|closed|open/i);
  assert.deepEqual((await api('calculate',s)).impacts,before);await api('db.remove',{name:'f'});assert.ok(!existsSync(file('f')));await assert.rejects(api('calculate',s),/Open or create/);
});
test('a change in the middle of a question is answered from the new state',async t=>{
  const f=path.join(mkdtempSync(path.join(tmpdir(),'lca-desk-')),'x.sqlite'),s=new Store(f);demo(s);const desk=s.desk=new Desk(s);t.after(async()=>{await desk.close();s.close();});
  const p=s.list('Process',{query:'boiler'})[0].id,m=s.list('ImpactMethod')[0].id,args={target:{type:'Process',id:p},method:m};await desk.ask('calculate',args);
  for(let i=0;i<20;i++){
    const answer=desk.ask('calculate',args);await null;await null;const o=s.need('Process',p);o.exchanges.find(e=>!e.isQuantitativeReference&&!e.amountFormula).amount*=1.01;s.commit('x','person',[{type:'Process',id:p,object:o}]);
    await answer;const r=await desk.ask('calculate',args);assert.equal(r.revision,s.revision);
    const alone=new Desk(s),fresh=await alone.ask('calculate',args);await alone.close();assert.deepEqual(r.impacts,fresh.impacts);
  }
});
test('opening waits for a moment when the file is still being closed',async t=>{
  const file=path.join(mkdtempSync(path.join(tmpdir(),'lca-desk-')),'x.sqlite');new Store(file).close();
  const holder=new Worker(`const {parentPort,workerData}=require('node:worker_threads'),db=new (require('node:sqlite').DatabaseSync)(workerData);db.exec('PRAGMA locking_mode=EXCLUSIVE;BEGIN EXCLUSIVE');parentPort.postMessage('held');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,600);db.exec('COMMIT');db.close();`,{eval:true,workerData:file});
  t.after(()=>holder.terminate());await once(holder,'message');const from=performance.now();new Store(file).close();assert.ok(performance.now()-from>200);
});
