// Writes a random network that uses every modelling feature, plus our results, for Parity.java to compare with olca-core.
import {writeFileSync} from 'node:fs';
import {Store} from '../../src/core/store.mjs';
import {Engine} from '../../src/core/engine.mjs';
import {demo} from '../../src/core/sample.mjs';
import {plan} from '../../src/core/operations.mjs';
import {writePackage} from '../../src/core/exchange-zip.mjs';
let q=+(process.argv[3]||11);const rnd=()=>(q=q*16807%2147483647)/2147483647,pick=l=>l[Math.floor(rnd()*l.length)];
const s=new Store(':memory:');demo(s);
const off=k=>(process.env.OFF||"").split(",").includes(k);
const N=40,ops=[{op:'set_parameter',name:'g_factor',value:1.3}],flows=[];
for(let i=0;i<N;i++){
  const waste=!off("waste")&&i%7===3,property=i%3?'Mass':'Energy';flows.push({key:'$t'+i,waste,units:property==='Mass'?['kg','g','t']:['MJ','kWh']});
  ops.push({op:'create_flow',key:'t'+i,name:'T'+i,flowType:waste?'waste':'product',property});
  if(!off("co")&&i%5===2)ops.push({op:'create_flow',key:'co'+i,name:'Co'+i,flowType:'product',property});
}
const env=['Carbon dioxide, fossil','Methane, fossil','Dinitrogen monoxide'];
for(let i=0;i<N;i++){
  const f=flows[i],ex=[];
  for(let k=0;k<4;k++){
    const j=Math.floor(rnd()*N),g=flows[j],credit=rnd()<(off("credit")?0:.12),unit=pick(g.units),scale={kg:1,g:1000,t:.001,MJ:1,kWh:.3}[unit];
    ex.push({flow:g.key,amount:(.02+rnd()*.12)*scale,unit,input:credit?false:!g.waste,...(credit&&{avoided:true}),...(!off("formula")&&rnd()<.2&&{formula:'(l_x + 0.01) * g_factor * '+scale})});
  }
  for(const e of env)ex.push({flow:e,amount:rnd(),unit:pick(['kg','g'])});
  ex.push({flow:'Water, river',amount:rnd()*5,unit:pick(['l','m3']),input:true});
  if(!off("co")&&i%5===2)ex.push({flow:'$co'+i,amount:.2+rnd(),unit:f.units[0]});
  ops.push({op:'create_process',key:'q'+i,name:'P'+i,parameters:[{name:'l_x',value:rnd()*.05}],reference:{flow:f.key,amount:.5+rnd()*2,unit:f.units[0]},exchanges:ex});
}
const chunks=[];
// create everything in one plan: up to 100 steps are allowed per proposal, so flows and processes are joined by name afterwards
const first=ops.filter(o=>o.op!=='create_process'),second=ops.filter(o=>o.op==='create_process');
s.commit('flows','test',plan(s,first).writes);
const byKey=new Map(first.filter(o=>o.key).map(o=>['$'+o.key,o.name]));
for(const p of second){p.reference.flow=byKey.get(p.reference.flow);for(const e of p.exchanges)e.flow=byKey.get(e.flow)||e.flow;}
s.commit('processes','test',plan(s,second).writes);
for(const p of s.all('Process').filter(p=>/^P\d+$/.test(p.name))){
  const products=p.exchanges.filter(e=>!e.isAvoidedProduct&&(e.flow.flowType==='PRODUCT_FLOW'&&!e.isInput||e.flow.flowType==='WASTE_FLOW'&&e.isInput));
  if(products.length>1){
    const w=products.map(()=>.2+rnd()),t=w.reduce((a,b)=>a+b);p.defaultAllocationMethod='ECONOMIC_ALLOCATION';
    p.allocationFactors=products.flatMap((e,i)=>[['ECONOMIC_ALLOCATION',w[i]/t],['PHYSICAL_ALLOCATION',w[products.length-1-i]/t]].map(([allocationType,value])=>({allocationType,product:e.flow,value})));
    s.write(p);
  }
}
s.bump();
const e=new Engine(s),lines=[],warnings=new Set();
for(const p of s.list('Process'))for(const allocation of ['DEFAULT','PHYSICAL']){
  const r=e.calculate({target:{type:'Process',id:p.id},method:'demo-indicators',allocation});
  r.warnings.forEach(w=>warnings.add(w.code));
  for(const i of r.impacts)lines.push([p.id,allocation,i.id,r.amount,i.amount,r.check.processes].join('\t'));
}
const sys=s.list('ProductSystem')[0];
writeFileSync(process.argv[2]+'/data.zip',await writePackage(s));writeFileSync(process.argv[2]+'/ours.tsv',lines.join('\n'));
console.log(lines.length+' results, warnings: '+[...warnings]);
