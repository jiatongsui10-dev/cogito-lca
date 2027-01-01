import test from 'node:test';
import assert from 'node:assert/strict';
import {settle} from '../src/core/links.mjs';
import {comparison} from '../web/compare.js';
import {check} from './parity/check.mjs';
import {Store} from '../src/core/store.mjs';
import {Engine} from '../src/core/engine.mjs';
import {demo,seed} from '../src/core/sample.mjs';
import {plan} from '../src/core/operations.mjs';
import {scope} from '../src/core/formula.mjs';
import {Matrix} from '../src/core/solver.mjs';
import {readPackage,writePackage,importObjects} from '../src/core/exchange-zip.mjs';

const near=(a,b,t=1e-9)=>assert.ok(Math.abs(a-b)<=t*Math.max(1,Math.abs(b)),a+' ≠ '+b);
const base=()=>{const s=new Store(':memory:');seed(s);return s;};
const method=(s,flow,value=1)=>{
  s.write({'@type':'ImpactCategory','@id':'c',name:'C',refUnit:'u',impactFactors:[{flow:{'@id':flow},value}]});
  s.write({'@type':'ImpactMethod','@id':'m',name:'M',impactCategories:[{'@id':'c'}]});s.bump();
};
const id=(s,type,name)=>s.list(type).find(x=>x.name===name).id;
const apply=(s,ops)=>s.commit('test','person',plan(s,ops).writes);

test('formulas follow precedence, ignore name case and refuse cycles and unknown names',()=>{
  const s=scope([{name:'A',value:2},{name:'b',formula:'a*3+2^2^0',isInputParameter:false}]);
  assert.equal(s.evaluate('B - -1'),8);
  assert.equal(s.evaluate('if(A>=2; max(1;5); 0)'),5);
  assert.throws(()=>s.evaluate('missing+1'),/Unknown parameter/);
  assert.throws(()=>s.evaluate('1/0'),/finite/);
  assert.throws(()=>s.evaluate('constructor(1)'),/Unknown function/);
  assert.throws(()=>scope([{name:'x',formula:'y',isInputParameter:false},{name:'y',formula:'x',isInputParameter:false}]).evaluate('x'),/itself/);
});

// Every value below was calculated with openLCA's own formula library, olca-formula 2.0.1.
test('formulas give the values of openLCA',()=>{
  const s=scope([]);
  for(const [text,value] of [['7 mod 3',1],['7 div 2',3],['2^3^2',64],['-2^2',4],['2*-3^2',18],['log(100)',2],['lg(100)',2],['ln(2)',0.6931471805599453],['round(2.5)',3],['round(-2.5)',-2],['int(2.7)',2],['int(-2.7)',-2],['trunc(-2.7)',-2],['frac(2.7)',0.7000000000000002],['floor(-2.5)',-3],['sqr(3)',9],['ipower(2.5;3)',15.625],['power(2;3)',8],['pow(2;3)',8],['mean(1;2;3)',2],['avg(1;2;3)',2],['asin(0.5)',0.5235987755982989],['arcsin(0.5)',0.5235987755982989],['acos(0.5)',1.0471975511965979],['atan(0.5)',0.4636476090008061],['arctan(0.5)',0.4636476090008061],['sinh(1)',1.1752011936438014],['cosh(1)',1.543080634815244],['tanh(1)',0.7615941559557649],['cot(1)',0.6420926159343306],['cotan(1)',0.6420926159343306],['iff(1>0;2;3)',2],['iif(1>0;2;3)',2],['if(1>0;2;3)',2],['if((1>0)&(2>1);5;6)',5],['if((1>0)|(2<1);5;6)',5],['if((1>0) xor (2>1);5;6)',6],['if(and(1>0;2>1);5;6)',5],['if(not(1>0);5;6)',6],['pi()',3.141592653589793],['e()',2.718281828459045],['1e3',1000],['10-4-3',3],['100/10/5',2],['2^-3',0.125],['-2^-2',0.25],['5 mod 3 * 2',4],['7.6 div 2',4],['-7 div 2',-3],['if(1=1|1=2&1=3;1;0)',1],['if(1>2 xor 1<2;7;8)',7],['if(1<2 && 2<3;7;8)',7],['min()',0],['avg()',0],['1.',1],['.5e2',50],['round(0.5)',1],['max(1;2;3)*2^0.5^2',6.000000000000002],['8-3-2*2^2',-3],['if(not();1;2)',2],['if(true;1;2)',1]])
    assert.ok(Math.abs(s.evaluate(text)-value)<1e-12,text+' gives '+s.evaluate(text)+', openLCA '+value);
  assert.throws(()=>s.evaluate('max(1;2,5)'));assert.throws(()=>s.evaluate('sin(1;2)'),/needs 1 value/);
});

