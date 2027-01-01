import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {Store,ref} from '../src/core/store.mjs';import {demo} from '../src/core/sample.mjs';import {Engine} from '../src/core/engine.mjs';import {withLinks} from '../src/core/links.mjs';import {readText} from '../src/files/sheet.mjs';
import {replaceFlows,replaceSupplier,renameParameter,parameters,readMapping,writeMapping,proposeMapping,removeUnused,find} from '../src/core/bulk.mjs';import {validate} from '../src/core/validate.mjs';
const fresh=()=>{const s=new Store(path.join(mkdtempSync(path.join(tmpdir(),'bulk-')),'d.sqlite'));demo(s);return s;},near=(a,b)=>assert.ok(Math.abs(a-b)<=1e-9*Math.max(Math.abs(a),Math.abs(b),1e-30),a+' ≠ '+b);
const total=s=>{const e=new Engine(s),sys=s.list('ProductSystem')[0];return e.calculate({target:{type:'ProductSystem',id:sys.id},method:'demo-indicators'}).impacts.map(i=>i.amount);};
test('replace flows, also in another unit, without changing a result',()=>{
  const s=fresh(),before=total(s),co2=s.get('Flow',s.list('Flow',{query:'dioxide'})[0].id),mass=co2.flowProperties[0].flowProperty,g=s.get('UnitGroup',s.get('FlowProperty',mass['@id']).unitGroup['@id']).units.find(u=>u.name==='g');
  const other={...structuredClone(co2),'@id':'co2-new',name:'CO2, new list',category:'New/air'};s.commit('x','user',[{type:'Flow',id:other['@id'],object:other}]);
  let r=replaceFlows(s,{list:[{from:co2['@id'],to:'co2-new'}]});assert.ok(r.objects>5&&r.types.ImpactCategory===1);assert.deepEqual(total(s),before);
  r=replaceFlows(s,{list:[{from:co2['@id'],to:'co2-new',factor:1000,toUnit:g['@id'],toProperty:mass['@id']}],write:true});total(s).forEach((v,i)=>near(v,before[i]));
  assert.equal(s.get('Process',s.list('Process',{query:'gas boiler'})[0].id).exchanges.find(e=>e.flow['@id']==='co2-new').unit.name,'g');
  assert.equal(removeUnused(s,[co2['@id']]).removed,1);s.undo(s.history()[0].id);s.undo(r.batch);assert.deepEqual(total(s),before);assert.ok(s.get('Flow',co2['@id']));
  // A product: its supplier, its users and the links of the system all follow.
  const power=s.list('Flow',{query:'Electricity'})[0],p=s.get('Flow',power.id);s.commit('x','user',[{type:'Flow',id:'power-new',object:{...p,'@id':'power-new',name:'Power, new'}}]);
  replaceFlows(s,{list:[{from:power.id,to:'power-new'}],write:true});total(s).forEach((v,i)=>near(v,before[i]));assert.equal(validate(s).errors,0);
  assert.match(replaceFlows(s,{list:[{from:'power-new',to:co2['@id']}]}).problems[0].text,/cannot replace/);
});
test('replace suppliers, rename parameters, search',()=>{
  const s=fresh(),sys=s.get('ProductSystem',s.list('ProductSystem')[0].id);s.commit('x','user',[{type:'ProductSystem',id:sys['@id'],object:{...withLinks(s).complete(sys),linking:'given'}}]);
  const power=s.list('Process',{query:'Electricity production'})[0],old=s.get('Process',power.id),before=total(s);
  const clean={...structuredClone(old),'@id':'clean',name:'Clean power'};clean.exchanges=clean.exchanges.filter(e=>e.isQuantitativeReference);s.commit('x','user',[{type:'Process',id:'clean',object:clean}]);
  const flow=old.exchanges.find(e=>e.isQuantitativeReference).flow['@id'],r=replaceSupplier(s,{from:power.id,to:'clean',flow,write:true});assert.ok(r.types.Process>3&&r.types.ProductSystem===1);assert.notEqual(total(s)[0],before[0]);s.undo(r.batch);assert.deepEqual(total(s),before);
  const main=s.list('Process',{query:'Hydrometallurgical'})[0];let n=renameParameter(s,{type:'Process',id:main.id,name:'power_use',to:'kwh_per_kg',write:true});assert.ok(n.places>=2);assert.deepEqual(total(s),before);assert.ok([...parameters(s)].some(p=>p.name==='kwh_per_kg'&&p.scope));
  s.commit('x','user',[{type:'Parameter',id:'g1',object:{'@type':'Parameter','@id':'g1',name:'Scale',value:2,isInputParameter:true,parameterScope:'GLOBAL_SCOPE'}},{type:'Parameter',id:'g2',object:{'@type':'Parameter','@id':'g2',name:'twice',formula:'2*scale + abs(1e3)',isInputParameter:false,parameterScope:'GLOBAL_SCOPE'}}]);
  renameParameter(s,{type:'Parameter',id:'g1',to:'size',write:true});assert.equal(s.get('Parameter','g2').formula,'2*size + abs(1e3)');assert.throws(()=>renameParameter(s,{type:'Parameter',id:'g1',to:'2x'}),/letters/);assert.throws(()=>renameParameter(s,{type:'Parameter',id:'g1',to:'TWICE'}),/exists already/);
  const hits=find(s,'nickel');assert.ok(hits.some(h=>h.type==='Flow')&&hits.some(h=>h.type==='Process'));assert.deepEqual(find(s,'  '),[]);
});
test('flow mapping files and proposals',()=>{
  const s=fresh(),flows=s.list('Flow').map(f=>s.get('Flow',f.id)).filter(f=>f.flowType==='ELEMENTARY_FLOW');
  s.transaction(()=>{for(const f of flows)s.write({...f,'@id':'new-'+f['@id'],category:'New list/'+f.category});});
  const list=proposeMapping(s,{from:flows[0].category.split('/')[0],to:'New list'});assert.equal(list.length,flows.length);assert.ok(list.every(m=>m.to==='new-'+m.from));
  const text=writeMapping(s,list),back=readMapping(s,readText(text));assert.equal(text.split('\n')[0].split(';').length,23);assert.deepEqual(back.map(m=>[m.from,m.to,m.factor]),list.map(m=>[m.from,m.to,m.factor]));
  const before=total(s);replaceFlows(s,{list:back,write:true});total(s).forEach((v,i)=>near(v,before[i]));assert.equal(removeUnused(s,list.map(m=>m.from)).removed,flows.length);
  assert.throws(()=>readMapping(s,[['Name','Amount','Unit'],['x','1','kg']]),/not a flow mapping/);
});
test('check a database',()=>{
  const s=fresh();assert.equal(validate(s).errors,0);
  const p=s.get('Process',s.list('Process',{query:'gas boiler'})[0].id);p.exchanges[1].amountFormula='nothing*2';p.exchanges[1].internalId=p.exchanges[0].internalId;p.exchanges.at(-1).flow={'@type':'Flow','@id':'gone',name:'Gone'};p.exchanges[0].unit={'@type':'Unit','@id':'odd'};s.transaction(()=>s.write(p));
  const r=validate(s),codes=new Set(r.findings.filter(f=>f.id===p['@id']).map(f=>f.code));for(const c of ['formula','double-id','missing','unit'])assert.ok(codes.has(c),c);
});
