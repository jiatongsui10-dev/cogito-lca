import {folders,beside,newId,ref,supplies} from './store.mjs';
import {invalid} from './errors.mjs';

// Work on whole data sets: names, copies, folders, currencies, allocation factors, and matching rows of a table with flows.
const limit=5000;

// References keep the name an object had when they were made. The current one is shown instead.
export function withNames(store,o){
  const known=new Map(),find=store.db.prepare('SELECT name FROM objects WHERE type=? AND id=?');
  const walk=(v,top)=>{
    if(Array.isArray(v)){for(const x of v)walk(x);return;}
    if(!v||typeof v!=='object')return;
    const type=v['@type'],id=v['@id'];
    if(!top&&id&&Object.hasOwn(folders,type||'')&&type!=='Parameter'){
      const key=type+'|'+id;if(!known.has(key))known.set(key,find.get(type,id)?.name);
      if(known.get(key))v.name=known.get(key);
    }
    for(const x of Object.values(v))if(x&&typeof x==='object')walk(x);
  };
  walk(o,true);return o;
}
export function units(store,id){
  const f=store.need('Flow',id),list=(f.flowProperties||[]).slice().sort((x,y)=>!!y.isRefFlowProperty-!!x.isRefFlowProperty);
  return list.flatMap(p=>{
    const property=store.get('FlowProperty',p.flowProperty?.['@id']),group=property&&store.get('UnitGroup',property.unitGroup?.['@id']);
    return (group?.units||[]).map(u=>({unit:{'@type':'Unit','@id':u['@id'],name:u.name},flowProperty:ref(property),reference:!!(p.isRefFlowProperty&&u.isRefUnit),synonyms:u.synonyms||[]}));
  });
}
export function copyOf(store,type,id){
  const old=store.need(type,id),fresh=[old,...old.units||[],...old.nwSets||[],...old.parameters||[]].map(x=>x['@id']).filter(Boolean);
  let json=JSON.stringify(old);for(const x of fresh)json=json.replaceAll('"'+x+'"','"'+newId()+'"');
  const o=JSON.parse(json),taken=(n,key='name')=>key==='code'?store.list(type).some(x=>x.code===n):!!store.db.prepare('SELECT 1 FROM objects WHERE type=? AND name=? COLLATE NOCASE').get(type,n);
  const free=(base,join,key)=>{for(let i=1;;i++){const n=join(base,i);if(!taken(n,key))return n;}};
  o.name=type==='Parameter'?free(old.name,(b,i)=>b+'_copy'+(i>1?i:'')):free(old.name,(b,i)=>b+(i>1?' (copy '+i+')':' (copy)'));
  if(['Location','Currency'].includes(type)&&old.code)o.code=free(old.code,(b,i)=>b+'-'+(i+1),'code');
  // The copied group is not used by any quantity yet.
  if(type==='UnitGroup')delete o.defaultFlowProperty;
  if(type==='Currency'&&old.refCurrency?.['@id']===id)o.refCurrency=old.refCurrency;
  o.version='01.00.000';delete o.library;return o;
}
export function folderMoves(store,type,from,to){
  const clean=v=>String(v||'').split('/').map(x=>x.trim()).filter(Boolean).join('/');
  from=clean(from);to=clean(to);
  if(!Object.hasOwn(folders,type)&&!Object.hasOwn(beside,type)||!from)throw invalid('Choose a folder');
  if(to.length>500)throw invalid('The name of the folder is too long');
  if(to===from)throw invalid('The folder already has this name');
  if(to.startsWith(from+'/'))throw invalid('A folder cannot move into itself');
  const rows=store.db.prepare("SELECT id FROM objects WHERE type=? AND (category=? OR substr(category,1,?)=?)").all(type,from,from.length+1,from+'/');
  if(!rows.length)throw invalid('This folder is empty');
  if(rows.length>limit)throw invalid('This folder holds '+rows.length+' data sets. Move up to '+limit+' at a time');
  return rows.map(r=>{const object=store.get(type,r.id);object.category=[to,object.category.slice(from.length+1)].filter(Boolean).join('/');return {type,id:r.id,object};});
}
// All factors count in the reference currency, so they are divided by the factor of the new one.
export function currencyMoves(store,id){
  const main=store.need('Currency',id),by=main.conversionFactor;
  if(!(by>0))throw invalid('This currency has no conversion factor');
  return store.all('Currency').map(c=>({type:'Currency',id:c['@id'],object:{...c,conversionFactor:c['@id']===id?1:c.conversionFactor/by,refCurrency:ref(main)}}));
}

