// Faults in the data that change a result must show in its status, wherever the result goes. Each test damages a fresh demo database in a temporary folder.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {Store} from '../src/core/store.mjs';import {Engine} from '../src/core/engine.mjs';import {demo} from '../src/core/sample.mjs';
import {dataSet,resultWorkbook} from '../src/core/export.mjs';import {freeze,frozen} from '../src/core/frozen.mjs';import {epdOf,epdProblems,epdSheets} from '../src/core/epd.mjs';
import {optimise} from '../src/core/optimise.mjs';import {readWorkbook} from '../src/files/sheet.mjs';
const method='demo-indicators',gwp='demo-gwp100',near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e*Math.max(1,Math.abs(b)),a+' ≠ '+b);
function open(t){
  const dir=mkdtempSync(path.join(tmpdir(),'cogito-silent-')),file=path.join(dir,'a.db'),store=new Store(file);demo(store);
  const stores=[store];t.after(()=>{for(const s of stores)try{s.close();}catch{}rmSync(dir,{recursive:true,force:true,maxRetries:5});});
  const system=store.all('ProductSystem')[0],root=system.refProcess['@id'],engine=new Engine(store),target={type:'ProductSystem',id:system['@id']};
  return {dir,file,store,stores,engine,system,root,target,key:n=>root+'::'+n,save:(...os)=>store.commit('Test','person',os.map(o=>({type:o['@type'],id:o['@id'],object:o}))),
    process:n=>store.all('Process').find(p=>p.name.startsWith(n)),calc:more=>engine.calculate({target,method,...more})};
}
const row=(p,n)=>p.exchanges.find(x=>x.flow.name.startsWith(n)&&!x.isQuantitativeReference),amount=r=>r.impacts.find(i=>i.id===gwp).amount,codes=r=>r.warnings.map(w=>w.code);
const incomplete=(r,code)=>{assert.equal(r.status,'partial');assert.ok(r.impacts.every(i=>i.status==='partial'));assert.ok(codes(r).includes(code),code+' is not in '+codes(r));};
const dollar={'@type':'Currency','@id':'usd',name:'USD',code:'USD',conversionFactor:1,refCurrency:{'@type':'Currency','@id':'usd'}};
const lose=o=>{const p=o.store.get('Process',o.root);row(p,'Soda ash').defaultProvider={'@type':'Process','@id':'gone',name:'Gone'};Object.assign(row(p,'Electricity'),{costValue:5,currency:{'@type':'Currency','@id':'usd'}});o.save(dollar,p);return o;};
// A process that uses one unit of something.
const user=(o,id,e)=>{const p={'@type':'Process','@id':id,name:id,processType:'UNIT_PROCESS',defaultAllocationMethod:'NO_ALLOCATION',parameters:[],exchanges:[{internalId:1,isQuantitativeReference:true,isInput:false,amount:1,flow:o.process('Lorry').exchanges.find(x=>x.isQuantitativeReference).flow},{internalId:2,...e}]};o.save(p);return {type:'Process',id};};

