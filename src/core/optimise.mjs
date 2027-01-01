import {randomUUID} from 'node:crypto';
import {invalid} from './errors.mjs';
import {scope,parse} from './formula.mjs';
import {Matrix} from './solver.mjs';
import {holes} from './engine.mjs';
import {whole,sweep,freedom,nearest,evolve,front,spread,randomly,mend} from './programming.mjs';

// Optimisation: which values of the chosen parameters give the best results within the limits?
// Every solution is a plain set of parameter values, so it can be calculated, compared and saved like any other scenario.
const senses=['<=','>=','='],solvers=['auto','linear','all','evolution'],kinds=['investment','operating','revenue'];
const num=(v,text)=>{if(typeof v!=='number'||!Number.isFinite(v))throw invalid(text);return v;};
const cost='cost:net';
export const annuity=(rate,years)=>rate?rate/(1-(1+rate)**-years):1/years;

// Checks the settings and fills in what was left out.
export function settle(study={}){
  const s=structuredClone(study),list=k=>Array.isArray(s[k])?s[k]:[];
  s.variables=list('variables');s.limits=list('limits');s.goals=list('goals');s.solver??='auto';s.points??=11;s.seed??=1;s.size??=40;s.generations??=50;
  if(!s.variables.length||s.variables.length>30)throw invalid('Choose 1 to 30 parameters that may change');
  if(!s.goals.length||s.goals.length>5)throw invalid('Choose 1 to 5 goals');
  if(!solvers.includes(s.solver))throw invalid('Unknown solver');
  for(const [k,a,b,text] of [['points',2,101,'Choose 2 to 101 points'],['size',8,400,'Choose 8 to 400 solutions per generation'],['generations',1,2000,'Choose 1 to 2,000 generations']])if(!(Number.isInteger(s[k])&&s[k]>=a&&s[k]<=b))throw invalid(text);
  if(!Number.isInteger(s.seed)||s.seed<0)throw invalid('The seed must be a whole number of 0 or more');
  const seen=new Set();
  for(const v of s.variables){
    const n=v.key?.split('::').at(-1);if(seen.has(v.key))throw invalid('"'+n+'" is chosen twice');seen.add(v.key);
    num(v.min,'"'+n+'" needs a lowest and a highest value');num(v.max,'"'+n+'" needs a lowest and a highest value');
    if(v.min>v.max)throw invalid('The lowest value of "'+n+'" is above its highest');
    if(v.whole&&Math.floor(v.max)<Math.ceil(v.min))throw invalid('There is no whole number between the limits of "'+n+'"');
  }
  s.limits=s.limits.filter(l=>l.result||l.left?.trim()||String(l.right??'').trim());
  for(const l of s.limits){if(!senses.includes(l.is))throw invalid('A limit needs <=, >= or =');if(!l.result&&!l.left?.trim()||!String(l.right??'').trim())throw invalid('A limit needs both sides');}
  for(const g of s.goals){if(!g.result&&!g.formula?.trim())throw invalid('A goal needs a result or a formula');if(g.weight!==undefined&&!(g.weight>=0))throw invalid('A weight cannot be negative');}
  const c=s.costs={model:true,rate:0,inflation:0,period:1,...s.costs};c.items=Array.isArray(c.items)?c.items.filter(i=>i.name?.trim()||String(i.amount??'').trim()):[];
  if(!(c.rate>=0&&c.rate<=1))throw invalid('The discount rate must lie between 0 and 100%');
  if(!(c.inflation>-1&&c.inflation<=10))throw invalid('The price change per year is not usable');
  if(!(c.period>0))throw invalid('The plan must cover more than 0 years');
  for(const i of c.items){
    const n=i.name?.trim()||'?';if(!kinds.includes(i.kind))throw invalid('"'+n+'" must be an investment, an operating cost or a revenue');
    if(!String(i.amount??'').trim())throw invalid('"'+n+'" needs an amount');
    if(i.kind==='investment'&&!(i.lifetime>0))throw invalid('"'+n+'" needs a lifetime in years');
    if(i.year!==undefined&&!Number.isInteger(i.year)||i.year&&!Number.isInteger(c.year))throw invalid(i.year&&Number.isInteger(i.year)?'Choose the price year of the study':'The price year of "'+n+'" must be a whole number');
  }
  return s;
}

