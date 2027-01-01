import {randomUUID,createHash} from 'node:crypto';
import {invalid} from './errors.mjs';
import {scope} from './formula.mjs';
import {Matrix,overdrawn} from './solver.mjs';
import {uncertaintyFault} from './checks.mjs';
import {normalised,subject,loop} from './analysis.mjs';

export const allocations=['DEFAULT','NONE','PHYSICAL','ECONOMIC','CAUSAL'];
const allocationKey={PHYSICAL:'PHYSICAL_ALLOCATION',ECONOMIC:'ECONOMIC_ALLOCATION',CAUSAL:'CAUSAL_ALLOCATION'};

// Something the model asks for is missing or replaced, so every result with one of these is incomplete.
// An input for which no supplier was ever chosen is a cut-off. A warning reports it, but the result counts as complete.
export const holes=new Set(['missing-flow','provider-gone','formula','zero-output','method-mismatch','no-amount','parameter-unknown','allocation-empty','partial-source']);
// A price that cannot be converted is missing in the costs alone.
const priced=w=>holes.has(w.code)||w.code==='no-currency';
export const statuses=['valid','partial','unavailable','failed'];
const worse=(a,b)=>statuses[Math.max(statuses.indexOf(a),statuses.indexOf(b))];
// What makes one result incomplete, in one flat list: for all categories, or for the one that is named.
const problemsOf=r=>[...r.warnings.filter(priced),...r.impacts.flatMap(i=>i.issues.map(x=>({...x,category:i.name,where:x.processes})))].map(({code,text,flow,category,where})=>({code,...(text&&{text}),...(flow&&{flow:flow.name}),...(category&&{category}),where}));
const costStatus=r=>r.warnings.some(priced)?'partial':'valid',hollow=r=>r.warnings.some(w=>holes.has(w.code));
// What a data set made from a result has to keep of it: the reasons why it is incomplete, and the categories with gaps of their own.
// An inventory holds no impacts, so what the method lacks does not concern it.
export function incompleteness({warnings,impacts},inventory=false){
  const reasons=warnings.filter(w=>holes.has(w.code)&&!(inventory&&w.code==='method-mismatch')).map(w=>w.text),categories=inventory?[]:impacts.filter(i=>i.issues.length).map(i=>i.id);
  if(!reasons.length&&!categories.length)return {};
  const names=impacts.filter(i=>categories.includes(i.id)).map(i=>'"'+i.name+'"');
  return {incomplete:{reasons,categories},description:'Incomplete result. '+[...reasons,...(names.length?['Something is missing in '+names.join(', ')]:[])].join('. ')+'.'};
}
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
// As in openLCA, the mean of a log-normal value is its stored geometric mean, and a negative one is drawn as positive and turned around.
export function sample(u,value,random=Math.random){
  const normal=()=>Math.sqrt(-2*Math.log(1-random()))*Math.cos(2*Math.PI*random());
  switch(u?.distributionType){
    case 'LOG_NORMAL_DISTRIBUTION':{
      const s=Math.log(Math.abs(u.geomSd));
      return u.geomMean&&Number.isFinite(s)?u.geomMean*Math.exp(s*normal()-s*s/2):value;
    }
    case 'NORMAL_DISTRIBUTION':return Number.isFinite(u.mean)&&u.sd>=0?u.mean+u.sd*normal():value;
    case 'UNIFORM_DISTRIBUTION':return u.maximum>=u.minimum?u.minimum+(u.maximum-u.minimum)*random():value;
    case 'TRIANGLE_DISTRIBUTION':{
      const {minimum:a,mode:c,maximum:b}=u;
      if(!(a<=c&&c<=b))return value;
      if(a===b)return c;
      const r=random(),f=(c-a)/(b-a);
      return r<=f?a+Math.sqrt(r*(b-a)*(c-a)):b-Math.sqrt((1-r)*(b-a)*(b-c));
    }
    default:return value;
  }
}
// Counts sorted values in classes of equal width.
export function histogram(v){
  if(!v.length)return null;
  const n=v[0]===v.at(-1)?1:Math.min(40,Math.max(5,Math.ceil(Math.sqrt(v.length)))),width=(v.at(-1)-v[0])/n,counts=new Array(n).fill(0);
  for(const x of v)counts[width?Math.min(n-1,Math.floor((x-v[0])/width)):0]++;
  return {from:v[0],to:v.at(-1),counts};
}
const distributed=x=>/^(LOG_NORMAL|NORMAL|UNIFORM|TRIANGLE)_DISTRIBUTION$/.test(x?.uncertainty?.distributionType);
const isSupply=x=>!x.e.isAvoidedProduct&&(x.flow.flowType==='PRODUCT_FLOW'&&!x.e.isInput||x.flow.flowType==='WASTE_FLOW'&&!!x.e.isInput);
// Values that replace stored parameters. The key holds the process or impact category they belong to, if any.
const redefKey=(context,name)=>(context||'')+'::'+String(name).trim().toLowerCase();
// A calculation can name a parameter set. null stands for none.
function baseline(system,chosen){
  if(chosen===null)return new Map();
  const sets=system?.parameterSets,set=chosen?sets?.find(s=>s.name===chosen):sets?.find(s=>s.isBaseline)||sets?.[0],map=new Map();
  if(chosen&&!set)throw invalid('This product system has no parameter set "'+chosen+'"');
  for(const p of set?.parameters||[])if(Number.isFinite(p.value))map.set(redefKey(p.context?.['@id'],p.name),{context:p.context?.['@id']||'',name:p.name,value:p.value,uncertainty:p.uncertainty,fixed:!!p.isProtected});
  return map;
}
// A system inside another one keeps its protected values. Otherwise the outer values come first.
const joined=(outer,inner,open=false)=>new Map([...inner,...outer,...[...inner].filter(([,p])=>p.fixed&&!open)]);
function given(parameters={}){
  const map=new Map();
  for(const [key,value] of Object.entries(parameters)){
    if(!Number.isFinite(value))throw invalid('Parameter "'+key+'" needs a number');
    const at=key.indexOf('::'),context=at<0?'':key.slice(0,at),name=at<0?key:key.slice(at+2);
    map.set(redefKey(context,name),{context,name,value});
  }
  return map;
}

