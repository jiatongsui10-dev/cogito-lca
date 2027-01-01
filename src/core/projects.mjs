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
// cover says what each category does in the score. It is the one rule for results, projects, reports and files: a weight of 0 is a choice,
// a category without a factor is a gap. Both add 0, as in openLCA.
export function weigh(set,impacts){
  if(!set)return null;
  const by=new Map((set.factors||[]).map(f=>[f.impactCategory?.['@id'],f])),has=k=>(set.factors||[]).some(f=>Number.isFinite(f[k])),norm=has('normalisationFactor'),weight=has('weightingFactor');
  const rows=impacts.map(i=>{
    const f=by.get(i.id),known=i.amount!==null,n=norm?known&&f?.normalisationFactor?i.amount/f.normalisationFactor:known?0:null:undefined,w=weight?known?(norm?n:i.amount)*(f?.weightingFactor||0):null:undefined;
    const cover=weight&&f?.weightingFactor===0?'zero-weight':!f||norm&&!f.normalisationFactor||weight&&!Number.isFinite(f.weightingFactor)?'no-factor':!known?'no-result':i.status!=='valid'?'incomplete':'counted';
    return {id:i.id,normalised:n,weighted:w,cover};
  }),complete=rows.every(r=>r.cover==='counted'||r.cover==='zero-weight');
  return {rows,normalisation:norm,weighting:weight,unit:set.weightedScoreUnit||'',score:weight?rows.reduce((a,r)=>a+(r.weighted||0),0):null,complete,partial:!complete};
}
export const covers={counted:'counted','zero-weight':'weight 0','no-factor':'no factor','no-result':'no result',incomplete:'incomplete result'};
const factorsOf=set=>(set.factors||[]).filter(f=>f.impactCategory?.['@id']).map(f=>({id:f.impactCategory['@id'],name:f.impactCategory.name||'',normalisation:f.normalisationFactor??null,weighting:f.weightingFactor??null}));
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
  return {...(project.isWithCosts&&{costs:{currency:currency||''}}),project:{id:project['@id'],name:project.name,version:project.version||''},method:{id:method['@id'],name:method.name,version:method.version||''},nwSet:set?{id:set['@id'],name:set.name,unit:set.weightedScoreUnit||'',factors:factorsOf(set)}:null,regionalized:!!project.isWithRegionalization,
    categories:method.impactCategories.map(c=>{const o=store.get('ImpactCategory',c['@id']);return {id:c['@id'],name:o?.name||c.name,unit:o?.refUnit||'',description:o?.description||''};}),variants,contributions,revision:store.revision,at:new Date().toISOString()};
}
// The part of a result that is kept with a project, to see later or elsewhere whether it still comes out.
export const record=(r,software)=>({at:r.at,software,method:r.method,regionalized:r.regionalized,...(r.nwSet&&{nwSet:{id:r.nwSet.id,name:r.nwSet.name}}),weights:r.nwSet?{unit:r.nwSet.unit,factors:r.nwSet.factors}:null,variants:r.variants.map(v=>({name:v.name,system:v.system,amount:v.amount,unit:v.unit,allocation:v.allocation,parameters:v.parameters,score:v.weighed?.score??null,...(v.weighed&&{complete:v.weighed.complete}),...(v.costs&&{costs:v.costs}),impacts:v.impacts.map(({id,name,unit,amount,status})=>({id,name,unit,amount,status}))}))});
const given=v=>v.parameters.map(p=>p.key.toLowerCase()+'='+p.value).sort().join('|');
const apart=(a,b)=>{if(a===null&&b===null)return 0;if(a===null||b===null)return Infinity;const size=Math.max(Math.abs(a),Math.abs(b));return size?Math.abs(a-b)/size:0;};
// Compares the values and, apart from them, the settings they were calculated with. same means that both agree and nothing was left unchecked.
export function compare(old,now){
  const rows=[],seen=new Set(),settings=[],unknown=new Set(),setting=(key,before,after,more)=>{if(before!==after)settings.push({key,before,after,...more});};
  setting('method',old.method.id,now.method.id,{before:old.method.name,after:now.method.name});if(old.method.id===now.method.id)setting('method-version',old.method.version||'',now.method.version||'');
  setting('regionalized',!!old.regionalized,!!now.regionalized);
  // Records of 0.17.3 and earlier do not hold the factors, so equal scores are all that can be checked there.
  if(old.weights===undefined){if(old.nwSet||now.nwSet||old.variants.some(v=>v.score!=null))unknown.add('weights');if(old.nwSet&&now.nwSet)setting('set',old.nwSet.id,now.nwSet.id,{before:old.nwSet.name,after:now.nwSet.name});}
  else{
    setting('set',old.nwSet?.id,now.nwSet?.id,{before:old.nwSet?.name??null,after:now.nwSet?.name??null});
    if(old.weights&&now.nwSet){
      setting('score-unit',old.weights.unit,now.nwSet.unit);
      const a=new Map(old.weights.factors.map(f=>[f.id,f])),b=new Map(now.nwSet.factors.map(f=>[f.id,f])),name=id=>now.categories.find(c=>c.id===id)?.name||(b.get(id)||a.get(id)).name||id;
      for(const id of new Set([...a.keys(),...b.keys()]))for(const [k,key] of [['normalisation','normalisation'],['weighting','weights']])setting(key,a.get(id)?.[k]??null,b.get(id)?.[k]??null,{category:name(id)});
    }
  }
  const put=(variant,category,a,b,more={})=>{
    const x=a?.amount??null,y=b?.amount??null,d=apart(x,y),code=d>1e-9?'differs':a.unit!==undefined&&a.unit!==b.unit?more.kind==='costs'?'currency':'unit':a.status!==undefined&&a.status!==b.status?'status':undefined;
    if(x===null&&y===null&&!code)return;
    rows.push({variant,category,unit:b.unit??a.unit,before:x,after:y,...(code&&{code}),...(a.unit!==undefined&&a.unit!==b.unit&&{units:[a.unit,b.unit]}),...(a.status!==undefined&&a.status!==b.status&&{statuses:[a.status,b.status]}),...more,difference:Number.isFinite(d)?d:null});
  };
  for(const v of old.variants){
    const w=now.variants.find(x=>x.name===v.name);seen.add(v.name);if(!w){rows.push({variant:v.name,code:'gone'});continue;}
    if(v.amount!==w.amount||v.unit!==w.unit||v.allocation!==w.allocation||v.system.id!==w.system.id||given(v)!==given(w))rows.push({variant:v.name,code:'settings'});
    for(const i of v.impacts){
      if(i.status===undefined)unknown.add('status');if(i.unit===undefined)unknown.add('unit');
      const j=w.impacts.find(x=>x.id===i.id);if(j)put(v.name,i.name,i,j);else rows.push({variant:v.name,category:i.name,unit:i.unit,code:'no-category',before:i.amount});
    }
    for(const j of w.impacts)if(!v.impacts.some(i=>i.id===j.id))rows.push({variant:v.name,category:j.name,unit:j.unit,code:'new-category',after:j.amount});
    if(v.costs||w.costs)put(v.name,'Life cycle costs',{amount:v.costs?.net,unit:v.costs?v.costs.currency:undefined},{amount:w.costs?.net,unit:w.costs?.currency??v.costs?.currency},{kind:'costs'});
    const score={amount:w.weighed?.score??null,unit:now.nwSet?.unit};
    if(v.score!=null||score.amount!==null){
      const d=apart(v.score??null,score.amount);rows.push({variant:v.name,category:'Single score',kind:'score',unit:score.unit??old.weights?.unit,before:v.score??null,after:score.amount,...(d>1e-9?{code:'score'}:v.complete!==undefined&&w.weighed&&v.complete!==w.weighed.complete&&{code:'status',statuses:[v.complete?'valid':'partial',w.weighed.complete?'valid':'partial']}),difference:Number.isFinite(d)?d:null});
    }
  }
  for(const w of now.variants)if(!seen.has(w.name))rows.push({variant:w.name,code:'new'});
  const values=!rows.some(r=>r.code&&r.code!=='settings'),alike=!settings.length&&!rows.some(r=>r.code==='settings');
  return {same:values&&alike&&!unknown.size,values,alike,settings,unknown:[...unknown],rows};
}
export function sheets(r){
  const names=r.variants.map(v=>v.name),out=[{name:'Results',rows:[['Project',r.project.name],['Impact method',r.method.name,r.method.version],['Regionalised',r.regionalized?'yes':'no'],['Calculated',r.at],[],['Impact category','Unit',...names.flatMap(n=>[n,'Status']),'ID'],
    ...r.categories.map((c,k)=>[c.name,c.unit,...r.variants.flatMap(v=>[v.impacts[k].amount,v.impacts[k].status]),c.id]),...(r.costs?[['Life cycle costs',r.costs.currency,...r.variants.flatMap(v=>[v.costs?.net,v.costs?v.costs.status:'no prices'])]]:[])],head:5},
    {name:'Variants',rows:[['Variant',...names],['Product system',...r.variants.map(v=>v.system.name)],['Product',...r.variants.map(v=>v.product)],['Amount',...r.variants.map(v=>v.amount)],['Unit',...r.variants.map(v=>v.unit)],['Allocation',...r.variants.map(v=>v.allocation)],['Description',...r.variants.map(v=>v.description)],[],['Parameter','Process',...names],
      ...[...new Map(r.variants.flatMap(v=>v.parameters).map(p=>[p.key,p])).values()].map(p=>[p.name,p.context,...r.variants.map(v=>v.parameters.find(x=>x.key===p.key)?.value??'')])]}];
  const first=r.variants[0].weighed;
  for(const [key,title,on] of [['normalised','Normalised',first?.normalisation],['weighted','Weighted',first?.weighting]])if(on)out.push({name:title,rows:[['Set',r.nwSet.name],['Unit',key==='weighted'?first.unit:''],[],['Impact category',...names.flatMap(n=>[n,'In the score'])],...r.categories.map((c,k)=>[c.name,...r.variants.flatMap(v=>[v.weighed.rows[k][key],covers[v.weighed.rows[k].cover]])]),...(key==='weighted'?[['Single score',...r.variants.flatMap(v=>[v.weighed.score,v.weighed.complete?'complete':'incomplete'])]]:[])]});
  out.push({name:'Contributions',rows:[['Impact category','Unit','Process','Location',...names],...[...r.categories,...(r.costs?[{id:'cost:net',name:'Life cycle costs',unit:r.costs.currency}]:[])].flatMap(c=>{const x=r.contributions[c.id];return x?[...x.processes.map(p=>[c.name,c.unit,p.name,p.location||'',...p.values]),...(x.hidden?[[c.name,c.unit,x.hidden+' other processes','',...x.rest]]:[])]:[];})]},
    {name:'Warnings',rows:[['Variant','Warning','Code','Times','Where'],...r.variants.flatMap(v=>v.warnings.map(w=>[v.name,w.text,w.code,w.count,w.where.map(x=>x.name).join('; ')]))]});
  return out;
}
