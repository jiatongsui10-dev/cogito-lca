import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {annuity} from '../src/core/optimise.mjs';
import {linear,whole,sweep,front,evolve,randomly,dominates,mend} from '../src/core/programming.mjs';

const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e*Math.max(1,Math.abs(b)),a+' ≠ '+b);
const dot=(a,x)=>a.reduce((s,v,i)=>s+v*x[i],0),keeps=(rows,x)=>rows.every(r=>{const v=dot(r.a,x);return r.is==='<='?v<=r.b+1e-7:r.is==='>='?v>=r.b-1e-7:Math.abs(v-r.b)<=1e-7;});
test('linear programs reach the best corner',()=>{
  const random=randomly(5);let solved=0,none=0;
  for(let t=0;t<300;t++){
    const n=2+t%2,c=Array.from({length:n},()=>random()*2-1),rows=Array.from({length:1+t%4},(_,i)=>({a:Array.from({length:n},()=>random()*2-1),is:i===3?'=':random()<.5?'<=':'>=',b:random()*.8-.2})),r=linear(c,rows);
    // Every corner is where n limits or bounds meet.
    const planes=[...rows.map(r=>[...r.a,r.b]),...c.flatMap((_,i)=>[0,1].map(b=>[...c.map((_,j)=>+(i===j)),b]))];let best=Infinity;
    const cross=(at,from)=>{if(at.length===n){const m=at.map(i=>planes[i].slice());for(let i=0;i<n;i++){const p=m.findIndex((q,k)=>k>=i&&Math.abs(q[i])>1e-9);if(p<0)return;[m[i],m[p]]=[m[p],m[i]];for(let k=0;k<n;k++)if(k!==i){const f=m[k][i]/m[i][i];for(let j=0;j<=n;j++)m[k][j]-=f*m[i][j];}}const x=m.map((q,i)=>q[n]/q[i]);if(x.every(v=>v>-1e-8&&v<1+1e-8)&&keeps(rows,x))best=Math.min(best,dot(c,x));return;}for(let i=from;i<planes.length;i++)cross([...at,i],i+1);};
    cross([],0);if(best===Infinity){assert.equal(r.state,'infeasible');none++;}else{assert.equal(r.state,'optimal');assert.ok(keeps(rows,r.x));near(r.value,best);solved++;}
  }
  assert.ok(solved>100&&none>20,solved+' '+none);
});
test('whole numbers give the same as trying everything',()=>{
  const random=randomly(9);
  for(let t=0;t<80;t++){
    const steps=[3,1,2,4],c=steps.map(()=>random()*2-1),rows=[0,1].map(()=>({a:steps.map(()=>random()*2-1),is:random()<.6?'<=':'>=',b:random()-.3})),r=whole(c,rows,steps);let best=Infinity;const all=[];
    for(let i=0;i<4*2*3*5;i++){const x=[(i%4)/3,Math.floor(i/4)%2,(Math.floor(i/8)%3)/2,Math.floor(i/24)/4];if(keeps(rows,x)){best=Math.min(best,dot(c,x));all.push({f:[dot(c,x),dot(rows[0].a,x)]});}}
    if(best===Infinity)assert.equal(r.state,'infeasible');else near(r.value,best);
    if(all.length){const s=sweep([{a:c,b:0},{a:rows[0].a,b:0}],rows,steps,400).solutions.map(x=>[dot(c,x),dot(rows[0].a,x)]);for(const p of s)assert.ok(front(all).some(q=>q.f.every((v,i)=>Math.abs(v-p[i])<1e-6)),'not on the front');}
  }
});
test('the search comes close to a known curve, and the same seed gives the same result',()=>{
  // ZDT1: the front is f2 = 1 − √f1.
  const job={steps:[0,0,0,0],size:40,generations:120,seed:3,measure:x=>{const g=1+3*(x[1]+x[2]+x[3]);return {f:[x[0],g*(1-Math.sqrt(x[0]/g))],miss:0};}},a=evolve(job),b=evolve(job);
  assert.deepEqual(a.solutions.map(p=>p.x),b.solutions.map(p=>p.x));assert.ok(a.solutions.length>30);const off=a.solutions.map(p=>p.f[1]-(1-Math.sqrt(p.f[0])));assert.ok(off.every(v=>v>-1e-9&&v<.05),Math.max(...off));
  assert.ok(!a.solutions.some(p=>a.solutions.some(q=>dominates(q.f,p.f))));const x=mend([.9,.9,.9],[{a:[1,1,1],is:'=',b:1}],[0,0,0]);near(x[0]+x[1]+x[2],1);
});

