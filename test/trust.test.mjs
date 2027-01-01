// Results that must not look better than they are: runs next to a change, samples with a formula that fails, records and scores that miss something.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {Store} from '../src/core/store.mjs';import {Engine} from '../src/core/engine.mjs';import {Runs} from '../src/core/runs.mjs';import {demo} from '../src/core/sample.mjs';
import {run,record,compare,sheets} from '../src/core/projects.mjs';
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e*Math.max(1,Math.abs(b)),a+' ≠ '+b),method='demo-indicators';
const open=()=>{const file=path.join(mkdtempSync(path.join(tmpdir(),'cogito-trust-')),'a.db'),store=new Store(file);demo(store);const system=store.all('ProductSystem')[0],root=system.refProcess['@id'];return {file,store,system,root,target:{type:'ProductSystem',id:system['@id']},key:n=>root+'::'+n};};
const change=(store,o)=>store.commit('Test','person',[{type:o['@type'],id:o['@id'],object:o}]);
const until=async(runs,id,ok)=>{for(;;){const v=runs.view(id);if(ok(v))return v;await new Promise(f=>setTimeout(f,5));}},ended=v=>v.state!=='running';

test('a long calculation keeps the database as it was at its start',async()=>{
  const {file,store,system,root,target,key}=open(),runs=new Runs();
  for(const p of store.all('Process')){if(p['@id']===root){p.parameters.find(x=>x.name==='power_use').uncertainty={distributionType:'UNIFORM_DISTRIBUTION',minimum:1.9,maximum:1.9};change(store,p);}}
  const set=value=>{const s=structuredClone(system);s.parameterSets=[{name:'Baseline',isBaseline:true,parameters:[{name:'nickel_recovery',value,context:{'@type':'Process','@id':root}}]}];change(store,s);};
  const one=()=>new Engine(store).calculate({target,method}).impacts[0].amount;
  const model={name:'Years',time:{start:0,stop:20000,step:1},variables:[{name:'share',kind:'aux',equation:'0.5 + time / 100000'}],lca:{impactMethod:{'@id':method},systems:[{productSystem:{'@id':target.id,name:system.name},amount:1,parameters:[{parameter:'lithium_recovery',context:{'@type':'Process','@id':root},variable:'share'}]}]}};
  const study={variables:[{key:key('nickel_recovery'),min:.94,max:.96},{key:key('power_use'),min:1,max:3}],goals:[{result:'demo-gwp100',goal:'min'}],solver:'evolution',size:200,generations:200};
  const kinds={
    range:[{target,method,ranges:[{key:key('power_use'),from:1.9,to:1.9}],steps:1000},r=>r.rows.map(x=>x.values['demo-gwp100'])],
    uncertainty:[{target,method,runs:3000,seed:4},r=>r.rows[0].values,()=>new Engine(store).uncertainty({target,method,runs:3000,seed:4},{limit:Infinity,raw:true}).rows[0].values],
    dynamics:[{object:model},r=>r.impacts[0].values,()=>null],
    optimise:[{target,method,study},r=>r.points[0].f,()=>null]
  };
  for(const [kind,[args,read,again]] of Object.entries(kinds)){
    set(.95);const before=store.revision,first=one(),same=again?again():null,{id}=runs.start(kind,file,args);await until(runs,id,v=>v.done>0||ended(v));
    assert.equal(runs.view(id).state,'running',kind+' was over before the change');set(.1);const second=one();assert.ok(Math.abs(first-second)>1);
    const v=await until(runs,id,ended);assert.equal(v.state,'done',v.error);assert.equal(v.result.revision,before,kind);const got=read(runs.need(id).result);
    if(kind==='range')for(const x of got)near(x,first);
    if(kind==='uncertainty')got.forEach((x,i)=>near(x,same[i]));
    if(kind==='dynamics'){set(.95);const now=x=>new Engine(store).calculate({target,method,parameters:{[key('lithium_recovery')]:x}}).impacts[0].amount;assert.equal(got.length,20001);for(const t of [0,10000,20000])near(got[t],now(.5+t/1e5));for(let i=1;i<got.length;i++)near(got[i]-got[i-1],got[1]-got[0],1e-7);}
    if(kind==='optimise'){set(.95);near(got[0],new Engine(store).calculate({target,method,parameters:v.result.points[0].x}).impacts[0].amount,1e-6);}
    // The next one starts from the new values.
    if(kind==='range'){const {id:n}=runs.start('range',file,{...args,steps:2});near((await until(runs,n,ended)).result.rows[1].values['demo-gwp100'],second);}
  }
  assert.equal(store.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy,0);runs.close();store.close();
});

