// What a category says about each flow of a result, and which categories resemble each other.
import test from 'node:test';import assert from 'node:assert/strict';
import {Store} from '../src/core/store.mjs';import {Engine} from '../src/core/engine.mjs';import {coverage,similar,factorsBeside,compartment} from '../src/core/coverage.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<=1e-9*Math.max(1e-12,Math.abs(b)),a+' ≠ '+b),ref=(t,i,n)=>({'@type':t,'@id':i,name:n||i});
// Water from two regions, with two categories: a plain volume and a scarcity with factors for places.
function model(){
  const s=new Store(':memory:');
  s.transaction(()=>{
    s.write({'@type':'UnitGroup','@id':'ug',name:'Units',units:[{'@type':'Unit','@id':'kg',name:'kg',isRefUnit:true,conversionFactor:1},{'@type':'Unit','@id':'t',name:'t',conversionFactor:1000}]});s.write({'@type':'FlowProperty','@id':'mass',name:'Mass',unitGroup:ref('UnitGroup','ug')});
    for(const [i,c] of [['CL','CL'],['CN','CN'],['DE','DE']])s.write({'@type':'Location','@id':i,name:i,code:c});
    const flow=(id,name,category,type='ELEMENTARY_FLOW',more={})=>s.write({'@type':'Flow','@id':id,name,category,flowType:type,flowProperties:[{flowProperty:ref('FlowProperty','mass'),isRefFlowProperty:true,conversionFactor:1}],...more});
    flow('brine','Brine','','PRODUCT_FLOW');flow('li','Lithium','','PRODUCT_FLOW');
    flow('water','Water, lake','Resource/in water');flow('co2','Carbon dioxide, fossil','Emission to air/unspecified','ELEMENTARY_FLOW',{cas:'000124-38-9'});flow('bio','Carbon dioxide, biogenic','Emission to air/unspecified','ELEMENTARY_FLOW',{cas:'124-38-9'});
    flow('so2-old','Sulfur dioxide','Air/low population');flow('so2','Sulfur dioxide','Emission to air/low population');flow('cu-water','Copper','Emission to water/river');flow('cu-soil','Copper','Emission to soil/industrial');
    flow('dust','Dust X','Emission to air/unspecified');flow('so4','Sulfate','Emission to water/river');flow('cfc','CFC','Emission to air/unspecified');flow('zero','Nitrogen','Emission to air/unspecified');
    const ex=(i,flow,amount,more={})=>({internalId:i,flow:ref('Flow',flow),amount,isInput:false,unit:ref('Unit','kg'),flowProperty:ref('FlowProperty','mass'),...more});
    s.write({'@type':'Process','@id':'pump',name:'Brine pumping',processType:'UNIT_PROCESS',location:ref('Location','CL'),exchanges:[ex(1,'brine',1,{isQuantitativeReference:true}),ex(2,'water',5,{isInput:true}),ex(3,'co2',1),ex(4,'so2-old',.5)]});
    s.write({'@type':'Process','@id':'plant',name:'Lithium plant',processType:'UNIT_PROCESS',location:ref('Location','CN'),exchanges:[ex(1,'li',1,{isQuantitativeReference:true}),ex(2,'brine',10,{isInput:true,defaultProvider:ref('Process','pump')}),ex(3,'water',7,{isInput:true}),ex(4,'bio',2),ex(5,'cu-soil',.1),ex(6,'dust',3),ex(7,'so4',4),ex(8,'cfc',1),ex(9,'zero',9)]});
    const cat=(id,name,unit,factors,direction)=>s.write({'@type':'ImpactCategory','@id':id,name,refUnit:unit,direction,impactFactors:factors.map(([f,value,loc,more])=>({flow:ref('Flow',f),value,unit:ref('Unit','kg'),flowProperty:ref('FlowProperty','mass'),...(loc&&{location:ref('Location',loc)}),...more}))});
    cat('volume','Water use','m3',[['water',.001]],'INPUT');cat('scarce','Water scarcity','m3 world eq',[['water',.08,'CL']],'INPUT');
    cat('warm','Climate','kg CO2 eq',[['co2',1],['so2',-.5],['cu-water',3],['zero',0],['cfc',5,'',{unit:ref('Unit','gone')}]],'OUTPUT');
    cat('warm-g','Climate in g','g CO2 eq',[['co2',1000],['so2',-500],['cu-water',3000],['dust',1]],'OUTPUT');cat('warm-t','Climate per t','kg CO2 eq',[['co2',1000,'',{unit:ref('Unit','t')}],['so2',-250,'',{unit:ref('Unit','t')}]],'OUTPUT');cat('acid','Acid','kg SO2 eq',[['so4',1]],'OUTPUT');
    s.write({'@type':'ImpactMethod','@id':'m',name:'M',impactCategories:['volume','scarce','warm','acid'].map(c=>ref('ImpactCategory',c))});
  });return s;
}
test('the compartment of a folder, in several lists',()=>{
  assert.deepEqual(compartment('Emission to air/low population'),{medium:'air',sub:'low population'});assert.deepEqual(compartment('Elementary flows/Emission to air/unspecified'),{medium:'air',sub:''});assert.equal(compartment('Resource/in water').medium,'resource');assert.equal(compartment('Elementary flows/Resource/in ground').medium,'resource');
  assert.equal(compartment('排放/空气').medium,'air');assert.equal(compartment('Emissions/Emissions to fresh water').medium,'water');assert.equal(compartment('').medium,'');
});
test('one water flow in two regions and two categories leads back to its processes',()=>{
  const s=model(),e=new Engine(s),target={type:'Process',id:'plant'},plain=e.calculate({target,method:'m'}),look=(r,category,more={})=>coverage(e,{result:r.id,category,query:'water, lake',...more}).rows;
  const by=rows=>Object.fromEntries(rows.map(r=>[r.place.code,r]));
  let w=by(look(plain,'volume'));assert.deepEqual([w.CL.amount,w.CN.amount],[50,7]);near(w.CL.impact,.05);near(w.CN.impact,.007);assert.deepEqual(w.CL.processes.map(p=>[p.id,p.amount]),[['pump',50]]);assert.deepEqual(w.CN.processes.map(p=>p.id),['plant']);
  // Factors for places do not count unless the calculation is regionalised. Then one of the two places has none.
  assert.ok(look(plain,'scarce').every(r=>r.state==='place'&&!r.impact));
  const regional=e.calculate({target,method:'m',regionalized:true});w=by(look(regional,'scarce'));assert.equal(w.CL.state,'counted');near(w.CL.impact,4);assert.equal(w.CN.state,'place');assert.equal(w.CN.impact,0);near(regional.impacts.find(i=>i.id==='scarce').amount,4);
  assert.deepEqual(look(regional,'scarce',{state:'open'}).map(r=>r.place.code),['CN']);
});
test('a flow without a factor is told apart by its reason',()=>{
  const s=model(),e=new Engine(s),r=e.calculate({target:{type:'Process',id:'plant'},method:'m'});
  assert.throws(()=>coverage(e,{result:r.id,category:'warm'}),/no result/);
  const c=s.get('ImpactCategory','warm');c.impactFactors.pop();s.transaction(()=>s.write(c));s.bump();const n=e.calculate({target:{type:'Process',id:'plant'},method:'m'}),all=coverage(e,{result:n.id,category:'warm'}),by=Object.fromEntries(all.rows.map(r=>[r.flow,r]));
  assert.deepEqual(Object.fromEntries(Object.entries(by).filter(([k])=>k!=='water').map(([k,v])=>[k,v.state])),{'so2-old':'twin','cu-soil':'medium',bio:'cas',dust:'unknown',cfc:'unknown',so4:'other',zero:'zero',co2:'counted'});
  near(all.total,n.impacts.find(i=>i.id==='warm').amount);assert.equal(by['so2-old'].like.id,'so2');near(by['so2-old'].would,-2.5);near(by['cu-soil'].would,.3);assert.equal(by.water.state,'other');assert.deepEqual(by.so4.others,['Acid']);
  assert.equal(all.counts.unknown,2);assert.equal(Object.values(all.counts).reduce((a,v)=>a+v),all.count);
  const open=coverage(e,{result:n.id,category:'warm',state:'open',limit:2});assert.equal(open.count,5);assert.equal(open.rows.length,2);assert.equal(open.rows[0].flow,'so2-old');
  // The sum of the impacts is the total of the result for every category, with and without places.
  for(const regionalized of [false,true]){const q=e.calculate({target:{type:'Process',id:'plant'},method:'m',regionalized});for(const i of q.impacts)near(coverage(e,{result:q.id,category:i.id}).total,i.amount);}
});
test('similar categories show shared factors, a change of unit, and the differences',()=>{
  const e=new Engine(model()),r=similar(e,{id:'warm'}),by=Object.fromEntries(r.rows.map(x=>[x.id,x]));assert.equal(r.self.factors,4);assert.deepEqual(Object.keys(by).sort(),['warm-g','warm-t']);assert.deepEqual(r.self.methods,['M']);
  near(by['warm-g'].ratio,1000);assert.equal(by['warm-g'].steady,1);near(by['warm-g'].similarity,3*.001/5);assert.equal(by['warm-g'].both,3);assert.equal(by['warm-g'].only,1);assert.equal(by['warm-g'].other,1);assert.equal(r.rows[0].id,'warm-g');
  near(by['warm-t'].similarity,(1+.5)/4);
  const d=factorsBeside(e,{a:'warm',b:'warm-t'});assert.deepEqual(d.counts,{same:1,different:1,a:2,b:0});assert.deepEqual(d.rows.map(x=>[x.flow,x.a,x.b]),[['so2',-.5,-.25]]);assert.equal(factorsBeside(e,{a:'warm',b:'warm-t',only:''}).count,4);
  const p=factorsBeside(e,{a:'volume',b:'scarce',only:''});assert.deepEqual(p.rows.map(x=>x.place).sort(),['','CL']);
});
