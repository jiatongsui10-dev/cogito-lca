// Asks openLCA's own IPC server and Cogito LCA the same questions and compares every answer. Needs a package made by
// test/parity/systems.mjs <folder> <seed> details, and Reference.java running on it: node test/ipc/compare.mjs <folder>/data.zip <port of openLCA>
import {readFileSync} from 'node:fs';
import {Store} from '../../src/core/store.mjs';
import {Engine} from '../../src/core/engine.mjs';
import {readPackage,importObjects} from '../../src/core/exchange-zip.mjs';
import {Connections} from '../../src/bridge/connections.mjs';
if(process.argv[3]==='18081')throw Error('Port 18081 is used by this program. Start the server of openLCA on another one.');
const [file,port]=process.argv.slice(2),store=new Store(':memory:');importObjects(store,(await readPackage(readFileSync(file))).objects,'replace');
const engine=new Engine(store),own=new Connections({context:()=>({store,engine,name:'x'}),aiAllowed:()=>false,changed(){},note(){},software:'test'});await own.start({port:18081,scripts:true});
const ask=p=>async(method,params)=>(await fetch('http://127.0.0.1:'+p+'/',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})).json();
const sides=[ask(port),ask(18081)],both=(m,p)=>Promise.all(sides.map((s,i)=>s(m,typeof p==='function'?p(i):p)));
let values=0,largest=0;const problems=new Map(),note=(where,text)=>{const o=problems.get(where)||{n:0,text};o.n++;problems.set(where,o);};
const id=x=>x?.provider?id(x.provider)+'::'+id(x.flow):x?.flow?id(x.flow)+(x.location?'::'+id(x.location):''):x?.['@id'];
const keyOf=x=>x.techFlow?id(x.techFlow)+(x.directContribution!==undefined?'#'+x.requiredAmount?.toPrecision(6):''):x.enviFlow?id(x.enviFlow):x.impactCategory?id(x.impactCategory):x.tag??x.group??(x.context?id(x.context)+'/'+x.name.toLowerCase():id(x)??x.name);
function same(where,a,b,scale=1){
  if(typeof a==='number'||typeof b==='number'){if(typeof a==='number'&&b&&typeof b==='object')b=b.amount;values++;const d=Math.abs((a||0)-(b||0))/Math.max(scale,Math.abs(a||0));if(d<=1e-9)largest=Math.max(largest,d);else note(where,a+' / '+b);return;}
  if(Array.isArray(a)&&Array.isArray(b)){
    const m=new Map(b.map(x=>[keyOf(x),x])),n=new Map(a.map(x=>[keyOf(x),x])),max=Math.max(1e-300,...a.map(x=>Math.abs(x?.amount??x?.result??0)));
    for(const k of new Set([...m.keys(),...n.keys()])){const x=n.get(k),y=m.get(k);if(x===undefined||y===undefined){const v=x??y,zero=v?.amount===0||/^(tech|envi)-flows/.test(where);if(!zero)note(where+' '+(x?'only openLCA':'only here')+(!x&&where.startsWith('usage')?' (fine)':''),JSON.stringify(v)?.slice(0,220));}else if(x?.context&&x.name!==y.name)continue;/* openLCA lists the default when a system writes the name in capitals */else same(where,x,y,max);}
    return;
  }
  if(a&&b&&typeof a==='object'&&typeof b==='object'){for(const k of new Set([...Object.keys(a),...Object.keys(b)]))if(!['time','software','index','nodeIndex','providerIndex','warnings','version'].includes(k)&&!(k==='@id'&&/^(state|dispose)/.test(where)))same(where+'.'+k,a[k],b[k],scale);return;}
  values++;if(a!==b&&!(a==null&&b==null))note(where,JSON.stringify(a)+' / '+JSON.stringify(b));
}
const check=async(method,params,where=method)=>{const [a,b]=await both(method,params);if(process.env.SHOW&&method.includes(process.env.SHOW)&&JSON.stringify(a.result)!==JSON.stringify(b.result))console.log(where,JSON.stringify(typeof params==='function'?params(0):params),JSON.stringify(a.result),JSON.stringify(b.result));if(!!a.error!==!!b.error){note(where+' error',JSON.stringify(a.error||'none')+' / '+JSON.stringify(b.error||'none'));return [];}if(a.error){same(where+' error',a.error.code,b.error.code);return [];}same(where,a.result,b.result);return [a.result,b.result];};
for(const type of ['Process','Flow','ProductSystem','ImpactCategory','ImpactMethod','Location','FlowProperty','UnitGroup','Currency','DQSystem','Result'])await check('data/get/descriptors',{'@type':type},'descriptors '+type);
await check('data/get/providers',{});await check('data/get/providers',{'@id':'t1'});await check('data/get/descriptor',{'@type':'Process',name:'p3'});await check('data/get/descriptor',{'@type':'Process','@id':'none'});
await check('data/get',{'@type':'Process','@id':'none'});await check('data/get',{'@type':'Nothing'});await check('data/none',{});
for(const x of [['Flow','t1'],['ProductSystem','s1'],['Location','here']])await check('data/get/usage',{'@type':x[0],'@id':x[1]},'usage '+x[0]);
for(const x of [['Process','p1'],['ImpactCategory','k1'],['ProductSystem','s0'],['ProductSystem','s1'],['Flow','t1']])await check('data/get/parameters',{'@type':x[0],'@id':x[1]},'parameters '+x[0]);
const lists=['tech-flows','envi-flows','impact-categories','demand','scaling-factors','totality-factors','total-requirements','total-flows','total-impacts','total-impacts/normalized','total-impacts/weighted','total-costs','cost-contributions','grouped-cost-results','tag-results-of-costs'],
  tech=['totality-factor-of','total-requirements-of','scaled-tech-flows-of','unscaled-tech-flows-of','direct-interventions-of','flow-intensities-of','total-interventions-of','direct-impacts-of','impact-intensities-of','total-impacts-of','direct-costs-of','cost-intensities-of','total-costs-of'],
  envi=['total-flow-value-of','flow-contributions-of','grouped-flow-results-of','tag-results-of-flow'],impact=['total-impact-value-of','impact-contributions-of','impact-factors-of','flow-impacts-of','grouped-impact-results-of','tag-results-of-impact'];
