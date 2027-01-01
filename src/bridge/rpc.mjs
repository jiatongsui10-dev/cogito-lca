import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {folders,newId} from '../core/store.mjs';
import {Matrix} from '../core/solver.mjs';
import {loop,sankey} from '../core/analysis.mjs';
import {check} from '../core/operations.mjs';
import {complete} from '../core/model.mjs';
import {automatic,withLinks,settle as keepLinks} from '../core/links.mjs';
import {received} from '../core/exchange-zip.mjs';
import {withEvidence,withNames} from '../core/manage.mjs';

// The methods of openLCA's IPC protocol, so that scripts written for openLCA work with the open database here.
// Names, parameters, signs and error codes follow olca-ipc 2.7. test/ipc compares every answer with openLCA's own server.
export const protocol='2.1.0';
const fail=(code,message)=>Object.assign(Error(message),{rpc:code});
const wrong=m=>fail(-32602,'Invalid parameters: '+m),bad=m=>fail(400,m),missing=()=>fail(404,'resource not found');
const allocation={USE_DEFAULT_ALLOCATION:'DEFAULT',NO_ALLOCATION:'NONE',PHYSICAL_ALLOCATION:'PHYSICAL',ECONOMIC_ALLOCATION:'ECONOMIC',CAUSAL_ALLOCATION:'CAUSAL'};
const clean=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined&&v!==null&&v!==''));
const plus=v=>v===0?0:v;

// Short references as openLCA writes them. One set of them is made for each answer.
class Refs{
  constructor(store){this.store=store;this.known=new Map();this.q=store.db.prepare('SELECT name,category,extra FROM objects WHERE type=? AND id=?');}
  of(type,id){
    const key=type+'|'+id;
    if(!this.known.has(key)){const r=this.q.get(type,id);this.known.set(key,r?this.row(type,id,r):{'@type':type,'@id':id});}
    return this.known.get(key);
  }
  row(type,id,r){
    const x=JSON.parse(r.extra||'{}'),ref={'@type':type,'@id':id,name:r.name,category:r.category};
    if(type==='Flow')Object.assign(ref,{flowType:x.flowType,location:x.location,refUnit:x.unit});
    if(type==='Process'){Object.assign(ref,{processType:x.processType,location:x.location,flowType:this.product(id)});}
    if(type==='ImpactCategory')ref.refUnit=x.unit;
    if(type==='FlowProperty')ref.refUnit=this.store.referenceUnit(id)?.name;
    return clean(ref);
  }
  product(id){
    this.main??=this.store.db.prepare("SELECT json_extract(e.value,'$.flow.@id') AS flow FROM objects o,json_each(o.json,'$.exchanges') e WHERE o.type='Process' AND o.id=? AND json_extract(e.value,'$.isQuantitativeReference')=1 LIMIT 1");
    const flow=this.main.get(id)?.flow;return flow&&this.store.flowType(flow);
  }
}

