// Writes product systems that use every calculation rule, plus our results, for Systems.java to compare with olca-core:
// node test/parity/systems.mjs <folder> [seed] [mc]
// With details instead of mc it adds prices, scores, tags, groups and weights, and Details.java checks every way to break down a result.
// With mc, amounts, parameters and factors get distributions, and Simulation.java compares the spread of the results.
import {writeFileSync} from 'node:fs';
import {Store} from '../../src/core/store.mjs';
import {Engine,allocations} from '../../src/core/engine.mjs';
import {normalised,processes as perProcess,grouped,sankey,quality} from '../../src/core/analysis.mjs';
import {seed} from '../../src/core/sample.mjs';
import {writePackage} from '../../src/core/exchange-zip.mjs';
const [dir,start,mode]=process.argv.slice(2),mc=mode==='mc',details=mode==='details';
let q=+(start||5);const rnd=()=>(q=q*16807%2147483647)/2147483647,pick=l=>l[Math.floor(rnd()*l.length)],range=n=>Array.from({length:n},(_,i)=>i);
const s=new Store(':memory:');seed(s);
const ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name}),mass=s.all('FlowProperty').find(p=>p.name==='Mass'),units=s.get('UnitGroup',mass.unitGroup['@id']).units;
const unit=n=>{const u=units.find(u=>u.name===n);return {'@type':'Unit','@id':u['@id'],name:n};},put=o=>{s.write(o);return o;};
const quantity=(n='kg')=>({unit:unit(n),flowProperty:ref(mass)});
const flow=(id,flowType)=>put({'@type':'Flow','@id':id,name:id,flowType,flowProperties:[{isRefFlowProperty:true,conversionFactor:1,flowProperty:ref(mass)}]});
const places=['here','there','elsewhere'].map(n=>put({'@type':'Location','@id':n,name:n,code:n.slice(0,2)}));
const N=24,main=range(N).map(i=>flow('t'+i,i%6===4?'WASTE_FLOW':'PRODUCT_FLOW')),second=range(N).map(i=>i%4===1?flow('c'+i,'PRODUCT_FLOW'):null),open=flow('open','PRODUCT_FLOW');
const air=range(4).map(i=>flow('air'+i,'ELEMENTARY_FLOW')),raw=range(2).map(i=>flow('raw'+i,'ELEMENTARY_FLOW'));
put({'@type':'Parameter','@id':'g1',name:'g1',parameterScope:'GLOBAL_SCOPE',isInputParameter:true,value:1.4});
put({'@type':'Parameter','@id':'g2',name:'g2',parameterScope:'GLOBAL_SCOPE',isInputParameter:false,formula:'g1^2^0.5 + -1^2',value:0});
// Every distribution of openLCA, around the stored value.
const spread=(v,share)=>!mc||!v||rnd()>share?{}:{uncertainty:{'@type':'Uncertainty',...pick([{distributionType:'LOG_NORMAL_DISTRIBUTION',geomMean:v,geomSd:1.3},{distributionType:'NORMAL_DISTRIBUTION',mean:v,sd:Math.abs(v)*.1},
  {distributionType:'UNIFORM_DISTRIBUTION',minimum:v-Math.abs(v)*.3,maximum:v+Math.abs(v)*.2},{distributionType:'TRIANGLE_DISTRIBUTION',minimum:v-Math.abs(v)*.3,mode:v,maximum:v+Math.abs(v)*.5}])}};