test('demo result equals the hand calculation, including losses, credits and waste treatment',()=>{
  const s=new Store(':memory:');demo(s);
  const e=new Engine(s),r=e.calculate({target:{type:'ProductSystem',id:id(s,'ProductSystem','Battery recycling, 1 kg treated')},method:'demo-indicators'});
  const g=29.8,n=273;
  const power=(.55+.0011*g+9e-6*n)/(1-.03),heat=.062+.00018*g,truck=.11+4e-6*n,acid=.06*power+.05,soda=9.5*heat+.08*power+.42;
  const nickel=3.2*power+14*heat+.7*acid+1.3,lithium=2.1*soda+38*heat+1.9*power+2.4,water=.9*power+.0004*n;
  near(r.impacts[0].amount,1.9*power+6.5*heat+1.15*acid+.38*soda+.3*truck+.21+.006*water-.526*.95*nickel-.21*.85*lithium);
  assert.equal(r.warnings.length,0,JSON.stringify(r.warnings));
  assert.ok(r.impacts[1].amount<0);
  const category=r.impacts[0].id,t=e.tree({result:r.id,category});
  near(t.children.reduce((a,c)=>a+c.amount,0)+t.self.direct,r.impacts[0].amount);
  const c=e.contributions({result:r.id,category,limit:3});
  near(c.processes.reduce((a,p)=>a+p.amount,0)+c.rest,c.total);near(c.total,r.impacts[0].amount);
  near(c.flows.reduce((a,f)=>a+f.amount,0),c.total);
});

test('units, resource inputs and per-location factors are converted',()=>{
  const s=base();
  apply(s,[{op:'create_flow',key:'p',name:'P',flowType:'product'},{op:'create_flow',key:'w',name:'W',flowType:'elementary',property:'Volume',category:'Resource/in water'},
    {op:'create_process',name:'X',location:'CN',reference:{flow:'$p',amount:2,unit:'t'},exchanges:[{flow:'$w',amount:500,unit:'l',input:true}]}]);
  const w=id(s,'Flow','W'),place=s.list('Location')[0].id;method(s,w,3);
  const run=regionalized=>new Engine(s).calculate({target:{type:'Process',id:id(s,'Process','X')},method:'m',amount:4000,regionalized}).impacts[0].amount;
  near(run(),3);
  const c=s.get('ImpactCategory','c');c.impactFactors.push({flow:{'@id':w},value:10,location:{'@id':place}});s.write(c);s.bump();
  // As in openLCA, factors for single places count only when asked for.
  near(run(),3);near(run(true),10);
});

