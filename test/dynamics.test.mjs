import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {Store} from '../src/core/store.mjs';import {Engine} from '../src/core/engine.mjs';import {seed} from '../src/core/sample.mjs';
import {simulate,problems,renameVariable,resultSheets,checkModel} from '../src/core/dynamics.mjs';import {readXmile,writeXmile} from '../src/core/xmile.mjs';import {parse,evaluate,key,tableValue,renamed,functions} from '../src/core/equation.mjs';
import {readXml} from '../src/core/xml.mjs';import {renameParameter} from '../src/core/bulk.mjs';

const calc=(text,vars={})=>evaluate(parse(text),{value:k=>vars[k],initial:k=>vars[k],random:()=>.5});
const model=(variables,more={})=>({'@type':'SdModel',name:'m',time:{start:0,stop:3,step:1,unit:'a'},variables,...more});
const values=(o,name,...x)=>simulate(null,null,o,...x).variables.find(v=>v.name===name);

test('equations follow the order of operations of XMILE',()=>{
  for(const [t,v] of [['1 + 2 * 3',7],['-2^2',-4],['2^3^2',512],['2^-1',.5],['7 MOD 4',3],['-7 % 4',-3],['not 0 = 1',1],['1 + 1 = 2 and 3 > 2',1],['1 or 0 and 0',1],['IF 1 THEN 2 ELSE 3 + 4',2],['IF 0 THEN 2 ELSE 3 + 4',7],['1 + IF 0 THEN 2 ELSE 3',4],['{a comment} 5',5],['.5e1',5],['2 ** 3',8],['Max(1, 5, 3)',5],['INT(-1.5)',-2],['MOD(7, 4)',3],['5 != 5',0]])assert.equal(calc(t),v,t);
  assert.equal(calc('"Größe  der Fläche" + groSSe_x',{'größe_der_fläche':2,grosse_x:3}),5);
  for(const t of ['1 +','(1','1 2','a b','"x','{x','1 § 2','','x[0]','x[]','SIN()'])assert.throws(()=>calc(t,{x:1,a:1,b:1}),t);
  assert.throws(()=>calc('1/0'),/Division by zero/);assert.throws(()=>calc('LN(0)'),/LN needs/);assert.throws(()=>calc('FOO(1)'),/no function "FOO"/);
  assert.equal(key(' Natural\\nResources '),'natural_resources');
  for(const f of Object.values(functions))if(f.random)assert.ok(Number.isFinite(f(f.n===1?[3]:[1,2],Math.random)));
});
test('tables are read between, outside and in steps',()=>{
  const t={x:[0,1,3],y:[0,10,30]};for(const [type,x,y] of [['continuous',.5,5],['continuous',-1,0],['continuous',9,30],['extrapolate',4,40],['extrapolate',-1,-10],['discrete',.9,0],['discrete',1,10],['discrete',2.9,10]])assert.equal(tableValue({...t,type},x),y);
});
test('stocks and flows advance as in openLCA',()=>{
  const sheep=model([{name:'Sheep',kind:'stock',equation:'100',inflows:['born'],outflows:['sold']},{name:'born',kind:'flow',equation:'sheep * rate'},{name:'rate',kind:'aux',equation:'0.1'},{name:'sold',kind:'flow',equation:'IF TIME >= 2 THEN 5 ELSE 0'}]);
  assert.deepEqual(values(sheep,'Sheep').values.map(v=>+v.toFixed(9)),[100,110,121,128.1]);
  // openLCA goes on until the end is reached, so half steps give one more value than whole years.
  sheep.time.step=.5;assert.equal(simulate(null,null,sheep).time.length,7);
  const low=model([{name:'S',kind:'stock',equation:'5',nonNegative:true,inflows:['i'],outflows:['a','b']},{name:'i',kind:'flow',equation:'1'},{name:'a',kind:'flow',equation:'2'},{name:'b',kind:'flow',equation:'2'}]);assert.deepEqual(values(low,'S').values,[5,2,0,0]);
  assert.deepEqual(values(model([{name:'s',kind:'stock',equation:'TIME + 7',inflows:['f']},{name:'f',kind:'flow',equation:'INIT(s)'}]),'s').values,[7,14,21,28]);
});
test('arrays: elements, one equation for all, tables, sums and flows with more dimensions',()=>{
  const dimensions=[{name:'P',elements:['A','B']},{name:'R',elements:['n','s','w']}],o=model([
    {name:'S',kind:'stock',dimensions:['P'],elements:[{at:'A',equation:'10'},{at:'2',equation:'20'}],inflows:['f']},{name:'f',kind:'flow',dimensions:['P','R'],elements:[{at:'a, *',equation:'1'},{at:'B, n',equation:'2'},{at:'b, 3',equation:'5'}]},
    {name:'all',kind:'aux',dimensions:['p','r'],equation:'3'},{name:'t',kind:'aux',dimensions:['R'],equation:'TIME',elements:[{at:'s',table:{type:'continuous',x:[0,3],y:[0,30]}}]},{name:'sum',kind:'aux',equation:'SUM(S) + S[A] + SUM(f[b, R]) + f[1, 2]'}],{dimensions});
  const r=simulate(null,null,o),of=n=>r.variables.find(v=>v.name===n);
  assert.deepEqual(of('S').series.map(s=>[s.name,...s.values]),[['A',10,13,16,19],['B',20,27,34,41]]);assert.equal(of('all').series.length,6);assert.ok(of('all').series.every(s=>s.values.every(v=>v===3)));
  assert.deepEqual(of('t').series.map(s=>s.values[2]),[2,20,2]);assert.deepEqual(of('sum').values,[48,61,74,87]);
  o.variables[4].equation='S[C]';assert.throws(()=>simulate(null,null,o),/"sum" at 0: Dimension "P" has no element C/);
});
test('problems name the variable and nothing half-finished is lost',()=>{
  const store=new Store(':memory:'),of=v=>problems(store,model(v)).map(p=>p.variable+': '+p.text);
  assert.deepEqual(of([{name:'a',kind:'aux',equation:'b'},{name:'b',kind:'aux',equation:'a + c'}]),['b: There is no variable "c"']);
  assert.match(of([{name:'a',kind:'aux',equation:'b'},{name:'b',kind:'aux',equation:'a'}])[0],/need each other: a → b → a/);
  assert.match(of([{name:'a',kind:'aux',equation:'1 +'},{name:'Time',kind:'aux',equation:'1'},{name:'s',kind:'stock',equation:'1',inflows:['a']},{name:'e',kind:'aux'}]).join('|'),/word of the equation.*not complete.*no flow "a".*equation is missing/s);
  assert.throws(()=>checkModel(model([{name:'a',kind:'aux'},{name:'A',kind:'aux'}])),/listed twice/);checkModel(model([{name:'a',kind:'aux',equation:'1 +'}]));
  assert.throws(()=>simulate(null,null,{...model([{name:'a',kind:'aux',equation:'1'}]),time:{start:0,stop:1,step:0}}),/above 0/);
  assert.match(simulate(null,null,model([{name:'a',kind:'aux',equation:'INF - INF'}])).warnings[0],/not a finite number/);
  store.close();
});
test('a new name reaches equations, stocks and links',()=>{
  const o=model([{name:'a b',kind:'flow',equation:'1'},{name:'c',kind:'stock',equation:'"A b" + a_b + x[a_b] {a_b}',inflows:['a_b']}],{lca:{parameters:[{variable:'A B',parameter:'p'}],systems:[{amountVariable:'a b',parameters:[]}]}});
  renameVariable(o,'a b','CO2-Rate');assert.equal(o.variables[1].equation,'"CO2-Rate" + "CO2-Rate" + x[a_b] {a_b}');assert.deepEqual(o.variables[1].inflows,['CO2-Rate']);assert.equal(o.lca.parameters[0].variable,'CO2-Rate');assert.equal(o.lca.systems[0].amountVariable,'CO2-Rate');
  assert.throws(()=>renameVariable(o,'c','time'),/word of the equation/);assert.throws(()=>renameVariable(o,'c','co2-rate'),/listed twice/);assert.equal(renamed('a +','a','b'),'b +');
});
test('XMILE files keep everything, and damaged ones are refused',()=>{
  const o={'@type':'SdModel','@id':'c5e5b6ba-6e2d-41f4-b627-c0ae7c4af38c',name:'M <&"',time:{start:1,stop:9,step:.25,unit:'Years'},dimensions:[{name:'P',elements:['x y','z']}],variables:[{name:'S t',kind:'stock',unit:'kg',description:'a < b',equation:'1 < 2',nonNegative:true,inflows:['f f'],outflows:[],position:{x:10,y:20,width:80,height:50}},{name:'f f',kind:'flow',dimensions:['P'],elements:[{at:'x y',equation:'2'},{at:'z',table:{type:'discrete',x:[0,1],y:[3,4]},nonNegative:true}]}],
    lca:{impactMethod:{'@type':'ImpactMethod','@id':'m',name:'M'},regionalized:true,withCosts:true,parameters:[{variable:'S t',parameter:'k',context:{'@type':'ImpactCategory','@id':'i',name:'I'}}],systems:[{productSystem:{'@type':'ProductSystem','@id':'s',name:'S'},allocation:'CAUSAL',amount:2,amountVariable:'S t',parameters:[{variable:'S t',parameter:'e'}],position:{x:1,y:2,width:160,height:60}}]}};
  assert.deepEqual(readXmile(writeXmile(o)),{object:o,notes:[]});
  const file=b=>'<xmile xmlns="x"><header><name>n</name></header><sim_specs method="RK4"><start>0</start><stop>1</stop><dt reciprocal="true">4</dt></sim_specs><dimensions><dim name="d" size="2"/></dimensions><model><variables>'+b+'</variables></model></xmile>';
  const r=readXmile(file('<gf name="g"><xscale min="0" max="4"/><ypts sep=";">1;2;3</ypts></gf><module name="q"/><aux name="Natural\nGas"><eqn><![CDATA[1<2]]></eqn><non_negative>false</non_negative></aux>'));
  assert.equal(r.object.time.step,.25);assert.equal(r.notes.length,2);assert.deepEqual(r.object.variables[0].table.x,[0,2,4]);assert.deepEqual(r.object.variables[1],{name:'Natural Gas',kind:'aux',equation:'1<2'});assert.deepEqual(r.object.dimensions[0].elements,['1','2']);
  for(const bad of ['','<a>','<a></b>','<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>','<a/><b/>','{}'])assert.throws(()=>readXml(bad),/not valid XML/);assert.throws(()=>readXmile('<a/>'),/not a system dynamics model/);
});

