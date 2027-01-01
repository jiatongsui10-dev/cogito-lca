// Laws that every correct LCA engine obeys, whatever the model. They need no openLCA and no stored numbers, so they also hold for features that openLCA lacks.
// The expected totals come from exact fractions, solved here by plain elimination. Nothing of the engine is used for them.
import test from 'node:test';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {Store} from '../src/core/store.mjs';import {Engine} from '../src/core/engine.mjs';import {seed,demo} from '../src/core/sample.mjs';import {processes,grouped} from '../src/core/analysis.mjs';
import {readPackage,importObjects,writePackage} from '../src/core/exchange-zip.mjs';
const near=(a,b,what='',e=1e-9)=>assert.ok(Math.abs(a-b)<=e*Math.max(1e-6,Math.abs(a),Math.abs(b)),what+' '+a+' ≠ '+b);
const mass='93a60a56-a3c8-11da-a746-0800200b9a66',at=(type,id)=>({'@type':type,'@id':id}),random=q=>()=>(q=q*16807%2147483647)/2147483647;

// Exact fractions.
const gcd=(a,b)=>{a=a<0n?-a:a;while(b)[a,b]=[b,a%b];return a;},F=(n,d=1n)=>{n=BigInt(n);d=BigInt(d);const g=gcd(n,d<0n?-d:d)*(d<0n?-1n:1n)||1n;return [n/g,d/g];};
const add=(a,b)=>F(a[0]*b[1]+b[0]*a[1],a[1]*b[1]),mul=(a,b)=>F(a[0]*b[0],a[1]*b[1]),neg=a=>[-a[0],a[1]],div=(a,b)=>F(a[0]*b[1],a[1]*b[0]),num=a=>Number(a[0]*10n**30n/a[1])/1e30;
function solve(A,b){
  const n=b.length,M=A.map((r,i)=>[...r,b[i]]);
  for(let k=0;k<n;k++){const p=M.findIndex((r,i)=>i>=k&&r[k][0]);assert.ok(p>=0,'singular');[M[k],M[p]]=[M[p],M[k]];for(let i=0;i<n;i++){if(i===k||!M[i][k][0])continue;const f=div(M[i][k],M[k][k]);for(let j=k;j<=n;j++)M[i][j]=add(M[i][j],neg(mul(f,M[k][j])));}}
  return M.map((r,i)=>div(r[n],r[i]));
}
// A random network with loops, own use, credits, waste and two products in some processes. All numbers are hundredths.
function network(q){
  const r=random(q),n=3+Math.floor(r()*6),c=(a,b)=>a+Math.floor(r()*(b-a)),list=[];
  for(let i=0;i<n;i++)list.push({waste:i>0&&r()<.2,makes:c(50,300),also:i>0&&r()<.3?c(20,200):0,uses:Array.from({length:n},(_,j)=>r()<.45?{j,v:c(1,18),credit:r()<.2}:null).filter(Boolean),emits:[c(0,300),c(0,40)],takes:c(0,500)});
  return list;
}
const factors={a:[100,2980],b:[0,-700]},resource=-130; // hundredths; as in openLCA, a factor for a resource multiplies the amount taken
// Total per category, by exact fractions. Two products share by mass.
function exact(net,demand){
  const n=net.length,H=v=>F(v,100),share=net.map(p=>F(p.makes,p.makes+p.also));
  const A=net.map((_,i)=>net.map((p,j)=>{let z=F(0);for(const u of p.uses)if(u.j===i)z=add(z,mul(share[j],mul(H(u.credit?-u.v:u.v),div(F(1),H(p.makes)))));return add(F(i===j?1:0),neg(z));}));
  const x=solve(A,net.map((_,i)=>i?F(0):H(demand))),total=f=>x.reduce((s,v,j)=>add(s,mul(v,mul(share[j],div(f(net[j]),H(net[j].makes))))),F(0));
  return {a:num(total(p=>add(mul(H(factors.a[0]),H(p.emits[0])),mul(H(factors.a[1]),H(p.emits[1]))))),b:num(total(p=>add(mul(H(factors.b[1]),H(p.emits[1])),mul(H(resource),H(p.takes))))),x:x.map(num)};
}
const units=s=>new Map(s.get('UnitGroup',s.get('FlowProperty',mass).unitGroup['@id']).units.map(u=>[u.name,u['@id']]));
// The same network as data. unit, order, tag and split (one line as two) change how it is written down, not what it means.
function write(s,net,{unit=()=>'kg',turn=l=>l,tag='',split=false}={}){
  const u=units(s),per={kg:1,g:1000,t:.001,mg:1e6},id=x=>tag+x,flow=(key,flowType,category='')=>({'@type':'Flow','@id':id(key),name:key,flowType,category,flowProperties:[{isRefFlowProperty:true,conversionFactor:1,flowProperty:at('FlowProperty',mass)}]});
  const q=(key,v,more)=>{const n=unit();return {flow:at('Flow',id(key)),flowProperty:at('FlowProperty',mass),unit:at('Unit',u.get(n)),amount:v/100*per[n],isInput:false,...more};};
  const objects=[flow('e0','ELEMENTARY_FLOW','Emissions'),flow('e1','ELEMENTARY_FLOW','Emissions'),flow('r','ELEMENTARY_FLOW','Resource'),...net.flatMap((p,i)=>[flow('p'+i,p.waste?'WASTE_FLOW':'PRODUCT_FLOW'),...(p.also?[flow('c'+i,'PRODUCT_FLOW')]:[])])];
  for(const [i,p] of net.entries()){
    const list=[q('p'+i,p.makes,{isInput:p.waste,isQuantitativeReference:true}),...(p.also?[q('c'+i,p.also)]:[]),
      // A credit for a product stands among the outputs, or among the inputs in openLCA's files. Waste to be treated is an output, and its credit an input.
      ...p.uses.map(x=>q('p'+x.j,x.v,{isInput:x.credit?net[x.j].waste?true:false:!net[x.j].waste,isAvoidedProduct:x.credit,defaultProvider:at('Process',id('q'+x.j))})),q('e0',p.emits[0]),q('e1',p.emits[1]),q('r',p.takes,{isInput:true})];
    objects.push({'@type':'Process','@id':id('q'+i),name:'P'+i,processType:'UNIT_PROCESS',parameters:[],defaultAllocationMethod:'PHYSICAL_ALLOCATION',allocationFactors:p.also?['p','c'].map(k=>({allocationType:'PHYSICAL_ALLOCATION',product:at('Flow',id(k+i)),value:(k==='p'?p.makes:p.also)/(p.makes+p.also)})):[],exchanges:turn(split?list.flatMap(e=>e.isQuantitativeReference?[e]:[{...e,amount:e.amount*.3},{...e,amount:e.amount*.7}]):list).map((e,k)=>({...e,internalId:k+1}))});
  }
  const factor=(key,v)=>{const n=unit();return {flow:at('Flow',id(key)),flowProperty:at('FlowProperty',mass),unit:at('Unit',u.get(n)),value:v/100/per[n]};},category=(k,list)=>({'@type':'ImpactCategory','@id':id(k),name:k,refUnit:'x',impactFactors:list});
  objects.push(category('a',[factor('e0',factors.a[0]),factor('e1',factors.a[1])]),category('b',[factor('e1',factors.b[1]),factor('r',resource)]),{'@type':'ImpactMethod','@id':id('m'),name:'M',impactCategories:['a','b'].map(k=>at('ImpactCategory',id(k)))});
  s.transaction(()=>{for(const o of turn(objects))s.write(o);for(const o of objects)if(o['@type']==='Process')s.write(o);s.bump();});
  const e=new Engine(s),run=(amount=1,more)=>e.calculate({target:{type:'Process',id:id('q0')},method:id('m'),amount,...more});return {engine:e,run,id,totals:(...x)=>{const r=run(...x);return {a:r.impacts[0].amount,b:r.impacts[1].amount,status:r.status,r};}};
}
const fresh=()=>{const s=new Store(':memory:');seed(s);return s;},shuffled=r=>l=>{l=[...l];for(let i=l.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[l[i],l[j]]=[l[j],l[i]];}return l;};
const all=Array.from({length:150},(_,i)=>i*7919+3).map(q=>({q,net:network(q)}));