test('allocation splits joint burdens and all shares add up',()=>{
  const s=base();
  apply(s,[...['a','b'].map(k=>({op:'create_flow',key:k,name:k,flowType:'product'})),{op:'create_flow',key:'e',name:'e',flowType:'elementary',category:'Emission to air'},
    {op:'create_process',name:'J',reference:{flow:'$a',amount:2,unit:'kg'},exchanges:[{flow:'$b',amount:6,unit:'kg'},{flow:'$e',amount:8,unit:'kg'}]}]);
  method(s,id(s,'Flow','e'));
  const target={type:'Process',id:id(s,'Process','J')},e=new Engine(s);
  let r=e.calculate({target,method:'m'});near(r.impacts[0].amount,8);assert.ok(r.warnings.some(w=>w.code==='no-allocation'));
  r=e.calculate({target,method:'m',allocation:'PHYSICAL'});near(r.impacts[0].amount,8);assert.ok(r.warnings.some(w=>w.code==='allocation-missing'));
  const p=s.get('Process',target.id);
  p.allocationFactors=[['a',.7],['b',.3]].map(([n,value])=>({allocationType:'ECONOMIC_ALLOCATION',product:{'@id':id(s,'Flow',n)},value}));s.write(p);s.bump();
  near(e.calculate({target,method:'m',allocation:'ECONOMIC'}).impacts[0].amount,5.6);
  // The formula of a factor comes before its stored value. Without allocation the other product is listed in the inventory.
  p.allocationFactors[0].formula='1 - .3';p.allocationFactors[0].value=.1;s.write(p);s.bump();
  near(e.calculate({target,method:'m',allocation:'ECONOMIC'}).impacts[0].amount,5.6);
  assert.deepEqual(e.calculate({target,method:'m',allocation:'NONE'}).inventory.map(f=>[f.name,f.amount]),[['b',6],['e',8]]);
  p.allocationFactors[0].formula='missing';s.write(p);s.bump();
  r=e.calculate({target,method:'m',allocation:'ECONOMIC'});near(r.impacts[0].amount,.8);assert.ok(r.warnings.some(w=>w.code==='formula'));
  // An exchange without a causal factor counts in full.
  near(e.calculate({target,method:'m',allocation:'CAUSAL'}).impacts[0].amount,8);
});

test('gaps are reported and a process that eats its whole output is refused',()=>{
  const s=base();
  apply(s,[...['a','b'].map(k=>({op:'create_flow',key:k,name:k,flowType:'product'})),{op:'create_flow',key:'e',name:'e',flowType:'elementary',category:'Emission to air'},
    {op:'create_process',name:'A',reference:{flow:'$a',amount:1,unit:'kg'},exchanges:[{flow:'$b',amount:1,unit:'kg',input:true},{flow:'$e',amount:1,unit:'kg'}]}]);
  method(s,'20aadc24-none');
  s.write({'@type':'ImpactCategory','@id':'c',name:'C',refUnit:'u',impactFactors:[]});s.bump();
  const e=new Engine(s),target={type:'Process',id:id(s,'Process','A')};
  assert.deepEqual(e.calculate({target,method:'m'}).warnings.map(w=>w.code).sort(),['method-mismatch','no-factor','unlinked']);
  apply(s,[{op:'create_process',name:'B',reference:{flow:id(s,'Flow','b'),amount:1,unit:'kg'},exchanges:[{flow:id(s,'Flow','a'),amount:1,unit:'kg',input:true}]}]);
  assert.throws(()=>e.calculate({target,method:'m'}),/no stable solution/);
});

test('proposals leave the database alone until committed, and a commit is one undo step',()=>{
  const s=new Store(':memory:');demo(s);
  const p=s.get('Process',id(s,'Process','Gas'.length&&'Heat production, gas boiler')),before=JSON.stringify(p),x=p.exchanges[1];
  const draft=plan(s,[{op:'update_exchange',process:p['@id'],internalId:x.internalId,amount:.07,source:'user'}]);
  assert.equal(JSON.stringify(s.get('Process',p['@id'])),before);
  assert.match(draft.steps[0].lines[0].before,/0\.062/);
  const n=s.commit('edit','assistant',draft.writes);
  assert.equal(s.get('Process',p['@id']).exchanges[1].amount,.07);
  s.undo(n);assert.equal(JSON.stringify(s.get('Process',p['@id'])),before);
  assert.throws(()=>s.undo(n),/already/);
  assert.throws(()=>plan(s,[{op:'add_exchange',process:p['@id'],flow:'Methane, fossil',amount:1,unit:'kWh'}]),/does not fit/);
  assert.throws(()=>plan(s,[{op:'add_exchange',process:p['@id'],flow:'Sulfuric acid',amount:1,input:true,provider:p['@id']}]),/does not supply/);
});

test('JSON-LD export and import give the same result',async()=>{
  const a=new Store(':memory:');demo(a);
  const {objects}=await readPackage(await writePackage(a)),b=new Store(':memory:');importObjects(b,objects);
  const run=s=>new Engine(s).calculate({target:{type:'ProductSystem',id:s.list('ProductSystem')[0].id},method:'demo-indicators'}).impacts.map(i=>i.amount);
  assert.deepEqual(run(a),run(b));
  assert.equal(importObjects(b,objects).kept,objects.length);
});