const wasteOf=f=>f.flowType==='WASTE_FLOW',processes=[];
// Process 9 makes nothing: olca-core then treats it as empty. Its simulation fails on such a process, so it is left out there.
for(const i of range(N)){
  const list=[],add=e=>{list.push({internalId:list.length+1,...quantity(pick(['kg','g'])),...e});return list.at(-1);};
  add({flow:ref(main[i]),amount:i===9&&!mc?0:.5+rnd(),isInput:wasteOf(main[i]),isQuantitativeReference:true,...quantity()});
  if(second[i])add({flow:ref(second[i]),amount:.2+rnd(),isInput:false,...quantity()});
  for(const k of range(3)){const f=pick(main.filter((_,n)=>i!==9||n!==9)),credit=rnd()<.15;add({flow:ref(f),amount:.02+rnd()*.15,isInput:!wasteOf(f),isAvoidedProduct:credit,...quantity(),...(rnd()<.3&&{amountFormula:'l'+(k%2+1)+' * g2 / 9'})});}
  if(rnd()<.3)add({flow:ref(open),amount:rnd(),isInput:true});
  if(mc)for(const e of list.slice(1))Object.assign(e,spread(e.amount,.5));
  for(const f of air)if(rnd()<.7)add({flow:ref(f),...(v=>({amount:v,...spread(v,.6)}))(rnd()*3*(mc&&rnd()<.2?-1:1)),isInput:false,...(rnd()<.4&&{location:ref(pick(places))})});
  for(const f of raw)add({flow:ref(f),amount:rnd()*3,isInput:true});
  const factors=[];
  if(second[i])for(const [n,f] of [main[i],second[i]].entries()){
    if(rnd()<.85)factors.push({allocationType:'PHYSICAL_ALLOCATION',product:ref(f),value:n?.35:.65,...(rnd()<.5&&{formula:n?'1 - part':'part'})});
    factors.push({allocationType:'ECONOMIC_ALLOCATION',product:ref(f),value:n?.2:.8});
    for(const e of list.slice(2))if(rnd()<.7)factors.push({allocationType:'CAUSAL_ALLOCATION',product:ref(f),value:rnd(),exchange:{internalId:e.internalId},...(rnd()<.3&&{formula:'part / 2'})});
  }
  processes.push(put({'@type':'Process','@id':'p'+i,name:'p'+i,processType:'UNIT_PROCESS',location:ref(pick(places)),lastInternalId:list.length,exchanges:list,allocationFactors:factors,
    ...(rnd()<.9&&{defaultAllocationMethod:pick(['PHYSICAL_ALLOCATION','ECONOMIC_ALLOCATION','CAUSAL_ALLOCATION','NO_ALLOCATION'])}),
    parameters:[['l1',rnd()],['l2',null,'l1 * if(g1 > 1 & not(l1 > 2); 0.8; 3)'],['part',.6]].map(([name,value,formula])=>({'@type':'Parameter','@id':'p'+i+name,name,parameterScope:'PROCESS_SCOPE',isInputParameter:!formula,value:value??0,...(formula&&{formula}),...spread(value,.5)}))}));
}
const factor=(f,value,x)=>({flow:ref(f),value,...quantity(pick(['kg','g'])),...x,...spread(value,.5)});
const categories=range(5).map(k=>put({'@type':'ImpactCategory','@id':'k'+k,name:'k'+k,refUnit:'u',...(k===1&&{direction:'INPUT'}),...(k===2&&{direction:'OUTPUT'}),
  parameters:[{'@type':'Parameter','@id':'kp'+k,name:'w',parameterScope:'IMPACT_SCOPE',isInputParameter:true,value:.3+k}],
  impactFactors:[...air,...raw,open].flatMap((f,n)=>[...(rnd()<.85?[factor(f,rnd()*4,rnd()<.3?{formula:'w * g1'}:{})]:[]),...places.filter(()=>rnd()<.4).map(p=>factor(f,rnd()*9,{location:ref(p)}))])}));