const properties=f=>f?.flowProperties||[];
// Quantities that every product of a process has. Only these can divide its burden.
export function sharedProperties(store,process){
  const made=supplies(process,id=>store.flowType(id)).map(id=>store.need('Flow',id));
  if(made.length<2)return [];
  return properties(made[0]).map(p=>p.flowProperty['@id']).filter(id=>made.every(f=>properties(f).some(p=>p.flowProperty['@id']===id))).map(id=>store.need('FlowProperty',id)).map(p=>({id:p['@id'],name:p.name,economic:p.flowPropertyType==='ECONOMIC_QUANTITY'}));
}
// As openLCA does it: the share of each product in a common quantity, or in the costs and revenues.
export function allocationFactors(store,process,{method,property,costs}){
  const type=e=>store.flowType(e.flow?.['@id']),supply=e=>!e.isAvoidedProduct&&(type(e)==='PRODUCT_FLOW'&&!e.isInput||type(e)==='WASTE_FLOW'&&e.isInput);
  const list=(process.exchanges||[]).filter(supply),values=new Map();
  for(const e of list){
    const flow=store.need('Flow',e.flow['@id']);let v=0;
    if(costs){
      const c=e.currency&&store.get('Currency',e.currency['@id']);
      if(!c||!Number.isFinite(e.costValue))throw invalid('"'+flow.name+'" has no price');
      v=e.costValue*c.conversionFactor;
    }else{
      const own=properties(flow).find(p=>p.flowProperty['@id']===(e.flowProperty?.['@id']||properties(flow).find(p=>p.isRefFlowProperty)?.flowProperty['@id'])),p=properties(flow).find(p=>p.flowProperty['@id']===property);
      const u=own&&store.get('UnitGroup',store.get('FlowProperty',own.flowProperty['@id'])?.unitGroup?.['@id'])?.units?.find(u=>u['@id']===e.unit?.['@id']);
      if(!own||!p||!u)throw invalid('"'+flow.name+'" does not have this quantity');
      v=e.amount*u.conversionFactor/own.conversionFactor*p.conversionFactor;
    }
    values.set(flow['@id'],{name:flow.name,value:(values.get(flow['@id'])?.value||0)+Math.abs(v)});
  }
  if(values.size<2)throw invalid('The process has only one product');
  const total=[...values.values()].reduce((a,v)=>a+v.value,0);
  if(!(total>0))throw invalid('The products add up to 0');
  const made=[...values].map(([id,v])=>({allocationType:method,product:{'@type':'Flow','@id':id,name:v.name},value:v.value/total}));
  if(method!=='CAUSAL_ALLOCATION')return made;
  return process.exchanges.filter(e=>!supply(e)).flatMap(e=>made.map(f=>({...f,exchange:{'@type':'Exchange',internalId:e.internalId}})));
}

const plain=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const words=s=>plain(s).match(/[\p{Script=Han}]|[^\s\p{P}\p{S}\p{Script=Han}]+/gu)||[];
// For each name of a table: the flow with exactly this name, and similar ones to choose from.
export function matchFlows(store,rows){
  if(!Array.isArray(rows)||rows.length>5000)throw invalid('A table may have up to 5000 rows');
  const flows=store.list('Flow'),exact=new Map(),index=new Map(),sizes=[];
  flows.forEach((f,i)=>{
    const key=plain(f.name);if(!exact.has(key))exact.set(key,[]);exact.get(key).push(f);
    const own=new Set(words(f.name));sizes.push(own.size);
    for(const w of own){if(!index.has(w))index.set(w,[]);index.get(w).push(i);}
  });
  const done=new Map();
  return rows.map(({name,category,input})=>{
    const key=[plain(name),plain(category),!!input].join('|');if(done.has(key))return done.get(key);
    const fits=f=>(category?plain(f.category).includes(plain(category))*4:0)+(f.flowType!=='ELEMENTARY_FLOW'||/resource|raw|land/i.test(f.category)===!!input?2:0)+(/unspecified/i.test(f.category)?1:0);
    const same=(exact.get(plain(name))||[]).slice().sort((a,b)=>fits(b)-fits(a)),top=same.length&&fits(same[0]);
    const best=same.filter(f=>fits(f)===top),own=[...new Set(words(name))],score=new Map();
    if(!same.length)for(const w of own)for(const i of index.get(w)||[])score.set(i,(score.get(i)||0)+1);
    const near=[...score].map(([i,n])=>[flows[i],2*n/(own.length+sizes[i])]).filter(x=>x[1]>=.4).sort((a,b)=>b[1]-a[1]||fits(b[0])-fits(a[0])).slice(0,8).map(x=>x[0]);
    const r={flow:best.length===1?best[0]:null,options:same.length?same.slice(0,20):near};
    done.set(key,r);return r;
  });
}
// openLCA has no fields for evidence. In files it is written into the comment of the input or output.
export function evidenceText(e){
  const v=e.evidence;if(!v)return e.description;
  const at=[v.source?.name,v.page&&'p. '+v.page,v.table&&'table '+v.table].filter(Boolean).join(', ');
  const from=v.original&&v.original.amount+' '+v.original.unit+(v.original.factor!==1?' × '+v.original.factor:'')+(v.original.note?' ('+v.original.note+')':'');
  const add=[at&&'Source: '+at,v.quote&&'“'+v.quote+'”',from&&'Original value: '+from].filter(Boolean).join('. ');
  return [e.description,add].filter(Boolean).join(' | ');
}
export const withEvidence=o=>o.exchanges?.some(e=>e.evidence)?{...o,exchanges:o.exchanges.map(({evidence,...e})=>evidence?{...e,description:evidenceText({...e,evidence})}:e)}:o;