test('samples and steps with a formula that fails are counted, and mark the result',()=>{
  const {store,root,target,key}=open(),e=new Engine(store),p=store.get('Process',root),x=p.exchanges.find(e=>e.amountFormula==='power_use'),power=p.parameters.find(p=>p.name==='power_use');
  x.amountFormula='sqrt(power_use - 1)';x.amount=Math.sqrt(.9);power.uncertainty={distributionType:'UNIFORM_DISTRIBUTION',minimum:.2,maximum:2.2};change(store,p);
  const at=v=>e.calculate({target,method,parameters:{[key('power_use')]:v}});assert.equal(at(1.9).status,'valid');assert.equal(at(.5).status,'partial');
  const u=e.uncertainty({target,method,runs:100,seed:20,pins:[root]},{raw:true});
  // The same draws, one calculation each: how many of them use the stored value?
  assert.equal(u.runs,100);assert.equal(u.failed,0);assert.ok(u.partial>30&&u.partial<60,String(u.partial));assert.equal(u.valid,100-u.partial);
  for(const r of u.rows){assert.equal(r.status,'partial',r.id);assert.deepEqual(r.counts,{valid:u.valid,partial:u.partial,failed:0});assert.equal(r.values.length,100);}
  assert.equal(u.problems[0].code,'formula');assert.equal(u.problems.reduce((s,q)=>s+q.runs,0),u.partial);assert.equal(u.problems[0].where[0].id,root);assert.equal(u.marks.length,u.partial);
  const s=e.range({target,method,ranges:[{key:key('power_use'),from:.5,to:1.5}],steps:3});
  assert.deepEqual(s.rows.map(r=>r.status['demo-gwp100']),['partial','valid','valid']);assert.match(s.rows[0].problems[0].text,/formula/);assert.equal(s.rows[1].problems,undefined);
  const t=e.sensitivity({target,method,category:'demo-gwp100',step:.5}).rows.find(r=>r.name==='power_use');assert.equal(t.lowStatus,'partial');assert.equal(t.highStatus,'valid');
  store.close();
});

test('a lost supplier marks the followed process too, and no valid run gives no statistics',()=>{
  const {store,root,target}=open(),e=new Engine(store),p=store.get('Process',root),soda=p.exchanges.find(x=>x.flow.name==='Soda ash');
  soda.defaultProvider={'@type':'Process','@id':'gone',name:'Gone'};change(store,p);
  const single=e.calculate({target,method}),u=e.uncertainty({target,method,runs:20,pins:[root]});assert.equal(single.status,'partial');assert.ok(u.rows.length>=6);assert.ok(u.rows.every(r=>r.status==='partial'));assert.equal(u.partial,20);
  const q=store.get('Process',root);q.exchanges.find(x=>x.isQuantitativeReference).uncertainty={distributionType:'UNIFORM_DISTRIBUTION',minimum:0,maximum:0};change(store,q);
  const none=e.uncertainty({target,method,runs:20});assert.equal(none.failed,20);assert.equal(none.valid,0);assert.equal(none.problems[0].code,'failed');
  for(const r of none.rows){assert.equal(r.status,'failed');for(const k of ['mean','sd','p5','median','p95','histogram'])assert.equal(r[k],null,k);}
  store.close();
});

test('a factor formula that fails in some samples marks its category only',()=>{
  const {store,target}=open(),c=store.get('ImpactCategory','demo-gwp100');c.parameters=[{name:'g',value:2,isInputParameter:true,uncertainty:{distributionType:'UNIFORM_DISTRIBUTION',minimum:0,maximum:2}}];c.impactFactors[0].formula='sqrt(g - 1)';c.impactFactors[0].value=1;change(store,c);
  const u=new Engine(store).uncertainty({target,method,runs:200}),[a,b]=u.rows;assert.ok(a.counts.partial>70&&a.counts.partial<130);assert.equal(a.status,'partial');assert.deepEqual(b.counts,{valid:200,partial:0,failed:0});assert.equal(b.status,'valid');assert.equal(u.problems[0].code,'factor-formula');assert.equal(u.problems[0].category,c.name);
  store.close();
});

const weighing=(store,factors)=>{const m=store.get('ImpactMethod',method);m.nwSets=[{'@type':'NwSet','@id':'w',name:'World',weightedScoreUnit:'pt',factors:factors.map(([k,n,w])=>({impactCategory:m.impactCategories[k],...(n!==undefined&&{normalisationFactor:n}),...(w!==undefined&&{weightingFactor:w})}))}];change(store,m);return m;};
const project=system=>({'@type':'Project','@id':'p',name:'P',impactMethod:{'@id':method},nwSet:{'@id':'w'},variants:[{name:'A',productSystem:{'@id':system['@id'],name:system.name},amount:1,allocationMethod:'USE_DEFAULT_ALLOCATION'}]});

