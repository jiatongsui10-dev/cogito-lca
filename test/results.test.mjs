import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import JSZip from 'jszip';
import {Store} from '../src/core/store.mjs';
import {Engine} from '../src/core/engine.mjs';
import {demo,seed} from '../src/core/sample.mjs';
import {grouped,processes,quality,sankey,social} from '../src/core/analysis.mjs';
import {dataSet,matrices,resultWorkbook} from '../src/core/export.mjs';
import {Runs} from '../src/core/runs.mjs';
import {rangeSheets} from '../src/core/range.mjs';
import {trial} from '../src/core/trial.mjs';

const near=(a,b,t=1e-9)=>assert.ok(Math.abs(a-b)<=t*Math.max(1e-3,Math.abs(b)),a+' ≠ '+b);
const ref=(type,id)=>({'@type':type,'@id':id});
// Product <- A <- B, and A also uses 0.2 of its own product. B emits 2 kg, A emits 1 kg, the product 0.5 kg.
function chain(){
  const s=new Store(':memory:');seed(s);
  const kg=s.list('FlowProperty').find(x=>x.name==='Mass').id,unit=s.referenceUnit(kg),flow=(id,flowType)=>s.write({'@type':'Flow','@id':id,name:id,flowType,flowProperties:[{flowProperty:ref('FlowProperty',kg),conversionFactor:1,isRefFlowProperty:true}]});
  for(const f of ['p','a','b'])flow(f,'PRODUCT_FLOW');flow('e','ELEMENTARY_FLOW');flow('odd','ELEMENTARY_FLOW');
  const x=(internalId,f,amount,isInput,more={})=>({internalId,flow:ref('Flow',f),amount,isInput,unit:{'@type':'Unit','@id':unit['@id']},flowProperty:ref('FlowProperty',kg),...more});
  s.write({'@type':'Currency','@id':'eur',name:'Euro',code:'EUR',conversionFactor:1,refCurrency:ref('Currency','eur')});
  s.write({'@type':'DQSystem','@id':'dq',name:'DQ',indicators:[{name:'R',position:1,scores:[1,2,3,4,5].map(position=>({position}))}]});
  s.write({'@type':'SocialIndicator','@id':'soc',name:'Salary',activityVariable:'Time',activityUnit:{name:'h'}});
  const process=(id,f,list,more)=>s.write({'@type':'Process','@id':id,name:'Process '+id,exchangeDqSystem:ref('DQSystem','dq'),exchanges:[x(1,f,1,false,{isQuantitativeReference:true}),...list],parameters:[],...more});
  process('P','p',[x(2,'a',2,true),x(3,'e',.5,false,{dqEntry:'(1)'})],{tags:['x']});
  process('A','a',[x(2,'b',3,true,{costValue:12,currency:ref('Currency','eur')}),x(3,'e',1,false,{amountFormula:'k',dqEntry:'(5)'}),x(4,'a',.2,true),x(5,'odd',1,false)],{tags:['x','y'],category:'Mine',parameters:[{name:'k',value:1,isInputParameter:true,uncertainty:{distributionType:'NORMAL_DISTRIBUTION',mean:1,sd:.1}}],socialAspects:[{socialIndicator:ref('SocialIndicator','soc'),activityValue:4,riskLevel:'HIGH_RISK'}]});
  process('B','b',[x(2,'e',2,false,{dqEntry:'(5)'})],{category:'Mine'});
  s.write({'@type':'ImpactCategory','@id':'c',name:'C',refUnit:'u',impactFactors:[{flow:ref('Flow','e'),value:10}]});
  s.write({'@type':'ImpactMethod','@id':'m',name:'M',impactCategories:[ref('ImpactCategory','c')],nwSets:[{'@id':'n',name:'N',weightedScoreUnit:'Pt',factors:[{impactCategory:ref('ImpactCategory','c'),normalisationFactor:5,weightingFactor:3}]}]});
  s.write({'@type':'ProductSystem','@id':'s',name:'System',refProcess:ref('Process','P'),refExchange:{internalId:1},targetAmount:1,linking:'auto',processes:['P','A','B'].map(id=>ref('Process',id)),analysisGroups:[{name:'Upstream',processes:[ref('Process','B')]}],
    parameterSets:[{name:'one',isBaseline:true,parameters:[]},{name:'two',parameters:[{name:'k',value:3,context:ref('Process','A')}]}]});
  s.bump();return {s,e:new Engine(s)};
}
const target={type:'ProductSystem',id:'s'},args={target,method:'m'};
// A runs 2/0.8 = 2.5 times and B 7.5 times.
test('a result without a method, with weights and with another parameter set',()=>{
  const {e}=chain(),r=e.calculate({...args,nwSet:'n'});near(r.impacts[0].amount,180);near(r.nw.rows[0].normalised,36);near(r.nw.score,108);assert.equal(r.nw.complete,true);
  near(r.costs.net,30);assert.equal(r.costs.currency,'EUR');
  near(e.calculate({...args,target:{...target,set:'two'}}).impacts[0].amount,230);assert.throws(()=>e.calculate({...args,target:{...target,set:'none'}}),/no parameter set/);
  const plain=e.calculate({target});assert.equal(plain.method,null);assert.deepEqual(plain.impacts,[]);near(plain.inventory.find(f=>f.id==='e').amount,18);assert(!plain.warnings.some(w=>w.code==='no-factor'));
});
test('values of processes, places, tags, groups, scores and social indicators',()=>{
  const {e}=chain(),r=e.calculate(args),at={result:r.id,category:'c'},of=(rows,key)=>rows.find(x=>x.key===key||x.process===key);
  const list=processes(e,at).rows;near(of(list,'A').direct,25);near(of(list,'A').upstream,175);near(of(list,'B').need,7.5);near(processes(e,{...at,category:'cost:net'}).total,30);near(processes(e,{...at,category:'flow:e'}).total,18);
  assert.equal(processes(e,{...at,query:'process b'}).count,1);
  const tags=grouped(e,{...at,by:'tag'}).rows;near(of(tags,'x').amount,30);near(of(tags,'y').amount,25);near(of(tags,'').amount,150);
  near(of(grouped(e,{...at,by:'category'}).rows,'Mine').amount,175);
  const groups=grouped(e,{...at,by:'group'}).rows;near(of(groups,'Upstream').amount,150);near(of(groups,'Top').amount,30);
  const q=quality(e,{result:r.id});assert.deepEqual(q.impacts[0].values,[5]);near(q.impacts[0].covered[0],1);assert.deepEqual(quality(e,{result:r.id,aggregation:'MAXIMUM'}).impacts[0].values,[5]);
  const people=social(e,{result:r.id});near(people.rows[0].levels.HIGH_RISK,10);{const t=e.tree({result:r.id,category:'social:soc'}),h=e.tree({result:r.id,category:'social:soc@high'});near(t.total,10);near(h.total,10);assert.equal(t.children[0].level,'HIGH_RISK');near(t.children[0].amount,10);near(t.children[0].direct,8);assert.throws(()=>e.tree({result:r.id,category:'social:none'}),/does not exist/);}assert.equal(people.without,2);
  const g=sankey(e,{...at,cutoff:0,limit:10});near(g.links.find(l=>l.from===g.nodes.find(n=>n.process==='B').node).amount,150);assert.equal(sankey(e,{...at,limit:2}).nodes.length,2);
  const tree=e.tree({...at,category:'cost:net'});near(tree.total,30);assert.throws(()=>processes(e,{...at,category:'flow:none'}),/inventory/);
});
test('a saved result gives the same impacts as its model',()=>{
  for(const kind of ['Process','Result']){
    const {s,e}=chain(),r=e.calculate({...args,amount:2}),o=dataSet(e,{result:r.id,name:'Copy',kind});s.commit('save','person',[{type:kind,id:o['@id'],object:o}]);
    if(kind==='Process')near(e.calculate({target:{type:kind,id:o['@id']},method:'m'}).impacts[0].amount,360);
    // As a supplier of another process.
    const p=s.get('Process','P'),x=p.exchanges[0];s.write({...p,'@id':'U',name:'User',exchanges:[{...x,flow:ref('Flow','b')},{...x,internalId:2,isQuantitativeReference:false,isInput:true,amount:3,defaultProvider:ref(kind,o['@id'])}]});s.bump();
    near(e.calculate({target:{type:'Process',id:'U'},method:'m'}).impacts[0].amount,540);
    assert.throws(()=>dataSet(e,{result:r.id,name:' ',kind}),/name/);
  }
});
test('matrices multiply to the result, and the workbook opens',async()=>{
  const {e}=chain(),r=e.calculate(args),zip=await JSZip.loadAsync(await matrices(e,{result:r.id})),cells=async n=>(await zip.file(n+'.csv').async('string')).split('\r\n').slice(1).map(l=>l.split(',').map(Number));
  const times=(m,v)=>{const out=[];for(const [i,j,a] of m)out[i]=(out[i]||0)+a*v[j];return out;},x=(await cells('x')).map(c=>c[2]);
  near(times(await cells('C'),times(await cells('B'),x))[0],180);times(await cells('A'),x).forEach((v,i)=>near(v,i?0:1));near(times(await cells('costs'),x)[0],30);
  const npy=await zip.file('A.npy').async('nodebuffer');assert.equal((10+npy.readUInt16LE(8))%64,0);
  const book=await JSZip.loadAsync(await resultWorkbook(e,{result:r.id}));assert.match(await book.file('xl/workbook.xml').async('string'),/Inventory/);
});
test('ranges and simulations, also next to the app',async()=>{
  const {e}=chain(),r=e.range({...args,ranges:[{key:'A::k',from:0,to:4}],steps:3});assert.deepEqual(r.rows.map(x=>Math.round(x.values.c)),[155,205,255]);
  const u=e.uncertainty({...args,runs:2000,pins:['A']}),row=id=>u.rows.find(x=>x.id===id);near(row('c').base,180);near(row('c').mean,180,.01);near(row('c').sd,2.5,.1);near(row('c|A|direct').base,25);near(row('c|A|upstream').base,175);near(row('c|A|upstream').sd,2.5,.1);
  assert.equal(row('c').histogram.counts.reduce((a,b)=>a+b),2000);
  const file=path.join(mkdtempSync(path.join(tmpdir(),'cogito-runs-')),'d.sqlite'),s=new Store(file);demo(s);const own={target:{type:'ProductSystem',id:s.list('ProductSystem')[0].id},method:'demo-indicators'},runs=new Runs();
  const wait=async(id,until)=>{for(;;){const v=runs.view(id);if(until(v))return v;await new Promise(f=>setTimeout(f,30));}},ended=v=>v.state!=='running';
  const a=runs.start('uncertainty',file,{...own,runs:300});assert.throws(()=>runs.start('uncertainty',file,own),/Wait/);
  const v=await wait(a.id,ended);assert.equal(v.state,'done');assert.deepEqual(v.result.rows.map(x=>x.mean),new Engine(s).uncertainty({...own,runs:300}).rows.map(x=>x.mean));assert.equal(v.result.rows[0].values,undefined);assert.equal(runs.need(a.id).result.rows[0].values.length,300);
  const b=runs.start('uncertainty',file,{...own,runs:100000});await wait(b.id,v=>v.done>20);runs.stop(b.id);const w=await wait(b.id,ended);assert(w.result.runs>20&&w.result.runs<100000);
  assert.equal((await wait(runs.start('uncertainty',file,{...own,runs:1}).id,ended)).error,'Choose 10 to 100,000 runs');runs.close();s.close();
});

