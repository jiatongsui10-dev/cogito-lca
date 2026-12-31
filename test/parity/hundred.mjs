// The 100 comparison models of the roadmap (8.2): small ones to check by hand, several products, links and loops, parameters and units, places and methods, research models.
// 1. node test/parity/hundred.mjs <folder>   2. java -cp <classes and libraries> Hundred <folder>   3. node test/parity/hundred.mjs <folder> check
// The scaling is the gross amount of product a process makes (for a treatment: waste it takes); a demand for treatment is written as a positive amount, where openLCA writes a negative one.
// Fixed before the first run: |a − b| ≤ 1e-12 + 1e-6 × max(|a|, |b|), in the same unit. Compared are the demand, the scaling of every process, the whole inventory, every impact, and what each process adds to it.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';import path from 'node:path';
import {Store} from '../../src/core/store.mjs';import {Engine} from '../../src/core/engine.mjs';import {seed} from '../../src/core/sample.mjs';import {cases} from '../../src/core/cases.mjs';import {writePackage} from '../../src/core/exchange-zip.mjs';import {processes as perProcess} from '../../src/core/analysis.mjs';
import {check} from './check.mjs';
const [dir,mode]=process.argv.slice(2);if(!dir)throw Error('Name a folder');
const models=[],model=(group,name,procs,more={})=>models.push({n:models.length+1,group,name,procs,...more});