const ready=async(s,r)=>{while(!r.error&&!r.isReady){await new Promise(f=>setTimeout(f,10));r=(await s('result/state',{'@id':r['@id']})).result;}return r;};
// Inside a sub-system openLCA rates the flows of a tag with factors that use the parameters of the sub-system, although its total does not. Here the tags always add up to the total.
const nested=x=>store.get(x['@type'],x['@id']).processLinks?.some(l=>l.provider['@type']==='ProductSystem');
const targets=[...store.all('ProductSystem').map(s=>({'@type':'ProductSystem','@id':s['@id']})),...['p1','p4','p7'].map(p=>({'@type':'Process','@id':p}))];
for(const target of targets)for(const more of [{},{withRegionalization:true,allocation:'USE_DEFAULT_ALLOCATION',withCosts:true,nwSet:{'@id':'both'}},{allocation:'PHYSICAL_ALLOCATION',amount:250,unit:{'@id':store.all('UnitGroup').flatMap(g=>g.units).find(u=>u.name==='g')['@id']},parameters:[{name:'g1',value:2}],nwSet:{'@id':'weight'}}]){
  const setup={target,impactMethod:{'@type':'ImpactMethod','@id':'m'},...more},[a,b]=await both('result/calculate',setup);
  const r=await Promise.all([a,b].map((x,i)=>x.error?{error:x.error.message}:ready(sides[i],x.result))),tag=target['@type'];
  if(r.some(x=>x.error)){if(!r.every(x=>x.error))note('calculate '+tag,JSON.stringify([target['@id'],r]));continue;}
  const q=(m,p={})=>check('result/'+m,i=>({'@id':r[i]['@id'],...p}),m+' ('+tag+(more.withRegionalization?', places':'')+')'),got={};
  for(const m of lists)got[m]=await q(m);
  const known=l=>{const has=new Set(l[1]?.map(id));return (l[0]||[]).filter(x=>has.has(id(x)));},ways=known(got['tech-flows']).filter(x=>x.provider['@id']!=='p9').filter((_,i,l)=>i%Math.ceil(l.length/6)===0),flows=known(got['envi-flows']).filter((f,i,l)=>i%Math.ceil(l.length/5)===0),kinds=['k0','k1','k2'].map(k=>({'@id':k}));
  for(const m of tech)for(const techFlow of ways)await q(m,{techFlow});
  for(const m of envi)for(const enviFlow of flows)await q(m,{enviFlow});
  for(const m of impact)for(const impactCategory of kinds)if(m!=='tag-results-of-impact'||!nested(target))await q(m,{impactCategory});
  for(const techFlow of ways.slice(0,3))for(const enviFlow of flows.slice(0,3))for(const m of ['direct-intervention-of','flow-intensity-of','total-intervention-of'])await q(m,{techFlow,enviFlow});
  for(const techFlow of ways.slice(0,3))for(const impactCategory of kinds)for(const m of ['direct-impact-of','impact-intensity-of','total-impact-of'])await q(m,{techFlow,impactCategory});
  for(const enviFlow of flows.slice(0,3))for(const impactCategory of kinds)for(const m of ['impact-factor-of','flow-impact-of'])await q(m,{enviFlow,impactCategory});
  let paths=[''];for(let depth=0;depth<3&&paths.length;depth++){const next=[];for(const path of paths){for(const [m,p] of [['upstream-impacts-of',{impactCategory:kinds[0]}],['upstream-interventions-of',{enviFlow:flows[0]}],['upstream-costs-of',{}]]){const [rows]=await q(m,{path,...p});if(m==='upstream-impacts-of')for(const n of (rows||[]).slice(0,3))next.push((path?path+'/':'')+id(n.techFlow));}}paths=next.slice(0,5);}
  for(const config of [{impactCategory:kinds[0],minShare:0,maxNodes:200},{enviFlow:flows[0],minShare:.02,maxNodes:8}]){
    const [x,y]=await both('result/sankey',i=>({'@id':r[i]['@id'],config}));if(x.error||y.error){if(!!x.error!==!!y.error)note('sankey error',JSON.stringify([x.error,y.error]));continue;}
    const flat=g=>{const at=new Map(g.nodes.map(n=>[n.index,id(n.techFlow)]));return {nodes:g.nodes,edges:g.edges.map(e=>({tag:at.get(e.providerIndex)+' > '+at.get(e.nodeIndex),amount:e.upstreamShare})),root:at.get(g.rootIndex)};};same('sankey '+(config.minShare?'cut':'all'),flat(x.result),flat(y.result));
  }
  await q('dispose');await q('state');
}
own.stop();
// openLCA does not load the protected mark for this list, so it always says false.
console.log(values+' values compared, largest difference '+largest.toExponential(1)+', '+[...problems.values()].reduce((s,p)=>s+p.n,0)+' differences');for(const k of problems.keys())if(k.endsWith('(fine)')||k==='parameters ProductSystem.isProtected')problems.delete(k);
for(const [k,p] of [...problems].sort((a,b)=>b[1].n-a[1].n).slice(0,45))console.log(p.n,k,p.text.slice(0,330));
process.exitCode=problems.size?1:0;
