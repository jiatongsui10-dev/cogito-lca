import {supplies} from './store.mjs';
import {invalid} from './errors.mjs';
import {automatic} from './links.mjs';
import {checkUncertainty} from './checks.mjs';

// The links of a product system: what each process can be linked to, building a supply chain, and what is missing or odd in it.
const providerTypes=['Process','ProductSystem','Result'];
const keyOf=l=>l.process?.['@id']+'|'+l.exchange?.internalId;
const linkable=(e,flow)=>!!flow&&flow.flowType!=='ELEMENTARY_FLOW'&&(!!e.isAvoidedProduct||(flow.flowType==='WASTE_FLOW')!==!!e.isInput);
function describe(engine,id){
  const type=providerTypes.find(t=>engine.object(t,id));if(!type)return {id,type:null,name:id,missing:true};
  const o=engine.object(type,id),place=engine.object('Location',o.location?.['@id']);
  return {id,type,name:o.name,...(place&&{location:place.code||place.name}),...(type==='Process'&&o.processType==='LCI_RESULT'&&{system:true})};
}
const outputs=(engine,id)=>{
  const p=engine.object('Process',id);if(p)return supplies(p,f=>engine.object('Flow',f)?.flowType);
  const s=engine.object('ProductSystem',id);if(s)try{return [engine.target({type:'ProductSystem',id}).flow];}catch{return [];}
  return (engine.object('Result',id)?.flowResults||[]).filter(f=>(engine.object('Flow',f.flow?.['@id'])?.flowType==='WASTE_FLOW')===!!f.isInput&&engine.object('Flow',f.flow?.['@id'])?.flowType!=='ELEMENTARY_FLOW').map(f=>f.flow['@id']);
};
// Processes, stored results and other product systems that can supply a flow.
export function suppliers(engine,flow,except){
  const {store}=engine,more=type=>store.db.prepare('SELECT id FROM objects WHERE type=? ORDER BY name').all(type).filter(r=>r.id!==except&&outputs(engine,r.id).includes(flow)).map(r=>describe(engine,r.id));
  return [...store.providers(flow).map(p=>({id:p.id,type:'Process',name:p.name,location:p.location,system:p.processType==='LCI_RESULT'})),...more('Result'),...more('ProductSystem')];
}
export function nodes(engine,ids){engine.fresh();return ids.map(id=>describe(engine,id));}
// The inputs of some processes that need a supplier, and the one that is taken without a fixed link.
export function inputs(engine,ids){
  engine.fresh();const names=new Map(),count=engine.store.db.prepare('SELECT COUNT(*) AS n FROM providers WHERE flow=?');
  const name=id=>{if(id&&!names.has(id))names.set(id,describe(engine,id));return id;};
  const rows=ids.map(id=>{
    name(id);const p=engine.object('Process',id);
    return {id,supplies:outputs(engine,id),rows:(p?.exchanges||[]).flatMap(e=>{
      const flow=engine.object('Flow',e.flow?.['@id']);if(!linkable(e,flow))return [];
      return [{exchange:e.internalId,flow:flow['@id'],name:flow.name,waste:flow.flowType==='WASTE_FLOW',credit:!!e.isAvoidedProduct,amount:e.amount,unit:unitOf(engine,e),chosen:name(engine.supplier(p,flow['@id'],e.defaultProvider?.['@id']).id)||null,options:count.get(flow['@id']).n}];
    })};
  });
  return {processes:rows,nodes:[...names.values()]};
}
const unitOf=(engine,e)=>engine.object('UnitGroup',engine.object('FlowProperty',e.flowProperty?.['@id'])?.unitGroup?.['@id'])?.units?.find(u=>u['@id']===e.unit?.['@id'])?.name||'';