const method=id=>put({'@type':'ImpactMethod','@id':id,name:id,impactCategories:categories.map(c=>({...ref(c),refUnit:'u'}))});
method('m');method('other');
// Every flow gets a place: once a flow without one is in its index, olca-core also drops the place of a process, depending on the order.
const waste=f=>f&&wasteOf(f),results=[['r-flows','other',true,true],['r-same','m',true,true],['r-impacts',null,false,true],['r-only','m',true,false]].map(([id,m,flows,impacts],n)=>{
  const f=main[n===3?4:n];
  return put({'@type':'Result','@id':id,name:id,...(m&&{impactMethod:{'@type':'ImpactMethod','@id':m,name:m}}),
    flowResults:[{flow:ref(f),isInput:waste(f),isRefFlow:true,amount:2.5,...quantity()},...(flows?[...air.slice(0,3).map(a=>({flow:ref(a),isInput:false,amount:rnd()*5,...quantity('g'),location:ref(pick(places))})),{flow:ref(raw[0]),isInput:true,location:ref(places[0]),amount:rnd(),...quantity()}]:[])],
    impactResults:impacts?categories.slice(0,4).map(c=>({indicator:ref(c),amount:rnd()*7})):[]});
});
const systems=[];
for(const n of range(8)){
  const root=processes[(n*5+2)%N],links=[],used=new Set([root['@id']]),queue=[root],refs=new Map([[root['@id'],ref(root)]]);
  while(queue.length){const p=queue.shift();for(const e of p.exchanges){
    const f=s.get('Flow',e.flow['@id']);
    if(f.flowType==='ELEMENTARY_FLOW'||e.isInput===wasteOf(f)||rnd()<.12)continue;
    // Suppliers can be processes, results, and systems made earlier.
    const options=[processes.find(p=>p.exchanges[0].flow['@id']===f['@id']),...results.filter(r=>r.flowResults[0].flow['@id']===f['@id']),...systems.filter(x=>x.product===f['@id']).map(x=>x.system)].filter(Boolean);
    if(!options.length)continue;
    const o=options.length>1&&rnd()<.75?pick(options.slice(1)):options[0];
    links.push({provider:ref(o),flow:ref(f),process:ref(p),exchange:{internalId:e.internalId}});refs.set(o['@id'],ref(o));
    if(o['@type']==='Process'&&!used.has(o['@id'])){used.add(o['@id']);queue.push(o);}
  }}
  const e=root.exchanges[0],redef=(name,value,p,isProtected)=>({name,value,isProtected:!!isProtected,...(p&&{context:ref(p)})});
  const system=put({'@type':'ProductSystem','@id':'s'+n,name:'s'+n,linking:'given',refProcess:ref(root),refExchange:{internalId:e.internalId},targetAmount:1+rnd(),targetUnit:e.unit,targetFlowProperty:e.flowProperty,processes:[...refs.values()],processLinks:links,
    parameterSets:n%3?[{name:'set',isBaseline:true,parameters:[redef('g1',1.1+n/10,null,n%2),redef('PART',.45,pick(processes),true),redef('l1',.7,root),redef('l2',.4,pick(processes)),redef('w',2,categories[0])]}]:[]});
  systems.push({system,product:e.flow['@id']});
}
if(details)extras();
s.bump();
const e=new Engine(s),lines=[],codes=new Map();
// The simulation of olca-core forgets the places inside sub-systems, although its calculation keeps them. So places are only compared without sub-systems.
if(details)breakdown();
else if(mc)for(const {system} of systems)for(const regionalized of [false,true]){
  if(regionalized&&system.processLinks.some(l=>l.provider['@type']==='ProductSystem'))continue;
  const u=e.uncertainty({target:{type:'ProductSystem',id:system['@id']},method:'m',regionalized,runs:5000});
  for(const r of u.rows)lines.push([system['@id'],'DEFAULT',regionalized,'impact',r.id,r.mean,r.sd,r.p5,r.p95].join('\t'));
}else for(const {system} of systems)for(const allocation of allocations)for(const regionalized of [false,true]){
  const r=e.calculate({target:{type:'ProductSystem',id:system['@id']},method:'m',allocation,regionalized}),key=[system['@id'],allocation,regionalized];
  for(const w of r.warnings)codes.set(w.code,(codes.get(w.code)||0)+1);
  for(const i of r.impacts)lines.push([...key,'impact',i.id,i.amount].join('\t'));
  for(const f of r.inventory)lines.push([...key,'flow',f.id,f.input?-f.amount:f.amount].join('\t'));
}
writeFileSync(dir+'/data.zip',await writePackage(s));writeFileSync(dir+'/ours.tsv',lines.join('\n'));
console.log(lines.length+' values',JSON.stringify([...codes]));

