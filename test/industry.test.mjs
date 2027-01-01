import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {startServer} from '../src/server.mjs';
import {readSheet} from '../src/files/sheet.mjs';

async function setup(t){
  const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-ind-'))});t.after(()=>app.close());
  const api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};await api('db.create',{name:'d',content:'demo'});
  return {api,get:async(type,id)=>(await api('get',{type,id})).object};
}
const flowSheet=JSON.stringify({HSCSimFlowsheet:{info:{processname:'Leaching'},input_streams:[{name:'Black mass',unit:'t/h',value:2,type:'raw material'},{name:'Power',unit:'kW',value:150},{name:'Odd',unit:'zz/h',value:1},{name:'No value',unit:'t/h'}],
  output_streams:[{name:'Leach solution',unit:'t/h',value:9,type:'main product'},{name:'Residue',unit:'t/h',value:.5}]}});

test('a flow sheet of HSC Sim becomes a process, and its flows are found again',async t=>{
  const {api,get}=await setup(t),r=await api('hsc.read',{text:flowSheet});assert.equal(r.skipped,1);assert.deepEqual(r.streams.map(s=>s.unit),['t','kWh','zz','t','t']);
  // UUID.nameUUIDFromBytes("hsc/stream/black mass/t/h") in Java
  assert.equal(r.streams[0].id,'914a8737-bbdd-38c2-aab6-96f5ef509da8');
  const made=await api('hsc.create',{name:r.name,streams:r.streams}),p=await get('Process',made.id);assert.equal(made.flows,5);
  assert.deepEqual(p.exchanges.map(e=>[e.isInput,e.amount,e.unit.name,e.flowProperty.name]),[[true,2,'t','Mass'],[true,150,'kWh','Energy'],[true,1,'zz','Quantity of zz'],[false,9,'t','Mass'],[false,.5,'t','Mass']]);
  assert.equal(p.exchanges.find(e=>e.isQuantitativeReference).flow.name,'Leach solution');
  await api('save',{object:p,lastChange:p.lastChange||''});
  // Again: the same flows. With a mapping: another flow and a factor.
  const again=await api('hsc.read',{text:flowSheet});assert.ok(again.streams.every(s=>s.flow===s.id));assert.equal((await api('hsc.create',{name:'Again',streams:again.streams})).flows,0);
  await assert.rejects(api('hsc.create',{name:'x',streams:again.streams.map(s=>({...s,main:false}))}),/main product/);
  await assert.rejects(api('hsc.create',{name:'x',streams:again.streams.map((s,i)=>i===0?{...s,flow:again.streams[1].flow}:s)}),/not measured in t/);
  await api('undo',{batch:made.batch}).catch(()=>{});await assert.rejects(api('hsc.read',{text:'{}'}),/not a flow sheet/);
});
test('a flow mapping turns streams into other flows',async t=>{
  const {api,get}=await setup(t),flow=(await api('list',{type:'Flow'})).find(f=>f.flowType==='PRODUCT_FLOW'&&f.unit==='kg'),r=await api('hsc.read',{text:flowSheet}),list=await api('mapping.read',{rows:[[r.streams[0].id,flow.id,'1000']]});
  const m=await api('hsc.read',{text:flowSheet,mapping:list});assert.equal(m.streams[0].flow,flow.id);const p=await get('Process',(await api('hsc.create',{name:'M',streams:m.streams})).id);assert.deepEqual([p.exchanges[0].amount,p.exchanges[0].unit.name],[2000,'kg']);
});
test('the table for One Click LCA',async t=>{
  const {api,get}=await setup(t),system=await get('ProductSystem',(await api('list',{type:'ProductSystem'}))[0].id),p=await get('Process',system.refProcess['@id']),inputs=[];for(const e of p.exchanges)if(e.isInput&&(await get('Flow',e.flow['@id'])).flowType==='PRODUCT_FLOW')inputs.push(e);
  const id=inputs[0].defaultProvider?.['@id']||inputs[0].flow['@id'],r=await api('oneclick',{ids:[p['@id']],mapping:[{from:id,to:'EPD-7'}]}),[data,info]=await readSheet(Buffer.from(r.data,'base64'));
  assert.equal(data.name,'DATA');assert.equal(data.rows[0].length,32);assert.equal(data.rows.length,2+r.rows);assert.ok(r.left.emissions>0);
  const row=data.rows.find(x=>x[2]==='EPD-7');assert.equal(row[3],inputs[0].amount);assert.equal(row[6],inputs[0].amount);assert.equal(row[4],inputs[0].unit.name);assert.equal(info.rows[0][1],'PRODUCT_UNIT_DECLARED');assert.ok(info.rows[1][2]>0);
  const all=(await api('list',{type:'Process'})).slice(0,3).map(x=>x.id),z=await JSZip.loadAsync(Buffer.from((await api('oneclick',{ids:all})).data,'base64'));assert.equal(Object.keys(z.files).length,3);
});