// A process: make [amount, unit], use/out/also {flow: [amount, unit, options]}, emit and take {elementary flow: [amount, unit, options]}. A flow "w:…" is a waste, "e:…" energy, "v:…" a volume, "t:…" transport.
{const g='1 By hand';
  model(g,'one process',{a:{make:[1,'kg'],emit:{co2:[2,'kg']}}},{hand:{gwp:2}});
  model(g,'grams and kilograms',{a:{make:[500,'g'],emit:{co2:[1,'kg']}}},{amount:[1,'kg'],hand:{gwp:2}});
  model(g,'demand in tonnes',{a:{make:[1,'kg'],emit:{co2:[3,'g']}}},{amount:[2,'t'],hand:{gwp:6}});
  model(g,'kilowatt hours and megajoules',{a:{make:[1,'kg'],use:{'e:power':[1,'kWh']}},'p:power':{make:[1,'MJ'],of:'e:power',emit:{co2:[.1,'kg']}}},{hand:{gwp:.36}});
  model(g,'litres and cubic metres',{a:{make:[1,'kg'],take:{water:[250,'l']}}},{hand:{water:.25}});
  model(g,'kilogram kilometres',{a:{make:[1,'kg'],use:{'t:lorry':[1500,'kg*km']}},'p:lorry':{make:[1,'t*km'],of:'t:lorry',emit:{co2:[.1,'kg']}}},{hand:{gwp:.15}});
  model(g,'three greenhouse gases',{a:{make:[1,'kg'],emit:{co2:[1,'kg'],ch4:[10,'g'],n2o:[1,'g']}}},{hand:{gwp:1+.01*29.8+.001*273}});
  model(g,'two steps',{a:{make:[1,'kg'],use:{b:[2,'kg']},emit:{co2:[1,'kg']}},b:{make:[4,'kg'],emit:{co2:[6,'kg']}}},{hand:{gwp:4}});
  model(g,'negative emission',{a:{make:[1,'kg'],emit:{co2:[-1.5,'kg']}}},{hand:{gwp:-1.5}});
  model(g,'uptake and release',{a:{make:[1,'kg'],emit:{co2:[2,'kg']},take:{co2in:[1.2,'kg']}}},{hand:{gwp:.8}});
  model(g,'emission of zero',{a:{make:[1,'kg'],emit:{co2:[0,'kg'],ch4:[1,'kg']}}},{hand:{gwp:29.8}});
  model(g,'nothing at all',{a:{make:[1,'kg']}},{hand:{}});
  model(g,'input of zero',{a:{make:[1,'kg'],use:{b:[0,'kg']},emit:{co2:[1,'kg']}},b:{make:[1,'kg'],emit:{co2:[9,'kg']}}},{hand:{gwp:1}});
  model(g,'negative input',{a:{make:[1,'kg'],use:{b:[-.5,'kg']},emit:{co2:[1,'kg']}},b:{make:[1,'kg'],emit:{co2:[4,'kg']}}},{hand:{gwp:-1}});
  model(g,'waste to treatment',{a:{make:[1,'kg'],out:{'w:slag':[2,'kg']},emit:{co2:[1,'kg']}},'p:slag':{make:[1,'kg'],of:'w:slag',emit:{co2:[.5,'kg']}}},{hand:{gwp:2}});
  model(g,'treatment as the service',{'p:slag':{make:[1,'kg'],of:'w:slag',use:{b:[.1,'kg']},emit:{co2:[.5,'kg']}},b:{make:[1,'kg'],emit:{co2:[3,'kg']}}},{amount:[10,'kg'],hand:{gwp:8}});
  model(g,'credit larger than burden',{a:{make:[1,'kg'],use:{b:[1,'kg',{avoided:true}]},emit:{co2:[1,'kg']}},b:{make:[1,'kg'],emit:{co2:[5,'kg']}}},{hand:{gwp:-4}});
  model(g,'burden and credit cancel out',{a:{make:[1,'kg'],use:{b:[1,'kg',{avoided:true}]},emit:{co2:[5,'kg'],so2:[1,'kg']}},b:{make:[1,'kg'],emit:{co2:[5,'kg']}}},{hand:{gwp:0,acid:1}});
  model(g,'avoided waste treatment',{a:{make:[1,'kg'],out:{'w:slag':[1,'kg',{avoided:true}]},emit:{co2:[1,'kg']}},'p:slag':{make:[1,'kg'],of:'w:slag',emit:{co2:[3,'kg']}}},{hand:{gwp:-2}});
  model(g,'very small and very large',{a:{make:[1,'kg'],use:{b:[1e-9,'kg']},emit:{co2:[1e-12,'kg']}},b:{make:[1e-6,'kg'],emit:{co2:[1e6,'kg']}}},{hand:{gwp:1e3+1e-12}});
}
{const g='2 Several products',joint=(alloc,more={})=>({a:{make:[1,'kg'],also:{c:[3,'kg']},use:{b:[2,'kg']},emit:{co2:[4,'kg']},alloc,...more},b:{make:[1,'kg'],emit:{co2:[1,'kg']}}}),all={PHYSICAL:{a:.25,c:.75},ECONOMIC:{a:.7,c:.3}};
  model(g,'by mass',joint(all),{allocation:'PHYSICAL',hand:{gwp:1.5}});
  model(g,'by value',joint(all),{allocation:'ECONOMIC',hand:{gwp:4.2}});
  model(g,'no allocation',joint(all),{allocation:'NONE',hand:{gwp:6}});
  model(g,'the default of the process',joint(all,{standard:'ECONOMIC'}),{hand:{gwp:4.2}});
  model(g,'by cause',joint({CAUSAL:{a:{'b':.1,co2:.9},c:{b:.9,co2:.1}}}),{allocation:'CAUSAL',hand:{gwp:3.8}});
  model(g,'by cause, one factor missing',joint({CAUSAL:{a:{b:.1},c:{b:.9}}}),{allocation:'CAUSAL',hand:{gwp:4.2}});
  model(g,'the other product is asked for',{r:{make:[1,'kg'],use:{c:[1.5,'kg']}},...joint(all)},{allocation:'PHYSICAL',hand:{gwp:2.25}});
  model(g,'both products are used',{r:{make:[1,'kg'],use:{a:[1,'kg'],c:[1,'kg']}},...joint(all)},{allocation:'PHYSICAL',hand:{gwp:3}});
  model(g,'factors from a formula',joint({PHYSICAL:{a:'part',c:'1 - part'}},{params:{part:.4}}),{allocation:'PHYSICAL',hand:{gwp:2.4}});
  model(g,'three products',{a:{make:[1,'kg'],also:{c:[1,'kg'],d:[2,'kg']},emit:{co2:[8,'kg']},alloc:{PHYSICAL:{a:.25,c:.25,d:.5}}}},{allocation:'PHYSICAL',hand:{gwp:2}});
  model(g,'product and treated waste',{a:{make:[1,'kg'],also:{'w:in':[2,'kg']},emit:{co2:[6,'kg']},alloc:{ECONOMIC:{a:.6,'w:in':.4}}}},{allocation:'ECONOMIC',hand:{gwp:3.6}});
  model(g,'credit instead of allocation',{a:{make:[1,'kg'],use:{b:[2,'kg'],s:[3,'kg',{avoided:true}]},emit:{co2:[4,'kg']}},b:{make:[1,'kg'],emit:{co2:[1,'kg']}},s:{make:[1,'kg'],emit:{co2:[.5,'kg']}}},{hand:{gwp:4.5}});
  model(g,'allocation in the background',{r:{make:[1,'kg'],use:{a:[2,'kg']},emit:{co2:[1,'kg']}},...joint(all,{standard:'PHYSICAL'})},{hand:{gwp:4}});
  model(g,'allocated process with a credit',joint(all,{use:{b:[2,'kg'],s:[1,'kg',{avoided:true}]}}),{procsMore:{s:{make:[1,'kg'],emit:{co2:[2,'kg']}}},allocation:'PHYSICAL',hand:{gwp:1}});
  model(g,'two allocated steps in a row',{a:{make:[1,'kg'],also:{c:[1,'kg']},use:{b:[1,'kg']},alloc:{PHYSICAL:{a:.5,c:.5}},emit:{co2:[1,'kg']}},b:{make:[1,'kg'],also:{d:[4,'kg']},alloc:{PHYSICAL:{b:.2,d:.8}},emit:{co2:[10,'kg']}}},{allocation:'PHYSICAL',hand:{gwp:1.5}});
}
{const g='3 Links and loops',two={b:{make:[1,'kg'],emit:{co2:[1,'kg']}},'b*2':{make:[1,'kg'],of:'b',emit:{co2:[7,'kg']}}};
  model(g,'first of two suppliers',{a:{make:[1,'kg'],use:{b:[1,'kg',{from:'b'}]}},...two},{hand:{gwp:1}});
  model(g,'second of two suppliers',{a:{make:[1,'kg'],use:{b:[1,'kg',{from:'b*2'}]}},...two},{hand:{gwp:7}});
  model(g,'the same flow twice from two suppliers',{a:{make:[1,'kg'],rows:[['b',.25,'kg',{from:'b'}],['b',.75,'kg',{from:'b*2'}]]},...two},{hand:{gwp:5.5}});
  model(g,'an input left out on purpose',{a:{make:[1,'kg'],use:{b:[1,'kg',{cut:true}]},emit:{co2:[1,'kg']}},...two},{hand:{gwp:1}});
  model(g,'waste without treatment',{a:{make:[1,'kg'],out:{'w:slag':[1,'kg',{cut:true}]},emit:{co2:[1,'kg']}}},{hand:{gwp:1}});
  model(g,'own use',{a:{make:[1,'kg'],use:{a:[.2,'kg']},emit:{co2:[1,'kg']}}},{hand:{gwp:1.25}});
  model(g,'loop of two',{a:{make:[1,'kg'],use:{b:[.5,'kg']},emit:{co2:[1,'kg']}},b:{make:[1,'kg'],use:{a:[.5,'kg']},emit:{co2:[2,'kg']}}},{hand:{gwp:2/.75}});
  model(g,'loop of three',{a:{make:[1,'kg'],use:{b:[.5,'kg']},emit:{co2:[1,'kg']}},b:{make:[1,'kg'],use:{c:[.5,'kg']},emit:{co2:[1,'kg']}},c:{make:[1,'kg'],use:{a:[.5,'kg']},emit:{co2:[1,'kg']}}},{hand:{gwp:1.75/.875}});
  model(g,'close loop, 98% comes back',{a:{make:[1,'kg'],use:{b:[.98,'kg']},emit:{co2:[1,'kg']}},b:{make:[1,'kg'],use:{a:[1,'kg']}}},{hand:{gwp:50}});
  model(g,'solvent goes round through a waste',{a:{make:[1,'kg'],use:{s:[5,'kg']},out:{'w:used':[5,'kg']}},s:{make:[1,'kg'],emit:{co2:[2,'kg']}},'p:used':{make:[1,'kg'],of:'w:used',use:{s:[.9,'kg',{avoided:true}]},emit:{co2:[.1,'kg']}}},{hand:{gwp:10+.5-9}});
  model(g,'diamond',{a:{make:[1,'kg'],use:{b:[1,'kg'],c:[1,'kg']}},b:{make:[1,'kg'],use:{d:[2,'kg']}},c:{make:[1,'kg'],use:{d:[3,'kg']}},d:{make:[1,'kg'],emit:{co2:[1,'kg']}}},{hand:{gwp:5}});
  model(g,'mix of three suppliers',{a:{make:[1,'kg'],rows:[['b',.2,'kg',{from:'b'}],['b',.3,'kg',{from:'b*2'}],['b',.5,'kg',{from:'b*3'}]]},...two,'b*3':{make:[1,'kg'],of:'b',emit:{co2:[0,'kg'],so2:[1,'kg']}}},{hand:{gwp:2.3,acid:.5}});
  model(g,'chain of twelve',Object.fromEntries('abcdefghijkl'.split('').map((k,i,l)=>[k,{make:[1,'kg'],...(l[i+1]&&{use:{[l[i+1]]:[1.1,'kg']}}),emit:{co2:[1,'kg']}}])),{hand:{gwp:(1.1**12-1)/.1}});
  model(g,'credit inside a loop',{a:{make:[1,'kg'],use:{b:[1,'kg']},emit:{co2:[1,'kg']}},b:{make:[1,'kg'],use:{a:[.4,'kg',{avoided:true}]},emit:{co2:[1,'kg']}}},{hand:{gwp:2/1.4}});
  model(g,'two loops that share a process',{a:{make:[1,'kg'],use:{b:[.3,'kg'],c:[.2,'kg']},emit:{co2:[1,'kg']}},b:{make:[1,'kg'],use:{a:[.5,'kg']},emit:{co2:[2,'kg']}},c:{make:[1,'kg'],use:{a:[.25,'kg']},emit:{co2:[4,'kg']}}},{hand:{gwp:2.4/.8}});
}
{const g='4 Parameters and units',f=(formula,params,hand,more)=>[{a:{make:[1,'kg'],emit:{co2:[1,'kg',{formula}]},params}},{hand:{gwp:hand},...more}];
  model(g,'a parameter of the process',...f('x * 2',{x:3},6));
  model(g,'a parameter from another',...f('y',{x:3,y:'x^2 + 1'},10));
  model(g,'a global parameter',...f('g_one * 3',{},4.5));
  model(g,'the process hides the global one',...f('g_one * 3',{g_one:2},6));
  model(g,'a global formula',...f('g_two',{},4));
  model(g,'changed for the system',...f('x * 2',{x:3},10,{set:{'a.x':5}}));
  model(g,'the global one changed for the system',...f('g_one + g_two',{},2+5,{set:{g_one:2}}));
  model(g,'the sign before a power',...f('-2^2 + 10',{},14));
  model(g,'powers from the left',...f('2^3^2',{},64));
  model(g,'a condition',...f('if(x > 2; 7; 1)',{x:3},7));
  model(g,'functions',...f('sqrt(16) + abs(-2) + max(1; 5) + ln(exp(1))',{},12));
  model(g,'the reference amount from a formula',{a:{make:[1,'kg',{formula:'x'}],emit:{co2:[4,'kg']},params:{x:2}}},{hand:{gwp:2}});
  model(g,'demand in another unit',{a:{make:[1,'kWh'],of:'e:power',emit:{co2:[.5,'kg']}}},{amount:[7.2,'MJ'],hand:{gwp:1}});
  model(g,'demand by volume of a product with mass',{a:{make:[1,'kg'],of:'d:oil',emit:{co2:[3,'kg']}}},{amount:[2,'l'],hand:{gwp:4.8}});
  model(g,'input by volume, supplier by mass',{a:{make:[1,'kg'],use:{'d:oil':[10,'l']}},'p:oil':{make:[1,'t'],of:'d:oil',emit:{co2:[500,'kg']}}},{hand:{gwp:4}});
}
{const g='5 Places and methods',place=(loc,more={})=>({a:{make:[1,'kg'],loc,take:{water:[1,'m3']},emit:{so2:[1,'kg']},...more}});
  model(g,'place of the process',place('here'),{method:'places',regional:true,hand:{water:1,scarce:40}});
  model(g,'the same without places',place('here'),{method:'places',hand:{water:1,scarce:2}});
  model(g,'a place without a factor',place('nowhere'),{method:'places',regional:true,hand:{water:1,scarce:2}});
  model(g,'no place at all',place(),{method:'places',regional:true,hand:{water:1,scarce:2}});
  model(g,'the row has its own place',place('here',{take:{water:[1,'m3',{loc:'there'}]}}),{method:'places',regional:true,hand:{water:1,scarce:.5}});
  model(g,'two places in a chain',{...place('here',{use:{b:[2,'kg']}}),b:{make:[1,'kg'],loc:'there',take:{water:[3,'m3']}}},{method:'places',regional:true,hand:{water:7,scarce:43}});
  model(g,'a factor for one place only',place('here',{emit:{pm:[2,'kg']}}),{method:'places',regional:true,hand:{water:1,scarce:40,local:10}});
  model(g,'that factor, elsewhere',place('there',{emit:{pm:[2,'kg']}}),{method:'places',regional:true,hand:{water:1,scarce:.5,local:0}});
  model(g,'a factor of zero for a place',place('dry'),{method:'places',regional:true,hand:{water:1,scarce:0}});
  model(g,'air near the ground and high up',{a:{make:[1,'kg'],emit:{so2:[1,'kg'],so2high:[1,'kg']}}},{hand:{acid:1.4}});
  model(g,'to water and to soil',{a:{make:[1,'kg'],emit:{niwater:[1,'g'],nisoil:[1,'g']}}},{hand:{tox:.012}});
  model(g,'older version of the method',{a:{make:[1,'kg'],emit:{co2:[1,'kg'],ch4:[1,'kg']}}},{method:'older',hand:{gwpold:26}});
  model(g,'newer version of the method',{a:{make:[1,'kg'],emit:{co2:[1,'kg'],ch4:[1,'kg']}}},{hand:{gwp:30.8}});
  model(g,'factors from a formula',{a:{make:[1,'kg'],emit:{ch4:[1,'kg']}}},{method:'formula',hand:{half:14.9}});
  model(g,'categories for resources and emissions',{a:{make:[1,'kg'],take:{ore:[5,'kg']},emit:{co2:[1,'kg']}}},{method:'direction',hand:{inside:10,outside:3}});
}
export const groups={'1 By hand':20,'2 Several products':15,'3 Links and loops':15,'4 Parameters and units':15,'5 Places and methods':15,'6 Research':20};

