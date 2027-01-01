import {folders,ref} from './store.mjs';
import {Engine} from './engine.mjs';
import {settle} from './links.mjs';
import {scaled} from './bulk.mjs';
import {invalid} from './errors.mjs';

// Brings a model from one database into another, for example into one with a newer background database.
// The own processes are copied. Everything they take from the background is looked up again: by ID first, then by name, place and product.
const plain=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim(),id=x=>x?.['@id'];
const inside=(category,folder)=>folder===''?!category:category===folder||category?.startsWith(folder+'/');
function* references(v){
  if(Array.isArray(v)){for(const x of v)yield* references(x);return;}
  if(!v||typeof v!=='object')return;
  if(v['@id']&&Object.hasOwn(folders,v['@type']||''))yield v;
  for(const x of Object.values(v))if(x&&typeof x==='object')yield* references(x);
}
export function sourceFolders(from){
  const by=new Map();for(const p of from.list('Process',{limit:1e6})){const f=(p.category||'').split('/')[0];by.set(f,(by.get(f)||0)+1);}
  return {folders:[...by].map(([name,count])=>({name,count})).sort((a,b)=>a.count-b.count),systems:from.list('ProductSystem').map(s=>({id:s.id,name:s.name})),methods:from.list('ImpactMethod').map(m=>({id:m.id,name:m.name}))};
}
function collect(from,to,{folders:own,systems=[]}){
  const mine=new Set(from.list('Process',{limit:1e6}).filter(p=>own.some(f=>inside(p.category||'',f))).map(p=>p.id));
  const models=systems.map(s=>from.need('ProductSystem',s));
  for(const s of models)mine.add(id(s.refProcess));
  if(!mine.size)throw invalid('Choose the folders with your own processes');
  if(mine.size>5000)throw invalid('These folders hold '+mine.size+' processes. Choose only your own ones, not the background database');
  // Links of a system can differ from the suppliers set in its processes.
  const linked=new Map();for(const s of models)for(const l of [...s.processLinks||[],...s.overrides||[]])if(mine.has(id(l.process))&&l.provider)linked.set(id(l.process)+'|'+l.exchange?.internalId,l.provider);
  return {mine,models,linked,processes:[...mine].map(p=>from.need('Process',p))};
}
export function planMigration(from,to,choice){
  const {mine,linked,processes,models}=collect(from,to,choice),need=new Map(),flows=new Map();
  for(const p of processes)for(const e of p.exchanges||[]){
    const f=id(e.flow);if(f&&!flows.has(f))flows.set(f,e.flow);
    const s=linked.get(p['@id']+'|'+e.internalId)||e.defaultProvider;
    if(!s||mine.has(id(s)))continue;const key=id(s)+'|'+f,n=need.get(key)||{supplier:id(s),flow:f,users:[]};if(n.users.length<20)n.users.push(p.name);need.set(key,n);
  }
  const catalogue=new Map(),place=(store,p)=>store.get('Location',id(p.location))?.code||p.location?.name||'';
  for(const p of to.list('Process',{limit:1e6})){const k=plain(p.name);if(!catalogue.has(k))catalogue.set(k,[]);catalogue.get(k).push(p);}
  const products=new Map(),made=p=>{if(!products.has(p))products.set(p,to.db.prepare("SELECT p.flow AS id,o.name FROM providers p CROSS JOIN objects o ON o.type='Flow' AND o.id=p.flow WHERE p.process=?").all(p));return products.get(p);};
  const suppliers=[...need.values()].map(n=>{
    const old=from.get('Process',n.supplier),flow=from.get('Flow',n.flow),row={...n,name:old?.name||n.supplier,location:old?place(from,old):'',product:flow?.name||n.flow},fits=p=>made(p.id).find(x=>x.id===n.flow)||made(p.id).find(x=>plain(x.name)===plain(flow?.name));
    const here=to.db.prepare("SELECT id,name,extra FROM objects WHERE type='Process' AND id=?").get(n.supplier),same=here&&fits(here);
    if(same)return {...row,to:here.id,toName:here.name,toLocation:JSON.parse(here.extra||'{}').location||'',toFlow:same.id,how:'id'};
    const all=(catalogue.get(plain(old?.name))||[]).map(p=>({p,x:fits(p)})).filter(c=>c.x),there=all.filter(c=>(c.p.location||'')===row.location),pick=there.length===1?there[0]:all.length===1?all[0]:there[0]||all[0];
    if(pick)return {...row,to:pick.p.id,toName:pick.p.name,toLocation:pick.p.location||'',toFlow:pick.x.id,how:there.length===1?'name':'unsure'};
    return {...row,to:'',how:'none'};
  });
  const order=['none','unsure','name','id'];suppliers.sort((a,b)=>order.indexOf(a.how)-order.indexOf(b.how)||a.name.localeCompare(b.name));
  const lists=matchFlows(from,to,flows.keys()),replaced=[...mine].filter(p=>to.get('Process',p)).length;
  return {processes:mine.size,systems:models.length,replaced,suppliers,flows:{same:lists.same,named:lists.named.length,copied:lists.copied.length,list:lists.named.slice(0,200)}};
}
// Elementary flows with another ID are found by name and folder, or by name if there is only one in the same compartment.
function matchFlows(from,to,ids){
  const out={same:0,named:[],copied:[],map:new Map()},byName=to.db.prepare("SELECT id,name,category FROM objects WHERE type='Flow' AND name=?");
  for(const f of ids){
    if(to.get('Flow',f)){out.same++;continue;}
    const old=from.get('Flow',f);if(!old)continue;
    const property=o=>id(o.flowProperties?.find(p=>p.isRefFlowProperty)?.flowProperty),group=(s,p)=>id(s.get('FlowProperty',p)?.unitGroup),all=byName.all(old.name).map(r=>to.get('Flow',r.id)).filter(x=>x.flowType===old.flowType&&(property(x)===property(old)||group(to,property(x))===group(from,property(old)))),last=c=>plain((c||'').split('/').slice(-2).join('/'));
    const hit=all.find(x=>x.category===old.category)||(all.filter(x=>last(x.category)===last(old.category)).length===1?all.find(x=>last(x.category)===last(old.category)):null)||(old.flowType!=='ELEMENTARY_FLOW'&&all.length===1?all[0]:null);
    if(hit){out.map.set(f,hit);out.named.push({name:old.name,category:old.category||'',to:hit['@id'],toCategory:hit.category||''});}else out.copied.push(f);
  }
  return out;
}
export function migrate(from,to,engine,choice){
  const {mine,models,processes,linked}=collect(from,to,choice),chosen=new Map((choice.suppliers||[]).filter(s=>s.to).map(s=>[s.supplier+'|'+s.flow,s]));
  const flowIds=new Set(processes.flatMap(p=>(p.exchanges||[]).map(e=>id(e.flow)))),{map:named}=matchFlows(from,to,flowIds),writes=new Map(),label='Model from "'+(choice.name||'another database')+'"',open=[];
  const engineOld=new Engine(from),product=(s,process,flow)=>s.toFlow||to.db.prepare('SELECT flow FROM providers WHERE process=? AND flow=?').get(s.to,flow)?.flow||to.db.prepare('SELECT flow FROM providers WHERE process=?').get(s.to)?.flow;
  const put=o=>writes.set(o['@type']+'|'+o['@id'],{type:o['@type'],id:o['@id'],object:o});
  // What the target does not have comes along, with everything it names, except other processes.
  const bring=o=>{for(const r of references(o)){const k=r['@type']+'|'+r['@id'];if(['Process','ProductSystem','Project','Result'].includes(r['@type'])||writes.has(k)||to.get(r['@type'],r['@id']))continue;const x=from.get(r['@type'],r['@id']);if(x){put(x);bring(x);}}};
  const supplierOf=(process,e,flow)=>{const s=linked.get(process+'|'+e.internalId)||e.defaultProvider;return s&&!mine.has(id(s))?{old:s,now:chosen.get(id(s)+'|'+flow)}:null;};
  for(const old of processes){
    const p=structuredClone(old);
    for(const e of p.exchanges||[]){
      const f=id(e.flow),s=supplierOf(p['@id'],e,f);let now=named.get(f);
      if(s?.now){
        const target=to.need('Process',s.now.to),flow=product(s.now,target,f);if(flow&&flow!==f)now=to.need('Flow',flow);e.defaultProvider=ref(target);
      }else if(s){open.push({process:p.name,flow:e.flow.name,supplier:s.old.name});delete e.defaultProvider;}
      else{const l=linked.get(p['@id']+'|'+e.internalId);if(l&&mine.has(id(l)))e.defaultProvider={'@type':'Process','@id':id(l),name:l.name};}
      if(now){
        // The amount is written in the reference unit of the flow it now belongs to, unless its unit fits as it is.
        const kept=now.flowProperties?.find(x=>id(x.flowProperty)===id(e.flowProperty)),main=now.flowProperties?.find(x=>x.isRefFlowProperty);
        const units=kept&&to.get('UnitGroup',id(to.get('FlowProperty',id(kept.flowProperty))?.unitGroup))?.units||[];
        if(!units.some(u=>u['@id']===id(e.unit))){
          const flow=from.need('Flow',f),k=engineOld.toReference(flow,id(e.flowProperty),id(e.unit)),u=to.referenceUnit(id(main?.flowProperty)),before=engineOld.unitName(flow);
          if(!u||u.name!==before)throw invalid('"'+now.name+'" is measured in '+(u?.name||'?')+' in this database, not in '+before);
          e.amount*=k;if(e.amountFormula?.trim())e.amountFormula='('+e.amountFormula+')*'+k;if(e.uncertainty)e.uncertainty=scaled(e.uncertainty,k);Object.assign(e,{unit:{'@type':'Unit','@id':u['@id'],name:u.name},flowProperty:main.flowProperty});
        }
        e.flow={...ref(now),flowType:now.flowType};
      }
    }
    for(const a of p.allocationFactors||[]){const now=named.get(id(a.product));if(now)a.product=ref(now);}
    delete p.library;put(p);bring(p);
  }
  // Global parameters are used by name.
  const have=new Set(to.list('Parameter').map(p=>p.name.toLowerCase()));for(const p of from.all('Parameter'))if(p.parameterScope!=='PROCESS_SCOPE'&&p.parameterScope!=='IMPACT_SCOPE'&&!have.has(p.name.toLowerCase()))put(p);
  const made=models.map(old=>{
    const s=structuredClone(old),now=named.get(id(s.refExchange?.flow));if(now)s.refExchange.flow=ref(now);
    // The suppliers of the own processes are set in them now. The rest is linked anew in this database and then fixed.
    const n=old.processLinks?.length||old.linksDigest;delete s.processLinks;delete s.processes;delete s.overrides;delete s.layout;delete s.linksDigest;delete s.library;
    s.cutoffs=(s.cutoffs||[]).filter(c=>mine.has(id(c.process)));if(!s.cutoffs.length)delete s.cutoffs;s.linking=n?'lock':'auto';put(s);bring({...s,parameterSets:[]});return s;
  });
  const order=Object.keys(folders),batch=to.commit(label,'user',[...writes.values()].sort((a,b)=>order.indexOf(a.type)-order.indexOf(b.type)));
  const links=settle(to,engine,batch,made);
  return {batch,objects:writes.size,open,systems:made.map(s=>{const l=links.find(l=>l.id===s['@id']);return {id:s['@id'],name:s.name,...(l&&{links:l.links,warnings:l.warnings.length}),...(l?.error&&{error:l.error})};})};
}
// The same system in both databases, with the same method if both have it.
export function compareVersions(from,to,engine,{system,method}){
  const old=from.need('ImpactMethod',method),here=to.get('ImpactMethod',method)||(r=>r&&to.get('ImpactMethod',r.id))(to.list('ImpactMethod').find(m=>plain(m.name)===plain(old.name)));
  if(!here)throw invalid('This database has no method "'+old.name+'"');
  const a=new Engine(from).calculate({target:{type:'ProductSystem',id:system},method}),b=engine.calculate({target:{type:'ProductSystem',id:system},method:here['@id']});
  return {method:here.name,rows:a.impacts.map(i=>{const j=b.impacts.find(x=>x.id===i.id)||b.impacts.find(x=>plain(x.name)===plain(i.name));return {name:i.name,unit:i.unit,before:i.amount,after:j?.amount??null,change:j&&i.amount?(j.amount-i.amount)/Math.abs(i.amount):null,status:j?.status||'unavailable',before_status:i.status};}),before:a.warnings,after:b.warnings};
}