// One calculated system in the terms of openLCA: columns of products that are not divided by the output, and flows with the sign of their side.
class View{
  constructor(engine,s){
    this.engine=engine;this.s=s;this.n=s.nodes.length;
    this.waste=s.nodes.map(n=>engine.object('Flow',n.flow)?.flowType==='WASTE_FLOW');
    this.at=new Map(s.nodes.map((n,j)=>[n.process+'::'+n.flow,j]));
    this.flows=[];this.index=new Map();
    s.bio.forEach(list=>{for(const x of list){const key=this.key(x);if(!this.index.has(key)){this.index.set(key,this.flows.length);this.flows.push({flow:x.flow,loc:s.regional?x.loc:'',input:s.direction.get(key)==='INPUT'});}}});
    // A stored result brings impacts without flows. openLCA lists them as virtual flows with the ID of their category.
    for(const c of s.categories)if(s.nodes.some(n=>n.stored?.has(c.id))){this.index.set(c.id,this.flows.length);this.flows.push({virtual:c.id,flow:c.id,loc:'',input:false});}
  }
  key(x){return this.s.regional&&x.loc?x.flow+'|'+x.loc:x.flow;}
  own(j){const n=this.s.nodes[j];return n.own||n.made||1;}
  // As in openLCA, a process whose product has the amount 0 supplies nothing.
  empty(j){const n=this.s.nodes[j];return n.type==='Process'&&!n.own;}
  self(j){return 1-(this.s.columns[j].get(j)||0);}
  scaling(j){return this.empty(j)?0:this.s.x[j]/this.own(j);}
  sign(j){return this.waste[j]?-1:1;}
  // What the user j takes from the supplier i, and on the diagonal what j makes.
  cell(i,j){return this.empty(i)||this.empty(j)?0: i===j?this.sign(i)*this.own(j)*this.self(j):plus(-this.sign(i)*(this.s.columns[j].get(i)||0)*this.own(j));}
  need(j){return this.empty(j)?0: this.sign(j)*this.s.x[j]*this.self(j);}
  total(j){return this.s.x[j]&&!this.empty(j)?this.sign(j)*this.s.x[j]*loop(this.s,j):0;}
  // Everything one unit of j needs from the others.
  one(j){
    if(this.last?.j!==j){const d=new Float64Array(this.n);d[j]=1;this.last={j,x:this.s.matrix.solve(d).x};}
    return this.last.x;
  }
  sums(x){
    const out=new Float64Array(this.flows.length);
    this.s.bio.forEach((list,j)=>{if(x[j])for(const f of list)out[this.index.get(this.key(f))]+=f.value*x[j];if(x[j]&&this.s.nodes[j].stored)for(const [id,v] of this.s.nodes[j].stored)if(this.index.has(id))out[this.index.get(id)]+=v*x[j];});
    return out.map((v,k)=>this.view(k,v));
  }
  view(k,v){return v===0?0:this.flows[k].input?-v:v;}
  totals(){return this.all??=this.sums(this.s.x);}
  direct(j){const x=new Float64Array(this.n);x[j]=this.s.x[j];return this.sums(x);}
  // One flow as something that can be traced through the supply chain.
  trace(k){
    const {s}=this,{flow,loc,input,virtual}=this.flows[k],id='flow:'+flow+(loc?'|'+loc:'');s.subjects??=new Map();
    if(!s.subjects.has(id)){
      const g=new Float64Array(this.n);s.bio.forEach((list,j)=>{for(const x of list)if(this.index.get(this.key(x))===k)g[j]+=input?-x.value:x.value;if(virtual)g[j]=s.nodes[j].stored?.get(virtual)||0;});
      const o=this.engine.object('Flow',flow);
      if(s.subjects.size>=12)s.subjects.delete(s.subjects.keys().next().value);
      s.subjects.set(id,{id,kind:'flow',name:o?.name||flow,unit:o?this.engine.unitName(o):'',g,up:s.matrix.solve(g,true).x});
    }
    return s.subjects.get(id);
  }
  impact(k){return {id:this.s.categories[k].id,g:this.s.intensity[k],up:this.s.upstream[k]};}
  cost(){if(!this.costs){const g=Float64Array.from(this.s.costs);this.costs={id:'cost:net',g,up:this.s.matrix.solve(g,true).x};}return this.costs;}
  // The effect of one unit of a flow, with the sign the total uses.
  factor(k,f){const {flow,loc,virtual}=this.flows[f];if(virtual)return virtual===this.s.categories[k].id?1:0;return this.engine.impactOf(this.s.categories[k],{flow,loc,value:1},this.s.direction);}
}

