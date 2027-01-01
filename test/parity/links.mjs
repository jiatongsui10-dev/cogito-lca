// Builds supply chains with every linking option and splits results into analysis groups, for Links.java to do the same with olca-core:
// node test/parity/links.mjs <folder> [seed], Links <folder>, node test/parity/links.mjs <folder> check
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {Store} from '../../src/core/store.mjs';import {Engine} from '../../src/core/engine.mjs';import {complete} from '../../src/core/model.mjs';import {seed} from '../../src/core/sample.mjs';import {writePackage} from '../../src/core/exchange-zip.mjs';
const [dir,start]=process.argv.slice(2);
if(start==='check'){
  const read=n=>new Map(readFileSync(dir+'/'+n,'utf8').trim().split(/\r?\n/).map(l=>{const i=l.lastIndexOf('\t');return [l.slice(0,i),l.slice(i+1)];})),a=read('links-ours.tsv'),b=read('links-theirs.tsv');let worst=0;
  assert.ok(a.size>50,'nothing to compare');
  // openLCA's library splits groups with an approximate method, so its shares differ. What all groups of a system take together must agree.
  const sums=m=>{const r=new Map();for(const [k,v] of m)if(k.startsWith('group')){const id=k.split('\t')[1];r.set(id,(r.get(id)||0)+Number(v));}return r;},x=sums(a),y=sums(b);let apart=0;
  for(const [k,v] of a){assert.ok(b.has(k),k+' only here');if(!k.startsWith('group'))assert.equal(v,b.get(k),k);else apart=Math.max(apart,Math.abs(v-b.get(k))/Math.max(1,Math.abs(v)));}
  for(const [k,v] of x){const d=Math.abs(v-y.get(k))/Math.max(1,Math.abs(v));worst=Math.max(worst,d);assert.ok(d<1e-9,k+': '+v+' and '+y.get(k));}
  assert.equal(a.size,b.size);console.log(a.size+' rows: all links are the same, and so are the group totals of '+x.size+' systems, largest difference '+worst.toExponential(1)+'. Single group shares differ by up to '+apart.toExponential(1)+' (known difference).');process.exit();
}
let q=+(start||5);const rnd=()=>(q=q*16807%2147483647)/2147483647,pick=l=>l[Math.floor(rnd()*l.length)],range=n=>Array.from({length:n},(_,i)=>i);
const s=new Store(':memory:');seed(s);
const ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name}),mass=s.all('FlowProperty').find(p=>p.name==='Mass'),kg=s.referenceUnit(mass['@id']),qty={unit:{'@type':'Unit','@id':kg['@id'],name:'kg'},flowProperty:ref(mass)},put=o=>{s.write(o);return o;};
const flows=range(18).map(i=>put({'@type':'Flow','@id':'t'+i,name:'t'+i,flowType:i%6===4?'WASTE_FLOW':'PRODUCT_FLOW',flowProperties:[{isRefFlowProperty:true,conversionFactor:1,flowProperty:ref(mass)}]})),air=put({'@type':'Flow','@id':'air',name:'air',flowType:'ELEMENTARY_FLOW',flowProperties:[{isRefFlowProperty:true,conversionFactor:1,flowProperty:ref(mass)}]});
// At most one unit and one system process make each flow. openLCA decides between equal ones by the order in its database.
const made=flows.flatMap((f,i)=>i===17?[]:[['u','UNIT_PROCESS'],...(i%3===0?[['s','LCI_RESULT']]:[])].map(([k,processType])=>({id:k+i,f,processType})));
for(const m of made){
  const waste=f=>f.flowType==='WASTE_FLOW',ex=[{internalId:1,flow:ref(m.f),amount:.5+rnd(),isInput:waste(m.f),isQuantitativeReference:true,...qty},{internalId:2,flow:ref(air),amount:rnd(),isInput:false,...qty}];
  for(const _ of range(m.processType==='LCI_RESULT'?1:4)){const f=pick(flows),options=made.filter(x=>x.f===f);ex.push({internalId:ex.length+1,flow:ref(f),amount:.01+rnd()*.25,isInput:!waste(f),...qty,...(rnd()<.6&&options.length&&{defaultProvider:{'@type':'Process','@id':pick(options).id,name:'x'}})});}
  put({'@type':'Process','@id':m.id,name:m.id,processType:m.processType,defaultAllocationMethod:'NO_ALLOCATION',lastInternalId:ex.length,exchanges:ex});
}
put({'@type':'ImpactCategory','@id':'k',name:'k',refUnit:'u',impactFactors:[{flow:ref(air),value:2,...qty}]});put({'@type':'ImpactMethod','@id':'m',name:'m',impactCategories:[{'@type':'ImpactCategory','@id':'k',name:'k'}]});
const engine=new Engine(s),out=[];let n=0;
for(const linking of ['PREFER','ONLY','IGNORE'])for(const preferred of ['UNIT_PROCESS','LCI_RESULT'])for(const cutoff of [0,.02,.1])for(const root of ['u0','u5']){
  const id='sys'+n++,p=s.get('Process',root),o={'@type':'ProductSystem','@id':id,name:id,refProcess:ref(p),refExchange:{internalId:1},targetAmount:1,targetUnit:qty.unit,targetFlowProperty:qty.flowProperty,processes:[ref(p)],processLinks:[],linking:'given'};
  put(o);s.bump();engine.fresh();const r=complete(engine,o,{linking,preferred,cutoff});
  const key=[linking,preferred,cutoff,root].join(' ');
  for(const l of r.links)out.push(['link',key,l.process['@id'],l.exchange.internalId].join('\t')+'\t'+l.provider['@id']);
  if(cutoff)continue;
  o.processLinks=r.links;o.processes.push(...r.processes);
  const members=o.processes.filter(x=>x['@id']!==root||rnd()<.5);o.analysisGroups=['A','B','C'].map((name,i)=>({name,color:'#112233',processes:members.filter((_,j)=>j%5===i)})).filter(g=>g.processes.length);
  put(o);s.bump();const c=engine.calculate({target:{type:'ProductSystem',id},method:'m'});
  for(const g of engine.groups({result:c.id,category:'k'}).rows)out.push(['group',id,g.name].join('\t')+'\t'+g.amount);
}
writeFileSync(dir+'/links-ours.tsv',out.join('\n')+'\n');writeFileSync(dir+'/links.zip',await writePackage(s));console.log(out.length+' rows written');