// The shared part: units, elementary flows, places, methods, global parameters. Then every model as a product system of its own.
const s=new Store(':memory:');cases(s);
const put=o=>{s.write(o);return o;},ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name}),property=n=>s.all('FlowProperty').find(p=>p.name===n),kinds={mass:property('Mass'),energy:property('Energy'),volume:property('Volume'),transport:property('Goods transport (mass*distance)')};
const quantity=n=>{for(const p of Object.values(kinds)){const u=s.get('UnitGroup',p.unitGroup['@id']).units.find(u=>u.name===n);if(u)return {unit:{'@type':'Unit','@id':u['@id'],name:n},flowProperty:ref(p)};}throw Error('No unit '+n);};
const flow=(id,flowType,kind,extra)=>put({'@type':'Flow','@id':id,name:id,flowType,category:'Models',flowProperties:[{isRefFlowProperty:true,conversionFactor:1,flowProperty:ref(kinds[kind])},...(extra||[])]});
for(const [n,k] of Object.entries({co2:'mass',co2in:'mass',ch4:'mass',n2o:'mass',so2:'mass',so2high:'mass',pm:'mass',niwater:'mass',nisoil:'mass',ore:'mass',water:'volume'}))flow(n,'ELEMENTARY_FLOW',k);
for(const n of ['here','there','nowhere','dry'])put({'@type':'Location','@id':n,name:n,code:n});
put({'@type':'Parameter','@id':'g_one',name:'g_one',parameterScope:'GLOBAL_SCOPE',isInputParameter:true,value:1.5});put({'@type':'Parameter','@id':'g_two',name:'g_two',parameterScope:'GLOBAL_SCOPE',isInputParameter:false,formula:'g_one * 2 + 1',value:4});
const factor=(f,value,x={})=>({flow:{...ref(s.get('Flow',f)),flowType:'ELEMENTARY_FLOW'},value,...quantity(f==='water'?'m3':'kg'),...x}),at=l=>({location:ref(s.get('Location',l))});
const category=(id,factors,x={})=>put({'@type':'ImpactCategory','@id':id,name:id,refUnit:'u',impactFactors:factors,...x}),method=(id,list)=>put({'@type':'ImpactMethod','@id':id,name:id,impactCategories:list.map(c=>({...ref(c),refUnit:'u'}))});
const water=category('water',[factor('water',1)]);
method('newer',[category('gwp',[factor('co2',1),factor('co2in',-1),factor('ch4',29.8),factor('n2o',273)]),water,category('acid',[factor('so2',1),factor('so2high',.4)]),category('tox',[factor('niwater',10),factor('nisoil',2)])]);
method('older',[category('gwpold',[factor('co2',1),factor('ch4',25),factor('n2o',298)]),water]);
method('places',[category('scarce',[factor('water',2),factor('water',40,at('here')),factor('water',.5,at('there')),factor('water',0,at('dry'))]),category('local',[factor('pm',5,at('here'))]),water]);
method('formula',[category('half',[factor('ch4',1,{formula:'share * 29.8'})],{parameters:[{'@type':'Parameter','@id':'half-share',name:'share',parameterScope:'IMPACT_SCOPE',isInputParameter:true,value:.5}]})]);
method('direction',[category('inside',[factor('ore',2)],{direction:'INPUT'}),category('outside',[factor('co2',3)],{direction:'OUTPUT'})]);
const plans=[];
for(const m of models){
  const pre='m'+String(m.n).padStart(3,'0')+'-',procs={...m.procs,...m.procsMore},flows=new Map(),made=new Map(),links=[];
  const F=n=>{if(!flows.has(n)){const t=n[1]===':'?n[0]:'';flows.set(n,flow(pre+n.replace(/[:*]/g,'_'),t==='w'?'WASTE_FLOW':'PRODUCT_FLOW',t==='e'?'energy':t==='v'?'volume':t==='t'?'transport':'mass',t==='d'?[{conversionFactor:1/800,flowProperty:ref(kinds.volume)}]:[]));}return flows.get(n);};
  for(const [key,p] of Object.entries(procs)){
    const main=p.of||key,list=[],owner={'@type':'Process','@id':pre+key.replace(/[:*]/g,'_'),name:pre+key},add=(f,[amount,unit,o={}],isInput,x)=>{const e={internalId:list.length+1,flow:{...ref(f),flowType:f.flowType},amount,isInput,...quantity(unit),...(o.formula&&{amountFormula:o.formula}),...(o.loc&&at(o.loc)),...(o.avoided&&{isAvoidedProduct:true}),...x};list.push(e);return e;};
    add(F(main),p.make,main.startsWith('w:'),{isQuantitativeReference:true});
    for(const [n,v] of Object.entries(p.also||{}))add(F(n),v,n.startsWith('w:'));
    // A credited product is stored as an input and a credited waste as an output, as openLCA does it.
    for(const [n,...v] of [...Object.entries(p.use||{}).map(([n,v])=>[n,...v]),...(p.rows||[])]){const e=add(F(n),v,true);if(!v[2]?.cut)links.push({n,e,owner,from:v[2]?.from});}
    for(const [n,v] of Object.entries(p.out||{})){const e=add(F(n),v,false);if(!v[2]?.cut)links.push({n,e,owner,from:v[2]?.from});}
    for(const [n,v] of Object.entries(p.emit||{}))add(s.get('Flow',n),v,false);for(const [n,v] of Object.entries(p.take||{}))add(s.get('Flow',n),v,true);
    const factors=[];
    for(const [kind,by] of Object.entries(p.alloc||{}))for(const [product,v] of Object.entries(by)){
      const row={allocationType:kind+'_ALLOCATION',product:ref(F(product))};
      if(kind==='CAUSAL')for(const [n,value] of Object.entries(v))factors.push({...row,value,exchange:{internalId:list.find(e=>e.flow['@id']===(flows.get(n)?.['@id']||n)).internalId}});else factors.push({...row,...(typeof v==='string'?{formula:v,value:0}:{value:v})});
    }
    const parameters=Object.entries(p.params||{}).map(([name,v])=>({'@type':'Parameter','@id':owner['@id']+'-'+name,name,parameterScope:'PROCESS_SCOPE',isInputParameter:typeof v==='number',value:typeof v==='number'?v:0,...(typeof v==='string'&&{formula:v})}));
    const o=put({...owner,category:'Models',processType:'UNIT_PROCESS',exchanges:list,lastInternalId:list.length,parameters,allocationFactors:factors,...(p.loc&&at(p.loc)),defaultAllocationMethod:p.standard?p.standard+'_ALLOCATION':'NO_ALLOCATION'});
    for(const n of [main,...Object.keys(p.also||{})])made.set(n+'|'+key,o),made.has(n)||made.set(n,o);
  }
  const root=s.get('Process',pre+Object.keys(procs)[0].replace(/[:*]/g,'_')),e=root.exchanges[0],[amount,unit]=m.amount||m.procs[Object.keys(procs)[0]].make,id='model-'+String(m.n).padStart(3,'0'),q=quantity(unit),processLinks=links.map(l=>({provider:ref(l.from?made.get(l.n+'|'+l.from):made.get(l.n)),flow:l.e.flow,process:ref(l.owner),exchange:{internalId:l.e.internalId}}));
  const used=new Set([root['@id']]);for(let k=0;k<20;k++)for(const l of processLinks)if(used.has(l.process['@id']))used.add(l.provider['@id']);
  put({'@type':'ProductSystem','@id':id,name:m.name,category:m.group,linking:'given',refProcess:ref(root),refExchange:{internalId:1},targetAmount:amount,targetUnit:q.unit,targetFlowProperty:q.flowProperty,processes:[...used].map(x=>ref(s.get('Process',x))),processLinks:processLinks.filter(l=>used.has(l.process['@id'])),
    parameterSets:m.set?[{name:'set',isBaseline:true,parameters:Object.entries(m.set).map(([k,value])=>{const [a,b]=k.split('.');return b?{name:b,value,context:ref(s.get('Process',pre+a))}:{name:a,value};})}]:[]});
  plans.push({n:m.n,group:m.group,name:m.name,id,method:m.method||'newer',allocation:m.allocation||'DEFAULT',regional:!!m.regional,hand:m.hand});
}
// The research models: the eleven variants of the two projects, and nine changes to their structure.
{const g='6 Research',add=(name,from,more={},change)=>{const n=plans.length+1,id='model-'+String(n).padStart(3,'0'),o=structuredClone(s.get('ProductSystem',from));Object.assign(o,{'@id':id,name,category:g,...more});change?.(o);put(o);plans.push({n,group:g,name,id,method:'case-method',allocation:more.allocation||'DEFAULT',regional:more.regional!==false});};
  for(const p of s.all('Project'))for(const v of p.variants)add(p.name+': '+v.name,v.productSystem['@id'],{allocation:v.allocationMethod==='PHYSICAL_ALLOCATION'?'PHYSICAL':'DEFAULT',parameterSets:[{name:'set',isBaseline:true,parameters:v.parameterRedefs}]});
  const sys=q=>s.all('ProductSystem').find(x=>x.category==='Research cases'&&x.name.includes(q))['@id'],P=n=>s.all('Process').find(p=>p.name===n),mass=sys('black mass'),lake=sys('salt lake'),spod=sys('spodumene');
  // A changed structure is a copy of the process, put in the place of the original by links.
  const swap=(name,edit)=>{const p=structuredClone(P(name)),old=p['@id'];p['@id']='v'+plans.length+'-'+old.slice(0,30);p.name+=' (changed '+(plans.length+1)+')';for(const x of p.parameters||[])x['@id']='v'+plans.length+'-'+x['@id'].slice(0,30);edit(p);put(p);return [old,p];};
  const relink=swaps=>o=>{
    // Follows the suppliers from the start and writes each link, with the changed processes in their places.
    const by=new Map(swaps.map(([a,b])=>[a,b])),start=by.get(o.refProcess['@id'])||s.get('Process',o.refProcess['@id']),seen=new Set([start['@id']]),queue=[start],links=[];
    while(queue.length){const p=queue.shift();for(const e of p.exchanges){if(!e.defaultProvider||e.isQuantitativeReference)continue;const q=by.get(e.defaultProvider['@id'])||s.get('Process',e.defaultProvider['@id']);links.push({provider:ref(q),flow:e.flow,process:ref(p),exchange:{internalId:e.internalId}});if(!seen.has(q['@id'])){seen.add(q['@id']);queue.push(q);}}}
    Object.assign(o,{linking:'given',refProcess:ref(start),processes:[...seen].map(x=>ref(s.get('Process',x))),processLinks:links});
  };
  const row=(p,n)=>p.exchanges.find(e=>e.flow.name===n&&!e.isQuantitativeReference),drop=(p,n)=>{p.exchanges=p.exchanges.filter(e=>e!==row(p,n));};
  const leach='Hydrometallurgical treatment of black mass',plant='Lithium carbonate from brine, at the plant',works='Lithium carbonate from spodumene, at the plant',power='Electricity, grid mix';
  add('black mass, no nickel recovered',mass,{},relink([swap(leach,p=>drop(p,'Recovered nickel sulfate hexahydrate'))]));
  add('black mass, residue left out of the study',mass,{},relink([swap(leach,p=>{delete row(p,'Leaching residue').defaultProvider;})]));
  add('black mass, electric heat',mass,{},relink([swap(leach,p=>{const h=row(p,'Heat, natural gas'),e=row(p,'Electricity, medium voltage');e.amount+=h.amount/3.6;drop(p,'Heat, natural gas');})]));
  add('black mass, twice the acid',mass,{},relink([swap(leach,p=>{row(p,'Sulfuric acid').amount*=2;})]));
  add('salt lake, no allocation',lake,{allocation:'NONE'});
  add('salt lake, sea water instead of ground water',lake,{},relink([swap(plant,p=>drop(p,'Water, ground'))]));
  add('salt lake, grid without losses',lake,{},relink([swap(power,p=>drop(p,'Electricity, medium voltage'))]));
  add('spodumene, sulfate credited instead of allocated',spod,{allocation:'NONE'},relink([swap(works,p=>{const e=row(p,'Sodium sulfate');e.flow=ref(P('Soda ash production').exchanges.find(x=>x.isQuantitativeReference).flow);e.flow.flowType='PRODUCT_FLOW';e.isInput=true;e.isAvoidedProduct=true;e.defaultProvider=ref(P('Soda ash production'));p.allocationFactors=[];})]));
  add('spodumene, refined next to the mine',spod,{},relink([swap(works,p=>{drop(p,'Transport, bulk ship');drop(p,'Transport, lorry');p.location=P('Mining and concentration of spodumene').location;})]));
}
for(const [g,n] of Object.entries(groups)){const k=plans.filter(p=>p.group===g).length;if(k!==n)throw Error(g+' has '+k+' models instead of '+n);}
if(mode!=='check'){
  s.bump();const e=new Engine(s),lines=[];let off=0;mkdirSync(dir,{recursive:true});
  for(const p of plans){
    const r=e.calculate({target:{type:'ProductSystem',id:p.id},method:p.method,allocation:p.allocation,regionalized:p.regional}),st=e.state(r.id),line=(...x)=>lines.push([p.id,...x].join('\t'));
    line('demand','',st.demand??r.amount);const scale=new Map();st.nodes.forEach((n,j)=>{const k=n.process+' '+n.flow;scale.set(k,(scale.get(k)||0)+st.x[j]);});for(const [k,v] of scale)line('scaling',k,v);
    for(const i of r.impacts){line('impact',i.id,i.amount??0);for(const x of perProcess(e,{result:r.id,category:i.id,limit:1e6}).rows)line('direct',i.id+' '+x.process+' '+x.flow,x.direct);}
    for(const f of r.inventory)line('flow',f.id,f.input?-f.amount:f.amount);
    for(const i of p.hand?r.impacts:[]){const h=p.hand[i.id]||0;if(Math.abs((i.amount??0)-h)>1e-12+1e-9*Math.abs(h)){off++;console.log('BY HAND '+p.n+' '+p.name+': '+i.id+' is '+i.amount+' instead of '+h);}}
  }
  writeFileSync(path.join(dir,'data.zip'),await writePackage(s));writeFileSync(path.join(dir,'ours.tsv'),lines.join('\n'));writeFileSync(path.join(dir,'models.tsv'),plans.map(p=>[p.id,p.method,p.allocation,p.regional].join('\t')).join('\n'));
  console.log(plans.length+' models, '+lines.length+' values, '+plans.filter(p=>p.hand).length+' also by hand, '+off+' of them wrong');process.exitCode=off?1:0;
}else{
  const read=n=>readFileSync(path.join(dir,n),'utf8').split('\n').filter(Boolean).map(l=>{const f=l.split('\t'),v=f.pop();return [f.join('|'),+v];}),ours=read('ours.tsv'),theirs=read('theirs.tsv');let all=0,worst=0;const out=['model,group,name,values,largest relative difference,result'];
  for(const [g] of Object.entries(groups)){
    let good=0,values=0;const mine=plans.filter(p=>p.group===g);
    for(const p of mine){
      const own=l=>l.filter(([k])=>k.startsWith(p.id+'|')),r=check(own(ours),own(theirs),{limit:1e-6,floor:1e-300,optional:k=>/\|(flow|direct|scaling)\|/.test(k)});
      for(const x of r.rows)if(x.problem==='differs'&&Math.abs(x.ours-x.theirs)<=1e-12+1e-6*Math.max(Math.abs(x.ours),Math.abs(x.theirs)))x.problem='';
      const bad=r.rows.filter(x=>x.problem),largest=r.rows.reduce((m,x)=>x.relative===undefined||Math.max(Math.abs(x.ours),Math.abs(x.theirs))<=1e-12?m:Math.max(m,x.relative),0);if(!bad.length)good++;values+=r.compared;worst=Math.max(worst,largest);
      out.push([p.n,p.group,'"'+p.name+'"',r.compared,largest,bad.length?'differs':'same'].join(','));if(bad.length)console.log('DIFFERS '+p.n+' '+p.name+'\n'+bad.slice(0,6).map(x=>'   '+x.problem+' '+x.key+' ours '+x.ours+' openLCA '+x.theirs).join('\n'));
    }
    all+=good;console.log(g+': '+good+' of '+mine.length+' models the same, '+values+' values');
  }
  writeFileSync(path.join(dir,'hundred.csv'),out.join('\n')+'\n');console.log((all===100?'PASS ':'FAIL ')+all+' of 100, largest relative difference '+worst.toExponential(1));process.exitCode=all===100?0:1;
}
