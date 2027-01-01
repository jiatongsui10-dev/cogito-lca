// The failures of the roadmap (8.2): each one is refused in plain words or marked as incomplete, and never gives a number as if all were well.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from '../src/server.mjs';
import {client} from './formats/client.mjs';

async function setup(t){
  const dir=mkdtempSync(path.join(tmpdir(),'lca-refusals-')),app=await startServer({dir});t.after(()=>app.close());const c=client(app),{api}=c;await api('db.create',{name:'R',content:'cases'});
  const id=async(type,query)=>(await api('list',{type,query}))[0].id,get=async(type,query)=>(await api('get',{type,id:await id(type,query)})).object,save=object=>api('save',{object,lastChange:object.lastChange||''});
  const calculate=async(more={})=>api('calculate',{target:{type:'ProductSystem',id:await id('ProductSystem','salt lake')},method:'case-method',...more});
  return {...c,dir,id,get,save,calculate};
}
const code=(r,c)=>r.warnings.some(w=>w.code===c);
test('a missing impact category is named and has no number',async t=>{
  const {api,calculate,dir}=await setup(t),whole=await calculate();
  await assert.rejects(api('remove',{type:'ImpactCategory',id:'case-gwp'}),/used by/i);
  const db=new DatabaseSync(path.join(dir,'databases','R.sqlite'));db.prepare("DELETE FROM objects WHERE id='case-gwp'").run();db.close();await api('db.open',{name:'R'});
  const r=await calculate(),lost=r.impacts.find(i=>i.id==='case-gwp');assert.ok(!lost||lost.amount===null&&lost.status!=='valid');assert.equal(r.impacts.filter(i=>i.amount!==null).length,whole.impacts.length-1);assert.ok(r.warnings.length>whole.warnings.length||lost?.status!=='valid');
});
test('a unit that does not fit the flow is refused',async t=>{
  const {api,id,get,save}=await setup(t),process=await id('Process','Soda ash');
  await assert.rejects(api('operations',{operations:[{op:'add_exchange',process,flow:'Diesel',amount:1,unit:'kWh',input:true,source:'user'}]}),/Unit "kWh" does not fit flow "Diesel"/);
  const p=await get('Process','Soda ash'),heat=p.exchanges.find(e=>/Heat/.test(e.flow.name)),kg=p.exchanges.find(e=>e.isQuantitativeReference);heat.unit=kg.unit;await assert.rejects(save(p),/unit/i);
});
test('a broken link makes the result incomplete and names the flow',async t=>{
  const {api,id,calculate,dir}=await setup(t),soda=await id('Process','Soda ash'),whole=await calculate();assert.ok(!code(whole,'unlinked'));
  const db=new DatabaseSync(path.join(dir,'databases','R.sqlite'));db.prepare('DELETE FROM objects WHERE id=?').run(soda);db.close();await api('db.open',{name:'R'});
  const r=await calculate(),named=r.warnings.find(w=>/Soda ash/.test(w.text));assert.ok(named,'the flow is named');assert.ok(r.impacts[0].amount<whole.impacts[0].amount);assert.notEqual(r.status,'valid');
});
test('a formula that cannot be read is refused with its place',async t=>{
  const {get,save}=await setup(t);
  for(const bad of ['2 *','1 + unknown_name','(3','1 / 0']){const p=await get('Process','Brine pumping');p.exchanges.find(e=>e.amountFormula).amountFormula=bad;await assert.rejects(save(p),e=>{assert.ok(e.message.length>8);return true;},bad);}
});
test('a loop that needs more than it makes has no solution',async t=>{
  const {api,id,calculate}=await setup(t),process=await id('Process','grid mix');await api('operations',{operations:[{op:'add_exchange',process,flow:'Electricity, medium voltage',amount:.96,unit:'kWh',input:true,provider:process,source:'user'}]});
  await assert.rejects(calculate(),/solution/i);
});
test('a damaged package opens nothing and leaves nothing',async t=>{
  const {api,send,take,dir}=await setup(t),good=await take('jsonld');
  for(const [name,data] of [['cut.zip',good.subarray(0,good.length>>1)],['empty.zip',Buffer.alloc(0)],['text.zip',Buffer.from('not a package')]]){const f=path.join(dir,name);writeFileSync(f,data);await assert.rejects(send([f]),e=>{assert.ok(!/Unexpected error/.test(e.message),e.message);return true;});}
  assert.deepEqual((await api('state')).databases,['R']);assert.deepEqual(readdirSync(path.join(dir,'databases')).filter(f=>!/^R\.sqlite/.test(f)),[]);
});
test('a database locked by another program is refused, and works again afterwards',async t=>{
  const {save,get,dir}=await setup(t),p=await get('Process','Soda ash'),other=new DatabaseSync(path.join(dir,'databases','R.sqlite'));
  other.exec('BEGIN IMMEDIATE');p.description='changed';await assert.rejects(save(p),/Another program is using this database/);other.exec('ROLLBACK');other.close();
  await save(await get('Process','Soda ash').then(o=>({...o,description:'changed'})));assert.equal((await get('Process','Soda ash')).description,'changed');
});
test('a simulation stopped by the person says how many runs it has, and the next one starts',async t=>{
  const {api,id}=await setup(t),args={target:{type:'ProductSystem',id:await id('ProductSystem','black mass')},method:'case-method',runs:100000},until=async(r,ok)=>{for(;;){const v=await api('runs.view',{id:r});if(ok(v))return v;await new Promise(f=>setTimeout(f,20));}};
  const {id:r}=await api('runs.start',{kind:'uncertainty',args});await until(r,v=>v.done>0||v.state!=='running');await api('runs.stop',{id:r});const v=await until(r,v=>v.state!=='running');
  assert.equal(v.state,'done');assert.ok(v.result.runs>0&&v.result.runs<100000);assert.equal(v.result.requested,100000);
  const {id:n}=await api('runs.start',{kind:'uncertainty',args:{...args,runs:50}});assert.equal((await until(n,v=>v.state!=='running')).result.runs,50);
});
