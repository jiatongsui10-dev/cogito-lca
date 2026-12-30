import {invalid} from './errors.mjs';

// A project compares variants of product systems with one impact method, as projects in openLCA do.
const allocation={USE_DEFAULT_ALLOCATION:'DEFAULT',NO_ALLOCATION:'NONE',PHYSICAL_ALLOCATION:'PHYSICAL',ECONOMIC_ALLOCATION:'ECONOMIC',CAUSAL_ALLOCATION:'CAUSAL'};
const text=v=>String(v??'').trim();
const redefs=list=>Object.fromEntries((list||[]).map(p=>[(p.context?.['@id']||'')+'::'+p.name,p.value]));
export function checkProject(store,o){
  const names=new Set();
  if(o.impactMethod){
    const m=store.need('ImpactMethod',o.impactMethod['@id']);
    if(o.nwSet&&!m.nwSets?.some(s=>s['@id']===o.nwSet['@id']))delete o.nwSet;
  }else delete o.nwSet;
  for(const v of o.variants||[]){
    v.name=text(v.name);if(!v.name)throw invalid('A variant needs a name');
    if(names.has(v.name))throw invalid('Variant "'+v.name+'" is listed twice');names.add(v.name);
    store.need('ProductSystem',v.productSystem?.['@id']);
    if(!(v.amount>0))throw invalid('The amount of "'+v.name+'" must be positive');
    for(const p of v.parameterRedefs||[])if(!Number.isFinite(p.value))throw invalid('Parameter "'+p.name+'" of "'+v.name+'" needs a number');
  }
}
// What a variant starts with: the product, its amount, and the baseline values of the system, which openLCA copies too.
export function systemFacts(engine,id){
  engine.fresh();const {system,process,flow}=engine.target({type:'ProductSystem',id}),e=process.exchanges.find(e=>e.isQuantitativeReference);
  const base=system.parameterSets?.find(s=>s.isBaseline)||system.parameterSets?.[0];
  return {flow,product:engine.object('Flow',flow)?.name,amount:system.targetAmount??e.amount,unit:system.targetUnit||e.unit,flowProperty:system.targetFlowProperty||e.flowProperty,redefs:base?.parameters||[],
    parameters:engine.parameters({type:'ProductSystem',id})};
}
// A normalised value is the result divided by its reference. The score adds what is weighted, after normalisation if the set has any.
export function weigh(set,impacts){
  if(!set)return null;
  const by=new Map((set.factors||[]).map(f=>[f.impactCategory?.['@id'],f])),has=k=>(set.factors||[]).some(f=>Number.isFinite(f[k])),norm=has('normalisationFactor'),weight=has('weightingFactor');
  const rows=impacts.map(i=>{
    const f=by.get(i.id),known=i.amount!==null,n=norm?known&&f?.normalisationFactor?i.amount/f.normalisationFactor:known?0:null:undefined,w=weight?known?(norm?n:i.amount)*(f?.weightingFactor||0):null:undefined;
    return {id:i.id,normalised:n,weighted:w,...(!f&&{uncovered:true})};
  });
  return {rows,normalisation:norm,weighting:weight,unit:set.weightedScoreUnit||'',score:weight?rows.reduce((a,r)=>a+(r.weighted||0),0):null,partial:rows.some((r,i)=>weight&&(r.weighted===null||impacts[i].status!=='valid'&&r.weighted))};
}
export function run(store,engine,project,{top=8}={}){
  const method=store.need('ImpactMethod',project.impactMethod?.['@id']),set=project.nwSet&&method.nwSets?.find(s=>s['@id']===project.nwSet['@id']);
  const list=(project.variants||[]).filter(v=>!v.isDisabled);if(!list.length)throw invalid('This project has no variant to calculate');
  checkProject(store,project);
  const shares=new Map(),variants=list.map((v,at)=>{
    const id=v.productSystem['@id'];engine.fresh();const {flow}=engine.target({type:'ProductSystem',id}),f=engine.object('Flow',flow);
    const amount=v.amount*engine.toReference(f,v.flowProperty?.['@id'],v.unit?.['@id']);
    let r;try{r=engine.calculate({target:{type:'ProductSystem',id,set:null},method:method['@id'],amount,allocation:allocation[v.allocationMethod]||'NONE',regionalized:!!project.isWithRegionalization,parameters:redefs(v.parameterRedefs)});}
    catch(e){if(e.statusCode)throw invalid('"'+v.name+'": '+e.message);throw e;}
    for(const i of r.impacts){
      if(i.amount===null)continue;
      const c=engine.contributions({result:r.id,category:i.id,limit:Infinity});if(!shares.has(i.id))shares.set(i.id,new Map());const by=shares.get(i.id);
      for(const p of c.processes){const x=by.get(p.process)||{id:p.process,type:p.type,name:p.name,location:p.location,values:list.map(()=>0)};x.values[at]+=p.amount;by.set(p.process,x);}
    }
    if(project.isWithCosts){
      if(!shares.has('cost:net'))shares.set('cost:net',new Map());const by=shares.get('cost:net');
      if(r.costs)for(const p of engine.contributions({result:r.id,category:'cost:net',limit:Infinity}).processes){const x=by.get(p.process)||{id:p.process,type:p.type,name:p.name,location:p.location,values:list.map(()=>0)};x.values[at]+=p.amount;by.set(p.process,x);}
    }
    engine.results.delete(r.id);
    const s=store.need('ProductSystem',id);
    return {name:v.name,description:v.description||'',system:{id,name:s.name,version:s.version||''},product:r.product,amount:v.amount,unit:v.unit?.name||r.unit,reference:{amount,unit:r.unit,flow},allocation:v.allocationMethod||'NO_ALLOCATION',
      parameters:(v.parameterRedefs||[]).map(p=>({name:p.name,context:p.context?.name||'',key:(p.context?.['@id']||'')+'::'+p.name,value:p.value})),status:r.status,impacts:r.impacts,warnings:r.warnings,processes:r.check.processes,weighed:weigh(set,r.impacts),...(project.isWithCosts&&{costs:r.costs})};
  });
  const contributions=Object.fromEntries([...shares].map(([id,by])=>{
    const size=x=>Math.max(...x.values.map(Math.abs)),all=[...by.values()].filter(size).sort((a,b)=>size(b)-size(a)),shown=all.slice(0,top),rest=list.map((_,i)=>all.slice(top).reduce((a,x)=>a+x.values[i],0));
    return [id,{processes:shown,rest,hidden:all.length-shown.length}];
  }));
  // Costs stand beside the impact categories. A variant without any price has none.
  const currency=project.isWithCosts?variants.find(v=>v.costs)?.costs.currency:undefined;
  return {...(project.isWithCosts&&{costs:{currency:currency||''}}),project:{id:project['@id'],name:project.name,version:project.version||''},method:{id:method['@id'],name:method.name,version:method.version||''},nwSet:set?{id:set['@id'],name:set.name}:null,regionalized:!!project.isWithRegionalization,
    categories:method.impactCategories.map(c=>{const o=store.get('ImpactCategory',c['@id']);return {id:c['@id'],name:o?.name||c.name,unit:o?.refUnit||'',description:o?.description||''};}),variants,contributions,revision:store.revision,at:new Date().toISOString()};
}
// The part of a result that is kept with a project, to see later or elsewhere whether it still comes out.
export const record=(r,software)=>({at:r.at,software,method:r.method,regionalized:r.regionalized,...(r.nwSet&&{nwSet:r.nwSet}),variants:r.variants.map(v=>({name:v.name,system:v.system,amount:v.amount,unit:v.unit,allocation:v.allocation,parameters:v.parameters,score:v.weighed?.score??null,...(v.costs&&{costs:v.costs}),impacts:v.impacts.map(({id,name,unit,amount,status})=>({id,name,unit,amount,status}))}))});
const given=v=>v.parameters.map(p=>p.key.toLowerCase()+'='+p.value).sort().join('|');
export function compare(old,now){
  const rows=[],seen=new Set();
  for(const v of old.variants){
    const w=now.variants.find(x=>x.name===v.name);seen.add(v.name);if(!w){rows.push({variant:v.name,code:'gone'});continue;}
    if(v.amount!==w.amount||v.unit!==w.unit||v.allocation!==w.allocation||v.system.id!==w.system.id||given(v)!==given(w))rows.push({variant:v.name,code:'settings'});
    for(const i of v.impacts){
      const j=w.impacts.find(x=>x.id===i.id);if(!j){rows.push({variant:v.name,category:i.name,code:'no-category',before:i.amount});continue;}
      if(i.amount===null&&j.amount===null)continue;
      const size=Math.max(Math.abs(i.amount||0),Math.abs(j.amount||0)),d=i.amount===null||j.amount===null?Infinity:size?Math.abs(i.amount-j.amount)/size:0;
      rows.push({variant:v.name,category:i.name,unit:i.unit,before:i.amount,after:j.amount,...(d>1e-9&&{code:'differs'}),difference:Number.isFinite(d)?d:null});
    }
    if(v.costs||w.costs){const a=v.costs?.net??null,b=w.costs?.net??null,size=Math.max(Math.abs(a||0),Math.abs(b||0)),d=a===null||b===null?Infinity:size?Math.abs(a-b)/size:0;rows.push({variant:v.name,category:'Life cycle costs',unit:v.costs?.currency||w.costs?.currency,before:a,after:b,...(d>1e-9&&{code:'differs'}),difference:Number.isFinite(d)?d:null});}
  }
  for(const w of now.variants)if(!seen.has(w.name))rows.push({variant:w.name,code:'new'});
  return {method:old.method.id===now.method.id&&old.regionalized===now.regionalized,same:old.method.id===now.method.id&&old.regionalized===now.regionalized&&!rows.some(r=>r.code),rows};
}
export function sheets(r){
  const names=r.variants.map(v=>v.name),out=[{name:'Results',rows:[['Project',r.project.name],['Impact method',r.method.name,r.method.version],['Regionalised',r.regionalized?'yes':'no'],['Calculated',r.at],[],['Impact category','Unit',...names.flatMap(n=>[n,'Status']),'ID'],
    ...r.categories.map((c,k)=>[c.name,c.unit,...r.variants.flatMap(v=>[v.impacts[k].amount,v.impacts[k].status]),c.id]),...(r.costs?[['Life cycle costs',r.costs.currency,...r.variants.flatMap(v=>[v.costs?.net,v.costs?'':'no prices'])]]:[])],head:5},
    {name:'Variants',rows:[['Variant',...names],['Product system',...r.variants.map(v=>v.system.name)],['Product',...r.variants.map(v=>v.product)],['Amount',...r.variants.map(v=>v.amount)],['Unit',...r.variants.map(v=>v.unit)],['Allocation',...r.variants.map(v=>v.allocation)],['Description',...r.variants.map(v=>v.description)],[],['Parameter','Process',...names],
      ...[...new Map(r.variants.flatMap(v=>v.parameters).map(p=>[p.key,p])).values()].map(p=>[p.name,p.context,...r.variants.map(v=>v.parameters.find(x=>x.key===p.key)?.value??'')])]}];
  const first=r.variants[0].weighed;
  for(const [key,title,on] of [['normalised','Normalised',first?.normalisation],['weighted','Weighted',first?.weighting]])if(on)out.push({name:title,rows:[['Set',r.nwSet.name],['Unit',key==='weighted'?first.unit:''],[],['Impact category',...names],...r.categories.map((c,k)=>[c.name,...r.variants.map(v=>v.weighed.rows[k][key])]),...(key==='weighted'?[['Single score',...r.variants.map(v=>v.weighed.score)]]:[])]});
  out.push({name:'Contributions',rows:[['Impact category','Unit','Process','Location',...names],...[...r.categories,...(r.costs?[{id:'cost:net',name:'Life cycle costs',unit:r.costs.currency}]:[])].flatMap(c=>{const x=r.contributions[c.id];return x?[...x.processes.map(p=>[c.name,c.unit,p.name,p.location||'',...p.values]),...(x.hidden?[[c.name,c.unit,x.hidden+' other processes','',...x.rest]]:[])]:[];})]},
    {name:'Warnings',rows:[['Variant','Warning','Code','Times','Where'],...r.variants.flatMap(v=>v.warnings.map(w=>[v.name,w.text,w.code,w.count,w.where.map(x=>x.name).join('; ')]))]});
  return out;
}