export class Rpc{
  // write:false refuses every method that changes something, as openLCA's read-only mode does.
  constructor({context,write=false,stop=()=>{},changed=()=>{},software=''}){Object.assign(this,{context,write,stop,changed,software});this.results=new Map();}
  get store(){return this.context().store;}
  get engine(){return this.context().engine;}
  // Answers one JSON-RPC request. Errors become answers, never exceptions.
  async handle(req){
    const id=req?.id,answer=x=>({jsonrpc:'2.0',...(id!==undefined&&{id}),...x});
    if(!req||typeof req!=='object'||Array.isArray(req)||typeof req.method!=='string')return answer({error:{code:-32600,message:'The JSON sent is not a valid Request object'}});
    const method=Object.hasOwn(methods,req.method)&&methods[req.method];
    if(!method)return answer({error:{code:-32601,message:'Does not understand: '+req.method}});
    if(method.writes&&!this.write)return answer({error:{code:403,message:'Cogito LCA is open for reading only. Allow changes on its page "Tools" to use '+req.method}});
    try{return answer({result:await method.call(this,req.params&&typeof req.params==='object'?req.params:{},req)});}
    catch(e){
      if(e.rpc||e.statusCode)return answer({error:{code:e.rpc||500,message:e.message}});
      console.error(e);return answer({error:{code:-32000,message:'Unhandled server error: '+e.message}});
    }
  }
  forget(){this.results.clear();}
  // A calculation of a script must not push a result out of the window.
  apart(fn){const {engine}=this,kept=engine.results;engine.results=new Map();try{return fn(engine);}finally{engine.results=kept;}}
  within(s,fn){return this.apart(engine=>{engine.results.set('ipc',s);return fn(engine,'ipc');});}
  setup(p){
    const {store,engine}=this;engine.fresh();
    const t=p.target,pick=(type,id)=>id&&store.get(type,id)?{type,id}:null;
    const target=t?(t['@type']==='Process'&&pick('Process',t['@id']))||pick('ProductSystem',t['@id']):p.productSystem?pick('ProductSystem',p.productSystem['@id']):pick('Process',p.process?.['@id']);
    if(!target)throw fail(500,'invalid calculation target');
    const {system,process,flow}=engine.target(target);if(!flow)throw fail(500,'no reference flow defined');
    if(p.allocation&&!allocation[p.allocation])throw fail(500,'unknown allocation method: '+p.allocation);
    // openLCA counts without allocation when none is named.
    const args={target:{...target},method:p.impactMethod?.['@id']||null,allocation:allocation[p.allocation]||'NONE',regionalized:!!p.withRegionalization,amount:engine.defaultAmount(process,flow,system)};
    if(args.method&&!store.get('ImpactMethod',args.method))throw fail(500,'the impact method does not exist: '+args.method);
    if(Number.isFinite(p.amount))args.amount=p.amount*engine.toReference(engine.object('Flow',flow),p.flowProperty?.['@id'],p.unit?.['@id']);
    const sets=system?.parameterSets||[],base=sets.find(x=>x.isBaseline);
    args.target.set=Array.isArray(p.parameters)||!base?null:base.name;
    if(Array.isArray(p.parameters))args.parameters=Object.fromEntries(p.parameters.filter(x=>x?.name&&Number.isFinite(x.value)).map(x=>[(x.context?.['@id']?x.context['@id']+'::':'')+x.name,x.value]));
    return {args,costs:!!p.withCosts,nw:p.nwSet?.['@id']||null};
  }
  keep(id,entry){
    this.results.delete(id);this.results.set(id,{...entry,time:Date.now()});
    while(this.results.size>50)this.results.delete(this.results.keys().next().value);
    return this.state(id);
  }
  state(id){
    const r=this.results.get(id);
    if(!r)return {error:'does not exist'};
    if(r.error)return {'@id':id,error:r.error};
    return {'@id':id,isReady:true,isScheduled:false,time:r.time,...(r.warnings.length&&{warnings:r.warnings})};
  }
  // One draw of all uncertain values.
  draw({args,costs,nw}){
    return this.apart(engine=>{
      const b=engine.build(args,Math.random),{method,categories}=engine.factors(args.method,b,Math.random),n=b.nodes.length,matrix=new Matrix(n,b.columns),d=new Float64Array(n);d[0]=b.demand;
      const {x}=engine.needs(b,matrix,d),direction=engine.directions(b),intensity=categories.map(c=>engine.intensity(c,b,direction));
      const s={...b,groups:args.target.type==='ProductSystem'?engine.object('ProductSystem',args.target.id).analysisGroups:undefined,currency:'',method:method?.['@id']||null,dead:new Set(),x,intensity,upstream:intensity.map(g=>matrix.solve(g,true).x),categories,matrix,direction};
      const failed=categories.filter(c=>[...c.broken.values()].includes('')).map(c=>'"'+c.name+'": The formula of a factor cannot be calculated, so the stored value is used');
      return {s,costs,nw,args,revision:this.store.revision,warnings:[...b.warnings.list().map(w=>w.text),...failed]};
    });
  }
  view(p){
    const id=p['@id'];if(typeof id!=='string'||!id)throw wrong('no result ID @id provided');
    const r=this.results.get(id);if(!r)throw missing();
    if(r.error)throw fail(500,r.error);
    r.time=Date.now();r.view??=new View(this.engine,r.s);r.refs=new Refs(this.store);return r;
  }
  tech(r,p){
    const f=p.techFlow,a=f?.provider?.['@id'],b=f?.flow?.['@id'];if(!a||!b)throw fail(500,'no tech-flow ID provided');
    const j=r.view.at.get(a+'::'+b);if(j===undefined)throw fail(500,'invalid tech-flow ID: '+a+'::'+b);return j;
  }
  envi(r,p){
    const f=p.enviFlow,a=f?.flow?.['@id'],b=f?.location?.['@id'];if(!a)throw fail(500,'no envi-flow ID provided');
    const k=r.view.index.get(b?a+'|'+b:a);if(k===undefined)throw fail(500,'invalid envi-flow ID: '+a+(b?'::'+b:''));return k;
  }
  category(r,p){
    const id=p.impactCategory?.['@id'];if(!r.s.categories.length)throw fail(500,'not an LCIA result');if(!id)throw fail(500,'no ID of LCIA category given');
    const k=r.s.categories.findIndex(c=>c.id===id);if(k<0)throw fail(500,'no LCIA category exists for ID='+id);
    if(r.s.dead.has(id))throw fail(500,'This impact category has no result, because some of its factors cannot be used');return k;
  }
  typed(p){const type=p['@type'];if(!Object.hasOwn(folders,type||''))throw wrong('no valid @type attribute present in request');return type;}
  // By ID, or by name as a second way.
  found(p){
    const type=this.typed(p),{store}=this;
    if(p['@id'])return {type,id:store.get(type,p['@id'])?p['@id']:null};
    if(p.name)return {type,id:store.db.prepare('SELECT id FROM objects WHERE type=? AND name=? LIMIT 1').get(type,p.name)?.id};
    throw bad('no id or name provided');
  }
  given(type,id){const {store}=this,o=withEvidence(withNames(store,store.need(type,id)));return type==='ProductSystem'&&automatic(o)?withLinks(store).complete(o):o;}
}