test('several parameters at once: first, middle and last step equal single calculations',()=>{
  const {s,e}=chain();s.write({'@type':'Parameter','@id':'g',name:'g',parameterScope:'GLOBAL_SCOPE',isInputParameter:true,value:2});
  const b=s.get('Process','B');b.exchanges.find(x=>x.internalId===2).amountFormula='g';s.write(b);
  const at=(k,g)=>e.calculate({...args,parameters:{'A::k':k,'g':g}}).impacts[0].amount,ranges=[{key:'A::k',from:0,to:4},{key:'g',from:1,to:.3}];
  // By hand: 2.5 kg of a, 7.5 kg of b, so 10·(0.5+2.5k+7.5g).
  for(const [k,g] of [[0,1],[2,.65],[4,.3]])near(at(k,g),10*(.5+2.5*k+7.5*g));
  const t=e.range({...args,ranges,steps:5});assert.equal(t.count,5);for(const i of [0,2,4])near(t.rows[i].values.c,10*(.5+2.5*i+7.5*(1-.7*i/4)));assert.equal(t.rows[4].parameters['g'],.3);
  const c=e.range({...args,ranges,steps:3,combine:true});assert.equal(c.rows.length,9);assert.deepEqual(c.rows.slice(0,4).map(r=>r.parameters['A::k']),[0,0,0,2]);for(const r of c.rows)near(r.values.c,10*(.5+2.5*r.parameters['A::k']+7.5*r.parameters['g']));
  assert.throws(()=>e.range({...args,ranges:[ranges[0],ranges[0]]}),/twice/);assert.throws(()=>e.range({...args,ranges,steps:50,combine:true}),/2,500 combinations/);
  const [set,steps,bad]=rangeSheets(t,{name:'System',setup:{target:{name:'System'}}});assert.equal(steps.rows.length,6);assert.deepEqual(steps.rows[5].slice(0,3),[5,4,.3]);near(steps.rows[5][3],10*(.5+10+2.25));assert(set.rows.some(r=>r[0]==='g'&&r[1]===2&&r[2]===1&&r[3]===.3));assert.equal(bad.name,'Problems');
});
test('processes without a group are listed',()=>{
  const {s,e}=chain(),o=s.get('ProductSystem','s');o.analysisGroups=[{name:'Mine',processes:[ref('Process','A')]},{name:'Empty',processes:[]}];s.write(o);
  const g=e.groups({result:e.calculate(args).id,category:'c'});assert.equal(g.left,1);assert.equal(g.open[0].name,'Process B');near(g.open[0].direct,150);near(g.rows.reduce((a,r)=>a+r.amount,0),180);
});
test('trial draws of a distribution',()=>{
  const normal={distributionType:'NORMAL_DISTRIBUTION',mean:1,sd:1},t=trial({uncertainty:normal,value:1,from:0,to:2});near(t.mean,1,.05);near(t.sd,1,.05);assert(Math.abs(t.flipped-.1587)<.02&&Math.abs(t.above-.1587)<.02&&t.below===t.flipped);assert.equal(t.histogram.counts.reduce((a,b)=>a+b),5000);
  assert.deepEqual(trial({uncertainty:normal,value:1}),trial({uncertainty:normal,value:1}));assert.equal(trial({uncertainty:normal,value:-1}).flipped>.8,true);
  assert.equal(trial({uncertainty:{distributionType:'UNIFORM_DISTRIBUTION',minimum:3,maximum:1},value:2}).fault.reason,'order');
});