// Follows suppliers from a process on, with the rules of openLCA. Links that exist are kept and followed.
// A cut-off leaves out links that need less than this amount for one unit of the product, as openLCA does.
export function complete(engine,system,{from,linking='PREFER',preferred='',cutoff=0}={}){
  engine.fresh();
  const {store}=engine,links=new Map((system.processLinks||[]).map(l=>[keyOf(l),l])),cuts=new Set((system.cutoffs||[]).map(keyOf)),made=[],options=new Map();
  if(!['PREFER','ONLY','IGNORE'].includes(linking)||!['','UNIT_PROCESS','LCI_RESULT','RESULT'].includes(preferred)||!(cutoff>=0))throw invalid('Unknown linking option');
  const choices=flow=>{if(!options.has(flow))options.set(flow,[...store.providers(flow).map(p=>({id:p.id,kind:p.processType==='LCI_RESULT'?'LCI_RESULT':'UNIT_PROCESS',location:p.location})),
    ...results().filter(r=>r.flows.includes(flow)).map(r=>({id:r.id,kind:'RESULT'}))]);return options.get(flow);};
  let kept;const results=()=>kept??=store.db.prepare("SELECT id FROM objects WHERE type='Result' ORDER BY name").all().map(r=>({id:r.id,flows:outputs(engine,r.id)}));
  const find=(p,e)=>{
    const old=links.get(p['@id']+'|'+e.internalId);if(old)return old.provider?.['@id'];
    if(cuts.has(p['@id']+'|'+e.internalId))return null;
    const list=choices(e.flow['@id']),wanted=e.defaultProvider?.['@id'];
    if(linking!=='IGNORE'){if(wanted&&list.some(o=>o.id===wanted))return wanted;if(linking==='ONLY')return null;}
    const place=engine.object('Location',p.location?.['@id'])?.code,rank=o=>(preferred&&o.kind===preferred?2:0)+(place&&o.location===place?1:0);
    return list.reduce((best,o)=>!best||rank(o)>rank(best)?o:best,null)?.id||null;
  };
  const amount=e=>{const f=engine.object('Flow',e.flow['@id']);return (e.amount||0)*engine.toReference(f,e.flowProperty?.['@id'],e.unit?.['@id']);};
  const rows=p=>(p.exchanges||[]).filter(e=>linkable(e,engine.object('Flow',e.flow?.['@id'])));
  const write=(p,e,provider)=>{
    const key=p['@id']+'|'+e.internalId;if(links.has(key))return;
    const l={process:{'@type':'Process','@id':p['@id']},exchange:{internalId:e.internalId},flow:{'@type':'Flow','@id':e.flow['@id']},provider:{'@type':describe(engine,provider).type,'@id':provider}};links.set(key,l);made.push(l);
  };
  const start=from||system.refProcess?.['@id'],root=store.need('Process',start),product=start===system.refProcess?.['@id']?engine.target({type:'Process',id:start}).flow:outputs(engine,start)[0];
  if(!cutoff){
    const seen=new Set([start]),queue=[start];
    for(let i=0;i<queue.length;i++){
      const p=engine.object('Process',queue[i]);if(!p)continue;
      for(const e of rows(p)){const id=find(p,e);if(!id)continue;write(p,e,id);if(!seen.has(id)){seen.add(id);queue.push(id);}}
    }
  }else{
    // The largest demand on a path decides whether a supplier is followed. A larger one found later is passed on to what was followed before.
    const all=new Map();let next=[],layer=[];
    const node=(id,flow,need)=>{const n={id,flow,need,state:'waiting',links:[]};all.set(id+'|'+flow,n);return n;};
    const raise=(need,n,inside)=>{
      if(Math.abs(need)<cutoff||Math.abs(need)<=Math.abs(n.need))return;
      n.need=need;
      if(n.state==='left'){n.state='waiting';layer.push(n);}
      if(n.state==='followed'){
        n.state='raised';const scale=n.need/n.made;
        for(const l of n.links){l.need=l.amount*scale;raise(l.need,l.to,true);}
        if(!inside)for(const x of all.values())if(x.state==='raised')x.state='followed';
      }
    };
    next.push(node(root['@id'],product,1));
    while(next.length){
      next.sort((a,b)=>Math.abs(b.need)-Math.abs(a.need));layer=[];
      for(const n of next){
        n.state='busy';const p=engine.object('Process',n.id);
        const own=p?.exchanges?.find(e=>e.flow?.['@id']===n.flow&&!e.isAvoidedProduct&&(engine.object('Flow',n.flow).flowType==='WASTE_FLOW')===!!e.isInput);
        if(!own){if(!p)n.state='followed';continue;}
        n.made=amount(own);n.scale=n.need/n.made;
        for(const e of rows(p)){
          const id=find(p,e);if(!id)continue;
          const a=amount(e),need=n.scale*a,key=id+'|'+e.flow['@id'];let to=all.get(key);
          if(to)raise(need,to,false);else{to=node(id,e.flow['@id'],need);if(Math.abs(need)<cutoff)to.state='left';else layer.push(to);}
          n.links.push({to,e,amount:a,need});
        }
        n.state='followed';
      }
      next=layer;
    }
    for(const n of all.values())if(n.state==='followed'&&n.links.length){const p=engine.object('Process',n.id);for(const l of n.links)if(Math.abs(l.need)>=cutoff)write(p,l.e,l.to.id);}
  }
  const known=new Set((system.processes||[]).map(p=>p['@id'])),more=new Set(made.flatMap(l=>[l.process['@id'],l.provider['@id']]).filter(id=>!known.has(id)));
  if(links.size>200000)throw invalid('This supply chain is too large to store. Let the suppliers be chosen at every calculation');
  return {links:made,processes:[...more].map(id=>{const d=describe(engine,id);return {'@type':d.type,'@id':id,name:d.name};})};
}

