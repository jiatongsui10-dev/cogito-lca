import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {readSheet} from '../src/files/sheet.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' ≠ '+b);
async function setup(t){
  const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-epd-'))});t.after(()=>app.close());
  const api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};await api('db.create',{name:'d',content:'demo'});
  const get=async(type,id)=>(await api('get',{type,id})).object,first=async type=>get(type,(await api('list',{type}))[0].id),save=async object=>(await api('save',{object,...(object['@id']&&{lastChange:object.lastChange||''})})).object,ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name});
  return {api,get,first,save,ref};
}

test('an EPD from analysis groups holds the values of the calculation',async t=>{
  const {api,get,first,save}=await setup(t),system=await first('ProductSystem'),method=await first('ImpactMethod'),process=(await api('list',{type:'Process'})).filter(p=>p.id!==system.refProcess['@id']);
  const calculate=async()=>api('calculate',{target:{type:'ProductSystem',id:system['@id']},method:method['@id'],amount:2});
  await assert.rejects(api('epd.create',{result:(await calculate()).id,name:'x'}),/no analysis groups/);
  await save({...system,analysisGroups:[{name:'A1',processes:process.slice(0,4).map(p=>({'@type':'Process','@id':p.id,name:p.name}))},{name:'A3',processes:[system.refProcess]}]});
  const r=await calculate(),made=await api('epd.create',{result:r.id,name:'Recycled battery'}),epd=await get('Epd',made.id),v=await api('epd.view',{object:epd});
  assert.deepEqual(v.modules.map(m=>m.name),['A1','A3']);assert.equal(v.rows.length,2);assert.deepEqual(v.problems,[]);assert.equal(epd.product.amount,2);
  for(const row of v.rows)near(row.values.reduce((a,b)=>a+b,0),r.impacts.find(i=>i.id===row.id).amount);
  // Results of an EPD cannot be deleted, and the whole EPD is one step in the history.
  await assert.rejects(api('remove',{type:'Result',id:epd.modules[0].result['@id']}),/used/);await api('undo',{batch:made.batch});assert.equal((await api('list',{type:'Result'})).length,0);
});

test('results and EPDs by hand: values, checks, mass and the workbook',async t=>{
  const {api,get,first,save,ref}=await setup(t),row=(await api('list',{type:'Flow'})).find(f=>f.flowType==='PRODUCT_FLOW'&&f.unit==='kg'),flow=await get('Flow',row.id),other=(await api('list',{type:'ImpactCategory'})),u=(await api('units',{flow:row.id})).find(x=>x.unit.name==='t');
  const result=(name,amount,values=other)=>({'@type':'Result',name,flowResults:[{isRefFlow:true,isInput:false,amount:1000,flow:ref(flow),...(({unit,flowProperty})=>({unit,flowProperty}))((u.reference,u))}].map(f=>({...f,amount:1})),impactResults:values.map(c=>({indicator:{'@type':'ImpactCategory','@id':c.id,name:c.name},amount}))});
  const a=await save(result('A',5)),b=await save(result('B',-2,other.slice(0,1))),actor=await save({'@type':'Actor',name:'Maker',city:'Changsha'}),pcr=await save({'@type':'Source',name:'PCR 1',year:2024});
  await assert.rejects(save(result('x','5')),/needs a number/);await assert.rejects(save({...result('x',1),flowResults:[]}),/one product/);await assert.rejects(save({...result('x',1),impactResults:[...a.impactResults,a.impactResults[0]]}),/listed twice/);
  const o={'@type':'Epd',name:'Declaration',product:{flow:ref(flow),amount:2,unit:u.unit,flowProperty:u.flowProperty},manufacturer:ref(actor),pcr:ref(pcr),epdType:'SPECIFIC_DATASET',validFrom:'2024-01-01',validUntil:'2025-01-01',registrationId:'R-1',
    modules:[{name:'C1',multiplier:1,result:ref(b)},{name:'A1A2A3',multiplier:3,result:ref(a)}]};
  await assert.rejects(save({...o,validUntil:'2023-01-01'}),/before it is published/);await assert.rejects(save({...o,modules:[o.modules[0],{...o.modules[0],name:'c1'}]}),/listed twice/);await assert.rejects(save({...o,product:{amount:1}}),/declared product/);await assert.rejects(save({...o,modules:[{name:'D'}]}),/not exist|gone|missing|Result/);
  const epd=await save(o),v=await api('epd.view',{object:epd});assert.deepEqual(v.rows.map(r=>r.values).sort((x,y)=>(x[1]??9)-(y[1]??9)),[[15,-2],[15,null]]);near(v.mass,2000);assert.deepEqual(v.problems.map(p=>p[0]).sort(),['expired','gap']);
  const book=Buffer.from((await api('epd.excel',{id:epd['@id']})).data,'base64'),sheets=(await readSheet(book,'x.xlsx')).sheets??await readSheet(book,'x.xlsx'),text=JSON.stringify(sheets);
  for(const s of ['EPD - Results','A1A2A3','Declaration owner / Manufacturer','Maker','PCR 1','specific dataset'])assert.ok(text.includes(s),s);
});
