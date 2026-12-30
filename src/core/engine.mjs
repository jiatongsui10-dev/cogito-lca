import {randomUUID} from 'node:crypto';
import {invalid} from './errors.mjs';
import {scope} from './formula.mjs';
import {Matrix} from './solver.mjs';

export const allocations=['DEFAULT','NONE','PHYSICAL','ECONOMIC','CAUSAL'];
const allocationKey={PHYSICAL:'PHYSICAL_ALLOCATION',ECONOMIC:'ECONOMIC_ALLOCATION',CAUSAL:'CAUSAL_ALLOCATION'};

class Warnings{
  constructor(){this.map=new Map();}
  add(code,text,where){
    const key=code+'|'+text,w=this.map.get(key)||{code,text,count:0,where:[]};
    w.count++;if(where&&w.where.length<8&&!w.where.some(x=>x.id===where.id))w.where.push(where);
    this.map.set(key,w);
  }
  list(){return [...this.map.values()];}
}

// Draws one value from an openLCA uncertainty record. Without a usable distribution the stored value stands.
export function sample(u,value,random=Math.random){
  const normal=()=>Math.sqrt(-2*Math.log(1-random()))*Math.cos(2*Math.PI*random());
  switch(u?.distributionType){
    case 'LOG_NORMAL_DISTRIBUTION':return u.geomMean>0&&u.geomSd>=1?u.geomMean*Math.exp(Math.log(u.geomSd)*normal()):value;
    case 'NORMAL_DISTRIBUTION':return Number.isFinite(u.mean)&&u.sd>=0?u.mean+u.sd*normal():value;
    case 'UNIFORM_DISTRIBUTION':return u.maximum>=u.minimum?u.minimum+(u.maximum-u.minimum)*random():value;
    case 'TRIANGLE_DISTRIBUTION':{
      const {minimum:a,mode:c,maximum:b}=u;
      if(!(a<=c&&c<=b&&a<b))return value;
      const r=random(),f=(c-a)/(b-a);
      return r<f?a+Math.sqrt(r*(b-a)*(c-a)):b-Math.sqrt((1-r)*(b-a)*(b-c));
    }
    default:return value;
  }
}

