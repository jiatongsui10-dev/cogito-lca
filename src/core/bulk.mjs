import {invalid} from './errors.mjs';
import {ref} from './store.mjs';
import {Engine} from './engine.mjs';

// Changes that run through a whole database: other flows, other suppliers, new parameter names. Also flow mapping files and the lists of all parameters.
const word=/[\p{L}_$][\p{L}\p{N}_$]*/gu;
const same=(a,b)=>String(a).trim().toLowerCase()===String(b).trim().toLowerCase();
const spreads=['geomMean','mean','sd','minimum','mode','maximum'];
export const scaled=(u,k)=>u&&Object.fromEntries(Object.entries(u).map(([n,v])=>[n,spreads.includes(n)&&Number.isFinite(v)?v*k:v]));
const times=(formula,k)=>'('+formula+')*'+(k<0?'('+k+')':k);

// Runs one change over all objects that name one of the IDs. Only what changes is written, as one step.
// Very large changes are not kept for undo, because the history would grow as large as the database.
function apply(store,{ids,types,label,change,write,keep=3000,progress=()=>{}}){
  const wanted=new Set(ids),touched=[];
  for(const type of types)for(const r of store.db.prepare('SELECT id,json FROM objects WHERE type=?').iterate(type)){
    let hit=wanted.size<4&&[...wanted].some(id=>r.json.includes(id));
    if(wanted.size>=4)for(const m of r.json.matchAll(/"@id":"([^"]+)"/g))if(wanted.has(m[1])){hit=true;break;}
    if(hit)touched.push([type,r.id]);
  }
  const found={objects:0,places:0,types:{},examples:[],undo:true},changed=[];
  const run=o=>{const n=change(o);if(n){found.objects++;found.places+=n;found.types[o['@type']]=(found.types[o['@type']]||0)+1;if(found.examples.length<100)found.examples.push({type:o['@type'],id:o['@id'],name:o.name});}return n;};
  if(!write){touched.forEach(([type,id],i)=>{run(store.get(type,id));progress(i+1,touched.length);});found.undo=found.objects<=keep;return found;}
  for(const [type,id] of touched){const o=store.get(type,id);if(run(o))changed.push([type,id]);}
  if(!changed.length)throw invalid('Nothing to change');
  found.undo=changed.length<=keep;
  if(found.undo)found.batch=store.commit(label,'user',changed.map(([type,id])=>{const o=store.get(type,id);change(o);return {type,id,object:o};}));
  else store.transaction(()=>{
    changed.forEach(([type,id],i)=>{const o=store.get(type,id);change(o);o.lastChange=new Date().toISOString();store.write(o);progress(i+1,changed.length);});
    store.db.prepare('INSERT INTO batches(at,label,actor) VALUES(?,?,?)').run(new Date().toISOString(),label,'import');store.bump();
  });
  return found;
}