// The model as a function: parameter values in, goals, limits and costs out.
export function problem(engine,args,study){
  const {store}=engine,known=engine.parameters(args.target),by=new Map(known.map(p=>[p.key,p])),fixed={...args.parameters};
  const twice=new Set(),names=new Map();for(const p of known){const k=p.name.toLowerCase();if(p.process&&names.has(k))twice.add(k);names.set(k,p);}
  const variables=study.variables.map(v=>{const p=by.get(v.key);if(!p)throw invalid('Unknown parameter "'+v.key.split('::').at(-1)+'"');const min=v.whole?Math.ceil(v.min):v.min,max=v.whole?Math.floor(v.max):v.max;return {...v,min,max,name:p.name,process:p.process,now:fixed[v.key]??p.value};});
  const own=new Set();for(const v of variables){const k=v.name.toLowerCase();if(own.has(k))throw invalid('Two chosen parameters are named "'+v.name+'". Rename one of them');own.add(k);}
  const first=engine.build({...args,parameters:fixed}),{method,categories}=engine.factors(args.method,first),plain=engine.calculate({...args,parameters:fixed});engine.results.delete(plain.id);
  const results=[...study.goals,...study.limits].filter(x=>x.result).map(x=>x.result),used=categories.filter(c=>results.includes(c.id));
  for(const id of results)if(id!==cost&&!used.some(c=>c.id===id))throw invalid('The impact method does not have one of the chosen categories');
  for(const c of used)if(plain.impacts.find(i=>i.id===c.id)?.amount===null)throw invalid('This impact category has no result');
  const rate=id=>{const c=store.get('Currency',id);if(!(c?.conversionFactor>0))throw invalid('A cost item has no usable currency');return c;};
  const c0=store.all('Currency')[0],home=store.get('Currency',c0?.refCurrency?.['@id'])||c0,{costs}=study,warnings=[];
  const items=costs.items.map(i=>{const c=i.currency?rate(i.currency):null;return {...i,name:i.name?.trim()||'?',amount:String(i.amount),factor:(c?.conversionFactor??1)*(1+costs.inflation)**(i.year?costs.year-i.year:0)*(i.kind==='investment'?annuity(costs.rate,i.lifetime)*costs.period:1)*(i.kind==='revenue'?-1:1)};});
  const wants=results.includes(cost),solves=used.length||wants&&costs.model;
  if(wants&&!items.length&&!plain.costs)throw invalid('The model has no costs. Enter prices in the processes or add cost items');
  // The same revenue must not be subtracted twice.
  if(wants)for(const i of items.filter(i=>i.kind==='revenue'&&i.flow))for(const n of first.nodes){
    const p=n.type==='Process'&&store.get('Process',n.process),e=p&&p.exchanges?.find(e=>e.flow?.['@id']===i.flow&&!e.isInput);if(!e)continue;const where=[{id:n.process,name:n.name}];
    if(costs.model&&(e.costValue||e.costFormula))warnings.push({code:'revenue-twice',text:'"'+i.name+'" is already a revenue in the costs of the model, so it is subtracted twice',where});
    if(!e.isAvoidedProduct&&e.flow['@id']!==n.flow&&args.allocation!=='NONE'&&(args.allocation&&args.allocation!=='DEFAULT'||p.defaultAllocationMethod&&p.defaultAllocationMethod!=='NO_ALLOCATION'))warnings.push({code:'revenue-allocated',text:'The costs are already shared with "'+i.name+'" by allocation. Subtracting its revenue as well counts it twice',where});
    if(costs.model&&e.isAvoidedProduct)warnings.push({code:'revenue-credit',text:'"'+i.name+'" replaces another product. If that product has a price in the model, its costs are subtracted as well as the revenue',where});
  }
  if(wants&&costs.model&&plain.costs&&items.some(i=>i.year))warnings.push({code:'price-year',text:'Prices in the model are taken as prices of '+costs.year,where:[]});
  const goals=study.goals.map((g,k)=>{const c=used.find(c=>c.id===g.result);return {name:g.name?.trim()||(g.result===cost?'Costs':c?.name||g.formula),unit:g.result===cost?home?.code||home?.name||'':c?.unit||g.unit||'',goal:g.goal==='max'?'max':'min',weight:g.weight??1,result:g.result,formula:g.formula};});
  const limits=study.limits.map(l=>{const c=used.find(c=>c.id===l.result);return {name:l.name?.trim()||'',left:l.result?l.result===cost?'Costs':c.name:l.left,is:l.is,right:String(l.right),result:l.result,unit:l.result===cost?home?.code||'':c?.unit||''};});
  for(const t of [...goals.map(g=>g.formula),...limits.flatMap(l=>[!l.result&&l.left,l.right]),...items.map(i=>i.amount)])if(t)parse(t);
  // A solution in which more is missing than today would look good for that reason alone.
  const usual=new Set(plain.warnings.map(w=>w.code+w.text));let solved=0;const globals=[...store.all('Parameter')].filter(p=>p.parameterScope!=='PROCESS_SCOPE'&&p.parameterScope!=='IMPACT_SCOPE');
  // Formulas of the study know every parameter by its name. A name that several processes use means the one that was chosen as variable.
  const words=x=>{
    const all={...fixed,...Object.fromEntries(variables.map((v,i)=>[v.key,x[i]]))},over={},inner=[];
    for(const p of known){const value=all[p.key]??p.value;if(!p.key.includes('::'))over[p.name]=value;else if(!twice.has(p.name.toLowerCase())&&!own.has(p.name.toLowerCase()))inner.push({name:p.name,value});}
    variables.forEach((v,i)=>inner.push({name:v.name,value:x[i]}));
    const outer=scope(globals,null,over),s=scope(inner,outer);return {all,evaluate:t=>s.evaluate(t)};
  };
  const model=all=>{
    if(!solves)return {impacts:new Map(),cost:0};
    const b=engine.build({...args,amount:first.demand,parameters:all}),d=new Float64Array(b.nodes.length);d[0]=b.demand;solved++;
    const wrong=b.warnings.list().find(w=>w.code==='formula'||holes.has(w.code)&&!usual.has(w.code+w.text));if(wrong)throw invalid(wrong.text);
    const {x}=engine.needs(b,new Matrix(b.nodes.length,b.columns),d),side=engine.directions(b),sum=v=>{let s=0;for(let j=0;j<x.length;j++)s+=v[j]*x[j];if(!Number.isFinite(s))throw invalid('No finite result');return s;};
    return {impacts:new Map(used.map(c=>{c.renew(b);return [c.id,sum(engine.intensity(c,b,side))];})),cost:sum(b.costs)};
  };
  const at=x=>{
    const w=words(x),m=model(w.all),parts=items.map(i=>({name:i.name,kind:i.kind,value:w.evaluate(i.amount)*i.factor})),money=(costs.model?m.cost:0)+parts.reduce((s,p)=>s+p.value,0),read=o=>o.result===cost?money:m.impacts.get(o.result);
    return {f:goals.map(g=>g.result?read(g):w.evaluate(g.formula)),limits:limits.map(l=>({left:l.result?read(l):w.evaluate(l.left),right:w.evaluate(l.right)})),costs:wants?{total:money,...(costs.model&&{model:m.cost}),items:parts}:null,all:w.all};
  };
  return {at,variables,goals,limits,warnings,args,plain,method,currency:home?.code||home?.name||'',solved:()=>solved,get demand(){return first.demand;},unit:first.unit,product:first.reference.name};
}