const techFlow=(r,j)=>{const n=r.s.nodes[j];return {provider:r.refs.of(n.type,n.process),flow:r.refs.of('Flow',n.flow)};};
const enviFlow=(r,k)=>{const f=r.view.flows[k];if(f.virtual){const c=r.refs.of('ImpactCategory',f.virtual);return {flow:{'@type':'Flow','@id':f.virtual,name:c.name},isInput:false,isVirtual:true,wrapped:c};}return {flow:r.refs.of('Flow',f.flow),...(f.loc&&{location:r.refs.of('Location',f.loc)}),isInput:f.input};};
const techValues=(r,of)=>r.s.nodes.map((_,j)=>({techFlow:techFlow(r,j),amount:plus(of(j))}));
const enviValues=(r,list)=>r.view.flows.map((_,k)=>({enviFlow:enviFlow(r,k),amount:plus(list[k])}));
const impactValues=(r,of)=>r.s.categories.map((c,k)=>({impactCategory:r.refs.of('ImpactCategory',c.id),amount:r.s.dead.has(c.id)?null:plus(of(k))}));
const oneTech=(r,j,v)=>({techFlow:techFlow(r,j),amount:plus(v)}),oneEnvi=(r,k,v)=>({enviFlow:enviFlow(r,k),amount:plus(v)}),oneImpact=(r,k,v)=>({impactCategory:r.refs.of('ImpactCategory',r.s.categories[k].id),amount:plus(v)});
const summed=(r,q)=>{let t=0;for(let j=0;j<r.view.n;j++)t+=q.g[j]*r.s.x[j];return t;};
const grouped=(rpc,r,id)=>{if(!r.s.groups?.some(g=>g.name?.trim()&&g.processes?.length))throw missing();return rpc.within(r.s,(e,result)=>groupValues(e.groups({result,category:id}).rows));};
const groupValues=rows=>rows.map(x=>({group:x.name,amount:plus(x.amount)})).sort((a,b)=>a.group.toLowerCase()<b.group.toLowerCase()?-1:1);

// Sub-systems are looked into as well, each tag with the direct values of the processes that carry it.
function tagValues(rpc,r,of){
  const sums=new Map(),walk=(b,x,g)=>b.nodes.forEach((n,j)=>{
    if(n.inner){const d=new Float64Array(n.inner.nodes.length);d[0]=x[j];walk(n.inner,new Matrix(d.length,n.inner.columns).solve(d).x,of(n.inner));return;}
    if(n.type==='Process')for(const t of new Set((rpc.engine.object('Process',n.process).tags||[]).map(t=>t.trim()).filter(Boolean)))sums.set(t,(sums.get(t)||0)+g[j]*x[j]);
  });
  walk(r.s,r.s.x,of(r.s));return [...sums].map(([tag,amount])=>({tag,amount:plus(amount)}));
}
// The path names the products from the reference product down: <process>::<flow>/<process>::<flow>
function upstream(r,p,q){
  const {view:v,s}=r,node=(j,amount,total)=>{const scaled=amount/v.self(j);return {j,scaled,result:total??q.up[j]*amount,amount,direct:q.g[j]*scaled};};
  const root=node(0,s.demand,summed(r,q));let next=[root];
  for(const part of String(p.path||'').split('/').filter(x=>x.trim())){
    const j=v.at.get(part),at=next.find(n=>n.j===j);
    if(!at){next=[];break;}
    next=[...s.columns[j]].filter(([i,z])=>i!==j&&z&&!v.empty(i)).map(([i,z])=>node(i,z*at.scaled)).sort((a,b)=>b.result-a.result);
  }
  return next.map(n=>({techFlow:techFlow(r,n.j),result:plus(n.result),directContribution:n.result?plus(n.direct):0,requiredAmount:plus(n.amount)}));
}

const on=fn=>function(p){const r=this.view(p);return fn.call(this,r,p);};
// Costs are only given when the calculation asked for them.
const costOf=r=>r.costs?r.view.cost():{g:new Float64Array(r.view.n),up:new Float64Array(r.view.n)};
const costValue=(rpc,v)=>{const c=rpc.store.all('Currency')[0],main=c&&(rpc.store.get('Currency',c.refCurrency?.['@id'])||c);return {...(main&&{currency:clean({'@type':'Currency','@id':main['@id'],name:main.name,refUnit:main.code})}),amount:plus(v)};};
const weighted=(rpc,r,how)=>{
  if(!r.nw)throw fail(500,'no nw-set was defined');
  const set=(rpc.store.need('ImpactMethod',r.args.method).nwSets||[]).find(x=>x['@id']===r.nw);if(!set)throw fail(500,'no nw-set was defined');
  const by=new Map((set.factors||[]).map(f=>[f.impactCategory?.['@id'],f]));
  return impactValues(r,k=>{const f=by.get(r.s.categories[k].id);return f?.normalisationFactor?summed(r,r.view.impact(k))*how(f)/f.normalisationFactor:0;});
};
// A process that is given without numbers, units or IDs for its exchanges gets those openLCA would use.
function filled(store,o){
  const fill=f=>{
    const flow=store.get('Flow',f.flow?.['@id']);if(!flow)return;
    const main=flow.flowProperties?.find(p=>p.isRefFlowProperty)||flow.flowProperties?.[0];
    if(!f.flowProperty?.['@id']&&main)f.flowProperty={...main.flowProperty};
    if(!f.unit?.['@id']){const u=store.referenceUnit(f.flowProperty?.['@id']);if(u)f.unit={'@type':'Unit','@id':u['@id'],name:u.name};}
  };
  if(o['@type']==='Process'){
    let last=Math.max(0,o.lastInternalId||0,...(o.exchanges||[]).map(e=>e.internalId||0));
    for(const e of o.exchanges||[]){fill(e);if(!e.internalId)e.internalId=++last;e.amount??=0;}
    o.lastInternalId=last;o.processType||='UNIT_PROCESS';
  }
  if(o['@type']==='ImpactCategory')for(const f of o.impactFactors||[]){fill(f);f.value??=0;}
  if(o['@type']==='ProductSystem'&&!o.refExchange?.internalId){const e=store.get('Process',o.refProcess?.['@id'])?.exchanges?.find(e=>e.isQuantitativeReference);if(e)o.refExchange={internalId:e.internalId};}
  for(const x of [...o.parameters||[],...o.units||[],...o.nwSets||[]])x['@id']||=newId();
  return o;
}
const writing=fn=>Object.assign(fn,{writes:true});