// list: [{from,to,factor,fromUnit,fromProperty,toUnit,toProperty,provider}]. The factor turns the old amount into the new one,
// in the reference units of both flows if no units are given.
export function replaceFlows(store,{list,processes=true,impacts=true,write=false,label,progress}){
  const engine=new Engine(store),by=new Map(),problems=[];
  for(const m of list||[]){
    if(!m.from||!m.to||m.from===m.to)continue;
    const from=store.get('Flow',m.from),to=store.get('Flow',m.to),factor=m.factor===undefined||m.factor===''?1:+m.factor;
    if(!from)continue; // A mapping file lists far more flows than one database has.
    if(!to){problems.push({flow:from.name,text:'The new flow is not in this database'});continue;}
    if(!(factor>0||factor<0)||!Number.isFinite(factor)){problems.push({flow:from.name,text:'The factor must be a number other than 0'});continue;}
    if((from.flowType==='ELEMENTARY_FLOW')!==(to.flowType==='ELEMENTARY_FLOW')){problems.push({flow:from.name,text:'An elementary flow and a product cannot replace each other'});continue;}
    const main=to.flowProperties?.find(p=>p.isRefFlowProperty)||to.flowProperties?.[0],kept=new Set((to.flowProperties||[]).map(p=>p.flowProperty?.['@id']));
    if(!m.toUnit&&!(from.flowProperties||[]).some(p=>kept.has(p.flowProperty?.['@id']))&&m.factor===undefined){problems.push({flow:from.name,text:'The new flow is measured in another quantity. Give a factor'});continue;}
    let unit=null;
    try{
      const property=m.toProperty?store.need('FlowProperty',m.toProperty):store.get('FlowProperty',main?.flowProperty?.['@id']),units=store.get('UnitGroup',property?.unitGroup?.['@id'])?.units||[],u=m.toUnit?units.find(u=>u['@id']===m.toUnit):units.find(u=>u.isRefUnit);
      if(!u)throw invalid('The unit of the new flow is not in this database');
      unit={unit:{'@type':'Unit','@id':u['@id'],name:u.name},flowProperty:ref(property)};
      engine.toReference(to,property['@id'],u['@id']);
      by.set(m.from,{from,to,factor,unit,plain:factor===1&&!m.fromUnit&&!m.toUnit,kept,base:m.fromUnit?engine.toReference(from,m.fromProperty,m.fromUnit):1,provider:m.provider&&store.get('Process',m.provider)});
    }catch(e){problems.push({flow:from.name,text:e.message});}
  }
  if(!by.size)return {objects:0,places:0,types:{},examples:[],problems,flows:0};
  const used=new Set(),flowRef=t=>({...ref(t.to),flowType:t.to.flowType}),id=x=>x?.['@id'];
  // The number an amount is multiplied with, and the unit it then has. The unit stays where both flows have the quantity.
  const turn=(t,x)=>t.plain&&t.kept.has(id(x.flowProperty))?null:engine.toReference(t.from,id(x.flowProperty),id(x.unit))/t.base*t.factor;
  const change=o=>{
    let n=0;const type=o['@type'];
    if(type==='Process'&&processes){
      for(const e of o.exchanges||[]){
        const t=by.get(id(e.flow));if(!t)continue;const k=turn(t,e);
        if(k!==null){
          if(e.amountFormula?.trim())e.amountFormula=times(e.amountFormula,k);
          e.amount*=k;if(e.uncertainty)e.uncertainty=scaled(e.uncertainty,k);Object.assign(e,structuredClone(t.unit));
        }
        e.flow=flowRef(t);if(t.provider)e.defaultProvider=ref(t.provider);used.add(id(t.from));n++;
      }
      if(n)for(const f of o.allocationFactors||[]){const t=by.get(id(f.product));if(t)f.product=ref(t.to);}
    }
    if(type==='ImpactCategory'&&impacts&&(o.impactFactors||[]).some(f=>by.has(id(f.flow)))){
      const key=f=>id(f.flow)+'|'+(id(f.location)||''),have=new Set(o.impactFactors.filter(f=>!by.has(id(f.flow))).map(key));
      o.impactFactors=o.impactFactors.filter(f=>{
        const t=by.get(id(f.flow));if(!t)return true;const k=turn(t,f);used.add(id(t.from));n++;
        if(k!==null){
          if(f.formula?.trim())f.formula=times(f.formula,1/k);
          f.value/=k;if(f.uncertainty)f.uncertainty=scaled(f.uncertainty,1/k);Object.assign(f,structuredClone(t.unit));
        }
        f.flow=flowRef(t);
        // A method that already has a factor for the new flow keeps it.
        if(have.has(key(f)))return false;have.add(key(f));return true;
      });
    }
    if(type==='ProductSystem'&&processes)for(const x of [...o.processLinks||[],...o.overrides||[],...o.cutoffs||[]]){const t=by.get(id(x.flow));if(t){x.flow=ref(t.to);n++;}}
    if(type==='ProductSystem'&&processes&&n&&o.targetUnit){
      // The amount of the system stays the same quantity of its new product.
      const p=change.root?.(o);if(p){o.targetAmount*=p.k;Object.assign(o,{targetUnit:p.t.unit.unit,targetFlowProperty:p.t.unit.flowProperty});}
    }
    return n;
  };
  // The product of each system before anything is changed.
  const roots=new Map();
  if(processes)for(const r of store.each('ProductSystem')){
    const s=JSON.parse(r.json),p=store.get('Process',id(s.refProcess)),e=p?.exchanges?.find(e=>e.internalId===s.refExchange?.internalId)||p?.exchanges?.find(e=>e.isQuantitativeReference),t=by.get(id(e?.flow));
    if(t&&s.targetUnit){const k=turn(t,{unit:s.targetUnit,flowProperty:s.targetFlowProperty||e.flowProperty});if(k!==null)roots.set(s['@id'],{k,t});}
  }
  change.root=o=>roots.get(o['@id']);
  const result=apply(store,{ids:by.keys(),types:[...processes?['Process','ProductSystem']:[],...impacts?['ImpactCategory']:[]],label:label||'Replace '+(by.size===1?'"'+[...by.values()][0].from.name+'"':by.size+' flows'),change,write,progress});
  return {...result,flows:used.size,problems:problems.slice(0,200),more:Math.max(0,problems.length-200)};
}
export function replaceSupplier(store,{from,to,flow,systems=true,write=false,progress}){
  const a=store.need('Process',from),b=store.need('Process',to),f=flow&&store.need('Flow',flow);
  if(from===to)throw invalid('Choose another supplier');
  if(f&&!store.providers(flow).some(p=>p.id===to))throw invalid('"'+b.name+'" does not supply "'+f.name+'"');
  const gives=new Set(store.db.prepare('SELECT flow FROM providers WHERE process=?').all(to).map(r=>r.flow)),fits=x=>flow?x.flow?.['@id']===flow:gives.has(x.flow?.['@id']);
  const change=o=>{
    let n=0;
    if(o['@type']==='Process')for(const e of o.exchanges||[])if(e.defaultProvider?.['@id']===from&&fits(e)){e.defaultProvider=ref(b);n++;}
    if(o['@type']==='ProductSystem'){
      for(const l of [...o.processLinks||[],...o.overrides||[]])if(l.provider?.['@id']===from&&fits(l)){l.provider=ref(b);n++;}
      // The processes of a system are those its links name.
      if(n&&o.processes&&!o.processes.some(p=>p['@id']===to))o.processes.push(ref(b));
    }
    return n;
  };
  return apply(store,{ids:[from],types:['Process',...systems?['ProductSystem']:[]],label:'Replace supplier "'+a.name+'"',change,write,progress});
}
// Products a process supplies that others take from it.
export function supplied(store,id){return store.db.prepare('SELECT flow FROM providers WHERE process=?').all(id).map(r=>{const f=store.get('Flow',r.flow);return {id:r.flow,name:f?.name||r.flow,suppliers:store.providers(r.flow).filter(p=>p.id!==id)};});}