// The case of openLCA's own test CoupledSimulatorTest, with the results it expects.
test('product systems take their parameters and amounts from the model',()=>{
  const store=new Store(':memory:');seed(store);const mass=store.all('FlowProperty').find(p=>p.name==='Mass'),kg=store.get('UnitGroup',mass.unitGroup['@id']).units.find(u=>u.isRefUnit),q={flowProperty:{'@type':'FlowProperty','@id':mass['@id'],name:'Mass'},unit:{'@type':'Unit','@id':kg['@id'],name:'kg'}};
  const put=o=>{store.write(o);return {'@type':o['@type'],'@id':o['@id'],name:o.name};},flow=(id,flowType)=>put({'@type':'Flow','@id':id,name:id,flowType,flowProperties:[{flowProperty:q.flowProperty,conversionFactor:1,isRefFlowProperty:true}]});
  const product=flow('product','PRODUCT_FLOW'),emission=flow('emission','ELEMENTARY_FLOW'),param=(name,value,parameterScope)=>({'@type':'Parameter','@id':name+parameterScope,name,value,isInputParameter:true,parameterScope});put(param('k',5,'GLOBAL_SCOPE'));
  const process=put({'@type':'Process','@id':'process',name:'process',processType:'UNIT_PROCESS',parameters:[param('e',1,'PROCESS_SCOPE')],exchanges:[{internalId:1,flow:product,amount:1,isInput:false,isQuantitativeReference:true,...q},{internalId:2,flow:emission,amount:1,amountFormula:'e',isInput:false,...q}]});
  const category=(id,own)=>put({'@type':'ImpactCategory','@id':id,name:id,refUnit:'x',parameters:own?[param('k',own,'IMPACT_SCOPE')]:[],impactFactors:[{flow:emission,formula:'k',value:1,...q}]}),local=category('local',10),global=category('global');
  const method=put({'@type':'ImpactMethod','@id':'method',name:'method',impactCategories:[local,global]});
  const system=sets=>put({'@type':'ProductSystem','@id':'system',name:'system',refProcess:process,refExchange:{internalId:1},targetAmount:1,targetUnit:q.unit,targetFlowProperty:q.flowProperty,processes:[process],processLinks:[],parameterSets:sets||[]});
  const ps=system(),o=model([{name:'a',kind:'aux',equation:'100 * TIME'},{name:'b',kind:'aux',equation:'TIME'}],{lca:{impactMethod:method,parameters:[],systems:[{productSystem:ps,amount:1,parameters:[]}]}});o.time={start:1,stop:3,step:1};
  const is=(l,g)=>{const r=simulate(store,new Engine(store),o),of=n=>r.impacts.find(i=>i.name===n).values;assert.deepEqual([of('local'),of('global')],[l,g]);return r;};
  is([10,10,10],[5,5,5]);o.lca.parameters=[{variable:'a',parameter:'k',context:local}];is([100,200,300],[5,5,5]);
  o.lca.parameters=[{variable:'a',parameter:'k'}];is([10,10,10],[100,200,300]);o.lca.systems.push({productSystem:ps,amount:1,parameters:[{variable:'b',parameter:'K'}]});
  const two=is([20,20,20],[101,202,303]);assert.deepEqual(two.impacts[1].systems.map(s=>s.values),[[100,200,300],[1,2,3]]);
  o.lca.systems.pop();o.lca.parameters=[];system([{name:'other',parameters:[{name:'e',value:1000,context:process}]},{name:'baseline',isBaseline:true,parameters:[{name:'e',value:2,context:process},{name:'k',value:7}]}]);is([20,20,20],[14,14,14]);
  o.lca.parameters=[{variable:'a',parameter:'k'}];is([20,20,20],[200,400,600]);o.lca.systems[0].parameters=[{variable:'b',parameter:'e',context:process}];is([10,20,30],[100,400,900]);
  // An amount from the model, and a link that fits nothing.
  o.lca.systems[0].amountVariable='b';o.lca.systems[0].parameters.push({variable:'b',parameter:'nothing'});const r=is([10,40,90],[100,800,2700]);assert.match(r.warnings.join(),/no parameter "nothing"/);
  assert.deepEqual(resultSheets(r).map(s=>s.name),['Model','Impacts','Variables']);
  // Deleting and renaming respect the model.
  store.commit('x','person',[{type:'SdModel',id:'model',object:{...o,'@id':'model'}}]);assert.throws(()=>store.unused('ProductSystem','system'),/Still used by m/);
  renameParameter(store,{type:'Process',id:'process',name:'e',to:'e2',write:true});assert.equal(store.get('SdModel','model').lca.systems[0].parameters[0].parameter,'e2');
  store.close();
});