test('150 random networks equal exact fractions, whatever unit, order and number of lines the data are written in',()=>{
  for(const {q,net} of all){
    const want=exact(net,100),r=random(q+1),m=write(fresh(),net),t=m.totals();assert.equal(t.status,'valid');near(t.a,want.a,q+' a');near(t.b,want.b,q+' b');m.engine.state(t.r.id).nodes.forEach((n,j)=>near(m.engine.state(t.r.id).x[j],want.x[+n.process.slice(1)],q+' x'));
    const other=write(fresh(),net,{unit:()=>['kg','g','t','mg'][Math.floor(r()*4)],turn:shuffled(r),tag:'z'+q+'-',split:true}).totals();near(other.a,want.a,q+' a, rewritten');near(other.b,want.b,q+' b, rewritten');
  }
});
test('a result grows with its amount, and its parts add up to it',()=>{
  for(const {q,net} of all.slice(0,60)){
    const m=write(fresh(),net),one=m.totals(),many=m.totals(37.5);near(many.a,37.5*one.a,q);near(many.b,37.5*one.b,q);
    for(const k of ['a','b']){
      const ask={result:many.r.id,category:k},rows=processes(m.engine,{...ask,limit:1e5}).rows;near(rows.reduce((s,x)=>s+x.direct,0),many[k],q+' processes');near(grouped(m.engine,{...ask,by:'category'}).rows.reduce((s,x)=>s+x.amount,0),many[k],q+' folders');
      const t=m.engine.tree(ask);near(t.self.direct+t.children.reduce((s,x)=>s+x.amount,0),many[k],q+' tree');near(m.engine.contributions({...ask,limit:1e5}).flows.reduce((s,x)=>s+x.amount,0),many[k],q+' flows');
    }
  }
});
test('the products of a process share its burden without loss or double counting',()=>{
  let seen=0;
  for(const {q,net} of all)for(const [i,p] of net.entries()){
    if(!p.also||p.uses.length)continue;seen++;
    const m=write(fresh(),net),part=(flow,amount)=>{const s=m.engine.store;s.write({'@type':'ProductSystem','@id':'s'+flow,name:flow,refProcess:at('Process','q'+i),refExchange:{internalId:s.get('Process','q'+i).exchanges.find(e=>e.flow['@id']===flow).internalId},linking:'auto'});s.bump();return m.engine.calculate({target:{type:'ProductSystem',id:'s'+flow},method:'m',amount:amount/100}).impacts[0].amount;};
    near(part('p'+i,p.makes)+part('c'+i,p.also),(p.emits[0]*factors.a[0]+p.emits[1]*factors.a[1])/1e4,q);
  }
  assert.ok(seen>=5,String(seen));
});
test('what one process sells and the next one buys cancels out in the costs',()=>{
  const s=fresh(),m=write(s,[{waste:false,makes:100,also:0,uses:[{j:1,v:100}],emits:[0,0],takes:0},{waste:false,makes:200,also:0,uses:[],emits:[0,0],takes:300}]),price=(id,key,costValue)=>{const p=s.get('Process',id);Object.assign(p.exchanges.find(e=>e.flow['@id']===key),{costValue,currency:at('Currency','eur')});s.write(p);};
  s.write({'@type':'Currency','@id':'eur',name:'Euro',code:'EUR',conversionFactor:1,refCurrency:at('Currency','eur')});
  // The supplier sells 2 kg for 8 and pays 3 for what it takes. The buyer pays 4 for 1 kg and sells its product for 10.
  price('q1','p1',8);price('q1','r',3);price('q0','p1',4);price('q0','p0',10);s.bump();near(m.run().costs.net,3/2-10);near(m.run(4).costs.net,4*(3/2-10));
});
test('data written to an openLCA package and read again give the same totals',async()=>{
  for(const {q,net} of all.slice(0,12)){
    const s=fresh(),m=write(s,net),before=m.totals(),copy=new Store(':memory:');importObjects(copy,(await readPackage(await writePackage(s))).objects);
    const after=new Engine(copy).calculate({target:{type:'Process',id:'q0'},method:'m',amount:1}).impacts;near(after.find(i=>i.id==='a').amount,before.a,q);near(after.find(i=>i.id==='b').amount,before.b,q);
  }
});
// One process with independent uncertain emissions. The sum is linear, so its mean and spread are known.
const spreads={uniform:[{distributionType:'UNIFORM_DISTRIBUTION',minimum:2,maximum:8},5,36/12],normal:[{distributionType:'NORMAL_DISTRIBUTION',mean:10,sd:1.5},10,2.25],triangle:[{distributionType:'TRIANGLE_DISTRIBUTION',minimum:1,mode:2,maximum:6},3,(1+4+36-2-6-12)/18],
  // As in openLCA, the stored geometric mean is the mean of the draws.
  lognormal:[{distributionType:'LOG_NORMAL_DISTRIBUTION',geomMean:4,geomSd:1.3},4,16*(Math.exp(Math.log(1.3)**2)-1)]};