function extras(){
  put({'@type':'Currency','@id':'eur',name:'Euro',code:'EUR',conversionFactor:1,refCurrency:{'@type':'Currency','@id':'eur',name:'Euro'}});
  put({'@type':'Currency','@id':'cny',name:'Yuan',code:'CNY',conversionFactor:.13,refCurrency:{'@type':'Currency','@id':'eur',name:'Euro'}});
  const dq=(id,n)=>put({'@type':'DQSystem','@id':id,name:id,hasUncertainties:false,indicators:range(n).map(i=>({name:'i'+i,position:i+1,scores:range(5).map(k=>({position:k+1,label:String(k+1),description:''}))}))});
  const flows=dq('dq-flows',3),own=dq('dq-process',2),entry=n=>'('+range(n).map(()=>rnd()<.15?'n.a.':1+Math.floor(rnd()*5)).join(';')+')';
  for(const p of s.all('Process')){
    p.tags=['red','green','blue'].filter(()=>rnd()<.4);p.category=pick(['a','a/b','c']);
    p.dqSystem=ref(own);p.dqEntry=entry(2);if(rnd()<.8||p['@id']==='p2')p.exchangeDqSystem=ref(flows);
    for(const e of p.exchanges){
      if(rnd()<.5)Object.assign(e,{costValue:rnd()*4-.5,currency:{'@type':'Currency','@id':pick(['eur','cny'])},...(rnd()<.3&&{costFormula:'2 * part'})});
      if(s.get('Flow',e.flow['@id']).flowType==='ELEMENTARY_FLOW'&&rnd()<.8)e.dqEntry=entry(3);
    }
    s.write(p);
  }
  for(const {system} of systems){
    // All systems start at a process with scores, or openLCA has no data quality system to use.
    const p=s.get('Process',system.refProcess['@id']);p.exchangeDqSystem=ref(flows);s.write(p);
  }
  const m=s.get('ImpactMethod','m');m.nwSets=[['both',1,1],['norm',1,0],['weight',0,1]].map(([id,n,w])=>({'@id':id,name:id,weightedScoreUnit:'Pt',factors:categories.slice(0,4).map((c,k)=>({impactCategory:ref(c),...(n&&{normalisationFactor:k===2?0:1+rnd()*9}),...(w&&{weightingFactor:rnd()})}))}));s.write(m);
}
function breakdown(){
  for(const {system} of systems)for(const allocation of ['DEFAULT','NONE'])for(const regionalized of [false,true]){
    const target={type:'ProductSystem',id:system['@id']},r=e.calculate({target,method:'m',allocation,regionalized}),key=[system['@id'],allocation,regionalized],add=(kind,...x)=>lines.push([...key,kind,...x].join('\t'));
    add('cost','net','',r.costs?.net??0);
    for(const id of ['both','norm','weight']){const n=normalised(s.get('ImpactMethod','m'),r.impacts,id);for(const x of n.rows)for(const what of ['normalised','weighted'])if(x[what]!==undefined)add('nw',id+' '+what,x.id,x[what]);}
    for(const [name,category] of [['k0','k0'],['k1','k1'],['k3','k3'],['air0','flow:air0'],['cost','cost:net']]){
      if(category==='flow:air0'&&!r.inventory.some(f=>f.id==='air0')||category==='cost:net'&&!r.costs)continue;
      for(const x of perProcess(e,{result:r.id,category,limit:1000}).rows){const at=x.process+' '+x.flow;add('direct',name,at,x.direct);add('upstream',name,at,x.upstream);}
      for(const x of grouped(e,{result:r.id,category,by:'location'}).rows)add('place',name,x.key||'none',x.amount);
      if(!system.processLinks.some(l=>l.provider['@type']==='ProductSystem'))for(const x of grouped(e,{result:r.id,category,by:'tag'}).rows)if(x.key)add('tag',name,x.key,x.amount);
      if(name==='cost'||name==='air0'&&regionalized)continue;
      const g=sankey(e,{result:r.id,category,cutoff:0,limit:200});for(const l of g.links)add('link',name,g.nodes.find(n=>n.node===l.from).process+' '+g.nodes.find(n=>n.node===l.to).process,l.amount);
    }
    const q=quality(e,{result:r.id});for(const x of q.impacts)x.values.forEach((v,i)=>add('dq','impact '+i,x.id,v));
    if(!regionalized)for(const x of q.flows)x.values.forEach((v,i)=>add('dq','flow '+i,x.id,v));
  }
}