// Every parameter of the database, with the formula and the place it belongs to.
export function* parameters(store){
  for(const r of store.each('Parameter')){const p=JSON.parse(r.json);if(p.parameterScope!=='PROCESS_SCOPE'&&p.parameterScope!=='IMPACT_SCOPE')yield {name:p.name,value:p.value,formula:p.isInputParameter===false?p.formula||'':'',description:p.description||'',scope:'',type:'Parameter',id:p['@id']};}
  for(const type of ['Process','ImpactCategory'])for(const r of store.each(type))if(/"parameters":\[\{/.test(r.json)){const o=JSON.parse(r.json);for(const p of o.parameters||[])yield {name:p.name,value:p.value,formula:p.isInputParameter===false?p.formula||'':'',description:p.description||'',scope:o.name,type,id:o['@id']};}
}
// Gives a parameter another name in every formula that means it. A global one is hidden where a process has its own of the same name.
export function renameParameter(store,{type,id,name,to,write=false,progress}){
  to=String(to||'').trim();
  if(!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(to))throw invalid('A parameter name holds letters, digits and _, and starts with a letter');
  const global=type==='Parameter',owner=store.need(type,id),old=global?owner.name:name;
  if(!global&&!owner.parameters?.some(p=>same(p.name,old)))throw invalid('Unknown parameter "'+old+'"');
  if(old===to)throw invalid('Nothing to change');
  const swap=text=>typeof text==='string'?text.replace(word,(w,at)=>same(w,old)&&!/^\s*\(/.test(text.slice(at+w.length))&&!/[\d.]$/.test(text.slice(0,at))?to:w):text;
  const taken=(list,own)=>list?.some(p=>same(p.name,to)&&!same(p.name,old));
  if(global){for(const r of store.list('Parameter'))if(r.id!==id&&same(r.name,to))throw invalid('A parameter named "'+to+'" exists already');}
  else if(taken(owner.parameters))throw invalid('A parameter named "'+to+'" exists already');
  const formulas=o=>{
    let n=0;const put=(x,k)=>{const v=swap(x?.[k]);if(v!==x?.[k]){x[k]=v;n++;}};
    for(const p of o.parameters||[])put(p,'formula');
    for(const e of o.exchanges||[])for(const k of ['amountFormula','costFormula'])put(e,k);
    for(const f of o.allocationFactors||[])put(f,'formula');for(const f of o.impactFactors||[])put(f,'formula');
    return n;
  };
  const change=o=>{
    let n=0;const t=o['@type'],own=t+o['@id']===type+id;
    if(t==='Parameter'){if(own){o.name=to;n++;}const v=swap(o.formula);if(global&&v!==o.formula){o.formula=v;n++;}}
    if(t==='Process'||t==='ImpactCategory'){
      if(own){for(const p of o.parameters)if(same(p.name,old)){p.name=to;n++;}n+=formulas(o);}
      else if(global&&!o.parameters?.some(p=>same(p.name,old))){
        const m=formulas(o);if(m&&taken(o.parameters))throw invalid('"'+o.name+'" has its own parameter named "'+to+'"');n+=m;
      }
    }
    const sets=t==='ProductSystem'?(o.parameterSets||[]).map(s=>s.parameters):t==='Project'?(o.variants||[]).map(v=>v.parameterRedefs):[];
    if(t==='SdModel')for(const b of [...o.lca?.parameters||[],...(o.lca?.systems||[]).flatMap(s=>s.parameters||[])])if(same(b.parameter,old)&&(global?!b.context:b.context?.['@id']===id)){b.parameter=to;n++;}
    for(const p of sets.flat())if(p&&same(p.name,old)&&(global?!p.context?.['@id']:p.context?.['@id']===id)){p.name=to;n++;}
    return n;
  };
  const ids=global?[old]:[id],types=global?['Parameter','Process','ImpactCategory','ProductSystem','Project','SdModel']:[type,'ProductSystem','Project','SdModel'];
  // Names in formulas are found by their text, in any spelling.
  const found=[];for(const t of types)for(const r of store.db.prepare('SELECT id,json FROM objects WHERE type=?').iterate(t))if(r.json.toLowerCase().includes(String(old).toLowerCase())&&(global||r.json.includes(id)))found.push(r.id);
  return apply(store,{ids:found,types,label:'Rename parameter "'+old+'" to "'+to+'"',change,write,progress});
}

// Flow mapping files of openLCA: 21 to 23 columns without a header, separated by semicolons.
const columns=['from','to','factor','fromName','fromCategory','fromLocation','toName','toCategory','toLocation','fromProperty','fromPropertyName','toProperty','toPropertyName','fromUnit','fromUnitName','toUnit','toUnitName','provider','providerName','providerCategory','providerLocation'];
export function readMapping(store,rows){
  const list=[];
  for(const r of rows){
    if(!String(r[0]??'').trim()&&!String(r[1]??'').trim())continue;
    const m=Object.fromEntries(columns.map((c,i)=>[c,String(r[i]??'').trim()]));m.factor=m.factor===''?1:Number(m.factor.replace(',','.'));list.push(m);
  }
  if(!list.length||!list.some(m=>/^[\w.:-]{8,}$/.test(m.from)&&Number.isFinite(m.factor)))throw invalid('This file is not a flow mapping. Its first three columns are the old flow, the new flow and the factor');
  return list.map(m=>resolve(store,m));
}
// Units in a mapping file are often given by name only.
function resolve(store,m){
  const units=(flow,property)=>{const f=store.get('Flow',flow),p=property||(f?.flowProperties?.find(p=>p.isRefFlowProperty)||f?.flowProperties?.[0])?.flowProperty?.['@id'];return store.get('UnitGroup',store.get('FlowProperty',p)?.unitGroup?.['@id'])?.units||[];};
  for(const [flow,property,unit,name] of [['from','fromProperty','fromUnit','fromUnitName'],['to','toProperty','toUnit','toUnitName']])if(!m[unit]&&m[name])m[unit]=units(m[flow],m[property]).find(u=>u.name===m[name])?.['@id']||'';
  for(const [k,n] of [['from','fromName'],['to','toName']]){const row=m[k]&&store.db.prepare("SELECT name FROM objects WHERE type='Flow' AND id=?").get(m[k]);m[k+'Here']=!!row;if(row)m[n]=row.name;}
  return m;
}
export function writeMapping(store,list){
  const cell=v=>{v=String(v??'');return /[;"\n\r]/.test(v)?'"'+v.replaceAll('"','""')+'"':v;};
  return list.filter(m=>m.from).map(m=>{
    const o={...m};
    for(const [k,p] of [['from','from'],['to','to']]){
      const f=m[k]&&store.get('Flow',m[k]);if(!f)continue;const main=f.flowProperties?.find(x=>x.isRefFlowProperty)||f.flowProperties?.[0],property=store.get('FlowProperty',m[p+'Property']||main?.flowProperty?.['@id']),units=store.get('UnitGroup',property?.unitGroup?.['@id'])?.units||[],u=units.find(u=>m[p+'Unit']?u['@id']===m[p+'Unit']:u.isRefUnit);
      Object.assign(o,{[p+'Name']:f.name,[p+'Category']:f.category||'',[p+'Location']:store.get('Location',f.location?.['@id'])?.code||'',[p+'Property']:property?.['@id'],[p+'PropertyName']:property?.name,[p+'Unit']:u?.['@id'],[p+'UnitName']:u?.name});
    }
    const s=m.provider&&store.get('Process',m.provider);if(s)Object.assign(o,{providerName:s.name,providerCategory:s.category||'',providerLocation:store.get('Location',s.location?.['@id'])?.code||''});
    return columns.map(c=>cell(o[c])).join(';')+';;';
  }).join('\n')+'\n';
}
// Elementary flows of the database in a folder that have a namesake elsewhere, as a start for a mapping. Same name, same CAS number or formula and the same compartment win.
const compartment=c=>{const s=String(c||'').toLowerCase(),one=/air|luft/.test(s)?'air':/water|ocean|river/.test(s)?'water':/soil|ground\b|agricultural|industrial/.test(s)?'soil':/resource|raw/.test(s)?'resource':'',two=/long.?term/.test(s)?'long':/unspecified/.test(s)?'any':/low.?pop|non-urban|rural/.test(s)?'low':/high.?pop|urban/.test(s)?'high':/stratosphere/.test(s)?'upper':/ocean|sea/.test(s)?'ocean':/ground/.test(s)?'ground':/agricult/.test(s)?'agricultural':/industr/.test(s)?'industrial':/forest/.test(s)?'forest':'';return [one,two];};
export function proposeMapping(store,{from,to}){
  const inside=(c,f)=>c===f||c.startsWith(f+'/'),name=s=>String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim(),A=[],B=new Map(),put=(k,f)=>{if(k){if(!B.has(k))B.set(k,[]);B.get(k).push(f);}},cas=c=>String(c||'').replace(/^0+/,'');
  for(const r of store.each('Flow')){const f=JSON.parse(r.json);if(f.flowType!=='ELEMENTARY_FLOW')continue;const c=f.category||'',x={id:f['@id'],name:f.name,category:c,place:compartment(c),cas:cas(f.cas),property:f.flowProperties?.find(p=>p.isRefFlowProperty)?.flowProperty?.['@id']};
    if(inside(c,from))A.push(x);else if(to?inside(c,to):true){put(name(f.name),x);for(const s of String(f.synonyms||'').split(';'))put(name(s),x);if(x.cas)put('#'+x.cas,x);}}
  if(!A.length)throw invalid('This folder has no elementary flows');
  return A.map(a=>{
    const best=[...new Set([...B.get(name(a.name))||[],...a.cas&&B.get('#'+a.cas)||[]])].filter(b=>b.property===a.property&&(!a.place[0]||a.place[0]===b.place[0])).map(b=>({b,score:(name(b.name)===name(a.name)?4:0)+(b.place[1]===a.place[1]?3:b.place[1]==='any'||!b.place[1]?1:0)+(a.cas&&a.cas===b.cas?2:0)})).sort((x,y)=>y.score-x.score);
    const top=best[0],sure=top&&(best.length===1||top.score>best[1].score);
    return {from:a.id,fromName:a.name,fromCategory:a.category,fromHere:true,factor:1,to:top?top.b.id:'',toName:top?.b.name||'',toCategory:top?.b.category||'',toHere:!!top,...(top&&(!sure||top.score<7)&&{unsure:true})};
  });
}
// Flows of a mapping that nothing uses any more.
export function removeUnused(store,ids){
  const open=new Set(ids.filter(id=>store.db.prepare("SELECT 1 FROM objects WHERE type='Flow' AND id=?").get(id)));
  for(const r of store.db.prepare('SELECT type,id,json FROM objects').iterate())for(const m of r.json.matchAll(/"@id":"([^"]+)"/g))if(open.has(m[1])&&!(r.type==='Flow'&&r.id===m[1]))open.delete(m[1]);
  if(!open.size)return {removed:0};
  const batch=store.commit('Remove '+open.size+' unused flows','user',[...open].map(id=>({type:'Flow',id,object:null})));
  return {removed:open.size,batch};
}
// Finds a name, ID or folder in every kind of data.
export function find(store,query,limit=30){
  const words=String(query||'').trim().split(/\s+/).filter(Boolean).slice(0,8);if(!words.length)return [];
  const where=words.map(()=>"(name LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\' OR extra LIKE ? ESCAPE '\\' OR id LIKE ? ESCAPE '\\')").join(' AND '),args=words.flatMap(w=>Array(4).fill('%'+w.replace(/[\\%_]/g,'\\$&')+'%'));
  const n=new Map(store.db.prepare('SELECT type,COUNT(*) AS n FROM objects INDEXED BY by_category WHERE '+where+' GROUP BY type').all(...args).map(r=>[r.type,r.n]));
  const first=String(query).trim().toLowerCase();
  return [...n].map(([type,count])=>({type,count,rows:store.list(type,{query,limit:2000}).sort((a,b)=>(b.name.toLowerCase().startsWith(first)-a.name.toLowerCase().startsWith(first))||a.name.localeCompare(b.name)).slice(0,limit)}));
}