function uncertain(list){
  const s=fresh(),m=write(s,[{waste:false,makes:100,also:0,uses:[],emits:[0,0],takes:0}]),p=s.get('Process','q0');p.exchanges=[p.exchanges[0]];
  for(const [k,u] of list.entries()){s.write({...s.get('Flow','e0'),'@id':'u'+k,name:'u'+k});p.exchanges.push({internalId:10+k,isInput:false,flow:at('Flow','u'+k),amount:u.mean??u.geomMean??u.mode??5,uncertainty:u});}
  const c=s.get('ImpactCategory','a');c.impactFactors=list.map((_,k)=>({flow:at('Flow','u'+k),value:1}));s.write(c);s.write(p);s.bump();return (runs,seed)=>m.engine.uncertainty({target:{type:'Process',id:'q0'},method:'m',runs,seed},{limit:Infinity,raw:true}).rows.find(r=>r.id==='a');
}
test('simulated means and spreads agree with the formulas of the distributions',()=>{
  const n=20000;
  for(const [name,list] of [...Object.keys(spreads).map(k=>[k,[k]]),['sum',Object.keys(spreads)]]){
    const r=uncertain(list.map(k=>spreads[k][0]))(n,11),mean=list.reduce((s,k)=>s+spreads[k][1],0),sd=Math.sqrt(list.reduce((s,k)=>s+spreads[k][2],0));
    // Four and a half standard errors: a correct engine misses this once in some 150,000 comparisons.
    assert.ok(Math.abs(r.mean-mean)<4.5*sd/Math.sqrt(n),name+' mean '+r.mean+' instead of '+mean);assert.ok(Math.abs(r.sd/sd-1)<.04,name+' spread '+r.sd+' instead of '+sd);assert.equal(r.values.length,n);
  }
  const u=uncertain([spreads.uniform[0]])(n,3);for(const [k,v] of [['p5',2.3],['median',5],['p95',7.7]])near(u[k],v,k,.03);
});
test('a second program on a copy of the database gives the same digits, also in a simulation',t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'cogito-laws-'));t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  const file=path.join(dir,'a.db'),s=new Store(file);demo(s);const args={target:{type:'ProductSystem',id:s.all('ProductSystem')[0]['@id']},method:'demo-indicators'};
  const here=e=>JSON.stringify([e.calculate(args).impacts.map(i=>i.amount),e.uncertainty({...args,runs:200,seed:9},{raw:true}).rows.map(r=>r.values)]),mine=here(new Engine(s));s.db.prepare('VACUUM INTO ?').run(path.join(dir,'b.db'));s.close();
  const code="const {Store}=await import('./src/core/store.mjs'),{Engine}=await import('./src/core/engine.mjs');const e=new Engine(new Store(process.argv[1])),args=JSON.parse(process.argv[2]);process.stdout.write(JSON.stringify([e.calculate(args).impacts.map(i=>i.amount),e.uncertainty({...args,runs:200,seed:9},{raw:true}).rows.map(r=>r.values)]));";
  assert.equal(execFileSync(process.execPath,['--no-warnings','--input-type=module','-e',code,path.join(dir,'b.db'),JSON.stringify(args)],{cwd:fileURLToPath(new URL('..',import.meta.url)),encoding:'utf8',maxBuffer:1e8}),mine);
});