test('an exchange without an amount marks the result, in a calculation and in a simulation',t=>{
  const o=open(t),p=o.process('Electricity');assert.equal(o.calc().status,'valid');
  delete row(p,'Carbon').amount;delete row(p,'Carbon').uncertainty;o.save(p);incomplete(o.calc(),'no-amount');
  const u=o.engine.uncertainty({target:o.target,method,runs:10});assert.equal(u.partial,10);assert.equal(u.valid,0);
});
test('a draw beyond all numbers does not count as a valid 0',t=>{
  const o=open(t),p=o.store.get('Process',o.root);row(p,'Carbon').uncertainty={distributionType:'NORMAL_DISTRIBUTION',mean:.21,sd:1.5e308};o.save(p);
  const u=o.engine.uncertainty({target:o.target,method,runs:20,seed:1});assert.ok(u.partial>0);assert.equal(u.rows[0].status,'partial');
});
test('a price without a usable currency marks the costs, and only them',t=>{
  const o=open(t),p=o.store.get('Process',o.root),price=(n,v,c)=>Object.assign(row(p,n),{costValue:v,currency:{'@type':'Currency','@id':c}});
  price('Electricity',5,'gone');price('Heat',2,'usd');o.save(dollar,p);let r=o.calc();
  assert.equal(r.costs.net,2);assert.equal(r.costs.status,'partial');assert.equal(r.status,'partial');assert.ok(codes(r).includes('no-currency'));assert.ok(r.impacts.every(i=>i.status==='valid'));
  const u=o.engine.uncertainty({target:o.target,method,runs:10}),of=id=>u.rows.find(x=>x.id===id);assert.equal(of('cost:net').status,'partial');assert.equal(of(gwp).status,'valid');
  // Without any other price the costs do not vanish.
  delete row(p,'Heat').costValue;o.save(p);r=o.calc();assert.equal(r.costs.net,0);assert.equal(r.costs.status,'partial');
  price('Electricity',5,'usd');o.save(p);r=o.calc();assert.equal(r.costs.status,'valid');assert.equal(r.status,'valid');
});
test('random() follows the seed of a simulation, and a single calculation warns of it',t=>{
  const o=open(t),p=o.store.get('Process',o.root),x=row(p,'Electricity');x.amountFormula='power_use*(0.5+random())';o.save(p);
  const u=seed=>o.engine.uncertainty({target:o.target,method,runs:30,seed},{raw:true}).rows[0].values;assert.deepEqual(u(7),u(7));assert.notDeepEqual(u(7),u(8));
  assert.ok(codes(o.calc()).includes('random'));
});
test('a loop that needs more than it makes has no result',t=>{
  const o=open(t),p=o.process('Electricity'),acid=o.process('Sulfuric acid'),link=amount=>{p.exchanges=p.exchanges.filter(x=>x.internalId!==99);p.exchanges.push({internalId:99,isInput:true,amount,flow:acid.exchanges.find(x=>x.isQuantitativeReference).flow,defaultProvider:{'@type':'Process','@id':acid['@id']}});o.save(p);};
  // 1 kWh needs 15 kg of acid and .03 kWh, and 15 kg of acid need .9 kWh: just possible. With 20 kg it takes 1.23 kWh to make one.
  link(15);assert.equal(o.calc().status,'valid');const one=o.engine.calculate({target:{type:'Process',id:p['@id']},method});near(o.engine.state(one.id).x[0],3.6/(1-.03-.9)); // 1 kWh is 3.6 MJ, the reference unit
  link(20);assert.throws(()=>o.calc(),/needs more .* than it makes/);assert.throws(()=>o.engine.calculate({target:{type:'Process',id:p['@id']},method}),/Electricity/);
  // Credits for a product are no such loop, also when they turn its amount negative.
  link(0);const r=o.calc();assert.equal(r.status,'valid');assert.ok(o.engine.state(r.id).x.some(v=>v<0));
});
test('a loop of too many needs is found in a system that is used by another one',t=>{
  const o=open(t),p=o.process('Electricity'),x=row(p,'Electricity');x.amount=1.2;delete x.uncertainty;o.save(p);
  const ref=p.exchanges.find(x=>x.isQuantitativeReference);o.save({'@type':'ProductSystem','@id':'inner',name:'Inner',refProcess:{'@type':'Process','@id':p['@id']},refExchange:{internalId:ref.internalId},linking:'auto'});
  assert.throws(()=>o.engine.calculate({target:user(o,'outer',{isInput:true,amount:1,flow:ref.flow,defaultProvider:{'@type':'ProductSystem','@id':'inner'}}),method}),/needs more .* than it makes/);
});
test('a value for a parameter that does not exist marks the result',t=>{
  const o=open(t),plain=amount(o.calc());incomplete(o.calc({parameters:{[o.key('nickel_recovry')]:.1}}),'parameter-unknown');incomplete(o.calc({parameters:{nickel_recovery:.1}}),'parameter-unknown');
  assert.equal(o.calc({parameters:{[o.key('Nickel_Recovery')]:.1}}).status,'valid');
  // A scenario whose parameter was renamed later.
  const s=structuredClone(o.system),p=o.store.get('Process',o.root);s.parameterSets=[{name:'Low',isBaseline:true,parameters:[{name:'nickel_recovery',value:.1,context:{'@type':'Process','@id':o.root}}]}];o.save(s);const low=o.calc();assert.equal(low.status,'valid');assert.ok(amount(low)>0&&plain<0);
  p.parameters.find(x=>x.name==='nickel_recovery').name='ni_recovery';for(const x of p.exchanges)if(x.amountFormula)x.amountFormula=x.amountFormula.replace('nickel_recovery','ni_recovery');o.save(p);
  const r=o.calc();incomplete(r,'parameter-unknown');assert.match(r.warnings.find(w=>w.code==='parameter-unknown').text,/nickel_recovery/);
});
test('the costs of an incomplete result stay incomplete when it is saved as a scenario',t=>{
  const o=lose(open(t)),r=frozen(o.store,freeze(o.store,o.engine,{target:o.target,method},'x'));assert.ok(r.impacts.some(i=>i.id==='cost:net'));for(const i of r.impacts)assert.equal(i.status,'partial',i.id);
});
test('an incomplete result stays incomplete when it is saved as data and used by another model',t=>{
  for(const broken of [true,false])for(const kind of ['Result','Process']){
    const o=broken?lose(open(t)):open(t),r=o.calc(),saved=dataSet(o.engine,{result:r.id,name:'Saved',kind});o.save(saved);const first=(saved.flowResults||saved.exchanges)[0];
    const next=o.engine.calculate({target:user(o,'next',{isInput:false,amount:2,flow:first.flow,defaultProvider:{'@type':kind,'@id':saved['@id']}}),method});
    // The inventory lists the input that lost its supplier. In the new model it finds one again, so only the other three have the same total.
    if(!broken||kind==='Result')near(amount(next),2*amount(r));
    if(broken){incomplete(next,'partial-source');assert.match(saved.description,/[Ii]ncomplete/);}else{assert.equal(next.status,'valid');assert.equal(saved.incomplete,undefined);}
  }
});
test('a gap in one category is kept with a stored result, for this category alone',t=>{
  const o=open(t),c=o.store.get('ImpactCategory','demo-water');delete c.impactFactors[0].value;o.save(c);const r=o.calc(),of=(r,id)=>r.impacts.find(i=>i.id===id).status;assert.equal(of(r,gwp),'valid');assert.equal(of(r,'demo-water'),'partial');
  const saved=dataSet(o.engine,{result:r.id,name:'Saved',kind:'Result'});o.save(saved);const next=o.engine.calculate({target:user(o,'next',{isInput:false,amount:1,flow:saved.flowResults[0].flow,defaultProvider:{'@type':'Result','@id':saved['@id']}}),method});
  assert.equal(of(next,gwp),'valid');assert.equal(of(next,'demo-water'),'partial');
});
test('an EPD from an incomplete result says so, on its page and in Excel',t=>{
  const o=open(t),make=()=>{const s=o.store.get('ProductSystem',o.system['@id']);s.analysisGroups=[{name:'A3',processes:[{'@type':'Process','@id':o.root}]}];o.save(s);const r=o.calc(),x=epdOf(o.engine,{result:r.id,name:'E'});o.save(...x.results,x.epd);return x.epd;};
  assert.ok(!epdProblems(o.store,make()).some(p=>p[0]==='partial'));lose(o);const epd=make();assert.deepEqual(epdProblems(o.store,epd).filter(p=>p[0]==='partial').map(p=>p[1]),['A3']);
  assert.match(JSON.stringify(epdSheets(o.store,epd).find(s=>s.name==='EPD - Results').rows),/[Ii]ncomplete.*A3/);
});
test('a change made by another program counts in the next calculation',t=>{
  const o=open(t),before=amount(o.calc()),other=new Store(o.file);o.stores.push(other);
  const change=(s,value)=>{const p=s.get('Process',o.root);p.parameters.find(x=>x.name==='nickel_recovery').value=value;s.commit('Test','person',[{type:'Process',id:o.root,object:p}]);};
  change(other,.1);const r=o.calc();assert.ok(before<0&&amount(r)>0);near(amount(r),amount(new Engine(other).calculate({target:o.target,method})));
  // Also when this program saves something else right after it, or has looked at the database with a second engine in between.
  change(other,.5);o.save(dollar);near(amount(o.calc()),amount(new Engine(other).calculate({target:o.target,method})));
  change(o.store,.3);new Engine(o.store);near(amount(o.calc()),amount(new Engine(other).calculate({target:o.target,method})));
});
test('a stored result whose flow is gone marks the result',t=>{
  const o=open(t),r=o.engine.calculate({target:o.target}),saved=dataSet(o.engine,{result:r.id,name:'Saved',kind:'Result'});saved.flowResults.find(f=>f.flow.name.startsWith('Carbon')).flow={'@type':'Flow','@id':'gone',name:'Gone'};o.save(saved);
  incomplete(o.engine.calculate({target:user(o,'next',{isInput:false,amount:1,flow:saved.flowResults[0].flow,defaultProvider:{'@type':'Result','@id':saved['@id']}}),method}),'missing-flow');
});
test('a conversion factor of 0 is refused instead of counting as 1',t=>{
  const o=open(t),f=o.store.all('Flow').find(f=>f.name.startsWith('Carbon'));f.flowProperties[0].conversionFactor=0;o.save(f);assert.throws(()=>o.calc(),/Carbon dioxide, fossil.*conversion factor/);
});
test('an impact factor without a value marks its category, a factor of 0 does not',t=>{
  const o=open(t),c=o.store.get('ImpactCategory',gwp);c.impactFactors[0].value=0;o.save(c);assert.equal(o.calc().status,'valid');
  delete c.impactFactors[0].value;o.save(c);const r=o.calc(),i=r.impacts.find(i=>i.id===gwp);assert.equal(i.status,'partial');assert.equal(i.issues[0].code,'factor-empty');assert.equal(r.impacts.find(i=>i.id!==gwp).status,'valid');
});
test('an allocation factor without a value marks the result',t=>{
  const o=open(t),p=o.process('Soda ash'),main=p.exchanges.find(x=>x.isQuantitativeReference),by=o.process('Sulfuric').exchanges.find(x=>x.isQuantitativeReference),f=(flow,value)=>({allocationType:'PHYSICAL_ALLOCATION',product:{'@type':'Flow','@id':flow['@id']},...(value!==undefined&&{value})}),run=()=>o.engine.calculate({target:{type:'Process',id:p['@id']},method});
  p.exchanges.push({...by,isQuantitativeReference:false,internalId:77,amount:1});p.defaultAllocationMethod='PHYSICAL_ALLOCATION';p.allocationFactors=[f(main.flow,.4),f(by.flow,.6)];o.save(p);assert.equal(run().status,'valid');
  p.allocationFactors=[f(main.flow),f(by.flow,1)];o.save(p);incomplete(run(),'allocation-empty');
});
test('a parameter with the value 0 is not shown as one without influence',t=>{
  const o=open(t),p=o.store.get('Process',o.root);p.parameters.find(x=>x.name==='distance').value=0;o.save(p);
  const rows=o.engine.sensitivity({target:o.target,method,category:gwp}).rows,x=rows.find(r=>r.name==='distance');assert.equal(x.low,null);assert.equal(x.high,null);assert.equal(x.elasticity,null);assert.equal(rows.at(-1),x);assert.ok(rows.slice(0,-1).every(r=>Number.isFinite(r.low)));
});
test('an optimum of incomplete costs is marked',t=>{
  const o=lose(open(t)),study={variables:[{key:o.key('distance'),min:100,max:500}],goals:[{result:'cost:net',goal:'min'}]};
  const r=optimise(o.engine,{target:o.target,method,study});assert.ok(r.points.length);for(const p of r.points)assert.equal(p.partial,true);
});
test('an exported result names the program, the database and its version',async t=>{
  const o=open(t),r=o.calc(),rows=JSON.stringify((await readWorkbook(await resultWorkbook(o.engine,{result:r.id})))[0]);const {version}=JSON.parse((await import('node:fs')).readFileSync(new URL('../package.json',import.meta.url),'utf8'));
  for(const s of ['Cogito LCA '+version,'Database version',String(r.revision)])assert.ok(rows.includes(s),s);
});