export const methods={
  'runtime/version'(){return {name:'openLCA IPC',version:protocol,software:this.software};},
  'runtime/shutdown':writing(function(){setTimeout(()=>this.stop(),50);return 'ok';}),
  'data/get'(p){const {type,id}=this.found(p);if(!id)throw missing();return this.given(type,id);},
  'data/get/all'(p){const type=this.typed(p),{store}=this,{complete}=type==='ProductSystem'?withLinks(store):{complete:o=>o};return store.all(type).map(o=>withEvidence(complete(o)));},
  'data/get/descriptor'(p){const {type,id}=this.found(p);if(!id)throw missing();return new Refs(this.store).of(type,id);},
  'data/get/descriptors'(p){const type=this.typed(p),refs=new Refs(this.store);return this.store.db.prepare('SELECT id,name,category,extra FROM objects WHERE type=? ORDER BY name').all(type).map(r=>refs.row(type,r.id,r));},
  'data/get/providers'(p){
    const {store}=this,refs=new Refs(store),flow=p['@id'];
    if(flow&&!store.get('Flow',flow))throw missing();
    // Stored results supply their product as well.
    const results=store.db.prepare("SELECT o.id AS id,json_extract(e.value,'$.flow.@id') AS flow FROM objects o,json_each(o.json,'$.flowResults') e WHERE o.type='Result' AND json_extract(e.value,'$.isRefFlow')=1").all().filter(r=>!flow||r.flow===flow);
    const rows=flow?store.providers(flow).map(x=>({flow,process:x.id})):store.db.prepare('SELECT flow,process FROM providers').all();
    return rows.map(x=>({provider:refs.of('Process',x.process),flow:refs.of('Flow',x.flow)})).concat(results.map(x=>({provider:refs.of('Result',x.id),flow:refs.of('Flow',x.flow)})));
  },
  'data/get/usage'(p){const type=this.typed(p),refs=new Refs(this.store);if(!this.store.get(type,p['@id']))throw missing();return this.store.usedBy(type,p['@id'],1e6).map(u=>refs.of(u.type,u.id));},
  'data/get/parameters'(p){
    const type=this.typed(p),{store,engine}=this,o=store.get(type,p['@id']);if(!o)throw missing();
    if(type==='Process'||type==='ImpactCategory')return o.parameters||[];
    if(type!=='ProductSystem')throw fail(500,'unsupported parameter container: type='+type+' id='+o['@id']);
    const base=new Map((o.parameterSets?.find(s=>s.isBaseline)?.parameters||[]).map(x=>[(x.context?.['@id']||'')+'::'+x.name.toLowerCase(),x])),refs=new Refs(store),list=engine.parameters({type,id:o['@id'],set:null}),seen=new Set(list.map(x=>x.key.split('::')[0]));
    // Processes that are in the system but currently deliver nothing have parameters too.
    for(const r of o.processes||[])if(r['@type']==='Process'&&!seen.has(r['@id']))for(const x of store.get('Process',r['@id'])?.parameters||[])if(x.isInputParameter!==false)list.push({...x,key:r['@id']+'::'+x.name});
    return list.map(x=>{const at=x.key.indexOf('::'),context=at<0?'':x.key.slice(0,at),own=base.get(context+'::'+x.name.toLowerCase());return own?{...own,...(context&&{context:refs.of(own.context['@type']||'Process',context)})}:clean({name:x.name,value:x.value,description:x.description,isProtected:false,context:context?refs.of('Process',context):undefined});});
  },
  'data/put':writing(function(p){
    const type=this.typed(p),{store,engine}=this,id=p['@id']||newId(),old=store.get(type,id),o=received(filled(store,{...structuredClone(p),'@id':id}));
    o.version||=old?.version||'01.00.000';if(!o.name)o.name=old?.name||id;
    if(!['Result','Epd'].includes(type))check(store,o);
    const batch=store.commit((old?'Edit ':'Create ')+o.name,'script',[{type,id,object:o}]);keepLinks(store,engine,batch,[o]);this.changed();
    return new Refs(store).of(type,id);
  }),
  'data/put/source-file':writing(function(p){
    const id=p.source?.['@id'],{store}=this;if(!id)throw bad('No valid reference to a source provided');
    if(!store.get('Source',id))throw bad('The source does not exist: '+id);
    if(!p.file?.name||!p.file?.content)throw bad('File name or content is missing');
    store.attach(id,{name:path.basename(String(p.file.name).replace(/\\/g,'/')).slice(-200),data:Buffer.from(p.file.content,'base64')});this.changed();return 'ok';
  }),
  // openLCA deletes a data set that is still in use and leaves holes behind. Here such a call is refused.
  'data/delete':writing(function(p){
    const type=this.typed(p),{store}=this,o=p['@id']&&store.get(type,p['@id']);if(!o)throw missing();
    const gone=new Refs(store).of(type,o['@id']);store.unused(type,o['@id']);
    store.commit('Delete '+o.name,'script',[{type,id:o['@id'],object:null}]);this.changed();return gone;
  }),
  'data/create/system':writing(function(p){
    const {store,engine}=this,process=store.get('Process',p.process?.['@id']),c=p.config||{};
    if(!process)throw fail(500,'process does not exist: id='+p.process?.['@id']);
    const e=process.exchanges?.find(e=>e.isQuantitativeReference);if(!e)throw fail(500,'process does not have a quantitative reference');
    const main={'@type':'Process','@id':process['@id'],name:process.name},o={'@type':'ProductSystem','@id':newId(),name:process.name,version:'01.00.000',refProcess:main,refExchange:{internalId:e.internalId},targetAmount:e.amount,targetUnit:e.unit,targetFlowProperty:e.flowProperty,processes:[main],processLinks:[],linking:'given'};
    const linking={IGNORE_DEFAULTS:'IGNORE',PREFER_DEFAULTS:'PREFER',ONLY_DEFAULTS:'ONLY'}[c.providerLinking]||'PREFER';
    const more=complete(engine,o,{linking,preferred:c.preferUnitProcesses?'UNIT_PROCESS':'LCI_RESULT',cutoff:Number.isFinite(c.cutoff)?Math.abs(c.cutoff):0});
    o.processLinks=more.links;o.processes.push(...more.processes.filter(x=>x['@id']!==process['@id']));check(store,o);
    store.commit('Create '+o.name,'script',[{type:'ProductSystem',id:o['@id'],object:o}]);this.changed();return new Refs(store).of('ProductSystem',o['@id']);
  }),
  'export/json-ld':writing(async function(p){
    const {store}=this,file=p.path;if(typeof file!=='string'||!file)throw bad('No `path` given');
    const wanted=(Array.isArray(p.models)?p.models:[]).filter(m=>m?.['@id']&&Object.hasOwn(folders,m['@type']||''));if(!wanted.length)throw bad('No `models` given');
    if(!path.isAbsolute(file)||!/\.zip$/i.test(file))throw bad('Give the full path of a new .zip file');
    if(fs.existsSync(file))throw bad('This file already exists: '+file);
    const zip=new JSZip(),{complete}=withLinks(store),queue=wanted.map(m=>[m['@type'],m['@id']]),seen=new Set(queue.map(x=>x.join('|'))),gone=[];
    zip.file('olca-schema.json','{"version":2}');zip.file('openlca.json','{"schemaVersion":2}');
    for(let i=0;i<queue.length;i++){
      const [type,id]=queue[i],raw=store.get(type,id);if(!raw){if(i<wanted.length)gone.push(id);continue;}
      const o=withEvidence(type==='ProductSystem'?complete(raw):raw);zip.file(folders[type]+'/'+id+'.json',JSON.stringify(o));
      const walk=v=>{if(!v||typeof v!=='object')return;if(!Array.isArray(v)&&v['@id']&&Object.hasOwn(folders,v['@type']||'')&&!seen.has(v['@type']+'|'+v['@id'])){seen.add(v['@type']+'|'+v['@id']);queue.push([v['@type'],v['@id']]);}for(const x of Object.values(v))walk(x);};walk(o);
    }
    await fs.promises.writeFile(file,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}),{flag:'wx'});
    return 'Exported to '+file+(gone.length?'; models not found: '+gone.join(', '):'');
  }),
  'result/calculate'(p){
    const setup=this.setup(p),id=randomUUID();
    try{
      const entry=this.apart(engine=>{const r=engine.calculate(setup.args);return {...setup,s:engine.results.get(r.id),warnings:r.warnings.map(w=>w.text)};});
      return this.keep(id,entry);
    }catch(e){if(!e.statusCode)throw e;return this.keep(id,{error:'Calculation failed: '+e.message});}
  },
  'result/simulate'(p){const setup=this.setup(p),id=randomUUID();try{return this.keep(id,{...this.draw(setup),simulation:true});}catch(e){if(!e.statusCode)throw e;return this.keep(id,{error:'Calculation failed: '+e.message});}},
  'result/simulate/next'(p){
    const r=this.results.get(p['@id']);if(!r?.simulation)return {...(p['@id']&&{'@id':p['@id']}),error:'no simulator available: id='+p['@id']};
    this.engine.fresh();const next=this.draw(r),since=r.since??r.revision;if(next.revision!==since)next.warnings.push('The database has changed since this simulation began, so its runs do not belong together');
    return this.keep(p['@id'],{...next,simulation:true,since});
  },
  'result/state'(p){if(!p['@id'])throw wrong('no result ID @id provided');return this.state(p['@id']);},
  'result/dispose'(p){if(!p['@id'])throw wrong('no result ID @id provided');this.results.delete(p['@id']);return {'@id':p['@id']};},
  'result/tech-flows':on(r=>r.s.nodes.map((_,j)=>techFlow(r,j))),
  'result/envi-flows':on(r=>r.view.flows.map((_,k)=>enviFlow(r,k))),
  'result/impact-categories':on(r=>r.s.categories.map(c=>r.refs.of('ImpactCategory',c.id))),
  'result/demand':on(r=>oneTech(r,0,r.view.sign(0)*r.s.demand)),
  'result/scaling-factors':on(r=>techValues(r,j=>r.view.scaling(j))),
  'result/totality-factors':on(r=>techValues(r,j=>r.view.total(j))),
  'result/totality-factor-of':on(function(r,p){const j=this.tech(r,p);return oneTech(r,j,r.view.total(j));}),
  'result/total-requirements':on(r=>techValues(r,j=>r.view.need(j))),
  'result/total-requirements-of':on(function(r,p){const j=this.tech(r,p);return oneTech(r,j,r.view.need(j));}),
  'result/scaled-tech-flows-of':on(function(r,p){const j=this.tech(r,p),f=r.view.scaling(j);return techValues(r,i=>r.view.cell(i,j)*f);}),
  'result/unscaled-tech-flows-of':on(function(r,p){const j=this.tech(r,p);return techValues(r,i=>r.view.cell(i,j));}),
  'result/total-flows':on(r=>enviValues(r,r.view.totals())),
  'result/total-flow-value-of':on(function(r,p){const k=this.envi(r,p);return oneEnvi(r,k,r.view.totals()[k]);}),
  'result/flow-contributions-of':on(function(r,p){const q=r.view.trace(this.envi(r,p));return techValues(r,j=>q.g[j]*r.s.x[j]);}),
  'result/direct-interventions-of':on(function(r,p){return enviValues(r,r.view.direct(this.tech(r,p)));}),
  'result/direct-intervention-of':on(function(r,p){const k=this.envi(r,p);return oneEnvi(r,k,r.view.direct(this.tech(r,p))[k]);}),
  'result/flow-intensities-of':on(function(r,p){const j=this.tech(r,p),f=r.view.sign(j);return enviValues(r,r.view.sums(r.view.one(j)).map(v=>v*f));}),
  'result/flow-intensity-of':on(function(r,p){const j=this.tech(r,p),k=this.envi(r,p);return oneEnvi(r,k,r.view.trace(k).up[j]*r.view.sign(j));}),
  'result/total-interventions-of':on(function(r,p){const j=this.tech(r,p),f=r.view.total(j)*r.view.sign(j);return enviValues(r,r.view.sums(r.view.one(j)).map(v=>v*f));}),
  'result/total-intervention-of':on(function(r,p){const j=this.tech(r,p),k=this.envi(r,p);return oneEnvi(r,k,r.view.trace(k).up[j]*r.view.sign(j)*r.view.total(j));}),
  'result/upstream-interventions-of':on(function(r,p){return upstream(r,p,r.view.trace(this.envi(r,p)));}),
  'result/grouped-flow-results-of':on(function(r,p){const q=r.view.trace(this.envi(r,p));return grouped(this,r,q.id);}),
  'result/total-impacts':on(r=>impactValues(r,k=>summed(r,r.view.impact(k)))),
  'result/total-impact-value-of':on(function(r,p){const k=this.category(r,p);return oneImpact(r,k,summed(r,r.view.impact(k)));}),
  'result/total-impacts/normalized':on(function(r){return weighted(this,r,()=>1);}),
  'result/total-impacts/weighted':on(function(r){return weighted(this,r,f=>f.weightingFactor||0);}),
  'result/impact-contributions-of':on(function(r,p){const q=r.view.impact(this.category(r,p));return techValues(r,j=>q.g[j]*r.s.x[j]);}),
  'result/direct-impacts-of':on(function(r,p){const j=this.tech(r,p);return impactValues(r,k=>r.s.intensity[k][j]*r.s.x[j]);}),
  'result/direct-impact-of':on(function(r,p){const k=this.category(r,p),j=this.tech(r,p);return oneImpact(r,k,r.s.intensity[k][j]*r.s.x[j]);}),
  'result/impact-intensities-of':on(function(r,p){const j=this.tech(r,p);return impactValues(r,k=>r.s.upstream[k][j]*r.view.sign(j));}),
  'result/impact-intensity-of':on(function(r,p){const k=this.category(r,p),j=this.tech(r,p);return oneImpact(r,k,r.s.upstream[k][j]*r.view.sign(j));}),
  'result/total-impacts-of':on(function(r,p){const j=this.tech(r,p),f=r.view.total(j)*r.view.sign(j);return impactValues(r,k=>r.s.upstream[k][j]*f);}),
  'result/total-impact-of':on(function(r,p){const k=this.category(r,p),j=this.tech(r,p);return oneImpact(r,k,r.s.upstream[k][j]*r.view.total(j)*r.view.sign(j));}),
  'result/impact-factors-of':on(function(r,p){const k=this.category(r,p);return enviValues(r,r.view.flows.map((_,f)=>r.view.view(f,r.view.factor(k,f))));}),
  'result/impact-factor-of':on(function(r,p){const k=this.category(r,p),f=this.envi(r,p);return oneEnvi(r,f,r.view.view(f,r.view.factor(k,f)));}),
  'result/flow-impacts-of':on(function(r,p){const k=this.category(r,p),t=r.view.totals();return enviValues(r,r.view.flows.map((_,f)=>r.view.factor(k,f)*r.view.view(f,t[f])));}),
  'result/flow-impact-of':on(function(r,p){const k=this.category(r,p),f=this.envi(r,p);return oneEnvi(r,f,r.view.factor(k,f)*r.view.view(f,r.view.totals()[f]));}),
  'result/upstream-impacts-of':on(function(r,p){return upstream(r,p,r.view.impact(this.category(r,p)));}),
  'result/grouped-impact-results-of':on(function(r,p){const q=r.view.impact(this.category(r,p));return grouped(this,r,q.id);}),
  'result/total-costs':on(function(r){return costValue(this,summed(r,costOf(r)));}),
  'result/cost-contributions':on(r=>{const q=costOf(r);return r.costs?techValues(r,j=>q.g[j]*r.s.x[j]):[];}),
  'result/direct-costs-of':on(function(r,p){const j=this.tech(r,p);return costValue(this,costOf(r).g[j]*r.s.x[j]);}),
  'result/cost-intensities-of':on(function(r,p){const j=this.tech(r,p);return costValue(this,costOf(r).up[j]*r.view.sign(j));}),
  'result/total-costs-of':on(function(r,p){const j=this.tech(r,p);return costValue(this,costOf(r).up[j]*r.view.sign(j)*r.view.total(j));}),
  'result/upstream-costs-of':on((r,p)=>upstream(r,p,costOf(r))),
  'result/grouped-cost-results':on(function(r){return grouped(this,r,'cost:net').filter(()=>r.costs);}),
  'result/tag-results-of-flow':on(function(r,p){const k=this.envi(r,p),{flow,loc,input}=r.view.flows[k];return tagValues(this,r,b=>b.bio.map(list=>list.reduce((t,x)=>x.flow===flow&&(!loc||x.loc===loc)?t+(input?-x.value:x.value):t,0)));}),
  'result/tag-results-of-impact':on(function(r,p){const c=r.s.categories[this.category(r,p)];return tagValues(this,r,b=>b===r.s?r.view.impact(r.s.categories.indexOf(c)).g:b.bio.map((list,j)=>list.reduce((t,x)=>t+this.engine.impactOf(c,x,r.s.direction),b.nodes[j].stored?.get(c.id)||0)));}),
  'result/tag-results-of-costs':on(function(r){return tagValues(this,r,b=>r.costs?b.costs:new Float64Array(b.nodes.length));}),
  'result/sankey':on(function(r,p){
    const c=p.config||p;if(c.forCosts)throw fail(500,'not yet implemented');
    if(!c.impactCategory?.['@id']&&!c.enviFlow)throw fail(500,'no impact category or flow provided');
    const q=c.impactCategory?.['@id']?r.view.impact(this.category(r,c)):r.view.trace(this.envi(r,c));
    const g=this.within(r.s,(e,result)=>sankey(e,{result,category:q.id,cutoff:Number.isFinite(c.minShare)?c.minShare:.01,limit:Math.min(200,Number.isInteger(c.maxNodes)&&c.maxNodes>0?c.maxNodes:100)}));
    return {rootIndex:0,nodes:g.nodes.map(n=>({index:n.node,techFlow:techFlow(r,n.node),directResult:plus(n.direct),totalResult:plus(n.total)})),edges:g.links.map(l=>({nodeIndex:l.to,providerIndex:l.from,upstreamShare:r.view.need(l.from)?-r.view.cell(l.from,l.to)*r.view.scaling(l.to)/r.view.need(l.from):0}))};
  })
};