export class Engine{
  constructor(store){this.store=store;this.most=2e6;this.reset();} // most: links of product systems kept in memory, about 100 MB
  reset(){this.known=new Map();this.count=0;this.cache=new Map();this.kinds=new Map();this.shared=new Map();this.results=new Map();this.sync();}
  sync(){this.revision=this.store.revision;this.store.bumps=0;this.store.touched.clear();}
  // After an edit only the changed objects are read again. An import that ran next to the app changes everything, and so may another
  // program: then the database has more changes than this one made.
  fresh(all=false){
    const {store,cache}=this;
    if(all||store.revision!==this.revision+store.bumps){const kept=this.results;this.reset();this.results=kept;}
    else if(this.revision!==store.revision){
      let refit=false;
      for(const key of store.touched){const [type,id]=key.split('|');this.kinds.get(type)?.delete(id);if(type!=='Process')refit=true;}
      if(refit)for(const p of this.kinds.get('Process')?.values()||[])if(p)p.ready=null;
      cache.delete('#globals');cache.delete('#c');for(const key of cache.keys())if(key.startsWith('#p'))cache.delete(key);
    }
    this.sync();
  }
  object(type,id){
    let kind=this.kinds.get(type);if(!kind)this.kinds.set(type,kind=new Map());
    let o=kind.get(id);
    if(o===undefined){
      o=id?this.store.get(type,id):null;if(o&&type==='Process')o=this.slim(o);if(o&&type==='ProductSystem')o=this.light(o);kind.set(id,o);
      // A large system holds half a million links, and a database can have a hundred of them. The ones that were read first make room.
      if(o&&type==='ProductSystem'){let n=0;for(const x of kind.values())n+=x?.suppliers.count||0;for(const [k,x] of kind){if(n<=this.most||k===id)break;if(x?.suppliers.count){n-=x.suppliers.count;kind.delete(k);}}}
    }
    return o;
  }
  needed(type,id){const o=typeof id==='string'&&this.object(type,id);if(!o)throw invalid(type+' '+(id||'?')+' is not in this database');return o;}
  // A product system without the lists of its processes, links and boxes. The suppliers stay, by process and by exchange or flow.
  light({processes,processLinks,layout,...o}){
    const same=new Map(),text=x=>{let t=same.get(x);if(t===undefined)same.set(x,t=x);return t;},suppliers=new Map();
    for(const l of processLinks||[]){
      const p=text(String(l.process?.['@id'])),by=suppliers.get(p)||suppliers.set(p,new Map()).get(p),key=text(String(l.exchange?.internalId!==undefined?l.exchange.internalId:l.flow?.['@id'])),to=l.provider?.['@id'];
      if(!by.has(key))by.set(key,to&&text(to));
    }
    suppliers.count=processLinks?.length||0;
    return {...o,suppliers,linked:!!processLinks?.length||processes?.length>1};
  }
  // A background database has more than a million exchanges. Only what a calculation needs is kept, and equal references are shared.
  slim(p){
    const same=r=>{const id=r?.['@id'];if(!id)return undefined;let o=this.shared.get(id);if(!o)this.shared.set(id,o={'@id':id});return o;};
    return {'@id':p['@id'],name:p.name,incomplete:p.incomplete,processType:p.processType,category:p.category,tags:p.tags,dqSystem:same(p.dqSystem),dqEntry:p.dqEntry,exchangeDqSystem:same(p.exchangeDqSystem),socialAspects:p.socialAspects?.length?p.socialAspects:undefined,location:p.location&&{'@id':p.location['@id'],name:p.location.name},parameters:p.parameters,defaultAllocationMethod:p.defaultAllocationMethod,allocationFactors:p.allocationFactors,
      exchanges:p.exchanges?.map(e=>({flow:same(e.flow),amount:e.amount,amountFormula:e.amountFormula,internalId:e.internalId,isInput:!!e.isInput,isAvoidedProduct:!!e.isAvoidedProduct,isQuantitativeReference:!!e.isQuantitativeReference,
        defaultProvider:same(e.defaultProvider),flowProperty:same(e.flowProperty),unit:same(e.unit),location:same(e.location),uncertainty:e.uncertainty,dqEntry:e.dqEntry||undefined,...((e.costValue||e.costFormula)&&{costValue:e.costValue,costFormula:e.costFormula,currency:same(e.currency)})}))};
  }
  // Factor that turns an amount in the given unit and property into the reference unit of the flow.
  toReference(flow,property,unit){
    const own=flow.flowProperties||[],main=own.find(p=>p.isRefFlowProperty)||own[0];
    const p=property?own.find(p=>p.flowProperty?.['@id']===property):main;
    if(!p)throw invalid('Flow "'+flow.name+'" has no matching flow property');
    if(p.conversionFactor!==undefined&&!(p.conversionFactor>0))throw invalid('Flow "'+flow.name+'" has no usable conversion factor');
    if(!unit)return 1/(p.conversionFactor||1);
    const group=this.object('UnitGroup',this.object('FlowProperty',p.flowProperty['@id'])?.unitGroup?.['@id']);
    const u=group?.units?.find(u=>u['@id']===unit);
    if(!u||!(u.conversionFactor>0))throw invalid('Unit does not belong to flow "'+flow.name+'"');
    return u.conversionFactor/(p.conversionFactor||1);
  }
  unitName(flow){
    const p=(flow?.flowProperties?.find(p=>p.isRefFlowProperty)||flow?.flowProperties?.[0])?.flowProperty?.['@id'];
    return this.object('UnitGroup',p&&this.object('FlowProperty',p)?.unitGroup?.['@id'])?.units?.find(u=>u.isRefUnit)?.name||'';
  }
  globals(overrides={},random){
    const list=this.cache.get('#globals')||[...this.store.all('Parameter')].filter(p=>p.parameterScope!=='PROCESS_SCOPE'&&p.parameterScope!=='IMPACT_SCOPE');
    this.cache.set('#globals',list);
    return scope(list,null,overrides,random);
  }
  target({type,id}){
    if(type==='ProductSystem'){
      const system=this.needed('ProductSystem',id);
      const process=this.store.need('Process',system.refProcess?.['@id']);
      const e=process.exchanges?.find(e=>e.internalId===system.refExchange?.internalId&&e.internalId!==undefined)||process.exchanges?.find(e=>e.isQuantitativeReference);
      return {system,process,flow:e?.flow?.['@id'],name:system.name};
    }
    const process=this.store.need('Process',id);
    return {process,flow:process.exchanges?.find(e=>e.isQuantitativeReference)?.flow?.['@id'],name:process.name};
  }
  // The supplier of an input without a fixed link: the one set in the process, then one at the same place, then the first by name.
  supplier(process,flow,wanted){
    if(wanted)return {id:wanted,options:1};
    const key='#p'+flow;
    if(!this.cache.has(key))this.cache.set(key,this.store.providers(flow));
    const list=this.cache.get(key),here=list.length>1&&this.object('Location',process.location?.['@id'])?.code,pick=here&&list.find(o=>o.location===here)||list[0];
    return {id:pick?.id,name:pick?.name,options:list.length};
  }
  // The parameter values of one scope: replaced ones first, then, in a Monte Carlo run, a draw for each one with a distribution.
  values(list,context,redefs,random){
    const own={};
    if(random)for(const p of list||[])if(distributed(p))own[p.name.toLowerCase()]=sample(p.uncertainty,p.value,random);
    for(const p of redefs.values())if(p.context===context)own[p.name.trim().toLowerCase()]=random&&distributed(p)?sample(p.uncertainty,p.value,random):p.value;
    return own;
  }
  // openLCA keeps the stored value when a formula cannot be read. The same is done here, but not silently.
  formula(local,text,stored,warnings,where){
    try{return local.evaluate(text);}
    catch(e){warnings.add('formula','A formula cannot be calculated, so the stored value is used: '+e.message,where);return Number.isFinite(stored)?stored:0;}
  }
  // The settings of a calculation in the words of openLCA, to run the same one there.
  setup({target,allocation='DEFAULT',regionalized,parameters}){
    const redefs=joined(given(parameters),baseline(target.type==='ProductSystem'?this.needed('ProductSystem',target.id):null,target.set),true),type=id=>this.object('ImpactCategory',id)?'ImpactCategory':'Process';
    return {allocation:allocationKey[allocation]||(allocation==='NONE'?'NO_ALLOCATION':'USE_DEFAULT_ALLOCATION'),withRegionalization:!!regionalized,
      parameters:[...redefs.values()].map(p=>({name:p.name,value:p.value,...(p.context&&{context:{'@type':type(p.context),'@id':p.context}})}))};
  }
  build(args,random){
    this.fresh();
    return this.network(args,given(args.parameters),random,{path:[],done:new Map()});
  }
  network(args,outer,random,nest){
    const {system,process:root,flow:rootFlow,name}=this.target(args.target);
    if(!rootFlow)throw invalid('"'+root.name+'" has no quantitative reference');
    const allocation=args.allocation||'DEFAULT',regional=!!args.regionalized;
    if(!allocations.includes(allocation))throw invalid('Unknown allocation method');
    const warnings=new Warnings();
    // Parameter values saved in a product system apply before the ones given for this calculation.
    const redefs=joined(outer,baseline(system,!nest.path.length&&args.target.set),!nest.path.length);
    this.globals();
    const dice=random||(()=>{warnings.add('random','A formula uses random(), so this result is another one in every calculation');return Math.random();});
    const globals=this.globals(this.values(this.cache.get('#globals'),'',redefs,random),dice);
    // A system without links follows the providers set in the processes, unless it came from a file: openLCA then leaves the inputs open.
    const links=system&&system.linking!=='auto'&&(system.linked||system.linking==='given')?system.suppliers:null;
    // Without fixed links, single suppliers can still be set for a system. An input left out on purpose has a reason and is reported apart.
    const at=x=>x.process?.['@id']+'|'+x.exchange?.internalId,single=new Map(links?[]:(system?.overrides||[]).map(x=>[at(x),x.provider?.['@id']])),cuts=new Map((system?.cutoffs||[]).map(x=>[at(x),x.reason||'']));
    const nodes=[],written=[],index=new Map(),columns=[],bio=[],costs=[],evaluated=new Map(),scopes=new Map();
    const supplies=(p,flow)=>p.exchanges?.some(e=>e.flow?.['@id']===flow&&isSupply({e,flow:this.object('Flow',flow)||{}}));
    const node=(id,flow)=>{
      let of=index.get(id);if(!of)index.set(id,of=new Map());
      if(!of.has(flow)){
        const type=this.object('Process',id)?'Process':this.object('ProductSystem',id)?'ProductSystem':this.object('Result',id)?'Result':null,p=type&&this.object(type,id);
        if(!p||type==='Process'&&!supplies(p,flow))return -1;
        const place=type==='Process'?p.location:null;
        of.set(flow,nodes.length);nodes.push({process:id,type,flow,name:p.name,location:this.object('Location',place?.['@id'])?.code||place?.name||''});
      }
      return of.get(flow);
    };
    const local=pid=>{
      if(!scopes.has(pid)){const list=this.object('Process',pid).parameters||[];scopes.set(pid,scope(list,globals,this.values(list,pid,redefs,random)));}
      return scopes.get(pid);
    };
    const amounts=pid=>{
      if(evaluated.has(pid))return evaluated.get(pid);
      const p=this.object('Process',pid),where={id:pid,name:p.name},list=[];
      p.ready??=(p.exchanges||[]).map(e=>{const flow=this.object('Flow',e.flow?.['@id']);const loc=e.location?.['@id']||p.location?.['@id']||'';return {e,flow,loc,k:flow&&this.numbered(flow['@id'],loc),supply:!!flow&&isSupply({e,flow}),spread:distributed(e),formula:!!e.amountFormula?.trim(),factor:flow&&this.toReference(flow,e.flowProperty?.['@id'],e.unit?.['@id'])};});
      for(const {e,flow,loc,k,supply,spread,formula,factor} of p.ready){
        if(!flow){warnings.add('missing-flow','An exchange points to a flow that is not in the database and was left out',where);continue;}
        // In a Monte Carlo run a distribution comes before a formula, as in openLCA.
        let amount=random&&spread?sample(e.uncertainty,e.amount,random):formula?this.formula(local(pid),e.amountFormula,e.amount,warnings,where):e.amount;
        if(!Number.isFinite(amount)){warnings.add('no-amount','The amount of "'+flow.name+'" is not a number, so it counts as 0',where);amount=0;}
        list.push({e,flow,loc,k,supply,amount:amount*factor});
      }
      evaluated.set(pid,list);
      return list;
    };
    const choose=(p,x)=>{
      const flow=x.flow['@id'];
      if(cuts.size||single.size){const key=p['@id']+'|'+x.e.internalId;if(cuts.has(key))return undefined;if(single.has(key))return single.get(key);}
      if(links){const by=links.get(p['@id']);return by?.get(String(x.e.internalId))||by?.get(flow);}
      const s=this.supplier(p,flow,x.e.defaultProvider?.['@id']);
      if(s.options>1)warnings.add('ambiguous-provider','"'+x.flow.name+'" has '+s.options+' possible providers. "'+s.name+'" was used because none is set',{id:p['@id'],name:p.name});
      return s.id;
    };
    if(node(root['@id'],rootFlow)<0)throw invalid('"'+root.name+'" does not produce "'+(this.object('Flow',rootFlow)?.name||rootFlow)+'"');
    for(let j=0;j<nodes.length;j++){
      if(j%256===255)this.halt?.();
      const {process:pid,type,flow:product}=nodes[j],col=new Map(),env=new Map();costs.push(0);
      const put=(flow,loc,input,value,k=this.numbered(flow,loc))=>{
        const at=env.get(k);
        if(at)at.value+=value;else env.set(k,{flow,loc,value,input,k});
      };
      if(type!=='Process'){
        nodes[j].stored=type==='Result'?this.stored(pid,product,args.method,put,warnings,nodes[j]):this.inner(pid,args,redefs,random,nest,put,nodes[j],warnings);
        costs[j]=nodes[j].inner?.cost||0;columns.push(col);bio.push([...env.values()]);continue;
      }
      const p=this.object('Process',pid),list=amounts(pid),where={id:pid,name:p.name};
      if(p.incomplete?.reasons.length)this.kept(p,warnings,where);
      const made=list.filter(x=>x.supply),own=made.filter(x=>x.flow['@id']===product).reduce((s,x)=>s+x.amount,0);
      if(!own&&!(args.limit&&j)){
        if(!j)throw invalid('"'+p.name+'" does not produce "'+(this.object('Flow',product)?.name||product)+'"');
        // As in openLCA, such a provider supplies nothing and carries nothing.
        warnings.add('zero-output','The output of "'+(this.object('Flow',product)?.name||product)+'" is 0, so this supplier counts as empty',where);
        columns.push(col);bio.push([]);continue;
      }
      const share=this.share(p,product,made,allocation,warnings,()=>local(pid));
      nodes[j].own=own;
      // The price of an exchange is for its whole amount. What a process sells counts as negative costs.
      const pay=(x,part)=>{
        const {e}=x;if(!e.costValue&&!e.costFormula?.trim())return;
        const rate=this.object('Currency',e.currency?.['@id'])?.conversionFactor;if(!(rate>0)){warnings.add('no-currency','The price of "'+x.flow.name+'" has no usable currency and is missing in the costs',where);return;}
        const c=(e.costFormula?.trim()?this.formula(local(pid),e.costFormula,e.costValue||0,warnings,where):e.costValue)*rate*part/(own||1);
        const sold=x.flow.flowType==='PRODUCT_FLOW'&&!e.isInput||x.flow.flowType==='WASTE_FLOW'&&e.isInput;
        costs[j]+=sold?-c:c;
      };
      for(const x of list){
        if(args.physical&&x.e.isAvoidedProduct)continue;
        const flow=x.flow['@id'],loc=x.loc,sign=x.e.isInput?-1:1;
        if(x.supply){
          if(flow===product||allocation==='NONE')pay(x,1);
          // Without allocation openLCA lists the other products in the inventory.
          if(allocation==='NONE'&&flow!==product)put(flow,loc,!!x.e.isInput,sign*x.amount/own);
          continue;
        }
        // An amount can be 0 only for the present parameters, so its link is listed all the same.
        const portion=share(x),part=x.amount*portion/(own||1);pay(x,portion);
        if(!part&&!args.limit)continue;
        if(x.flow.flowType==='ELEMENTARY_FLOW'){put(flow,loc,!!x.e.isInput,sign*part,x.k);continue;}
        const provider=choose(p,x),i=provider?node(provider,flow):-1,credit=x.e.isAvoidedProduct?-1:1;
        if(i<0){
          // A supplier someone chose is never replaced by another one.
          if(provider)warnings.add('provider-gone','The chosen supplier of "'+x.flow.name+'" is not in the database or does not supply it. No other one is used, so its upstream burden is missing',where);
          else if(cuts.has(pid+'|'+x.e.internalId))warnings.add('cut-off','"'+x.flow.name+'" is left out on purpose: '+cuts.get(pid+'|'+x.e.internalId),where);
          else warnings.add('unlinked','No provider for "'+x.flow.name+'". Its upstream burden is missing',where);
          put(flow,loc,!!x.e.isInput,credit*sign*part);continue;
        }
        col.set(i,(col.get(i)||0)+credit*part);
        if(args.limit&&written.push({process:pid,exchange:x.e.internalId,flow,provider,type:nodes[i].type})>args.limit)throw invalid('This product system has more links than fit into a file');
      }
      columns.push(col);bio.push([...env.values()]);
    }
    this.unknown(nest.path.length?baseline(system):redefs,globals,warnings);
    const reference=this.object('Flow',rootFlow);
    const demand=args.amount===undefined||args.amount===null?this.defaultAmount(root,rootFlow,system):args.amount;
    if(!Number.isFinite(demand)||demand<=0)throw invalid('The amount must be a positive number');
    return {name,root,system,reference,demand,unit:this.unitName(reference),nodes,columns,bio,costs,warnings,allocation,regional,globals,redefs,links:written,...(args.physical&&{amounts})};
  }
  // Values for parameters that do not exist, for example because one was renamed after a scenario was saved. They change nothing, so the
  // result is not the one that was asked for. A process that is not part of this system may be named all the same.
  unknown(redefs,globals,warnings){
    for(const {context,name} of redefs.values()){
      const key=name.trim().toLowerCase(),o=context&&(this.object('Process',context)||this.object('ImpactCategory',context));
      if(context?o?.parameters?.some(p=>p.name?.toLowerCase()===key):globals.known(key))continue;
      warnings.add('parameter-unknown','There is no parameter "'+name+'"'+(context?' in "'+(o?.name||context)+'"':' for the whole database')+', so the value given for it has no effect',o?{id:context,name:o.name,...(!this.object('Process',context)&&{type:'ImpactCategory'})}:undefined);
    }
  }
  kept(o,warnings,where){warnings.add('partial-source','"'+o.name+'" was saved from an incomplete result: '+o.incomplete.reasons.slice(0,3).join('; '),where);}
  // What each process has to deliver. A loop that needs more than it makes has no such amounts, although the equations can be solved.
  needs(b,matrix,d){
    const r=matrix.solve(d),loop=overdrawn(b.columns,r.x);
    if(loop)throw invalid('This loop needs more of its products than it makes, so no amount of production is enough: '+loop.slice(0,5).map(j=>'"'+b.nodes[j].name+'"').join(', ')+(loop.length>5?' and '+(loop.length-5)+' more':''));
    return r;
  }
  // A product system used as a supplier: its own inventory per unit of its product. openLCA solves it as a model of its own.
  inner(id,args,redefs,random,nest,put,at,warnings){
    if(nest.path.includes(id)||args.target.id===id)throw invalid('Product system "'+this.object('ProductSystem',id).name+'" contains itself');
    // openLCA hands parameter values down through every level. Its simulation draws each system once per run, with the values of the outermost one.
    if(random)redefs=nest.top??=redefs;
    const key=random?id:id+JSON.stringify([...redefs.values()]);
    if(!nest.done.has(key)){
      const b=this.network({target:{type:'ProductSystem',id},allocation:args.allocation,regionalized:args.regionalized,method:args.method},redefs,random,{...nest,path:[...nest.path,args.target.id,id]});
      const d=new Float64Array(b.nodes.length);d[0]=1;
      const {x}=this.needs(b,new Matrix(b.nodes.length,b.columns),d),flows=new Map(),stored=new Map();stored.gaps=b.nodes.flatMap((n,j)=>x[j]&&n.stored?.gaps||[]);
      b.bio.forEach((list,j)=>{for(const f of list){const key=f.flow+'|'+f.loc,o=flows.get(key)||{...f,value:0};o.value+=f.value*x[j];flows.set(key,o);}});
      b.nodes.forEach((n,j)=>{for(const [k,v] of n.stored||[])stored.set(k,(stored.get(k)||0)+v*x[j]);});
      b.cost=b.costs.reduce((s,c,j)=>s+c*x[j],0);
      nest.done.set(key,{b,flows,stored});
    }
    const {b,flows,stored}=nest.done.get(key);
    for(const f of flows.values())put(f.flow,f.loc,f.input,f.value);
    for(const w of b.warnings.map.values())for(const where of w.where.length?w.where:[undefined])warnings.add(w.code,w.text,where);
    at.inner=b;at.made=b.demand;return stored;
  }
  // A stored result used as a supplier. If it was calculated with the chosen method, its stored impacts count, not its flows.
  stored(id,product,method,put,warnings,at){
    const r=this.object('Result',id),same=!!method&&r.impactMethod?.['@id']===method;
    const wanted=new Set((method&&this.object('ImpactMethod',method)?.impactCategories||[]).map(c=>c['@id']));
    const impacts=(r.impactResults||[]).filter(i=>wanted.has(i.indicator?.['@id']));
    let amount=0;const flows=[],where={id,name:r.name,type:'Result'};if(r.incomplete?.reasons.length)this.kept(r,warnings,where);
    for(const f of r.flowResults||[]){
      const flow=this.object('Flow',f.flow?.['@id']);if(!flow){warnings.add('missing-flow','An exchange points to a flow that is not in the database and was left out',where);continue;}
      if(!Number.isFinite(f.amount))warnings.add('no-amount','The amount of "'+flow.name+'" is not a number, so it counts as 0',where);
      const value=(f.amount||0)*this.toReference(flow,f.flowProperty?.['@id'],f.unit?.['@id']);
      if(flow['@id']===product)amount=value;
      else if(flow.flowType==='ELEMENTARY_FLOW'&&!(same&&impacts.length))flows.push({flow:flow['@id'],loc:f.location?.['@id']||'',input:!!f.isInput,value});
    }
    if(!amount){warnings.add('zero-output','The output of "'+(this.object('Flow',product)?.name||product)+'" is 0, so this supplier counts as empty',where);return new Map();}
    at.made=amount;for(const f of flows)put(f.flow,f.loc,f.input,(f.input?-f.value:f.value)/amount);
    const totals=new Map(flows.length?[]:impacts.map(i=>[i.indicator['@id'],(i.amount||0)/amount]));
    // Without flows, a category the result does not hold cannot be filled from anywhere.
    if(!flows.length)totals.gaps=[{id,name:r.name,type:'Result',has:new Set([...totals.keys()].filter(k=>!r.incomplete?.categories.includes(k)))}];
    return totals;
  }
  defaultAmount(process,flow,system){
    const f=this.object('Flow',flow);
    if(system&&Number.isFinite(system.targetAmount))return system.targetAmount*this.toReference(f,system.targetFlowProperty?.['@id'],system.targetUnit?.['@id']);
    const e=process.exchanges.find(e=>e.isQuantitativeReference);
    return e.amount*this.toReference(f,e.flowProperty?.['@id'],e.unit?.['@id']);
  }
  // Share of the joint inputs and emissions that belongs to one product. As in openLCA, a missing factor counts as 1.
  share(p,product,made,allocation,warnings,local){
    const where={id:p['@id'],name:p.name},joint=new Set(made.map(x=>x.flow['@id'])).size>1;
    const kind=allocation==='DEFAULT'?p.defaultAllocationMethod:allocationKey[allocation];
    if(!kind||!Object.values(allocationKey).includes(kind)){
      if(joint)warnings.add('no-allocation','Several products and no allocation. Every product carries the full burden, so totals over co-products count twice',where);
      return ()=>1;
    }
    const all=(p.allocationFactors||[]).filter(f=>f.allocationType===kind),mine=all.filter(f=>f.product?.['@id']===product);
    const value=f=>{
      if(f.formula?.trim())return this.formula(local(),f.formula,f.value,warnings,where);
      if(!Number.isFinite(f.value))warnings.add('allocation-empty','An allocation factor of "'+(this.object('Flow',f.product?.['@id'])?.name||'?')+'" has no value, so it counts as 0',where);
      return f.value||0;
    };
    if(kind==='CAUSAL_ALLOCATION'&&mine.length){
      const by=new Map(mine.map(f=>[f.exchange?.internalId,value(f)]));
      return x=>{
        if(by.has(x.e.internalId))return by.get(x.e.internalId);
        if(joint)warnings.add('causal-gap','An exchange has no causal allocation factor. It counts in full, as in openLCA',where);
        return 1;
      };
    }
    if(kind!=='CAUSAL_ALLOCATION'&&mine.length){
      const by=new Map(all.map(f=>[f.product?.['@id'],value(f)])),total=[...by.values()].reduce((s,v)=>s+v,0),own=by.get(product);
      if(Math.abs(total-1)>1e-6)warnings.add('allocation-sum','Allocation factors add up to '+(+total.toPrecision(6))+' instead of 1',where);
      return ()=>own;
    }
    if(joint)warnings.add('allocation-missing','Several products, and '+kind.toLowerCase().replaceAll('_',' ')+' factors are missing for the product used. It carries the full burden, as in openLCA',where);
    return ()=>1;
  }
  // In a Monte Carlo run a factor with a distribution or a formula stays open and is drawn once for each flow and place.
  factors(methodId,b,random){
    // Without a method only the inventory and the costs are calculated.
    if(!methodId)return {method:null,categories:[]};
    const method=this.store.need('ImpactMethod',methodId);
    const listed=method.impactCategories||[],categories=listed.map(c=>this.object('ImpactCategory',c['@id'])).filter(Boolean);
    if(!listed.length)throw invalid('Method "'+method.name+'" has no impact categories');
    return {method,categories:categories.map(c=>{
      const by=new Map(),out={id:c['@id'],name:c.name,unit:c.refUnit||'',direction:c.direction,by,regional:b.regional,placed:new Set(),empty:new Set(),broken:new Map(),drawn:new Map(),uncertain:new Set()};
      const renew=b=>{out.scope=scope(c.parameters||[],b.globals,this.values(c.parameters,c['@id'],b.redefs,random));out.drawn.clear();if(random)for(const [flow,why] of out.broken)if(!why)out.broken.delete(flow);};
      renew(b);out.renew=renew;
      for(const f of c.impactFactors||[]){
        const flow=this.object('Flow',f.flow?.['@id']);if(!flow)continue;
        const place=f.location?.['@id'];
        if(place&&!b.regional){out.placed.add(flow['@id']);continue;}
        const where={id:c['@id'],name:c.name,type:'ImpactCategory'};
        let unit;
        try{unit=1/this.toReference(flow,f.flowProperty?.['@id'],f.unit?.['@id']);if(!f.formula?.trim()&&!Number.isFinite(f.value??0))throw invalid('The factor is not a number');}
        catch(e){out.broken.set(flow['@id'],e.message);continue;}
        if(!f.formula?.trim()&&!Number.isFinite(f.value)&&!(random&&distributed(f)))out.empty.add(flow['@id']);
        const plain=()=>f.formula?.trim()?this.formula(out.scope,f.formula,f.value,{add:()=>{out.broken.set(flow['@id'],'');}},where):f.value||0;
        const open=random&&(distributed(f)||f.formula?.trim());
        if(open&&distributed(f))out.uncertain.add(flow['@id']);
        const value=open?()=>(distributed(f)?sample(f.uncertainty,f.value,random):plain())*unit:plain()*unit;
        const at=by.get(flow['@id'])||{any:undefined,places:null};
        if(place)(at.places??=new Map()).set(place,value);else at.any=value;
        by.set(flow['@id'],at);
      }
      return out;
    })};
  }
  // What is missing in one category, with the flows, places and processes concerned. A flow the method does not cover is no gap.
  gaps(category,b,x){
    const found=new Map();
    const note=(code,flow,j,loc,text)=>{
      const key=code+'|'+flow,n=b.nodes[j],o=found.get(key)||{code,flow:{id:flow,name:this.object('Flow',flow).name},places:[],processes:[],count:0,...(text&&{text})};
      o.count++;
      const place=this.object('Location',loc);if(place&&o.places.length<8&&!o.places.includes(place.name))o.places.push(place.name);
      if(o.processes.length<8&&!o.processes.some(p=>p.id===n.process))o.processes.push({id:n.process,type:n.type,name:n.name});
      found.set(key,o);
    };
    const doubtful=new Set([...category.broken.keys(),...category.empty]);
    if(b.regional){for(const [id,at] of category.by)if(at.any===undefined)doubtful.add(id);}else for(const id of category.placed)if(!category.by.has(id))doubtful.add(id);
    if(doubtful.size)b.bio.forEach((list,j)=>{if(x[j])for(const f of list)if(f.value&&doubtful.has(f.flow)){
      const at=category.by.get(f.flow),broken=category.broken.get(f.flow);
      if(broken!==undefined)note(broken?'factor-invalid':'factor-formula',f.flow,j,f.loc,broken);
      else if(category.empty.has(f.flow))note('factor-empty',f.flow,j,f.loc);
      else if(b.regional?at&&at.any===undefined&&!at.places.has(f.loc):!at&&category.placed.has(f.flow))note(b.regional?'place-missing':'place-only',f.flow,j,f.loc);
    }});
    const list=[...found.values()].sort((a,z)=>z.count-a.count);
    const stored=new Map(b.nodes.flatMap((n,j)=>x[j]&&n.stored?.gaps||[]).filter(g=>!g.has.has(category.id)).map(g=>[g.id,g]));
    if(stored.size)list.push({code:'stored-gap',places:[],processes:[...stored.values()].slice(0,8).map(({id,type,name})=>({id,type,name})),count:stored.size});
    return list;
  }
  // All links of a system whose suppliers are chosen automatically, and a fingerprint of them.
  links(id,limit=Infinity){
    const {links,nodes,warnings}=this.build({target:{type:'ProductSystem',id},allocation:'NONE',limit});
    const hash=createHash('sha256');for(const l of links.map(l=>l.process+'|'+l.exchange+'|'+l.provider).sort())hash.update(l+'\n');
    return {links,nodes,warnings:warnings.list(),digest:hash.digest('hex').slice(0,32)};
  }
  calculate(args){
    const started=performance.now(),b=this.build(args),n=b.nodes.length;
    const {method,categories}=this.factors(args.method,b);
    const matrix=new Matrix(n,b.columns,this.halt),d=new Float64Array(n);d[0]=b.demand;
    const forward=this.needs(b,matrix,d);
    const direction=this.directions(b),intensity=categories.map(c=>this.intensity(c,b,direction));
    const impacts=categories.map((c,k)=>{let amount=0;for(let j=0;j<n;j++)amount+=intensity[k][j]*forward.x[j];return {id:c.id,name:c.name,unit:c.unit,amount};});
    // The same totals reached two ways: summed over all processes, and carried up the supply chain to the product. One sum of all categories,
    // each in parts of its own size, takes one solution instead of one for each category.
    const scale=intensity.map(g=>{let s=0;for(let j=0;j<n;j++)s+=Math.abs(g[j]*forward.x[j]);return Number.isFinite(s)&&s||1;}),failed=()=>invalid('The result failed its internal check and is not shown'),sound=intensity.map((g,k)=>k).filter(k=>Number.isFinite(impacts[k].amount)),all=new Float64Array(n);
    for(const k of sound){const g=intensity[k];for(let j=0;j<n;j++)all[j]+=g[j]/scale[k];}
    const gap=sound.length?Math.abs(sound.reduce((a,k)=>a+impacts[k].amount/scale[k],0)-matrix.solve(all,true).x[0]*b.demand):0;
    if(gap>1e-6)throw failed();
    // What one unit of each product causes with its supply chain. Only the contributions need it, so it is worked out when a category is first looked at.
    const upstream=[];intensity.forEach((g,k)=>Object.defineProperty(upstream,k,{enumerable:true,configurable:true,get(){
      const {x}=matrix.solve(g,true);if(Math.abs(x[0]*b.demand-impacts[k].amount)/scale[k]>1e-6)throw failed();Object.defineProperty(upstream,k,{value:x,enumerable:true});return x;
    }}));
    const flows=new Map();
    for(let j=0;j<n;j++)for(const x of b.bio[j]){const v=flows.get(x.flow)||0;flows.set(x.flow,v+x.value*forward.x[j]);}
    const known=new Set(categories.flatMap(c=>[...c.by.keys()]));
    const inventory=[...flows].map(([id,amount])=>{
      const f=this.object('Flow',id),input=direction.get(id)==='INPUT';
      return {id,name:f.name,type:f.flowType,category:f.category||'',unit:this.unitName(f),input,amount:input?-amount:amount,characterized:known.has(id)};
    }).sort((a,z)=>a.input-z.input||a.name.localeCompare(z.name));
    const elementary=inventory.filter(f=>f.type==='ELEMENTARY_FLOW'),idle=elementary.filter(f=>!f.characterized);
    if(method&&idle.length)b.warnings.add('no-factor',idle.length+' of '+elementary.length+' elementary flows have no factor in this method');
    if(method&&elementary.length&&idle.length===elementary.length&&!inventory.some(f=>f.characterized)&&!b.nodes.some(n=>n.stored?.size))b.warnings.add('method-mismatch','This method covers none of the flows in this system. The zeros below are not results');
    const placed=inventory.filter(f=>categories.some(c=>c.placed.has(f.id))).length;
    if(placed)b.warnings.add('regional-off',placed+' flows have factors for single places. They count only in a regionalised calculation');
    // openLCA shows the plain total in these cases. The value stays the same here, but its status says that something is missing.
    const system=args.target.type==='ProductSystem'&&this.object('ProductSystem',args.target.id);
    if(system?.linksDigest&&system.linking==='auto'){
      const key='#d'+system['@id'];let seen=this.cache.get(key);
      if(seen?.revision!==this.store.revision)this.cache.set(key,seen={revision:this.store.revision,digest:this.links(system['@id']).digest});
      if(seen.digest!==system.linksDigest)b.warnings.add('links-changed','Suppliers or processes in this product system have changed since it was saved. Save it again to accept them',{type:'ProductSystem',id:system['@id'],name:system.name});
    }
    const hole=b.warnings.list().some(w=>holes.has(w.code)),rated=new Map(impacts.map((r,k)=>{
      const issues=this.gaps(categories[k],b,forward.x),broken=issues.some(i=>i.code==='factor-invalid')||!Number.isFinite(r.amount);
      return [r.id,{...r,amount:broken?null:r.amount,status:broken?'failed':issues.length||hole?'partial':'valid',issues:issues.slice(0,50),...(issues.length>50&&{more:issues.length-50})}];
    }));
    const rows=(method?.impactCategories||[]).map(c=>rated.get(c['@id'])||{id:c['@id'],name:c.name||c['@id'],unit:c.refUnit||'',amount:null,status:'unavailable',issues:[{code:'category-missing',places:[],processes:[],count:1}]});
    const status=statuses[Math.max(hole||b.warnings.list().some(priced)?1:0,...rows.map(r=>statuses.indexOf(r.status)))];
    // Costs in the reference currency. What the system sells counts as negative.
    const bought=b.warnings.list().some(w=>w.code==='no-currency'),paid=bought||b.costs.some(c=>c),currency=this.object('Currency',this.cache.has('#c')?this.cache.get('#c'):this.cache.set('#c',(c=>c?.refCurrency?.['@id']||c?.['@id']||'')(this.store.all('Currency')[0])).get('#c'));
    const costs=paid?{net:b.costs.reduce((s,c,j)=>s+c*forward.x[j],0),currency:currency?.code||currency?.name||'',status:costStatus({warnings:b.warnings.list()})}:null;
    const state={...b,groups:system?.analysisGroups,currency:costs?.currency||'',method:method?.['@id']||null,dead:new Set(rows.filter(r=>r.amount===null).map(r=>r.id)),x:forward.x,intensity,upstream,categories,matrix,direction};
    const id=randomUUID();
    this.results.set(id,state);while(this.results.size>6)this.results.delete(this.results.keys().next().value);
    const has={quality:!!(b.root.dqSystem||b.root.exchangeDqSystem),social:b.nodes.some(n=>n.type==='Process'&&this.object('Process',n.process).socialAspects),groups:!!system?.analysisGroups?.some(g=>g.name?.trim()&&g.processes?.length)};
    return state.summary={id,target:{...args.target,name:b.name+(args.target.set?' · '+args.target.set:'')},product:b.reference.name,amount:b.demand,unit:b.unit,
      method:method&&{id:method['@id'],name:method.name,version:method.version||'',sets:(method.nwSets||[]).map(x=>({id:x['@id'],name:x.name}))},has,...(args.nwSet&&method&&{nw:normalised(method,rows,args.nwSet)}),costs,allocation:b.allocation,regionalized:b.regional,parameters:args.parameters||{},
      status,impacts:rows,inventory,warnings:b.warnings.list(),
      check:{processes:n,links:matrix.size,solver:forward.method,residual:forward.residual,gap,ms:Math.round(performance.now()-started)},
      revision:this.store.revision,at:new Date().toISOString()};
  }
  // The side a flow is used on gives the sign of its factors. For a flow on both sides openLCA takes the one it meets first,
  // which is chance, so here its category decides: resources are inputs, anything else is an output.
  directions(b){
    const side=new Map(),note=(key,x)=>side.set(key,side.has(key)&&side.get(key)!==x.input?'both':x.input);
    for(const list of b.bio)for(const x of list){note(x.flow,x);if(b.regional)note(x.flow+'|'+x.loc,x);}
    const mixed=[];
    const found=new Map([...side].map(([key,s])=>{
      if(s!=='both')return [key,s?'INPUT':'OUTPUT'];
      const flow=this.object('Flow',key.split('|')[0]);if(!key.includes('|'))mixed.push(flow.name);
      return [key,/(^|\/)\s*(resource|natural resource|raw|land use)/.test((flow.category||'').toLowerCase())?'INPUT':'OUTPUT'];
    }));
    if(mixed.length)b.warnings.add('both-sides','Used as input and as output: "'+mixed.slice(0,3).join('", "')+'"'+(mixed.length>3?' and '+(mixed.length-3)+' more':'')+'. openLCA may show the opposite sign for them');
    return found;
  }
  // All flows of all processes in three plain arrays. A background database has a million of them, and every category adds them up.
  flat(b){
    if(b.flat)return b.flat;
    let n=0;for(const l of b.bio)n+=l.length;
    const start=new Int32Array(b.bio.length+1),key=new Int32Array(n),value=new Float64Array(n),list=[],known=new Int32Array(this.count).fill(-1);let at=0;
    b.bio.forEach((l,j)=>{for(const x of l){if(known[x.k]<0){known[x.k]=list.length;list.push({flow:x.flow,loc:x.loc,value:1});}key[at]=known[x.k];value[at++]=x.value;}start[j+1]=at;});
    return b.flat={start,key,value,list};
  }
  // A number for each flow at a place.
  numbered(flow,loc){
    let at=this.known.get(loc);if(!at)this.known.set(loc,at=new Map());
    let k=at.get(flow);if(k===undefined)at.set(flow,k=this.count++);return k;
  }
  intensity(category,b,direction){
    const g=new Float64Array(b.bio.length);
    const {start,key,value,list}=this.flat(b),f=Float64Array.from(list,x=>this.impactOf(category,x,direction));
    for(let j=0;j<g.length;j++){let sum=b.nodes[j].stored?.get(category.id)||0;for(let i=start[j];i<start[j+1];i++)sum+=value[i]*f[key[i]];g[j]=sum;}
    return g;
  }
  impactOf(category,x,direction){
    const f=category.by.get(x.flow);if(!f)return 0;
    const key=category.regional?x.flow+'|'+x.loc:x.flow;
    let value=(category.regional?f.places?.get(x.loc):undefined)??f.any;
    if(value===undefined)return 0;
    if(typeof value==='function'){if(!category.drawn.has(key))category.drawn.set(key,value());value=category.drawn.get(key);}
    return x.value*((category.direction||direction.get(key))==='INPUT'?-value:value);
  }
  state(id){const s=this.results.get(id);if(!s)throw invalid('This result is no longer in memory. Calculate it again.');return s;}
  category(s,id){const k=s.categories.findIndex(c=>c.id===id);if(s.dead.has(id))throw invalid('This impact category has no result');if(k<0)throw invalid('Unknown impact category');return k;}
  contributions({result,category,limit=25}){
    const s=this.state(result),q=subject(this,s,category),{k}=q;
    const rows=s.nodes.map((n,j)=>({process:n.process,type:n.type,name:n.name,location:n.location,product:this.object('Flow',n.flow)?.name,scaling:s.x[j],amount:q.g[j]*s.x[j]}));
    const total=rows.reduce((a,r)=>a+r.amount,0);
    rows.sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount));
    const shown=rows.slice(0,limit),flows=new Map();
    if(k!==undefined)s.bio.forEach((list,j)=>{for(const x of list){const v=this.impactOf(s.categories[k],x,s.direction)*s.x[j];if(v)flows.set(x.flow,(flows.get(x.flow)||0)+v);}});
    const stored=s.nodes.flatMap((n,j)=>n.stored?.get(category)?[{id:n.process,type:n.type,name:n.name,category:'',amount:n.stored.get(category)*s.x[j]}]:[]);
    return {category:{id:category,name:q.name,unit:q.unit},total,processes:shown,
      rest:total-shown.reduce((a,r)=>a+r.amount,0),hidden:Math.max(0,rows.length-limit),
      flows:[...stored,...[...flows].map(([id,amount])=>({id,type:'Flow',name:this.object('Flow',id).name,category:this.object('Flow',id).category||'',amount}))].sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount)).slice(0,limit)};
  }
  // Shares of the analysis groups of a system. A process belongs to the group it is in, everything else to the group of the process it supplies.
  // So a group holds the total of its members, minus the totals of the members of other groups directly below them, as in openLCA.
  groups({result,category}){
    const s=this.state(result),q=subject(this,s,category),n=s.nodes.length,list=(s.groups||[]).filter(g=>g.name?.trim()&&g.processes?.length),of=new Map();
    for(const g of list)for(const p of g.processes)of.set(p['@id'],g.name);
    const root=s.nodes[0].process,names=new Set(list.map(g=>g.name));
    let top=of.get(root)||['Top','Base','Root'].find(x=>!names.has(x))||'_Top_';while(!of.get(root)&&names.has(top))top='_'+top+'_';
    const member=s.nodes.map(x=>x.process===root?top:of.get(x.process)),free=new Matrix(n,s.columns.map((col,j)=>new Map([...col].filter(([i])=>i===j||!member[i]))));
    const rows=[...new Set([top,...member.filter(Boolean)])].map(name=>{
      const need=new Float64Array(n);member.forEach((g,i)=>{if(g===name)need[i]=(1-(s.columns[i].get(i)||0))*s.x[i];});
      const w=s.matrix.apply(free.solve(need).x);
      return {name,color:list.find(g=>g.name===name)?.color,amount:w.reduce((a,v,i)=>member[i]?a+v*q.up[i]:a,0)};
    });
    // Which processes were left without a group, the ones with the largest direct values first.
    const open=s.nodes.map((x,i)=>({process:x.process,type:x.type,name:x.name,location:x.location,direct:q.g[i]*s.x[i],i})).filter(x=>!member[x.i]).sort((a,b)=>Math.abs(b.direct)-Math.abs(a.direct));
    return {total:q.up[0]*s.demand,unit:q.unit,name:q.name,rows,open:open.slice(0,100).map(({i,...x})=>x),left:open.length};
  }
  // One step of the upstream tree. path holds node numbers from the product down.
  tree({result,category,path=[0]}){
    const s=this.state(result),q=subject(this,s,category);
    if(!Array.isArray(path)||path[0]!==0||path.length>60)throw invalid('Invalid path');
    let need=s.demand;
    for(let i=1;i<path.length;i++){const z=s.columns[path[i-1]]?.get(path[i]);if(z===undefined)throw invalid('Invalid path');need*=z;}
    const j=path.at(-1),total=q.up[0]*s.demand;
    const describe=(i,need)=>({node:i,process:s.nodes[i].process,type:s.nodes[i].type,name:s.nodes[i].name,location:s.nodes[i].location,
      product:this.object('Flow',s.nodes[i].flow)?.name,need,unit:this.unitName(this.object('Flow',s.nodes[i].flow)),amount:q.up[i]*need,direct:q.g[i]*need,leaf:!s.columns[i].size,...(q.levels?.[i]&&{level:q.levels[i]})});
    return {total,unit:q.unit,self:describe(j,need),
      children:[...s.columns[j]].map(([i,z])=>describe(i,need*z)).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))};
  }
  graph({result,category,limit=40}){
    const s=this.state(result),q=subject(this,s,category||s.categories[0]?.id),base=Math.abs(q.up[0]*s.demand)||1;
    // Flow through a node: everything it needs in total, times the upstream intensity of its product.
    const rows=s.nodes.map((n,j)=>({node:j,process:n.process,type:n.type,name:n.name,location:n.location,total:q.up[j]*s.x[j],direct:q.g[j]*s.x[j]}));
    const keep=new Set([0,...rows.slice().sort((a,b)=>Math.abs(b.total)-Math.abs(a.total)).slice(0,limit).map(r=>r.node)]);
    const links=[];
    for(const j of keep)for(const [i,z] of s.columns[j])if(keep.has(i))links.push({from:i,to:j,share:q.up[i]*z*s.x[j]/base});
    return {unit:q.unit,total:q.up[0]*s.demand,nodes:rows.filter(r=>keep.has(r.node)),links,hidden:rows.length-keep.size};
  }
  sets(id){const s=this.needed('ProductSystem',id).parameterSets||[],b=s.find(x=>x.isBaseline)||s[0];return s.map(x=>({name:x.name,baseline:x===b}));}
  parameters(target){
    this.fresh();
    const b=this.build({target}),seen=new Set(),list=[];
    const add=(p,context,process)=>{if(p.isInputParameter!==false)list.push({key:context?context+'::'+p.name:p.name,name:p.name,...(process&&{process}),value:b.redefs.get(redefKey(context,p.name))?.value??p.value,description:p.description||'',uncertainty:distributed(p)});};
    this.globals();
    for(const p of this.cache.get('#globals'))add(p,'');
    const walk=b=>{for(const n of b.nodes){
      if(seen.has(n.process))continue;seen.add(n.process);
      if(n.inner)walk(n.inner);
      else if(n.type==='Process')for(const p of this.object('Process',n.process).parameters||[])add(p,n.process,n.name);
    }};
    walk(b);
    return list;
  }
  // Moves one parameter at a time and leaves the others at their calculated values.
  sensitivity(args){
    const all=this.parameters(args.target).filter(p=>!args.keys?.length||args.keys.includes(p.key)),list=all.slice(0,60),step=args.step??.1;
    if(!(step>0&&step<1))throw invalid('The step must lie between 0 and 100%');
    const total=parameters=>{const r=this.calculate({...args,parameters});this.results.delete(r.id);if(args.category==='cost:net')return [r.costs?.net,costStatus(r)];const i=r.impacts.find(i=>i.id===args.category);return [i?.amount,i?.status];};
    const fixed=args.parameters||{},[base,status]=total(fixed);
    if(base===undefined)throw invalid('Unknown impact category');
    if(base===null)throw invalid('This impact category has no result');
    const rows=list.map(p=>{
      const value=fixed[p.key]??p.value;
      // A share of 0 is 0, so nothing would move. That says nothing about the influence of the parameter.
      if(!value)return {...p,value,low:null,high:null,elasticity:null};
      const [low,lowStatus]=total({...fixed,[p.key]:value*(1-step)}),[high,highStatus]=total({...fixed,[p.key]:value*(1+step)});
      return {...p,value,low,high,lowStatus,highStatus,elasticity:base&&value&&Number.isFinite(low)&&Number.isFinite(high)?(high-low)/base/(2*step):null};
    });
    return {base,status,step,rows:rows.sort((a,b)=>(b.low!==null)-(a.low!==null)||Math.abs(b.high-b.low)-Math.abs(a.high-a.low)),left:all.slice(60).map(({key,name,process})=>({key,name,process}))};
  }
  // Moves one or more parameters from their first to their last value, together or in every combination, and gives every total at each step.
  range(args,{progress=()=>{}}={}){
    const steps=Math.round(args.steps??11),list=args.ranges||[];
    if(!(steps>=2&&steps<=1000))throw invalid('Choose 2 to 1,000 steps');
    if(!Array.isArray(list)||!list.length||list.length>20||list.some(p=>!Number.isFinite(p.from)||!Number.isFinite(p.to)))throw invalid('Choose a parameter and its first and last value');
    const known=new Map(this.parameters(args.target).map(p=>[p.key,p]));for(const p of list)if(!known.has(p.key))throw invalid('Unknown parameter "'+p.key+'"');
    if(new Set(list.map(p=>p.key)).size<list.length)throw invalid('A parameter is listed twice');
    const many=!!args.combine&&list.length>1,count=many?steps**list.length:steps;if(count>2000)throw invalid('This makes '+count.toLocaleString('en-US')+' combinations. 2,000 are possible: choose fewer steps or parameters');
    const rows=[];let series=[];
    for(let i=0;i<count;i++){
      // In combinations the last parameter changes fastest. The last step is the given last value, without rounding.
      const at=k=>many?Math.floor(i/steps**(list.length-1-k))%steps:i,value=(p,n)=>n===steps-1?p.to:p.from+(p.to-p.from)*n/(steps-1);
      const set=Object.fromEntries(list.map((p,k)=>[p.key,value(p,at(k))])),row={parameters:set,values:{},status:{}};
      try{
        const r=this.calculate({...args,parameters:{...args.parameters,...set}});this.results.delete(r.id);
        for(const c of r.impacts){row.values[c.id]=c.amount;row.status[c.id]=c.status;}if(r.costs){row.values['cost:net']=r.costs.net;row.status['cost:net']=costStatus(r);}
        const problems=problemsOf(r);if(problems.length)row.problems=problems;
        if(!series.length)series=[...r.impacts.map(({id,name,unit})=>({id,name,unit})),...(r.costs?[{id:'cost:net',name:'Life cycle costs',unit:r.costs.currency}]:[])];
      }catch(e){if(!e.statusCode)throw e;row.error=e.message;}
      rows.push(row);if(progress(i+1,count)===false)break;
    }
    return {parameters:list.map(p=>({...p,name:known.get(p.key).name,process:known.get(p.key).process,now:args.parameters?.[p.key]??known.get(p.key).value})),steps,count,...(many&&{combine:true}),series,rows};
  }
  // Without a longer limit it stops after a minute. A separate worker passes its own limit and hears of the progress.
  uncertainty(args,options){try{return this.simulate(args,options);}finally{this.halt=undefined;}}
  simulate(args,{limit=60000,progress=()=>{},raw=false}={}){
    const runs=Math.round(args.runs??500);
    if(!(runs>=10&&runs<=100000))throw invalid('Choose 10 to 100,000 runs');
    let seed=(args.seed??1)>>>0,done=0;
    // A run of a large system takes seconds, so a stop also counts inside of a run. That run is dropped.
    const halted=invalid('Cancelled');this.halt=()=>{if(progress(done,runs)===false)throw halted;};
    const random=()=>{seed=seed+0x6D2B79F5>>>0;let t=seed;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
    const plain=this.calculate(args),still=this.results.get(plain.id),usable=new Set(plain.impacts.filter(i=>i.amount!==null).map(i=>i.id));this.results.delete(plain.id);
    if(!usable.size&&!plain.costs)throw invalid(plain.method?'No impact category of this method has a result':'Choose an impact method');
    const first=this.build(args),categories=this.factors(args.method,first,random).categories.filter(c=>usable.has(c.id)),seen=new Set(),used=new Set();
    // A distribution with impossible limits has no effect. openLCA does not mention it, here the result names it.
    const unusable=[],count=(list,owner)=>(list||[]).filter(x=>{
      if(!distributed(x))return false;const f=uncertaintyFault(x.uncertainty);if(!f||f.reason==='geomSd'&&x.uncertainty.geomSd<0)return true;
      unusable.push({...(owner&&{owner:{type:owner.type||'Process',id:owner['@id'],name:owner.name}}),at:x.name||this.object('Flow',x.flow?.['@id'])?.name||'?',...f});return false;
    }).length;
    const walk=b=>b.nodes.reduce((s,n)=>{
      if(seen.has(n.process))return s;seen.add(n.process);
      if(n.inner)return s+walk(n.inner);
      if(n.type!=='Process')return s;
      const p=this.object('Process',n.process);return s+count(p.exchanges,p)+count(p.parameters,p);
    },0);
    for(const list of first.bio)for(const x of list)used.add(x.flow);
    const uncertain=walk(first)+count(this.cache.get('#globals'))+count([...first.redefs.values()])+categories.reduce((s,c)=>{const o=this.object('ImpactCategory',c.id),by={'@id':c.id,name:c.name,type:'ImpactCategory'};return s+count(o.parameters,by)+count((o.impactFactors||[]).filter(f=>used.has(f.flow?.['@id'])&&(!f.location?.['@id']||first.regional)),by);},0);
    if(!uncertain&&unusable.length)throw invalid('No distribution in this system can be used. Check the database to see what is wrong with them');
    if(!uncertain)throw invalid('No exchange, parameter or impact factor in this system has an uncertainty distribution');
    const pins=[...new Set(args.pins||[])].slice(0,10).map(id=>first.nodes.findIndex(n=>n.process===id)).filter(j=>j>=0);
    // One row for each category, one for costs, and two for each pinned process: its direct value and the one with its supply chain.
    const of=id=>plain.impacts.find(i=>i.id===id),rows=categories.map((c,k)=>({id:c.id,name:c.name,unit:c.unit,status:of(c.id).status,base:of(c.id).amount,k}));
    if(plain.costs)rows.push({id:'cost:net',name:'Life cycle costs',unit:plain.costs.currency,base:plain.costs.net,status:costStatus(plain)});
    for(const j of pins)for(const [k,c] of categories.entries())for(const part of ['direct','upstream'])rows.push({id:c.id+'|'+first.nodes[j].process+'|'+part,name:c.name,unit:c.unit,process:first.nodes[j].name,part,status:of(c.id).status,base:(part==='direct'?still.intensity:still.upstream)[still.categories.findIndex(x=>x.id===c.id)][j]*still.x[j]*(part==='direct'?1:loop(still,j)),pin:j,k});
    const values=rows.map(()=>[]),end=Date.now()+limit;
    const direction=this.directions(first);
    // A run in which a formula fails goes on with the stored value, as a single calculation does. It counts, because leaving it out would
    // favour the values that work, but it is marked. What is missing in every calculation of this system is missing in every run.
    let partial=0;const counts=rows.map(()=>({valid:0,partial:0,failed:0})),found=new Map(),marks=[],never=plain.warnings.filter(w=>w.code==='method-mismatch'),lasting=categories.map(c=>of(c.id).issues.filter(i=>i.code!=='factor-formula'));
    const mark=(status,list)=>{
      const at=[...new Set(list.map(p=>{
        const key=[p.code,p.text,p.flow,p.category].join('|');let o=found.get(key);
        if(!o){if(found.size>=200)return -1;found.set(key,o={at:found.size,code:p.code,...(p.text&&{text:p.text}),...(p.flow&&{flow:p.flow}),...(p.category&&{category:p.category}),where:p.where||[],runs:0});}
        o.runs++;return o.at;
      }))];
      if(raw)marks.push([done+1,status,at.filter(k=>k>=0)]);
    };
    const fail=why=>{rows.forEach((r,i)=>{counts[i].failed++;values[i].push(null);});mark('failed',[{code:'failed',text:why}]);};
    for(;done<runs&&Date.now()<end;done++){
      try{
        const b=this.build({...args,amount:first.demand},random),d=new Float64Array(b.nodes.length);d[0]=b.demand;
        const matrix=new Matrix(b.nodes.length,b.columns,this.halt),{x}=this.needs(b,matrix,d),run=[];
        const g=categories.map(c=>{c.renew(b);return this.intensity(c,b,direction);}),up=pins.length?g.map(v=>matrix.solve(v,true).x):[],loops=new Map(pins.map(j=>{const e=new Float64Array(x.length);e[j]=1;return [j,1/matrix.solve(e).x[j]];}));
        for(const r of rows){
          if(r.pin!==undefined)run.push(r.part==='direct'?g[r.k][r.pin]*x[r.pin]:up[r.k][r.pin]*x[r.pin]*loops.get(r.pin));
          else{const v=r.k===undefined?b.costs:g[r.k];let s=0;for(let j=0;j<x.length;j++)s+=v[j]*x[j];run.push(s);}
        }
        // Rounding noise next to a zero is not a distribution.
        rows.forEach((r,i)=>{if(r.pin!==undefined&&Math.abs(run[i])<1e-13*Math.abs(run[r.k]))run[i]=0;});
        if(run.every(Number.isFinite)){
          const issues=categories.map((c,k)=>[...lasting[k],...([...c.broken.values()].includes('')?this.gaps(c,b,x).filter(i=>i.code==='factor-formula'):[])]),here={warnings:[...b.warnings.list(),...never],impacts:categories.map((c,k)=>({name:c.name,issues:issues[k]}))},list=problemsOf(here),all=hollow(here),unpaid=costStatus(here)==='partial';
          run.forEach((v,i)=>{values[i].push(v);counts[i][all||(rows[i].k===undefined?unpaid:issues[rows[i].k].length)?'partial':'valid']++;});if(list.length){partial++;mark('partial',list);}
        }else fail('No finite result');
      }catch(e){if(e===halted)break;if(!e.statusCode)throw e;fail(e.message);}
      if(progress(done+1,runs)===false){done++;break;}
    }
    if(!done)throw halted;
    const failed=counts[0].failed;
    return {runs:done,requested:runs,valid:done-failed-partial,partial,failed,problems:[...found.values()].map(({at,...p})=>p),...(raw&&{marks}),uncertain,...(unusable.length&&{unusable:unusable.slice(0,200)}),seed:args.seed??1,revision:this.store.revision,pins:pins.map(j=>first.nodes[j].name),rows:rows.map(({k,pin,...r},i)=>{
      const v=values[i].filter(x=>x!==null).sort((a,b)=>a-b),n=v.length,m=n?v.reduce((s,a)=>s+a,0)/n:null,at=q=>n?v[Math.round(q*(n-1))]:null;
      return {...r,status:!n?'failed':counts[i].partial||counts[i].failed?worse(r.status,'partial'):r.status,counts:counts[i],...(raw&&{values:values[i]}),histogram:histogram(v),mean:m,sd:n>1?Math.sqrt(v.reduce((s,a)=>s+(a-m)**2,0)/(n-1)):null,p5:at(.05),median:at(.5),p95:at(.95)};
    })};
  }
}