test('sensitivity and Monte Carlo agree with direct recalculation and repeat with the same seed',()=>{
  const s=new Store(':memory:');demo(s);const e=new Engine(s),target={type:'ProductSystem',id:s.list('ProductSystem')[0].id},args={target,method:'demo-indicators'};
  const r=e.sensitivity({...args,category:'demo-gwp100',step:.1}),power=r.rows.find(p=>p.name==='power_use');
  near(power.high,e.calculate({...args,parameters:{[power.key]:2.09}}).impacts[0].amount);
  const u=e.uncertainty({...args,runs:200}),v=e.uncertainty({...args,runs:200});
  assert.deepEqual(u,v);assert.equal(u.failed,0);assert.ok(u.rows[0].p5<r.base&&r.base<u.rows[0].p95);
});

// Real databases mix units: one power plant next to a milligram. The solution must not depend on them.
test('large networks with very different units are solved in both directions',()=>{
  let seed=5;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648,n=2500,size=Float64Array.from({length:n},()=>10**(rnd()*22-11));size[0]=1;
  const plain=Array.from({length:n},(_,j)=>{const c=new Map();for(let k=0;k<11;k++){const i=Math.floor(rnd()*n);if(i!==j)c.set(i,rnd()*.075);}return c;}),scaled=plain.map((c,j)=>new Map([...c].map(([i,v])=>[i,v*size[i]/size[j]])));
  const a=new Matrix(n,plain),b=new Matrix(n,scaled),d=new Float64Array(n),g=Float64Array.from({length:n},(_,i)=>size[i]>1e6?rnd():0),h=g.map((v,i)=>v/size[i]);d[0]=1;
  const x=a.solve(d).x,y=b.solve(d),u=a.solve(g,true).x,w=b.solve(h,true);
  for(let i=0;i<n;i++){near(y.x[i]/size[i],x[i],1e-8);assert.ok(Math.abs(w.x[i]*size[i]-u[i])<=1e-8*u[i]);}
  // A loop that makes no more than it uses still has no solution.
  const loop=scaled.map(c=>new Map(c));loop[1]=new Map([[2,1]]);loop[2]=new Map([[1,1]]);loop[0].set(1,1);assert.throws(()=>new Matrix(n,loop).solve(d),/no stable solution/);
});
test('iterative and direct solvers agree on a large random network',()=>{
  let q=7;const rnd=()=>(q=q*16807%2147483647)/2147483647;
  const make=n=>new Matrix(n,Array.from({length:n},()=>{const m=new Map();for(let k=0;k<8;k++)m.set(Math.floor(rnd()*n),rnd()*.2-.03);return m;}));
  const m=make(500),d=new Float64Array(500);d[0]=1;
  for(const t of [false,true]){
    const x=m.direct(d,t),y=m.sweep(d,t,1),z=m.krylov(d,t,1);
    for(let i=0;i<500;i++){near(x[i],y[i],1e-8);near(x[i],z[i],1e-7);}
  }
  const big=make(20000),e=new Float64Array(20000);e[0]=1;
  assert.ok(big.solve(e).residual<1e-9);
});

