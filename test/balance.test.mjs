import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {shares} from '../src/core/balance.mjs';

const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e*Math.max(1,Math.abs(b)),a+' ≠ '+b);
test('chemical formulas give the share of each element',()=>{
  near(shares('Li2CO3').Li,2*6.94/(2*6.94+12.011+3*15.999));near(shares('NiSO4·6H2O').Ni,58.693/(58.693+32.06+10*15.999+12*1.008));near(shares('NiSO4.6H2O').Ni,shares('NiSO4*6H2O').Ni);
  const n=shares('LiNi0.8Mn0.1Co0.1O2');near(n.Ni/n.Co,8*58.693/58.933);near(shares('Ca(OH)2').H,2*1.008/(40.078+2*17.007));near(shares('Li₂CO₃').Li,shares('Li2CO3').Li);
  for(const f of ['Li+','Ca2+','Co+2','Fe(III)','Cl-'])assert.equal(Object.values(shares(f))[0],1,f);
  near(shares('SO4-2').S,shares('SO42-').S);near(shares('SO4--').S,32.06/(32.06+4*15.999));near(shares('NH4+').N,14.007/(14.007+4*1.008));near(shares('CrO4^2-').Cr,51.996/(51.996+4*15.999));
  for(const f of ['','Xy2','Li2(CO3','12','mix'])assert.equal(shares(f),null,f);
});
async function setup(t){
  const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-balance-'))});t.after(()=>app.close());
  const api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  await api('db.create',{name:'B'});
  const flow=(key,name,flowType='product',property='Mass')=>({op:'create_flow',key,name,flowType,property}),row=(flow,amount,unit='kg',more={})=>({flow,amount,unit,source:'user',...more}),inp=(f,a,u,m)=>row(f,a,u,{input:true,...m});
  // Leaching feeds precipitation. 4 kg of liquor per kg of salt goes round inside.
  await api('operations',{operations:[flow('mass','Black mass'),flow('acid','Sulfuric acid'),flow('liquor','Liquor','product','Volume'),flow('salt','Mixed salt'),flow('back','Return liquor'),flow('power','Electricity','product','Energy'),flow('case','Casing','product','Number of items'),flow('slag','Residue','waste'),
    {op:'create_flow',key:'co',name:'Cobalt II',flowType:'elementary',category:'Elementary flows/Emission to water',property:'Mass'},
    {op:'create_process',key:'leach',name:'Leaching',reference:row('$liquor',10,'l'),exchanges:[inp('$mass',2),inp('$acid',1),inp('$back',4),inp('$power',3,'kWh'),row('$slag',.5),row('$co',.01)]},
    {op:'create_process',key:'fall',name:'Precipitation',reference:row('$salt',1),exchanges:[inp('$liquor',10,'l',{provider:'$leach'}),row('$back',4)]},
    {op:'create_system',key:'sys',name:'Recycling',process:'$fall'}]});
  const id=Object.fromEntries((await Promise.all(['Flow','Process','ProductSystem'].map(type=>api('list',{type})))).flat().map(r=>[r.name,r.id]));
  const get=async(type,name)=>(await api('get',{type,id:id[name]})).object,save=async object=>(await api('save',{object,lastChange:object.lastChange||''})).object;
  const compose=(name,composition)=>api('balance.flows',{items:[{id:id[name],composition}]}),run=(settings,type='ProductSystem',name='Recycling')=>api('balance.run',{type,id:id[name],settings:{elements:['Co','Ni'],...settings}});
  return {api,id,get,save,compose,run};
}
const of=(r,e)=>r.elements.find(x=>x.element===e);
test('a closed balance opens when a stream with cobalt is left out, and shows the process',async t=>{
  const {id,api,get,save,compose,run}=await setup(t),both=[{'@id':id.Leaching},{'@id':id.Precipitation}],set={processes:both};
  let r=await run(set);assert.equal(of(r,'Co').status,'unknown');assert.deepEqual(of(r,'Co').unknown,['Black mass','Sulfuric acid','Cobalt II','Mixed salt','Residue']);
  assert.deepEqual(r.flows.find(f=>f.name==='Cobalt II').suggested,{formula:'Co'});assert.equal(r.flows.find(f=>f.name==='Electricity').of,'none');
  // Cobalt: 2 kg × 10% = 0.2 kg in. 0.01 kg to water, 0.5 kg × 2% in the residue, 1 kg × 18% in the salt.
  await compose('Black mass',{moisture:20,basis:'dry',contents:[{element:'Co',value:12.5,unit:'%'},{element:'Ni',value:125,unit:'g/kg'}]});
  await compose('Residue',{others:'none',contents:[{element:'Co',value:20000,unit:'mg/kg'},{element:'Ni',value:4,unit:'%'}]});await compose('Mixed salt',{contents:[{element:'Co',value:18,unit:'%'},{element:'Ni',value:18,unit:'%'}]});
  await api('balance.flows',{items:['Cobalt II','Sulfuric acid'].map(n=>({id:id[n],suggested:true}))});
  r=await run(set);const co=of(r,'Co');near(co.input,.2);near(co.output,.2);near(co.residual,0,1e-12);assert.equal(co.status,'closed');near(co.recovery,.9);assert.equal(of(r,'Ni').status,'closed');
  assert.ok(!r.flows.some(f=>['Liquor'].includes(f.name)),'what stays inside is not listed');
  // The return liquor has no supplier link, so it crosses the boundary in both directions and needs a composition only for the check of each process.
  assert.equal(r.flows.filter(f=>f.name==='Return liquor').length,0,'"Return liquor" is linked inside');
  // Without the emission the balance no longer closes, and the leaching is named.
  await compose('Liquor',{contents:[{element:'Co',value:18,unit:'g/L'},{element:'Ni',value:18,unit:'g/L'}]});await compose('Return liquor',{others:'none'});
  r=await run(set);assert.deepEqual(r.processes.map(p=>p.status),[['closed','closed'],['closed','closed']]);
  const p=await get('Process','Leaching'),was=p.exchanges;p.exchanges=was.filter(e=>e.flow.name!=='Cobalt II');const cut=await save(p);
  r=await run(set);assert.equal(of(r,'Co').status,'open');near(of(r,'Co').residual,.01);near(of(r,'Co').relative,.05);assert.equal(r.processes[0].name,'Leaching');assert.deepEqual(r.processes.map(p=>p.status[0]),['open','closed']);
  assert.equal(of(await run({...set,relative:6}),'Co').status,'closed');assert.equal(of(await run({...set,absolute:.02}),'Co').status,'closed');
  // A change of stock explains the rest. A second loop inside changes nothing.
  const kg=(await api('units',{flow:id['Cobalt II']})).find(u=>u.unit.name==='kg');
  assert.equal(of(await run({...set,stock:[{flow:{'@id':id['Cobalt II']},amount:.01,...kg}]}),'Co').status,'closed');
  await save({...cut,exchanges:was});assert.equal(of(await run(set),'Co').status,'closed');
});
test('by-products that go round inside run once, and what is missing or left over crosses the boundary',async t=>{
  const {id,get,save,run}=await setup(t),set={processes:[{'@id':id.Leaching},{'@id':id.Precipitation}]},back=async kg=>{const p=await get('Process','Precipitation');p.exchanges.find(e=>e.flow.name==='Return liquor').amount=kg;await save(p);return (await run(set)).flows;};
  const amount=(l,n)=>{const f=l.find(f=>f.name===n);return f&&[f.input,f.amount];};
  for(const [kg,want] of [[4,undefined],[5,[false,1]],[3,[true,1]]]){const l=await back(kg);assert.deepEqual(amount(l,'Return liquor'),want);assert.deepEqual(amount(l,'Black mass'),[true,2]);assert.deepEqual(amount(l,'Residue'),[false,.5]);}
  // Only the precipitation: the liquor comes in, and all of the return liquor goes out.
  const l=(await run({})).flows;assert.deepEqual(amount(l,'Liquor').map(v=>typeof v==='number'?+v.toFixed(9):v),[true,.01]);assert.deepEqual(amount(l,'Return liquor'),[false,3]);
});
test('wet and dry amounts, a single process, recovery and empty denominators',async t=>{
  const {id,api,compose,run}=await setup(t),one=s=>run(s,'Process','Leaching'),mass=async c=>{await compose('Black mass',c);return of(await one({}),'Co');};
  const content=[{element:'Co',value:10,unit:'%'}];
  near((await mass({moisture:20,contents:content})).input,.16);near((await mass({moisture:20,basis:'wet',contents:content})).input,.2);near((await mass({moisture:20,amounts:'dry',contents:content})).input,.2);near((await mass({moisture:20,amounts:'dry',basis:'wet',contents:content})).input,.25);
  const r=await one({elements:['H2O','Li'],recovery:{from:[id['Black mass']],to:[id.Residue]}}),w=of(r,'H2O');near(w.input,.5);assert.equal(w.status,'unknown');assert.equal(w.recovery,null);
  await compose('Residue',{others:'none'});await compose('Black mass',{others:'none'});assert.equal(of(await one({elements:['Li'],recovery:{from:[id['Black mass']],to:[id.Residue]}}),'Li').recovery,null,'no recovery of something that is not there');
  for(const [c,e] of [[{moisture:120},/moisture/],[{formula:'Zz'},/formula/],[{contents:[{element:'Co',value:80,unit:'%'},{element:'Ni',value:300,unit:'g/kg'}]},/more than 100/],[{contents:[{element:'Qq',value:1,unit:'%'}]},/not a chemical element/],[{moisture:100,contents:content},/no dry matter/]])await assert.rejects(compose('Black mass',c),e);
  await assert.rejects(one({elements:['Zz']}),/not a chemical/);await assert.rejects(one({elements:[]}),/Choose 1 to 30/);
});
test('credits and allocation do not touch a balance, and it is one step in the history',async t=>{
  const {api}=await setup(t);await api('db.create',{name:'D',content:'demo'});const s=(await api('list',{type:'ProductSystem'}))[0],r=await api('balance.run',{type:'ProductSystem',id:s.id});
  assert.ok(!r.flows.some(f=>/Nickel sulfate|Lithium carbonate/.test(f.name)));assert.ok(!r.chain.some(p=>/primary/.test(p.name)));assert.equal(r.elements.length,4);
  const f=r.flows.find(f=>f.name==='Sulfuric acid'),{batch}=await api('balance.flows',{items:[{id:f.flow,suggested:true}]});assert.equal((await api('get',{type:'Flow',id:f.flow})).object.composition.formula,'H2SO4');
  await api('undo',{batch});assert.equal((await api('get',{type:'Flow',id:f.flow})).object.composition,undefined);
});