export class Engine{
  constructor(store){this.store=store;this.reset();}
  reset(){this.cache=new Map();this.kinds=new Map();this.shared=new Map();this.results=new Map();this.revision=this.store.revision;this.store.touched.clear();}
  // After an edit only the changed objects are read again. An import that ran next to the app changes everything.
  fresh(all=false){
    const {store,cache}=this;
    if(all){const kept=this.results;this.reset();this.results=kept;}
    else if(this.revision!==store.revision){
      let refit=false;
      for(const key of store.touched){const [type,id]=key.split('|');this.kinds.get(type)?.delete(id);if(type!=='Process')refit=true;}
      if(refit)for(const p of this.kinds.get('Process')?.values()||[])if(p)p.ready=null;
      cache.delete('#globals');for(const key of cache.keys())if(key.startsWith('#p'))cache.delete(key);
      this.revision=store.revision;
    }
    store.touched.clear();
  }
  object(type,id){
    let kind=this.kinds.get(type);if(!kind)this.kinds.set(type,kind=new Map());
    let o=kind.get(id);
    if(o===undefined){o=id?this.store.get(type,id):null;if(o&&type==='Process')o=this.slim(o);kind.set(id,o);}
    return o;
  }
  // A background database has more than a million exchanges. Only what a calculation needs is kept, and equal references are shared.
  slim(p){
    const same=r=>{const id=r?.['@id'];if(!id)return undefined;let o=this.shared.get(id);if(!o)this.shared.set(id,o={'@id':id});return o;};
    return {'@id':p['@id'],name:p.name,location:p.location&&{'@id':p.location['@id'],name:p.location.name},parameters:p.parameters,defaultAllocationMethod:p.defaultAllocationMethod,allocationFactors:p.allocationFactors,
      exchanges:p.exchanges?.map(e=>({flow:same(e.flow),amount:e.amount,amountFormula:e.amountFormula,internalId:e.internalId,isInput:!!e.isInput,isAvoidedProduct:!!e.isAvoidedProduct,isQuantitativeReference:!!e.isQuantitativeReference,
        defaultProvider:same(e.defaultProvider),flowProperty:same(e.flowProperty),unit:same(e.unit),location:same(e.location),uncertainty:e.uncertainty}))};
  }
  // Factor that turns an amount in the given unit and property into the reference unit of the flow.
  toReference(flow,property,unit){
    const own=flow.flowProperties||[],main=own.find(p=>p.isRefFlowProperty)||own[0];
    const p=property?own.find(p=>p.flowProperty?.['@id']===property):main;
    if(!p)throw invalid('Flow "'+flow.name+'" has no matching flow property');
    if(!unit)return 1/(p.conversionFactor||1);
    const group=this.object('UnitGroup',this.object('FlowProperty',p.flowProperty['@id'])?.unitGroup?.['@id']);
    const u=group?.units?.find(u=>u['@id']===unit);
    if(!u||!(u.conversionFactor>0))throw invalid('Unit does not belong to flow "'+flow.name+'"');
    return u.conversionFactor/(p.conversionFactor||1);
  }
  unitName(flow){return this.store.referenceUnit((flow?.flowProperties?.find(p=>p.isRefFlowProperty)||flow?.flowProperties?.[0])?.flowProperty?.['@id'])?.name||'';}
  globals(overrides={}){
    const list=this.cache.get('#globals')||[...this.store.all('Parameter')].filter(p=>p.parameterScope!=='PROCESS_SCOPE'&&p.parameterScope!=='IMPACT_SCOPE');
    this.cache.set('#globals',list);
    return scope(list,null,overrides);
  }
  target({type,id}){
    if(type==='ProductSystem'){
      const system=this.store.need('ProductSystem',id);
      const process=this.store.need('Process',system.refProcess?.['@id']);
      const e=process.exchanges?.find(e=>e.internalId===system.refExchange?.internalId&&e.internalId!==undefined)||process.exchanges?.find(e=>e.isQuantitativeReference);
      return {system,process,flow:e?.flow?.['@id'],name:system.name};
    }
    const process=this.store.need('Process',id);
    return {process,flow:process.exchanges?.find(e=>e.isQuantitativeReference)?.flow?.['@id'],name:process.name};
  }
  build(args,random){
    this.fresh();
    const {system,process:root,flow:rootFlow,name}=this.target(args.target);
    if(!rootFlow)throw invalid('"'+root.name+'" has no quantitative reference');
    const allocation=args.allocation||'DEFAULT';
    if(!allocations.includes(allocation))throw invalid('Unknown allocation method');
    const warnings=new Warnings(),overrides=args.parameters||{};
    const systemValues={},processValues=new Map();
    // Parameter values saved in a product system apply before the ones given for this calculation.
    const baseline=system?.parameterSets?.find(s=>s.isBaseline)||system?.parameterSets?.[0];
    for(const p of baseline?.parameters||[]){
      if(!Number.isFinite(p.value))continue;
      if(p.context?.['@id']){
        const m=processValues.get(p.context['@id'])||{};m[p.name]=p.value;processValues.set(p.context['@id'],m);
      }else systemValues[p.name]=p.value;
    }
    for(const [key,value] of Object.entries(overrides)){
      if(!Number.isFinite(value))throw invalid('Parameter "'+key+'" needs a number');
      const at=key.indexOf('::');
      if(at<0){systemValues[key]=value;continue;}
      const id=key.slice(0,at),m=processValues.get(id)||{};
      for(const k of Object.keys(m))if(k.toLowerCase()===key.slice(at+2).toLowerCase())delete m[k];
      m[key.slice(at+2)]=value;processValues.set(id,m);
    }
    const sampled=(list,fixed)=>{
      if(!random)return fixed;
      const lower=new Set(Object.keys(fixed).map(k=>k.toLowerCase())),drawn={...fixed};
      for(const p of list)if(p.uncertainty&&p.isInputParameter!==false&&!lower.has(p.name.toLowerCase()))drawn[p.name]=sample(p.uncertainty,p.value,random);
      return drawn;
    };
    this.globals();
    const globals=this.globals(sampled(this.cache.get('#globals'),systemValues));
    const links=system?.processLinks?.length||system?.processes?.length>1?new Map():null;
    for(const l of links?system.processLinks||[]:[]){
      const at=l.process?.['@id']+'|';
      if(l.exchange?.internalId!==undefined)links.set(at+l.exchange.internalId,l.provider?.['@id']);
      else links.set(at+l.flow?.['@id'],l.provider?.['@id']);
    }
    const nodes=[],index=new Map(),columns=[],bio=[],evaluated=new Map();
    const node=(pid,flow)=>{
      const key=pid+'|'+flow;
      if(!index.has(key)){
        const p=this.object('Process',pid);
        if(!p)return -1;
        index.set(key,nodes.length);nodes.push({process:pid,flow,name:p.name,location:this.object('Location',p.location?.['@id'])?.code||p.location?.name||''});
      }
      return index.get(key);
    };
    const amounts=pid=>{
      if(evaluated.has(pid))return evaluated.get(pid);
      const p=this.object('Process',pid);
      const local=scope(p.parameters||[],globals,sampled(p.parameters||[],processValues.get(pid)||{}));
      const list=[];
      p.ready??=(p.exchanges||[]).map(e=>{const flow=this.object('Flow',e.flow?.['@id']);return {e,flow,factor:flow&&this.toReference(flow,e.flowProperty?.['@id'],e.unit?.['@id'])};});
      for(const {e,flow,factor} of p.ready){
        if(!flow){warnings.add('missing-flow','An exchange points to a flow that is not in the database and was left out',{id:pid,name:p.name});continue;}
        let amount=e.amountFormula?.trim()?local.evaluate(e.amountFormula):random?sample(e.uncertainty,e.amount,random):e.amount;
        if(!Number.isFinite(amount))amount=0;
        list.push({e,flow,amount:amount*factor});
      }
      evaluated.set(pid,list);
      return list;
    };
    const choose=(p,x)=>{
      const flow=x.flow['@id'];
      if(links)return links.get(p['@id']+'|'+x.e.internalId)||links.get(p['@id']+'|'+flow);
      const wanted=x.e.defaultProvider?.['@id'];
      if(wanted){
        const own=this.object('Process',wanted);
        if(own)return wanted;
        warnings.add('missing-provider','The chosen provider of "'+x.flow.name+'" is not in the database',{id:p['@id'],name:p.name});
      }
      const key='#p'+flow;
      if(!this.cache.has(key))this.cache.set(key,this.store.providers(flow));
      const options=this.cache.get(key);
      if(options.length>1){
        const here=this.object('Location',p.location?.['@id'])?.code;
        const pick=(here&&options.find(o=>o.location===here))||options[0];
        warnings.add('ambiguous-provider','"'+x.flow.name+'" has '+options.length+' possible providers. "'+pick.name+'" was used because none is set',{id:p['@id'],name:p.name});
        return pick.id;
      }
      return options[0]?.id;
    };
    if(node(root['@id'],rootFlow)<0)throw invalid('Reference process is missing');
    for(let j=0;j<nodes.length;j++){
      const {process:pid,flow:product}=nodes[j],p=this.object('Process',pid),list=amounts(pid);
      const isSupply=x=>!x.e.isAvoidedProduct&&(x.flow.flowType==='PRODUCT_FLOW'&&!x.e.isInput||x.flow.flowType==='WASTE_FLOW'&&!!x.e.isInput);
      const made=list.filter(isSupply),own=made.filter(x=>x.flow['@id']===product).reduce((s,x)=>s+x.amount,0);
      if(!own)throw invalid('"'+p.name+'" does not produce "'+(this.object('Flow',product)?.name||product)+'"');
      const others=[...new Set(made.map(x=>x.flow['@id']))].length>1;
      const share=others?this.share(p,product,made,allocation,warnings):()=>1;
      const col=new Map(),env=new Map();
      for(const x of list){
        const elementary=x.flow.flowType==='ELEMENTARY_FLOW';
        if(isSupply(x))continue;
        const part=x.amount*share(x)/own;
        if(!part)continue;
        if(elementary){
          const loc=x.e.location?.['@id']||p.location?.['@id']||'';
          const key=x.flow['@id']+'|'+loc,at=env.get(key)||{flow:x.flow['@id'],loc,value:0,input:!!x.e.isInput};
          at.value+=x.e.isInput?-part:part;env.set(key,at);continue;
        }
        const provider=choose(p,x);
        const i=provider?node(provider,x.flow['@id']):-1;
        const where={id:pid,name:p.name};
        if(i<0){warnings.add('unlinked','No provider for "'+x.flow.name+'". Its upstream burden is missing',where);continue;}
        const credit=x.e.isAvoidedProduct?-1:1;
        col.set(i,(col.get(i)||0)+credit*part);
      }
      columns.push(col);bio.push([...env.values()]);
    }
    const reference=this.object('Flow',rootFlow);
    const demand=args.amount===undefined||args.amount===null?this.defaultAmount(root,rootFlow,system):args.amount;
    if(!Number.isFinite(demand)||demand<=0)throw invalid('The amount must be a positive number');
    return {name,root,reference,demand,unit:this.unitName(reference),nodes,columns,bio,warnings,allocation,globals};
  }
  defaultAmount(process,flow,system){
    const f=this.object('Flow',flow);
    if(system&&Number.isFinite(system.targetAmount))return system.targetAmount*this.toReference(f,system.targetFlowProperty?.['@id'],system.targetUnit?.['@id']);
    const e=process.exchanges.find(e=>e.isQuantitativeReference);
    return e.amount*this.toReference(f,e.flowProperty?.['@id'],e.unit?.['@id']);
  }
  // Share of the joint inputs and emissions that belongs to one product of a process with several.
  share(p,product,made,allocation,warnings){
    const where={id:p['@id'],name:p.name};
    let kind=allocation==='DEFAULT'?p.defaultAllocationMethod:allocationKey[allocation];
    if(!kind||kind==='NO_ALLOCATION'||allocation==='NONE'){
      warnings.add('no-allocation','Several products and no allocation. Every product carries the full burden, so totals over co-products count twice',where);
      return ()=>1;
    }
    if(kind==='USE_DEFAULT_ALLOCATION')kind=p.defaultAllocationMethod;
    const all=(p.allocationFactors||[]).filter(f=>f.allocationType===kind),factors=all.filter(f=>f.product?.['@id']===product);
    if(kind==='CAUSAL_ALLOCATION'&&factors.length){
      const by=new Map(factors.map(f=>[f.exchange?.internalId,f.value]));
      return x=>{
        const v=by.get(x.e.internalId);
        if(Number.isFinite(v))return v;
        warnings.add('causal-gap','An exchange has no causal allocation factor and was left out',where);return 0;
      };
    }
    if(kind!=='CAUSAL_ALLOCATION'&&factors.length&&Number.isFinite(factors[0].value)){
      const total=all.reduce((s,f)=>s+(f.value||0),0);
      if(Math.abs(total-1)>1e-6)warnings.add('allocation-sum','Allocation factors add up to '+(+total.toPrecision(6))+' instead of 1',where);
      return ()=>factors[0].value;
    }
    const property=f=>(f.flowProperties?.find(p=>p.isRefFlowProperty)||f.flowProperties?.[0])?.flowProperty?.['@id'];
    if(allocation==='PHYSICAL'&&new Set(made.map(x=>property(x.flow))).size===1){
      const total=made.reduce((s,x)=>s+x.amount,0),mine=made.filter(x=>x.flow['@id']===product).reduce((s,x)=>s+x.amount,0);
      warnings.add('allocation-derived','Physical allocation factors were missing and were derived from the product amounts',where);
      return ()=>mine/total;
    }
    if(allocation!=='DEFAULT')throw invalid('"'+p.name+'" has several products but no '+kind.toLowerCase().replaceAll('_',' ')+' factors');
    // openLCA counts a missing factor as 1. The same is done here, but not silently.
    warnings.add('allocation-missing','Several products, and '+kind.toLowerCase().replaceAll('_',' ')+' factors are missing for the product used. It carries the full burden, as in openLCA',where);
    return ()=>1;
  }
  factors(methodId,globals){
    const method=this.store.need('ImpactMethod',methodId);
    const categories=(method.impactCategories||[]).map(c=>this.object('ImpactCategory',c['@id'])).filter(Boolean);
    if(!categories.length)throw invalid('Method "'+method.name+'" has no impact categories');
    return {method,categories:categories.map(c=>{
      const local=scope(c.parameters||[],globals),by=new Map();
      for(const f of c.impactFactors||[]){
        const flow=this.object('Flow',f.flow?.['@id']);if(!flow)continue;
        const value=(f.formula?.trim()?local.evaluate(f.formula):f.value||0)/this.toReference(flow,f.flowProperty?.['@id'],f.unit?.['@id']);
        const at=by.get(flow['@id'])||{any:undefined,places:null};
        if(f.location?.['@id'])(at.places??=new Map()).set(f.location['@id'],value);else at.any=value;
        by.set(flow['@id'],at);
      }
      return {id:c['@id'],name:c.name,unit:c.refUnit||'',direction:c.direction,by};
    })};
  }
  calculate(args){
    const started=performance.now(),b=this.build(args),n=b.nodes.length;
    const {method,categories}=this.factors(args.method,b.globals);
    const matrix=new Matrix(n,b.columns),d=new Float64Array(n);d[0]=b.demand;
    const forward=matrix.solve(d);
    const direction=this.directions(b.bio),intensity=categories.map(c=>this.intensity(c,b.bio,direction));
    const upstream=intensity.map(g=>matrix.solve(g,true).x);
    const impacts=categories.map((c,k)=>{
      let amount=0;for(let j=0;j<n;j++)amount+=intensity[k][j]*forward.x[j];
      return {id:c.id,name:c.name,unit:c.unit,amount,check:upstream[k][0]*b.demand};
    });
    // The same total reached two ways: summed over all processes, and carried up the supply chain to the product.
    const scale=k=>{let s=0;for(let j=0;j<n;j++)s+=Math.abs(intensity[k][j]*forward.x[j]);return s||1;};
    const gap=Math.max(0,...impacts.map((r,k)=>Math.abs(r.amount-r.check)/scale(k)));
    if(gap>1e-6)throw invalid('The result failed its internal check and is not shown');
    const flows=new Map();
    for(let j=0;j<n;j++)for(const x of b.bio[j]){const v=flows.get(x.flow)||0;flows.set(x.flow,v+x.value*forward.x[j]);}
    const known=new Set(categories.flatMap(c=>[...c.by.keys()]));
    const inventory=[...flows].map(([id,amount])=>{
      const f=this.object('Flow',id),input=direction.get(id)==='INPUT';
      return {id,name:f.name,category:f.category||'',unit:this.unitName(f),input,amount:input?-amount:amount,characterized:known.has(id)};
    }).sort((a,z)=>a.input-z.input||a.name.localeCompare(z.name));
    const idle=inventory.filter(f=>!f.characterized);
    if(idle.length)b.warnings.add('no-factor',idle.length+' of '+inventory.length+' elementary flows have no factor in this method');
    if(inventory.length&&idle.length===inventory.length)b.warnings.add('method-mismatch','This method covers none of the flows in this system. The zeros below are not results');
    const state={...b,x:forward.x,intensity,upstream,categories,matrix,direction};
    const id=randomUUID();
    this.results.set(id,state);while(this.results.size>6)this.results.delete(this.results.keys().next().value);
    return {id,target:{...args.target,name:b.name},product:b.reference.name,amount:b.demand,unit:b.unit,
      method:{id:method['@id'],name:method.name,version:method.version||''},allocation:b.allocation,parameters:args.parameters||{},
      impacts:impacts.map(({check,...r})=>r),inventory,warnings:b.warnings.list(),
      check:{processes:n,links:matrix.size,solver:forward.method,residual:forward.residual,gap,ms:Math.round(performance.now()-started)},
      revision:this.store.revision,at:new Date().toISOString()};
  }
  // Resources count as inputs and emissions as outputs. Other flows follow the side they are used on.
  directions(bio){
    const side=new Map();
    for(const list of bio)for(const x of list)side.set(x.flow,side.has(x.flow)&&side.get(x.flow)!==x.input?'both':x.input);
    return new Map([...side].map(([id,s])=>{
      const category=(this.object('Flow',id).category||'').toLowerCase();
      const resource=/(^|\/)\s*(resource|natural resource|raw|land use)/.test(category),emission=/(^|\/)\s*(emission|air|water|soil)/.test(category);
      return [id,resource?'INPUT':emission&&s!==true?'OUTPUT':s===true?'INPUT':'OUTPUT'];
    }));
  }
  intensity(category,bio,direction){
    const g=new Float64Array(bio.length);
    bio.forEach((list,j)=>{for(const x of list)g[j]+=this.impactOf(category,x,direction);});
    return g;
  }
  impactOf(category,x,direction){
    const f=category.by.get(x.flow);if(!f)return 0;
    const value=f.places?.get(x.loc)??f.any;
    if(value===undefined)return 0;
    return x.value*(direction.get(x.flow)==='INPUT'?-value:value);
  }
  state(id){const s=this.results.get(id);if(!s)throw invalid('This result is no longer in memory. Calculate it again.');return s;}
  category(s,id){const k=s.categories.findIndex(c=>c.id===id);if(k<0)throw invalid('Unknown impact category');return k;}
  contributions({result,category,limit=25}){
    const s=this.state(result),k=this.category(s,category);
    const rows=s.nodes.map((n,j)=>({process:n.process,name:n.name,location:n.location,product:this.object('Flow',n.flow)?.name,scaling:s.x[j],amount:s.intensity[k][j]*s.x[j]}));
    const total=rows.reduce((a,r)=>a+r.amount,0);
    rows.sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount));
    const shown=rows.slice(0,limit),flows=new Map();
    s.bio.forEach((list,j)=>{for(const x of list){const v=this.impactOf(s.categories[k],x,s.direction)*s.x[j];if(v)flows.set(x.flow,(flows.get(x.flow)||0)+v);}});
    return {category:{id:category,name:s.categories[k].name,unit:s.categories[k].unit},total,processes:shown,
      rest:total-shown.reduce((a,r)=>a+r.amount,0),hidden:Math.max(0,rows.length-limit),
      flows:[...flows].map(([id,amount])=>({id,name:this.object('Flow',id).name,category:this.object('Flow',id).category||'',amount})).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount)).slice(0,limit)};
  }
  // One step of the upstream tree. path holds node numbers from the product down.
  tree({result,category,path=[0]}){
    const s=this.state(result),k=this.category(s,category);
    if(!Array.isArray(path)||path[0]!==0||path.length>60)throw invalid('Invalid path');
    let need=s.demand;
    for(let i=1;i<path.length;i++){const z=s.columns[path[i-1]]?.get(path[i]);if(z===undefined)throw invalid('Invalid path');need*=z;}
    const j=path.at(-1),total=s.upstream[k][0]*s.demand;
    const describe=(i,q)=>({node:i,process:s.nodes[i].process,name:s.nodes[i].name,location:s.nodes[i].location,
      product:this.object('Flow',s.nodes[i].flow)?.name,need:q,unit:this.unitName(this.object('Flow',s.nodes[i].flow)),amount:s.upstream[k][i]*q,direct:s.intensity[k][i]*q,leaf:!s.columns[i].size});
    return {total,unit:s.categories[k].unit,self:describe(j,need),
      children:[...s.columns[j]].map(([i,z])=>describe(i,need*z)).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))};
  }
  graph({result,category,limit=40}){
    const s=this.state(result),k=category?this.category(s,category):0,base=Math.abs(s.upstream[k][0]*s.demand)||1;
    // Flow through a node: everything it needs in total, times the upstream intensity of its product.
    const rows=s.nodes.map((n,j)=>({node:j,process:n.process,name:n.name,location:n.location,total:s.upstream[k][j]*s.x[j],direct:s.intensity[k][j]*s.x[j]}));
    const keep=new Set([0,...rows.slice().sort((a,b)=>Math.abs(b.total)-Math.abs(a.total)).slice(0,limit).map(r=>r.node)]);
    const links=[];
    for(const j of keep)for(const [i,z] of s.columns[j])if(keep.has(i))links.push({from:i,to:j,share:s.upstream[k][i]*z*s.x[j]/base});
    return {unit:s.categories[k].unit,total:s.upstream[k][0]*s.demand,nodes:rows.filter(r=>keep.has(r.node)),links,hidden:rows.length-keep.size};
  }
  parameters(target){
    this.fresh();
    const b=this.build({target}),seen=new Set(),list=[];
    this.globals();
    for(const p of this.cache.get('#globals'))if(p.isInputParameter!==false)list.push({key:p.name,name:p.name,value:p.value,description:p.description||'',uncertainty:!!p.uncertainty});
    for(const n of b.nodes){
      if(seen.has(n.process))continue;seen.add(n.process);
      for(const p of this.object('Process',n.process).parameters||[])if(p.isInputParameter!==false)
        list.push({key:n.process+'::'+p.name,name:p.name,process:n.name,value:p.value,description:p.description||'',uncertainty:!!p.uncertainty});
    }
    return list;
  }
  // Moves one parameter at a time and leaves the others at their calculated values.
  sensitivity(args){
    const list=this.parameters(args.target).filter(p=>!args.keys?.length||args.keys.includes(p.key)).slice(0,60),step=args.step??.1;
    if(!(step>0&&step<1))throw invalid('The step must lie between 0 and 100%');
    const total=parameters=>{const r=this.calculate({...args,parameters});this.results.delete(r.id);return r.impacts.find(i=>i.id===args.category)?.amount;};
    const fixed=args.parameters||{},base=total(fixed);
    if(base===undefined)throw invalid('Unknown impact category');
    const rows=list.map(p=>{
      const value=fixed[p.key]??p.value,low=total({...fixed,[p.key]:value*(1-step)}),high=total({...fixed,[p.key]:value*(1+step)});
      return {...p,value,low,high,elasticity:base&&value?(high-low)/base/(2*step):null};
    });
    return {base,step,rows:rows.sort((a,b)=>Math.abs(b.high-b.low)-Math.abs(a.high-a.low))};
  }
  uncertainty(args){
    const runs=Math.round(args.runs??500);
    if(!(runs>=10&&runs<=5000))throw invalid('Choose 10 to 5,000 runs');
    let seed=(args.seed??1)>>>0;
    const random=()=>{seed=seed+0x6D2B79F5>>>0;let t=seed;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
    const first=this.build(args),{categories}=this.factors(args.method,first.globals);
    const uncertain=first.nodes.reduce((s,n)=>{const p=this.object('Process',n.process);return s+(p.exchanges||[]).filter(e=>e.uncertainty?.distributionType&&e.uncertainty.distributionType!=='NONE'&&!e.amountFormula).length+(p.parameters||[]).filter(e=>e.uncertainty).length;},0)
      +this.cache.get('#globals').filter(p=>p.uncertainty).length;
    if(!uncertain)throw invalid('No exchange or parameter in this system has an uncertainty distribution');
    const values=categories.map(()=>[]),end=Date.now()+60000;let failed=0,done=0;
    const direction=this.directions(first.bio);
    for(;done<runs&&Date.now()<end;done++){
      try{
        const b=this.build({...args,amount:first.demand},random),d=new Float64Array(b.nodes.length);d[0]=b.demand;
        const {x}=new Matrix(b.nodes.length,b.columns).solve(d);
        categories.forEach((c,k)=>{const g=this.intensity(c,b.bio,direction);let s=0;for(let j=0;j<x.length;j++)s+=g[j]*x[j];values[k].push(s);});
      }catch{failed++;}
    }
    return {runs:done,requested:runs,failed,uncertain,seed:args.seed??1,rows:categories.map((c,k)=>{
      const v=values[k].sort((a,b)=>a-b),m=v.reduce((s,a)=>s+a,0)/v.length,at=q=>v[Math.min(v.length-1,Math.max(0,Math.round(q*(v.length-1))))];
      return {id:c.id,name:c.name,unit:c.unit,mean:m,sd:Math.sqrt(v.reduce((s,a)=>s+(a-m)**2,0)/Math.max(1,v.length-1)),p5:at(.05),median:at(.5),p95:at(.95)};
    })};
  }
}