const slack=(l,v)=>l.is==='<='?v.right-v.left:l.is==='>='?v.left-v.right:-Math.abs(v.left-v.right);
const size=v=>Math.max(Math.abs(v.left),Math.abs(v.right),1e-12);
// A limit counts as kept within a millionth of its size, which is rounding.
const missed=(l,v)=>{const s=slack(l,v);return s<-1e-6*size(v)?-s:0;};

export function optimise(engine,job,{progress=()=>{}}={}){
  const started=Date.now(),study=settle(job.study),args={target:job.target,method:job.method,allocation:job.allocation,regionalized:job.regionalized,amount:job.amount,parameters:job.parameters},p=problem(engine,args,study);
  const {variables,goals,limits}=p,k=variables.length,sign=goals.map(g=>g.goal==='max'?-1:1),steps=variables.map(v=>v.whole?v.max-v.min:0),real=z=>variables.map((v,i)=>v.whole?Math.round(v.min+(v.max-v.min)*z[i]):v.min+(v.max-v.min)*z[i]);
  const cache=new Map();let done=0,failed=0,why='',total=0,stopped=false;
  const measure=x=>{
    const key=x.join();if(cache.has(key))return cache.get(key);let r;
    try{r=p.at(x);r.miss=limits.reduce((s,l,i)=>s+missed(l,r.limits[i])/size(r.limits[i]),0);}catch(e){if(!e.statusCode)throw e;failed++;why||=e.message;r={error:e.message,miss:Infinity,f:goals.map(()=>Infinity)};}
    if(cache.size>5000)cache.clear();cache.set(key,r);return r;
  };
  const tell=()=>{done++;if(progress(done,Math.max(total,done))===false)stopped=true;if(stopped)throw invalid('Cancelled');};
  const now=measure(variables.map(v=>v.now));if(now.error?.startsWith('Unknown parameter'))throw invalid(now.error);const baseline=now.error?null:now;
  // Is every goal and every limit a straight line in every variable? The values at the ends give the slopes, other points test them.
  const names=[...goals.map(g=>g.name),...limits.map(l=>l.name||l.left+' '+l.is+' '+l.right)],flat=r=>[...r.f,...r.limits.map(v=>v.left-v.right)],middle=variables.map(v=>v.whole?Math.floor((v.max-v.min)/2)/((v.max-v.min)||1):.5);
  const random=randomly(study.seed^0x5bd1e995),trials=Math.min(12,4+k);let shape=null,bent=[],count=variables.reduce((s,v)=>s*(v.whole?v.max-v.min+1:Infinity),1);
  if(study.solver!=='evolution'){
    total=2*k+1+trials;
    const probe=z=>{tell();const r=measure(real(z));return r.error?null:flat(r);},mid=probe(middle);let ok=!!mid;const rows=names.map(()=>({a:Array(k).fill(0),b:0}));
    for(let i=0;i<k&&ok;i++){if(variables[i].min===variables[i].max)continue;const low=probe(middle.with(i,0)),high=probe(middle.with(i,1));if(!low||!high){ok=false;break;}rows.forEach((r,j)=>{r.a[i]=high[j]-low[j];});rows.forEach((r,j)=>{const line=low[j]+r.a[i]*middle[i];if(Math.abs(line-mid[j])>1e-7*(Math.abs(r.a[i])+Math.abs(mid[j])*1e-2+1e-300))bent.push(j);});}
    if(ok){
      rows.forEach((r,j)=>{r.b=mid[j]-r.a.reduce((s,v,i)=>s+v*middle[i],0);});
      for(let t=0;t<trials&&ok;t++){const z=steps.map(s=>s?Math.round(random()*s)/s:t%2?random():Math.round(random())),v=probe(z);if(!v){ok=false;break;}rows.forEach((r,j)=>{const line=r.b+r.a.reduce((s,a,i)=>s+a*z[i],0),scale=r.a.reduce((s,a)=>s+Math.abs(a),0)+Math.abs(r.b)*1e-2+1e-300;if(Math.abs(line-v[j])>1e-7*scale)bent.push(j);});}
    }
    bent=[...new Set(bent)];if(ok&&!bent.length)shape=rows;
    if(!shape&&study.solver==='linear')throw invalid(bent.length?'Not linear in the chosen parameters: '+bent.map(j=>names[j]).join(', '):'The model has no result for some values: '+why);
  }
  const lines=shape&&limits.map((l,i)=>{const r=shape[goals.length+i];return {a:r.a,is:l.is,b:-r.b};}),aims=shape&&goals.map((g,i)=>({a:shape[i].a.map(v=>v*sign[i]),b:shape[i].b*sign[i]}));
  let solver=study.solver;if(solver==='auto')solver=count<=(shape?20000:2000)?'all':shape?'linear':'evolution';
  if(solver==='all'&&!(count<=200000))throw invalid('Trying every combination needs whole numbers and at most 200,000 combinations');
  let found=[],closest=null,cut=false,generations,complete=false;const notes=[...p.warnings];
  if(solver==='all'){
    // Every combination. For a linear model the lines above are used, and the solutions kept are calculated again below.
    const at=Array(k).fill(0);total=count;done=0;let near=null,rest=[];
    for(;;){
      const z=at.map((v,i)=>steps[i]?v/steps[i]:0),x=real(z);let f,miss;
      if(shape){const v=limits.map((l,i)=>{const r=lines[i];const left=r.a.reduce((s,a,j)=>s+a*z[j],0);return [l,{left,right:r.b}];});miss=v.reduce((s,[l,u])=>s+missed(l,u)/size(u),0);f=aims.map(g=>g.b+g.a.reduce((s,a,j)=>s+a*z[j],0));if(!(done&255))tell();else done++;}
      else{tell();const r=measure(x);miss=r.miss;f=r.f.map((v,i)=>v*sign[i]);}
      if(!miss){rest.push({x,f});if(rest.length>5000)rest=front(rest);}else if(miss<(near?.miss??Infinity))near={x,miss};
      let i=0;while(i<k&&++at[i]>steps[i])at[i++]=0;if(i===k)break;
    }
    found=front(rest);closest=near?.x;complete=true;
  }else if(solver==='linear'){
    const r=sweep(aims,lines,steps,study.points);cut=!!r.cut;if(r.state==='failed')throw invalid('The solver did not find an end. Check the limits');
    // The solver leaves traces of rounding next to the bounds.
    const clean=z=>z.map(v=>v<1e-7?0:v>1-1e-7?1:v);found=r.solutions.map(z=>({x:real(clean(z)),z}));if(!found.length){const z=nearest(lines,steps);closest=z&&real(z);}
  }else{
    // Limits that depend on the parameters alone are kept by moving each candidate into them.
    const simple=[];{const probe=z=>measure(real(z));for(const [i,l] of limits.entries()){if(l.result)continue;const g=z=>{const r=probe(z);return r.error?NaN:r.limits[i].left-r.limits[i].right;},m=g(middle),a=steps.map((_,j)=>variables[j].min===variables[j].max?0:g(middle.with(j,1))-g(middle.with(j,0))),b=m-a.reduce((s,v,j)=>s+v*middle[j],0);
      let ok=[m,...a].every(Number.isFinite);for(let t=0;t<4&&ok;t++){const z=steps.map(s=>s?Math.round(random()*s)/s:random());ok=Math.abs(g(z)-b-a.reduce((s,v,j)=>s+v*z[j],0))<=1e-7*(a.reduce((s,v)=>s+Math.abs(v),0)+1e-300);}if(ok)simple.push({a,is:l.is,b:-b});}}
    // The search begins with today's values and with corners of the space that the simple limits leave, because the best solutions often lie there.
    const corners=[];for(let i=0;i<Math.floor(study.size/2);i++){const c=steps.map((_,j)=>i<2*k?(j===i>>1?i%2?-1:1:0):random()*2-1),r=whole(c,simple,steps,500);if(r.state==='optimal')corners.push(r.x);}
    const base=variables.map((v,i)=>v.max>v.min?Math.min(1,Math.max(0,(v.now-v.min)/(v.max-v.min))):0),r=evolve({steps,rows:simple,size:study.size,generations:study.generations,seed:study.seed,begin:[base,...corners],
      measure:z=>{const r=measure(real(z));return {f:r.f.map((v,i)=>v*sign[i]),miss:r.miss};},progress:(d,t)=>{done=d;return progress(d,t);}});
    found=r.solutions.map(s=>({x:real(s.x),f:s.f}));generations=r.generations;stopped=r.stopped;if(!found.length&&Number.isFinite(r.closest?.miss))closest=real(r.closest.x);
  }
  if(failed)notes.push({code:'failed',text:failed+' combinations have no result and were left out: '+why,where:[]});
  // Every solution shown is calculated with the full engine, and compared with what the solver expected.
  const show=x=>{
    const r=measure(x);if(r.error)return null;
    const c=engine.calculate({...args,amount:p.demand,parameters:r.all});engine.results.delete(c.id);
    const status={};for(const g of goals)if(g.result)status[g.result]=g.result===cost?c.costs&&study.costs.model?c.costs.status:'valid':c.impacts.find(i=>i.id===g.result)?.status;
    const off=Math.max(0,...goals.map((g,i)=>{if(!g.result||g.result===cost)return 0;const v=c.impacts.find(i=>i.id===g.result).amount;return Math.abs(v-r.f[i])/Math.max(Math.abs(v),1e-300);}));if(off>1e-6)throw invalid('The result failed its internal check and is not shown');
    return {x:Object.fromEntries(variables.map((v,i)=>[v.key,x[i]])),f:r.f,costs:r.costs,status:c.status,partial:Object.values(status).some(s=>s!=='valid'),impacts:c.impacts.filter(i=>i.amount!==null).map(i=>({id:i.id,amount:i.amount})),
      limits:r.limits.map((v,i)=>({...v,slack:slack(limits[i],v),missed:missed(limits[i],v),tight:Math.abs(slack(limits[i],v))<=1e-6*size(v)}))};
  };
  let same=0;const groups=[];
  if(found.length){
    if(solver==='all'){// Combinations with equal results stand together.
      const spans=goals.map((_,i)=>Math.max(...found.map(p=>p.f[i]))-Math.min(...found.map(p=>p.f[i]))||Math.abs(found[0].f[i])||1);
      for(const p of found){const g=groups.find(g=>g[0].f.every((v,i)=>Math.abs(v-p.f[i])<=1e-9*spans[i]));if(g){g.push(p);same++;}else groups.push([p]);}
    }else for(const p of found)groups.push([p]);
  }
  let kept=groups.map(g=>({...g[0],others:g.slice(1,21).map(q=>q.x),f:g[0].f||measure(g[0].x).f.map((v,i)=>v*sign[i])})),left=0;if(kept.length>100){left=kept.length-100;kept=spread(kept,100);}
  let points=[];
  for(const q of kept){
    const s=show(q.x);if(!s)continue;
    if(shape){const line=limits.some((l,i)=>s.limits[i].missed);if(line||q.f.some((v,i)=>Math.abs(v*sign[i]-s.f[i])>1e-6*(Math.abs(s.f[i])+aims[i].a.reduce((t,a)=>t+Math.abs(a),0)))){if(study.solver==='auto'&&!job.again)return optimise(engine,{...job,again:true,study:{...job.study,solver:'evolution'}},{progress});throw invalid('The model does not follow the straight lines found. Use the search for models that are not linear');}}
    if(q.others.length)s.others=q.others.map(x=>Object.fromEntries(variables.map((v,i)=>[v.key,x[i]])));
    if(q.z&&k<=15&&kept.length<=40){const range=freedom(aims,lines,steps,q.z).map((r,i)=>{const v=variables[i];return r[1]-r[0]>1e-5?[v.min+r[0]*(v.max-v.min),v.min+r[1]*(v.max-v.min)]:null;});if(range.some(Boolean))s.free=Object.fromEntries(variables.flatMap((v,i)=>range[i]?[[v.key,range[i]]]:[]));}
    points.push(s);
  }
  points=front(points,q=>q.f.map((v,i)=>v*sign[i])).sort((a,b)=>(a.f[0]-b.f[0])*sign[0]);
  const near=!points.length&&closest?show(closest):null;
  return {id:randomUUID(),at:new Date().toISOString(),revision:engine.store.revision,seconds:(Date.now()-started)/1000,setup:{target:args.target,method:args.method,allocation:args.allocation,regionalized:!!args.regionalized,amount:p.demand,parameters:args.parameters||{}},study,
    product:p.product,unit:p.unit,method:p.method&&{id:p.method['@id'],name:p.method.name},currency:p.currency,categories:p.plain.impacts.map(({id,name,unit})=>({id,name,unit})),
    variables:variables.map(({key,name,process,min,max,whole,now})=>({key,name,process,min,max,whole:!!whole,now})),goals,limits,warnings:notes,
    solver,linear:!!shape,bent:bent.map(j=>names[j]),complete,cut,left,stopped,generations,evaluated:p.solved(),failed,
    baseline:now.error?null:show(variables.map(v=>v.now)),points,closest:near,state:points.length?'found':'none'};
}