// The expected numbers come from olca-core 2.7.1. test/parity compares many random systems in the same way.
test('directions, open products, sub-systems and stored results count as in openLCA',()=>{
  const s=base();
  apply(s,[...['a','b','open'].map(k=>({op:'create_flow',key:k,name:k,flowType:'product'})),{op:'create_flow',key:'e',name:'e',flowType:'elementary',category:'Emission to air'},
    {op:'create_process',name:'A',parameters:[{name:'x',value:2}],reference:{flow:'$a',amount:1,unit:'kg'},exchanges:[{flow:'$e',amount:2,formula:'x',unit:'kg'}]},
    {op:'create_process',name:'B',reference:{flow:'$b',amount:1,unit:'kg'},exchanges:[{flow:'$a',amount:3,unit:'kg',input:true},{flow:'$open',amount:4,unit:'kg',input:true},{flow:'$e',amount:1,unit:'kg'}]}]);
  const flow=n=>({'@id':id(s,'Flow',n)}),process=n=>s.get('Process',id(s,'Process',n)),A=process('A'),B=process('B'),ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name});
  method(s,flow('e')['@id']);
  const c=s.get('ImpactCategory','c'),set=x=>{s.write({...c,...x});s.bump();},system=(id,p,links=[],x={})=>{s.write({'@type':'ProductSystem','@id':id,name:id,linking:'given',refProcess:ref(p),refExchange:{internalId:1},targetAmount:1,processLinks:links,...x});return s.get('ProductSystem',id);};
  const e=new Engine(s),run=(id,x)=>e.calculate({target:{type:'ProductSystem',id},method:'m',...x}),input=B.exchanges.find(x=>x.isInput&&x.flow.name==='a');
  const link=p=>[{provider:ref(p),flow:flow('a'),process:ref(B),exchange:{internalId:input.internalId}}];
  const inner=system('inner',A);system('alone',B);system('outer',B,link(inner));s.bump();
  near(run('alone').impacts[0].amount,1);near(run('outer').impacts[0].amount,7);
  near(run('outer',{parameters:{[A['@id']+'::x']:5}}).impacts[0].amount,16);
  assert.ok(e.parameters({type:'ProductSystem',id:'outer'}).some(p=>p.name==='x'));
  assert.deepEqual(run('alone').inventory.filter(f=>f.input).map(f=>[f.name,f.amount]),[['a',3],['open',4]]);
  set({direction:'INPUT'});near(run('alone').impacts[0].amount,-1);
  set({impactFactors:[{flow:flow('open'),value:1}]});near(run('alone').impacts[0].amount,4);
  set({impactFactors:c.impactFactors});
  const result=x=>s.write({'@type':'Result','@id':'r',name:'r',flowResults:[{flow:flow('a'),isRefFlow:true,amount:2},{flow:flow('e'),amount:8}],impactResults:[{indicator:{'@id':'c'},amount:10}],...x});
  result();system('stored',B,link(s.get('Result','r')));s.bump();near(run('stored').impacts[0].amount,13);
  result({impactMethod:{'@id':'m'}});s.bump();const r=run('stored');near(r.impacts[0].amount,16);
  near(e.contributions({result:r.id,category:'c'}).flows.reduce((a,f)=>a+f.amount,0),16);
  system('inner',A,[],{processLinks:[{provider:{'@id':'outer'},flow:flow('a'),process:ref(A),exchange:{internalId:2}}]});
  const p=process('A');p.exchanges.push({...input,internalId:2});s.write(p);s.bump();assert.throws(()=>run('outer'),/contains itself/);
});

test('Monte Carlo draws impact factors, and log-normal values keep their mean',()=>{
  const s=new Store(':memory:');demo(s);
  for(const p of s.all('Process')){for(const x of p.exchanges)delete x.uncertainty;for(const x of p.parameters||[])delete x.uncertainty;s.write(p);}
  for(const p of s.all('Parameter')){delete p.uncertainty;s.write(p);}
  const target={type:'ProductSystem',id:s.list('ProductSystem')[0].id},args={target,method:'demo-indicators',runs:4000};
  s.bump();const e=new Engine(s),base=e.calculate(args).impacts[0].amount;
  assert.throws(()=>e.uncertainty(args),/no .*uncertainty|has an uncertainty/i);
  const c=s.get('ImpactCategory','demo-gwp100'),f=c.impactFactors[0];
  f.uncertainty={distributionType:'LOG_NORMAL_DISTRIBUTION',geomMean:f.value,geomSd:1.5};s.write(c);s.bump();
  const u=e.uncertainty(args).rows.find(r=>r.id==='demo-gwp100');
  assert.ok(u.sd>0&&Math.abs(u.mean-base)<4*u.sd/Math.sqrt(4000),u.mean+' ≠ '+base);
});