test('the check against a record sees weights, new categories, status, units and currency',()=>{
  const {store,system}=open(),e=new Engine(store);weighing(store,[[0,1,1],[1,1,1]]);const o=project(system),calc=()=>run(store,e,o),old=JSON.parse(JSON.stringify(record(calc(),'Test'))),codes=d=>d.rows.filter(r=>r.code).map(r=>r.code);
  let d=compare(old,calc());assert.equal(d.same,true);assert.equal(d.values,true);assert.deepEqual(d.settings,[]);assert.deepEqual(d.unknown,[]);
  weighing(store,[[0,1,10],[1,1,1]]);d=compare(old,calc());assert.equal(d.same,false);assert.ok(codes(d).includes('score'));assert.ok(d.settings.some(s=>s.key==='weights'));assert.ok(d.rows.filter(r=>r.category&&!r.code).length>=2);
  // The same score from other factors is no match of the settings, though every value is the same.
  weighing(store,[[0,2,2],[1,1,1]]);d=compare(old,calc());assert.equal(d.values,true);assert.equal(d.same,false);assert.ok(d.settings.some(s=>s.key==='weights'));
  weighing(store,[[0,1,1],[1,1,1]]);const c=structuredClone(store.get('ImpactCategory','demo-water'));c['@id']='third';c.name='Third';change(store,c);const m=store.get('ImpactMethod',method);m.impactCategories.push({'@type':'ImpactCategory','@id':'third',name:'Third'});change(store,m);
  d=compare(old,calc());assert.equal(d.same,false);assert.ok(codes(d).includes('new-category'));m.impactCategories.pop();change(store,m);
  const now=JSON.parse(JSON.stringify(calc()));assert.equal(compare(old,now).same,true);
  let x=structuredClone(now);x.variants[0].impacts[0].status='partial';assert.deepEqual(codes(compare(old,x)),['status']);
  x=structuredClone(now);x.variants[0].impacts[0].unit='t CO2 eq';assert.deepEqual(codes(compare(old,x)),['unit']);
  x=structuredClone(now);x.method.version='2';assert.deepEqual(compare(old,x).settings.map(s=>s.key),['method-version']);
  x=structuredClone(now);x.nwSet=null;x.variants[0].weighed=null;assert.ok(compare(old,x).settings.some(s=>s.key==='set'));
  const paid=structuredClone(now),before=structuredClone(old);paid.variants[0].costs={net:3,currency:'USD'};before.variants[0].costs={net:3,currency:'EUR'};assert.deepEqual(codes(compare(before,paid)),['currency']);
  // A record of an earlier version does not hold the weights, so it cannot be checked in full.
  const early=structuredClone(old);delete early.weights;delete early.nwSet;d=compare(early,now);assert.equal(d.values,true);assert.equal(d.same,false);assert.ok(d.unknown.includes('weights'));
  store.close();
});

test('a category without a factor is missing from the score, a weight of 0 is not',async()=>{
  const {store,system}=open(),e=new Engine(store),o=project(system),single=()=>e.calculate({target:{type:'ProductSystem',id:system['@id']},method,nwSet:'w'}).nw;
  weighing(store,[[0,1,1]]);let r=run(store,e,o),w=r.variants[0].weighed;assert.equal(single().complete,false);assert.equal(w.partial,true);assert.equal(w.complete,false);assert.deepEqual(w.rows.map(x=>x.cover),['counted','no-factor']);assert.deepEqual(single().rows.map(x=>x.cover),['counted','no-factor']);
  const sheet=sheets(r).find(s=>s.name==='Weighted').rows;assert.ok(sheet.some(row=>row[0]==='Water withdrawal'&&row.includes('no factor')));assert.ok(sheet.some(row=>row[0]==='Single score'&&row.includes('incomplete')));
  weighing(store,[[0,1,1],[1,1,0]]);r=run(store,e,o);w=r.variants[0].weighed;assert.equal(single().complete,true);assert.equal(w.partial,false);assert.equal(w.complete,true);assert.deepEqual(w.rows.map(x=>x.cover),['counted','zero-weight']);
  weighing(store,[[0,1,1],[1,undefined,1]]);w=run(store,e,o).variants[0].weighed;assert.equal(w.rows[1].cover,'no-factor');assert.equal(single().complete,false);
  store.close();
});
