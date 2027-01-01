import {invalid} from './errors.mjs';
import {readXml,child,childrenOf,escapeXml as X} from './xml.mjs';
import {label,key} from './equation.mjs';
import {tableTypes} from './dynamics.mjs';

// XMILE is the exchange format of system dynamics programs (Stella, Vensim and others). openLCA adds the link to its product systems.
const own='https://openlca.org/xmile-extensions',methods={USE_DEFAULT:'DEFAULT',NONE:'NONE',PHYSICAL:'PHYSICAL',ECONOMIC:'ECONOMIC',CAUSAL:'CAUSAL'};
const types={PRODUCT_SYSTEM:'ProductSystem',IMPACT_METHOD:'ImpactMethod',IMPACT_CATEGORY:'ImpactCategory',PROCESS:'Process'},back=Object.fromEntries(Object.entries(types).map(([a,b])=>[b,a]));
const textOf=(e,n)=>child(e,n)?.text.trim()||'',numberOf=t=>{t=String(t??'').trim();const n=Number(t);return t&&Number.isFinite(n)?n:null;};
const points=e=>e.text.trim()?e.text.split(e.attrs.sep?.trim()||',').map(t=>numberOf(t)??0):[];
function table(e){
  const ys=child(e,'ypts');if(!ys)throw invalid('A table has no y values');
  const y=points(ys),xs=child(e,'xpts'),scale=child(e,'xscale'),type=tableTypes.includes(e.attrs.type)?e.attrs.type:'continuous';if(xs)return {type,x:points(xs),y};
  const min=numberOf(scale?.attrs.min),max=numberOf(scale?.attrs.max);if(min===null||max===null)throw invalid('A table has no x values');
  return {type,x:y.length===1?[(min+max)/2]:y.map((_,i)=>y.length===2?[min,max][i]:min+i*((max-min)/(y.length-1))),y};
}
const limited=e=>{const n=child(e,'non_negative');return !!n&&n.text.trim().toLowerCase()!=='false';};
const cell=e=>({...(textOf(e,'eqn')&&{equation:textOf(e,'eqn')}),...(child(e,'gf')&&{table:table(child(e,'gf'))}),...(limited(e)&&{nonNegative:true})});
export function readXmile(text,name=''){
  const x=readXml(text);if(x.name!=='xmile')throw invalid('This file is not a system dynamics model in XMILE');
  const models=childrenOf(x,'model'),m=models[0],head=child(x,'header'),specs=child(x,'sim_specs')||child(m,'sim_specs'),notes=[],note=t=>{if(!notes.includes(t))notes.push(t);};if(!m)throw invalid('This file holds no model');
  if(models.length>1)note('This file holds '+models.length+' models. Only the first is read');
  const step=child(specs,'dt'),dt=numberOf(step?.text),method=(specs?.attrs.method||'euler').toLowerCase();if(method!=='euler')note('The file asks for the method '+specs.attrs.method+'. Euler is used, as in openLCA');
  const id=textOf(head,'uuid'),o={'@type':'SdModel',...(/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)&&{'@id':id.toLowerCase()}),name:label(textOf(head,'name')).slice(0,255)||name||'System dynamics model',
    time:{start:numberOf(textOf(specs,'start'))??0,stop:numberOf(textOf(specs,'stop'))??10,step:dt>0?step.attrs.reciprocal==='true'?1/dt:dt:1,unit:specs?.attrs.time_units||''},dimensions:[],variables:[],lca:{parameters:[],systems:[]}};
  for(const d of childrenOf(child(x,'dimensions'),'dim')){const names=childrenOf(d,'elem').map(e=>label(e.attrs.name));o.dimensions.push({name:label(d.attrs.name),elements:names.length?names:Array.from({length:Math.min(10000,+d.attrs.size||0)},(_,i)=>String(i+1))});}
  const seen=new Set();
  for(const v of child(m,'variables')?.children||[]){
    if(!['stock','flow','aux','gf'].includes(v.name)){note('Elements of the kind "'+v.name+'" are left out');continue;}
    const n=label(v.attrs.name),k=key(n);if(!k)continue;if(seen.has(k))throw invalid('Variable "'+n+'" is listed twice');seen.add(k);
    let c;try{c=v.name==='gf'?{table:table(v)}:cell(v);}catch(e){throw invalid('"'+n+'": '+e.message);}
    const dims=childrenOf(child(v,'dimensions'),'dim').map(d=>label(d.attrs.name)),elements=childrenOf(v,'element').map(e=>({at:e.attrs.subscript||'',...cell(e)}));
    o.variables.push({name:n,kind:v.name==='gf'?'aux':v.name,...(textOf(v,'units')&&{unit:textOf(v,'units')}),...(textOf(v,'doc')&&{description:textOf(v,'doc')}),...c,...(dims.length&&{dimensions:dims}),...(elements.length&&{elements}),
      ...(v.name==='stock'&&{inflows:childrenOf(v,'inflow').map(f=>label(f.text)),outflows:childrenOf(v,'outflow').map(f=>label(f.text))})});
  }
  const by=new Map(o.variables.map(v=>[key(v.name),v]));
  // Flow names in stocks are written with underscores. The name of the flow itself reads better.
  for(const v of o.variables)for(const f of ['inflows','outflows'])if(v[f])v[f]=v[f].map(n=>by.get(key(n))?.name||n);
  for(const e of childrenOf(child(m,'views'),'view').flatMap(v=>v.children)){const v=['stock','flow','aux'].includes(e.name)&&by.get(key(e.attrs.name)),px=numberOf(e.attrs.x),py=numberOf(e.attrs.y);if(v&&!v.position&&px!==null&&py!==null)v.position={x:px,y:py,...(numberOf(e.attrs.width)&&{width:+e.attrs.width}),...(numberOf(e.attrs.height)&&{height:+e.attrs.height})};}
  const lca=child(x,'lca'),ref=(e,type)=>e?.attrs.id?{'@type':types[e.attrs.type]||type,'@id':e.attrs.id,name:e.attrs.name||e.attrs.id}:null,name1=n=>by.get(key(n))?.name||label(n);
  const bind=(e,tag)=>childrenOf(e,tag).filter(b=>b.attrs.var&&b.attrs.parameter).map(b=>{const context=ref(child(b,'context'),'Process');return {variable:name1(b.attrs.var),parameter:b.attrs.parameter,...(context&&{context})};});
  if(lca){
    const method=ref(child(lca,'impactMethod'),'ImpactMethod');if(method)o.lca.impactMethod=method;if(lca.attrs.regionalized==='true')o.lca.regionalized=true;if(lca.attrs.costs==='true')o.lca.withCosts=true;o.lca.parameters=bind(lca,'paramBinding');
    for(const s of childrenOf(lca,'systemBinding')){const system=ref(child(s,'system'),'ProductSystem'),view=child(s,'view');if(!system)continue;o.lca.systems.push({productSystem:system,allocation:methods[s.attrs.allocation]||'DEFAULT',amount:numberOf(s.attrs.amount)??1,...(s.attrs.amountVar&&{amountVariable:name1(s.attrs.amountVar)}),parameters:bind(s,'varBinding'),...(view&&{position:{x:+view.attrs.x||0,y:+view.attrs.y||0,width:+view.attrs.width||160,height:+view.attrs.height||60}})});}
  }
  return {object:o,notes};
}
export function writeXmile(o){
  const out=['<?xml version="1.0" encoding="UTF-8"?>','<xmile version="1.0" xmlns="http://docs.oasis-open.org/xmile/ns/XMILE/v1.0" xmlns:olca="'+own+'">'],w=(n,t)=>out.push('  '.repeat(n)+t),a=(k,v)=>v===undefined||v===null||v===''?'':' '+k+'="'+X(v)+'"';
  const deep=Math.max(0,...(o.variables||[]).map(v=>v.dimensions?.length||0));
  w(1,'<header>');w(2,'<smile version="1.0" namespace="std, olca"'+(deep?' uses_arrays="'+deep+'"':'')+'/>');w(2,'<name>'+X(o.name)+'</name>');if(o['@id'])w(2,'<uuid>'+X(o['@id'])+'</uuid>');w(2,'<vendor>Cogito LCA</vendor>');w(2,'<product version="1.0" lang="en">Cogito LCA</product>');w(1,'</header>');
  const t=o.time||{};w(1,'<sim_specs method="Euler"'+a('time_units',t.unit)+'>');w(2,'<start>'+(t.start??0)+'</start>');w(2,'<stop>'+(t.stop??0)+'</stop>');w(2,'<dt>'+(t.step??1)+'</dt>');w(1,'</sim_specs>');
  if(o.dimensions?.length){w(1,'<dimensions>');for(const d of o.dimensions){w(2,'<dim'+a('name',d.name)+' size="'+d.elements.length+'">');for(const e of d.elements)w(3,'<elem'+a('name',e)+'/>');w(2,'</dim>');}w(1,'</dimensions>');}
  const cell=(n,c)=>{if(c.equation?.trim())w(n,'<eqn>'+X(c.equation)+'</eqn>');if(c.table){const x=c.table.x;w(n,'<gf type="'+c.table.type+'">');w(n+1,'<xscale min="'+x[0]+'" max="'+x.at(-1)+'"/>');w(n+1,'<xpts>'+x.join(',')+'</xpts>');w(n+1,'<ypts>'+c.table.y.join(',')+'</ypts>');w(n,'</gf>');}if(c.nonNegative)w(n,'<non_negative/>');};
  w(1,'<model>');w(2,'<variables>');
  for(const v of o.variables||[]){
    w(3,'<'+v.kind+a('name',v.name)+'>');cell(4,v);if(v.unit)w(4,'<units>'+X(v.unit)+'</units>');if(v.description)w(4,'<doc>'+X(v.description)+'</doc>');
    if(v.dimensions?.length){w(4,'<dimensions>');for(const d of v.dimensions)w(5,'<dim'+a('name',d)+'/>');w(4,'</dimensions>');}
    for(const e of v.elements||[])if(e.equation?.trim()||e.table){w(4,'<element'+a('subscript',e.at)+'>');cell(5,e);w(4,'</element>');}
    for(const [f,tag] of [['inflows','inflow'],['outflows','outflow']])for(const n of v.kind==='stock'&&v[f]||[])w(4,'<'+tag+'>'+X(key(n))+'</'+tag+'>');
    w(3,'</'+v.kind+'>');
  }
  w(2,'</variables>');const placed=(o.variables||[]).filter(v=>v.position);
  const box=p=>a('x',Math.round(p.x))+a('y',Math.round(p.y))+a('width',Math.round(p.width||80))+a('height',Math.round(p.height||50));
  if(placed.length){w(2,'<views>');w(3,'<view>');for(const v of placed)w(4,'<'+v.kind+a('name',v.name)+box(v.position)+'/>');w(3,'</view>');w(2,'</views>');}
  w(1,'</model>');
  const lca=o.lca||{},ref=(n,tag,r)=>w(n,'<olca:'+tag+a('name',r.name)+a('id',r['@id'])+a('type',back[r['@type']])+'/>'),bind=(n,tag,b)=>{const open='<olca:'+tag+a('var',b.variable)+a('parameter',b.parameter);if(!b.context){w(n,open+'/>');return;}w(n,open+'>');ref(n+1,'context',b.context);w(n,'</olca:'+tag+'>');};
  if(lca.impactMethod||lca.withCosts||lca.regionalized||lca.parameters?.length||lca.systems?.length){
    w(1,'<olca:lca'+(lca.regionalized?' regionalized="true"':'')+(lca.withCosts?' costs="true"':'')+'>');if(lca.impactMethod)ref(2,'impactMethod',lca.impactMethod);for(const b of lca.parameters||[])bind(2,'paramBinding',b);
    for(const s of lca.systems||[]){w(2,'<olca:systemBinding allocation="'+(Object.entries(methods).find(([,v])=>v===s.allocation)?.[0]||'USE_DEFAULT')+'" amount="'+(s.amount??1)+'"'+a('amountVar',s.amountVariable)+'>');ref(3,'system',s.productSystem);for(const b of s.parameters||[])bind(3,'varBinding',b);if(s.position)w(3,'<olca:view'+box(s.position)+'/>');w(2,'</olca:systemBinding>');}
    w(1,'</olca:lca>');
  }
  w(0,'</xmile>');return out.join('\n')+'\n';
}