// The six cases of the roadmap: complete, a category missing, all places unmatched, some unmatched, a real zero, and contributions that cancel.
test('a total says whether something is missing in it, and names it',()=>{
  const s=base();
  apply(s,[{op:'create_flow',key:'a',name:'a',flowType:'product'},...['e','f'].map(k=>({op:'create_flow',key:k,name:k,flowType:'elementary',category:'Emission to air'})),
    {op:'create_process',name:'A',reference:{flow:'$a',amount:1,unit:'kg'},exchanges:[{flow:'$e',amount:2,unit:'kg'},{flow:'$f',amount:2,unit:'kg'}]}]);
  const flow=n=>({'@id':id(s,'Flow',n)}),pid=id(s,'Process','A'),e=new Engine(s),place=n=>{s.write({'@type':'Location','@id':n,name:n,code:n});return {'@id':n};};
  const here=place('here'),there=place('there'),p=s.get('Process',pid);p.location=here;s.write(p);
  method(s,flow('e')['@id']);const c=s.get('ImpactCategory','c');
  const run=(impactFactors,x)=>{s.write({...c,impactFactors});s.bump();return e.calculate({target:{type:'Process',id:pid},method:'m',...x});};
  const one=(f,value,x)=>({flow:flow(f),value,...x}),codes=r=>r.impacts[0].issues.map(i=>[i.code,i.flow?.name]),region={regionalized:true};
  let r=run([one('e',3)]);near(r.impacts[0].amount,6);assert.equal(r.status,'valid');assert.deepEqual(r.impacts[0].issues,[]);
  r=run([one('e',3,{location:there}),one('f',1,{location:there})],region);
  assert.equal(r.impacts[0].amount,0);assert.equal(r.status,'partial');assert.deepEqual(codes(r).sort(),[['place-missing','e'],['place-missing','f']]);
  assert.deepEqual(r.impacts[0].issues[0].places,['here']);assert.deepEqual(r.impacts[0].issues[0].processes.map(x=>x.id),[pid]);
  r=run([one('e',3,{location:there}),one('f',1,{location:here})],region);near(r.impacts[0].amount,2);assert.deepEqual(codes(r),[['place-missing','e']]);
  r=run([one('e',3,{location:there}),one('f',1)]);near(r.impacts[0].amount,2);assert.deepEqual(codes(r),[['place-only','e']]);
  for(const list of [[one('e',0)],[one('e',1),one('f',-1)],[one('e',0,{location:here})]]){r=run(list,region);assert.equal(r.impacts[0].amount,0);assert.equal(r.status,'valid');}
  r=run([one('e',3,{unit:{'@id':'gone'},flowProperty:{'@id':'gone'}})]);assert.equal(r.impacts[0].amount,null);assert.equal(r.status,'failed');
  const m=s.get('ImpactMethod','m');s.write({...m,impactCategories:[...m.impactCategories,{'@id':'gone',name:'Gone'}]});r=run([one('e',3)]);
  assert.deepEqual(r.impacts.map(i=>[i.id,i.amount,i.status]),[['c',6,'valid'],['gone',null,'unavailable']]);
  assert.throws(()=>e.contributions({result:r.id,category:'gone'}),/no result/);
});