// Counts and problems of a saved system. Systems without fixed links are looked at as a calculation would build them.
export function inspect(engine,id){
  engine.fresh();
  const {store}=engine,s=store.need('ProductSystem',id),root=s.refProcess?.['@id'],free=automatic(s);
  const found=free?engine.links(id):null,links=free?found.links.map(l=>({process:l.process,exchange:l.exchange,flow:l.flow,provider:l.provider})):(s.processLinks||[]).map(l=>({process:l.process?.['@id'],exchange:l.exchange?.internalId,flow:l.flow?.['@id'],provider:l.provider?.['@id']}));
  const processes=new Set([root,...(free?found.nodes.map(n=>n.process):(s.processes||[]).map(p=>p['@id'])),...links.flatMap(l=>[l.process,l.provider])].filter(Boolean));
  const findings=[],add=(code,process,flow,exchange,note)=>findings.push({code,process:describe(engine,process),...(flow&&{flow:{id:flow,name:engine.object('Flow',flow)?.name||flow}}),...(exchange!==undefined&&{exchange}),...(note&&{note})});
  const byKey=new Map(),into=new Map(),out=new Map(),put=(m,a,b)=>{if(!m.has(a))m.set(a,new Set());m.get(a).add(b);};
  let single=0,several=0,preset=0;
  const once=f=>{const m=new Map();return k=>{if(!m.has(k))m.set(k,f(k));return m.get(k);};},made=once(id=>new Set(outputs(engine,id))),choice=once(flow=>store.providers(flow).length);
  for(const l of links){
    const key=l.process+'|'+l.exchange,p=engine.object('Process',l.process),e=p?.exchanges?.find(e=>e.internalId===l.exchange);
    if(byKey.has(key)){add('double',l.process,l.flow,l.exchange);continue;}byKey.set(key,l);
    if(!e||e.flow?.['@id']!==l.flow){add('no-input',l.process,l.flow,l.exchange);continue;}
    if(!made(l.provider).has(l.flow)){add('gone',l.process,l.flow,l.exchange,describe(engine,l.provider).name);continue;}
    put(into,l.process,l.provider);put(out,l.provider,l.process);
    if(e.defaultProvider?.['@id']===l.provider)preset++;
    if(choice(l.flow)>1)several++;else single++;
  }
  const seen=new Set([root]),queue=[root];for(let i=0;i<queue.length;i++)for(const id of into.get(queue[i])||[])if(!seen.has(id)){seen.add(id);queue.push(id);}
  const reasons=new Map((s.cutoffs||[]).map(c=>[keyOf(c),c.reason]));let open=0;
  for(const id of processes){
    const p=engine.object('Process',id);
    if(!p){if(!describe(engine,id).type)add('no-process',id);continue;}
    if(!seen.has(id))add('apart',id);
    for(const e of p.exchanges||[])if(linkable(e,engine.object('Flow',e.flow?.['@id']))&&!byKey.has(id+'|'+e.internalId)){
      open++;const why=reasons.get(id+'|'+e.internalId);add(why?'left-out':'open',id,e.flow['@id'],e.internalId,why);
    }
  }
  const top=m=>[...m].map(([id,set])=>({n:set.size,...describe(engine,id)})).sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name)).slice(0,5);
  const order=['no-process','gone','no-input','double','open','apart','left-out'],counts={};for(const f of findings)counts[f.code]=(counts[f.code]||0)+1;
  return {fixed:!free,processes:processes.size,links:links.length,products:new Set(links.map(l=>l.provider+'|'+l.flow)).size,connected:!counts.apart,single,several,preset,open,inputs:top(into),users:top(out),
    counts,findings:findings.sort((a,b)=>order.indexOf(a.code)-order.indexOf(b.code)).slice(0,500)};
}

// Checks before a system is saved.
export function checkSystem(store,o){
  const text=v=>String(v??'').trim(),linked=new Set([...(o.processLinks||[]),...(o.overrides||[]).filter(x=>x.provider)].map(keyOf));
  for(const l of o.processLinks||[])if(!l.process?.['@id']||!l.provider?.['@id']||!l.flow?.['@id'])throw invalid('A link of this system is not complete');
  if(o.cutoffs){
    o.cutoffs=o.cutoffs.filter(c=>!linked.has(keyOf(c)));
    for(const c of o.cutoffs)if(!(c.reason=text(c.reason)))throw invalid('Give a reason for leaving out "'+(c.flow?.name||'?')+'"');
    if(!o.cutoffs.length)delete o.cutoffs;
  }
  if(!o.overrides?.length)delete o.overrides;
  if(o.parameterSets?.length){
    const seen=new Set();
    for(const s of o.parameterSets){
      s.name=text(s.name);if(!s.name)throw invalid('A parameter set needs a name');
      if(seen.has(s.name))throw invalid('Parameter set "'+s.name+'" is listed twice');seen.add(s.name);
      for(const p of s.parameters||[])if(!Number.isFinite(p.value))throw invalid('Parameter "'+p.name+'" needs a number');else checkUncertainty(p,'"'+p.name+'"');
    }
    const base=o.parameterSets.filter(s=>s.isBaseline);if(base.length!==1)for(const s of o.parameterSets)s.isBaseline=s===(base[0]||o.parameterSets[0]);
  }
  const names=new Set(),members=new Set();
  for(const g of o.analysisGroups||[]){
    g.name=text(g.name);if(!g.name)throw invalid('An analysis group needs a name');
    if(names.has(g.name))throw invalid('Analysis group "'+g.name+'" is listed twice');names.add(g.name);
    g.processes=(g.processes||[]).filter(p=>!members.has(p['@id'])&&members.add(p['@id']));
  }
}