async function setup(t){
  const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-optimise-'))});t.after(()=>app.close());
  const api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  await api('db.create',{name:'O'});
  const flow=(key,name,flowType='product',property='Mass')=>({op:'create_flow',key,name,flowType,property}),row=(flow,amount,unit='kg',more={})=>({flow,amount,unit,source:'user',...more}),inp=(f,a,u,m)=>row(f,a,u,{input:true,...m});
  const route=(key,name,co2,power)=>({op:'create_process',key,name,reference:row('$'+key+'li',1),exchanges:[row('$co2',co2),...power?[inp('$power',power,'kWh',{provider:'$grid'})]:[]]});
  // Lithium from brine (4 kg CO2, 3 per kg), ore (15 kg, 2 per kg) and scrap (−1 kg because of a credit, 5 per kg).
  await api('operations',{operations:[flow('brineli','Lithium from brine'),flow('oreli','Lithium from ore'),flow('scrapli','Recycled lithium'),flow('li','Lithium supply'),flow('power','Electricity','product','Energy'),{op:'create_flow',key:'co2',name:'Carbon dioxide',flowType:'elementary',property:'Mass'},
    {op:'create_process',key:'grid',name:'Grid',reference:row('$power',1,'kWh'),exchanges:[row('$co2',.5)]},route('brine','Brine',3,2),route('ore','Ore',10,10),route('scrap','Recycling',-2,2),
    {op:'create_process',key:'mix',name:'Supply',reference:row('$li',100),exchanges:[inp('$brineli',50,'kg',{provider:'$brine'}),inp('$oreli',40,'kg',{provider:'$ore'}),inp('$scrapli',10,'kg',{provider:'$scrap'})]},
    {op:'create_system',key:'sys',name:'Supply system',process:'$mix'}]});
  const list=async type=>Object.fromEntries((await api('list',{type})).map(r=>[r.name,r.id])),P=await list('Process'),F=await list('Flow'),S=await list('ProductSystem'),make=async o=>(await api('save',{object:o})).id;
  const cat=await make({'@type':'ImpactCategory',name:'Climate change',refUnit:'kg CO2 eq',impactFactors:[{flow:{'@type':'Flow','@id':F['Carbon dioxide'],name:'Carbon dioxide'},value:1}]}),M={Climate:await make({'@type':'ImpactMethod',name:'Climate',impactCategories:[{'@type':'ImpactCategory','@id':cat,name:'Climate change'}]})};
  const target={type:'ProductSystem',id:S['Supply system']},view=()=>api('optimise.view',target),v=await view();assert.equal(v.inputs.length,3);
  const {made}=await api('optimise.vary',{process:P.Supply,items:v.inputs.map(i=>i.id)});assert.deepEqual(made.map(m=>[m.name,m.value]),[['lithium_from_brine',50],['lithium_from_ore',40],['recycled_lithium',10]]);
  const plain=await api('calculate',{target,method:M.Climate}),climate=plain.impacts[0].id;near(plain.impacts[0].amount,50*4+40*15-10);
  const max=[60,100,20],study={variables:made.map((m,i)=>({key:m.key,min:0,max:max[i]})),limits:[{name:'Demand',left:'lithium_from_brine+lithium_from_ore+recycled_lithium',is:'=',right:'100'}],goals:[{result:climate},{result:'cost:net'}],costs:{items:[{name:'Purchase',kind:'operating',amount:'3*lithium_from_brine+2*lithium_from_ore+5*recycled_lithium'}]}};
  const run=async(more={},args={})=>{
    const {id}=await api('runs.start',{kind:'optimise',args:{target,method:M.Climate,...args,study:{...study,...more}}});
    for(;;){const r=await api('runs.view',{id});if(r.state==='failed')throw Error(r.error);if(r.state==='done'){await api('optimise.keep',{...target,run:id});return r.result;}await new Promise(f=>setTimeout(f,20));}
  };
  return {api,P,target,climate,made,study,run,view,M};
}
const values=(r,p)=>r.variables.map(v=>p.x[v.key]);
test('lithium supply: the front between climate and costs is exact, and a solution becomes a scenario',async t=>{
  const {api,run,made,target,climate,P,study}=await setup(t),r=await run();
  assert.equal(r.solver,'linear');assert.equal(r.state,'found');assert.equal(r.points.length,11);
  // Best climate: all scrap and brine. Cheapest: only ore. Brine saves 11 kg per unit of money, scrap 16/3.
  const a=r.points[0],z=r.points.at(-1);assert.deepEqual(values(r,a).map(v=>Math.round(v*1e6)/1e6),[60,20,20]);near(a.f[0],60*4+20*15-20);near(a.f[1],180+40+100);near(z.f[0],1500);near(z.f[1],200);
  for(const p of r.points){const brine=Math.min(60,p.f[1]-200),scrap=Math.max(0,(p.f[1]-260)/3);near(p.f[0],1500-11*brine-16*scrap);assert.ok(p.limits[0].tight&&!p.limits[0].missed);}
  near(r.baseline.f[0],790);assert.equal(r.baseline.limits[0].missed,0);
  const kept=await api('optimise.view',target);assert.equal(kept.result.id,r.id);
  const before=(await api('calculate',{target,method:r.setup.method})).impacts[0].amount,done=await api('optimise.adopt',{...target,result:r.id,point:3,name:'Balanced',set:true});assert.ok(done.id&&done.batch);
  const s=(await api('scenario.list')).at(-1);near(s.impacts.find(i=>i.id===climate).amount,r.points[3].f[0]);near((await api('calculate',{target,method:r.setup.method})).impacts[0].amount,before);
  near((await api('calculate',{target:{...target,set:'Balanced'},method:r.setup.method})).impacts[0].amount,r.points[3].f[0]);
  // After a change of the model the solution is not saved silently.
  const p=(await api('get',{type:'Process',id:P.Ore})).object;p.exchanges.find(e=>e.flow.name==='Carbon dioxide').amount=20;await api('save',{object:p,lastChange:p.lastChange||''});
  assert.equal((await api('optimise.adopt',{...target,result:r.id,point:3,name:'Again'})).changed.length,1);
  await assert.rejects(run({goals:[]}),/1 to 5 goals/);await assert.rejects(run({variables:[{...study.variables[0],min:5,max:1}]}),/above its highest/);await assert.rejects(run({limits:[{left:'nothing',is:'<=',right:'1'}]}),/Unknown parameter "nothing"/);
});
test('whole numbers: every combination, equal solutions, none and a single one',async t=>{
  const {run,study,climate}=await setup(t),whole=study.variables.map((v,i)=>({...v,max:[3,5,2][i],whole:true})),limits=[{left:'lithium_from_brine+lithium_from_ore+recycled_lithium',is:'=',right:'5'}];
  const r=await run({variables:whole,limits});assert.equal(r.solver,'all');assert.ok(r.complete);
  const all=[];for(let b=0;b<=3;b++)for(let o=0;o<=5;o++)for(let s=0;s<=2;s++)if(b+o+s===5)all.push({f:[4*b+15*o-s,3*b+2*o+5*s]});
  assert.deepEqual(r.points.map(p=>p.f.map(v=>Math.round(v*1e6)/1e6)),front(all).map(p=>p.f).sort((a,b)=>a[0]-b[0]));
  const l=await run({variables:whole,limits,solver:'linear',points:101});assert.deepEqual(l.points.map(p=>p.f.map(v=>Math.round(v*1e6)/1e6)),r.points.map(p=>p.f.map(v=>Math.round(v*1e6)/1e6)));
  // One goal that brine and scrap fulfil equally well.
  const same=await run({variables:whole,limits,goals:[{formula:'lithium_from_ore'}]});assert.equal(same.points.length,1);assert.equal(same.points[0].others,undefined);
  const free=await run({variables:whole,limits:[{left:'lithium_from_brine+lithium_from_ore+recycled_lithium',is:'=',right:'3'}],goals:[{formula:'lithium_from_ore'}]});assert.equal(free.points[0].others.length,2);
  const range=await run({goals:[{formula:'lithium_from_ore'}],limits:[{left:'lithium_from_brine+lithium_from_ore+recycled_lithium',is:'=',right:'50'}]});assert.equal(range.solver,'linear');near(range.points[0].f[0],0);assert.deepEqual(Object.values(range.points[0].free).map(v=>v.map(Math.round)),[[30,50],[0,20]]);
  // Nothing fits: the closest solution shows which limit is missed.
  for(const more of [{},{variables:whole},{solver:'evolution',size:12,generations:10}]){const none=await run({limits:[...study.limits,{name:'Climate cap',result:climate,is:'<=',right:'-50'}],...more});assert.equal(none.state,'none');assert.equal(none.points.length,0);assert.ok(none.closest.limits.some(l=>l.missed));}
  // Exactly one way, with a negative result.
  const one=await run({limits:[{left:'recycled_lithium',is:'>=',right:'20'},{left:'lithium_from_ore+lithium_from_brine',is:'<=',right:'0'}]});assert.equal(one.points.length,1);near(one.points[0].f[0],-20);near(one.points[0].f[1],100);
});
test('a model that is not linear is searched, with the limits kept',async t=>{
  const {run,study}=await setup(t),share={limits:[...study.limits,{name:'Recycled share',left:'recycled_lithium/(recycled_lithium+lithium_from_brine+lithium_from_ore)',is:'>=',right:'0.1'}]};
  await assert.rejects(run({...share,solver:'linear'}),/Not linear in the chosen parameters: Recycled share/);
  const r=await run({...share,size:24,generations:40});assert.equal(r.solver,'evolution');assert.deepEqual(r.bent,['Recycled share']);assert.ok(r.points.length>10);
  for(const p of r.points){assert.ok(p.limits.every(l=>!l.missed));assert.ok(p.x[r.variables[2].key]>=10-1e-4);}
  near(Math.min(...r.points.map(p=>p.f[0])),520,.02);near(Math.min(...r.points.map(p=>p.f[1])),230,.02);
  const again=await run({...share,size:24,generations:40});assert.deepEqual(again.points.map(p=>p.f),r.points.map(p=>p.f));
  const risk=await run({goals:[{result:study.goals[0].result},{formula:'sqr(lithium_from_brine/100)+sqr(lithium_from_ore/100)+sqr(recycled_lithium/100)',name:'Supply risk'}],size:24,generations:40});assert.deepEqual(risk.bent,['Supply risk']);
});
test('costs: yearly share of an investment, prices of other years, and nothing counted twice',async t=>{
  const {api,run,study,P,M,target}=await setup(t);near(annuity(.08,10),.1490294887);near(annuity(0,10),.1);
  const costs={rate:.08,inflation:.02,year:2026,period:1,items:[{name:'Plant',kind:'investment',amount:'1000',lifetime:10,year:2024},{name:'Reagents',kind:'operating',amount:'3*lithium_from_brine'},{name:'Salt',kind:'revenue',amount:'0.5*lithium_from_brine'}]};
  const r=await run({goals:[{result:'cost:net'}],costs});near(r.points[0].costs.total,1000*.1490294887*1.02**2);near(r.baseline.costs.total,1000*.1490294887*1.02**2+2.5*50);assert.equal(r.warnings.length,0);
  // The by-product already has a price in the model, and allocation shares the costs with it.
  await api('operations',{operations:[{op:'create_flow',key:'k',name:'Potash',flowType:'product',property:'Mass'},{op:'add_exchange',process:P.Brine,flow:'$k',amount:.2,unit:'kg',source:'user'}]});
  await api('save',{object:{'@type':'Currency',name:'Euro',code:'EUR',conversionFactor:1}});const p=(await api('get',{type:'Process',id:P.Brine})).object;const e=p.exchanges.find(e=>e.flow.name==='Potash');
  const cur=(await api('optimise.view',target)).currencies[0];assert.ok(cur);e.costValue=1;e.currency={'@type':'Currency','@id':cur.id,name:cur.code};p.defaultAllocationMethod='PHYSICAL_ALLOCATION';await api('save',{object:p,lastChange:p.lastChange||''});
    const w=await run({goals:[{result:'cost:net'}],costs:{...costs,items:[{name:'Potash',kind:'revenue',amount:'1',flow:e.flow['@id']}]}});assert.deepEqual(w.warnings.map(x=>x.code).sort(),['revenue-allocated','revenue-twice']);
  await assert.rejects(run({costs:{items:[{name:'Plant',kind:'investment',amount:'1'}]}}),/needs a lifetime/);await assert.rejects(run({goals:[{result:'cost:net'}],costs:{}},{method:M.Climate}),/no costs/);
});