test('saved systems keep their suppliers, and a missing one is reported instead of replaced',()=>{
  const s=base(),e=new Engine(s);
  apply(s,[...['a','b'].map(k=>({op:'create_flow',key:k,name:k,flowType:'product'})),{op:'create_flow',key:'e',name:'e',flowType:'elementary'},
    {op:'create_process',name:'M',reference:{flow:'$a',amount:1,unit:'kg'},exchanges:[{flow:'$e',amount:2,unit:'kg'}]},
    {op:'create_process',name:'R',parameters:[{name:'on',value:0}],reference:{flow:'$b',amount:1,unit:'kg'},exchanges:[{flow:'$a',amount:1,formula:'on',unit:'kg',input:true}]}]);
  method(s,id(s,'Flow','e'));const R=s.get('Process',id(s,'Process','R')),M=id(s,'Process','M');
  const o={'@type':'ProductSystem','@id':'x',name:'x',linking:'lock',refProcess:{'@id':R['@id']},refExchange:{internalId:R.exchanges.find(x=>x.isQuantitativeReference).internalId},targetAmount:1};
  const save=limit=>{o.linking='lock';const batch=s.commit('x','person',[{type:'ProductSystem',id:'x',object:o}]);return settle(s,e,batch,[o],limit)[0];};
  const run=()=>e.calculate({target:{type:'ProductSystem',id:'x'},method:'m',parameters:{[R['@id']+'::on']:1}}),codes=()=>run().warnings.map(w=>w.code);
  // The amount is 0 while saving, but the link is kept for when it is not.
  assert.equal(save().stored,true);assert.equal(o.linking,'given');assert.equal(o.processLinks.length,1);near(run().impacts[0].amount,2);
  const copy=()=>{const n=s.get('Process',M);n['@id']='aaa';n.name='A better one';n.exchanges.find(x=>!x.isQuantitativeReference).amount=9;s.write(n);s.bump();};
  copy();near(run().impacts[0].amount,2);
  s.erase('Process',M);s.bump();const r=run();assert.equal(r.impacts[0].amount,0);assert.equal(r.status,'partial');assert.ok(r.warnings.some(w=>w.code==='provider-gone'));
  s.undo(s.history()[0].id);assert.equal(s.get('ProductSystem','x'),null);
  // Too large to store: the change is reported.
  assert.equal(save(0).stored,false);assert.equal(o.linking,'auto');assert.deepEqual(codes(),[]);
  const back=s.get('Process','aaa');back['@id']='a first';s.erase('Process','aaa');back['@id']='bbb';s.write(back);s.bump();assert.ok(codes().includes('links-changed'));
});

test('comparisons match by ID and keep what does not match',()=>{
  const a=(id,name,amount,unit='kg',x)=>({id,name,amount,unit,...x}),c=comparison([a('1','A',1),a('2','B',5),a('3','C',-2),a('4','D',0),a('5','E',null,'kg',{status:'unavailable'}),a('6','F',1,'kg CO2 eq')],
    [a('1','A',1+1e-9),a('9','B',5),a('3','C',-3),a('4','D',1e-20),a('5','E',1),a('6','F',1,'t'),a('7','G',4)]),by=k=>c.rows.find(r=>r.id===k);
  assert.ok(by('1').equal&&by('4').equal);assert.equal(by('4').relative,null);near(by('3').difference,1);near(by('3').relative,1/3);
  assert.deepEqual(['2','9','5','6','7'].map(k=>by(k).reason),['only-ours','only-theirs','no-result','unit','only-theirs']);assert.equal(by('2').alike,'9');
  assert.equal(c.verdict,'different');assert.equal(comparison([],[]).verdict,'incomplete');assert.equal(comparison([a('1','A',1)],[a('1','A',1)]).verdict,'equal');
  assert.equal(comparison([a('1','A',1),a('1','A',1)],[a('1','A',1)]).rows[0].reason,'duplicate');
});

test('the parity check fails on anything missing, doubled, altered or not a number',()=>{
  const rows=[['x impact 1',1],['x impact 2',-2]],ok=(a,b)=>check(a,b,{optional:k=>k.includes(' flow ')}).ok;
  assert.ok(ok(rows,rows));assert.ok(ok([...rows,['x flow 1',0]],rows));
  for(const bad of [[],rows.slice(1),[...rows,rows[0]],[...rows,['x impact 3',0]],[...rows,['x flow 1',1]],[['x impact 1',1.001],rows[1]],[['x impact 1',NaN],rows[1]]]){assert.ok(!ok(rows,bad));assert.ok(!ok(bad,rows));}
  assert.ok(!ok([],[]));
});

test('a sensitivity run names the parameters it leaves out',()=>{
  const s=base();
  apply(s,[{op:'create_flow',key:'a',name:'a',flowType:'product'},{op:'create_flow',key:'e',name:'e',flowType:'elementary'},
    {op:'create_process',name:'A',parameters:Array.from({length:63},(_,i)=>({name:'p'+i,value:1})),reference:{flow:'$a',amount:1,unit:'kg'},exchanges:[{flow:'$e',amount:2,unit:'kg'}]}]);
  method(s,id(s,'Flow','e'));const r=new Engine(s).sensitivity({target:{type:'Process',id:id(s,'Process','A')},method:'m',category:'c'});
  assert.equal(r.rows.length+r.left.length,63);assert.equal(r.left.length,3);
});
