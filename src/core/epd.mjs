import {randomUUID} from 'node:crypto';
import {invalid} from './errors.mjs';
import {incompleteness} from './engine.mjs';

// Environmental product declarations: a product, and for each module of its life cycle (EN 15804: A1 to D) a stored result and a multiplier.
export const moduleNames=['A1A2A3','A1','A2','A3','A4','A5','B1','B2toB7','B2','B3','B4','B5','B6','B7','C1','C2','C3','C4','D'];
export const epdTypes={GENERIC_DATASET:'generic dataset',REPRESENTATIVE_DATASET:'representative dataset',AVERAGE_DATASET:'average dataset',SPECIFIC_DATASET:'specific dataset',TEMPLATE_DATASET:'template dataset'};
const natural=(a,b)=>String(a||'').localeCompare(String(b||''),'en',{numeric:true,sensitivity:'base'});

// One row per indicator and one column per module: the value of the result times the multiplier.
export function epdTable(store,epd){
  const modules=(epd.modules||[]).slice().sort((a,b)=>natural(a.name,b.name)),by=new Map(),info=modules.map(m=>{
    const r=m.result?.['@id']&&store.get('Result',m.result['@id']),main=r?.flowResults?.find(f=>f.isRefFlow);
    return {name:m.name,multiplier:m.multiplier??1,result:r?r['@id']:'',resultName:r?.name||m.result?.name||'',method:r?.impactMethod?.name||'',flow:main?.flow?.name||'',amount:main?main.amount*(m.multiplier??1):null,unit:main?.unit?.name||'',missing:!r,incomplete:!!r?.incomplete};});
  modules.forEach((m,i)=>{for(const x of m.result?.['@id']&&store.get('Result',m.result['@id'])?.impactResults||[]){
    const id=x.indicator?.['@id'];if(!id)continue;if(!by.has(id)){const c=store.get('ImpactCategory',id);by.set(id,{id,name:c?.name||x.indicator.name,code:c?.code||'',unit:c?.refUnit||'',values:modules.map(()=>null)});}
    const row=by.get(id);row.values[i]=(row.values[i]||0)+(x.amount||0)*(m.multiplier??1);
  }});
  return {modules:info,rows:[...by.values()].sort((a,b)=>natural(a.name,b.name))};
}
// The mass of an amount of a flow, if the flow has a mass.
export function massOf(store,p){
  const flow=p?.flow?.['@id']&&store.get('Flow',p.flow['@id']);if(!flow||typeof p.amount!=='number')return null;
  const group=id=>store.get('UnitGroup',store.get('FlowProperty',id)?.unitGroup?.['@id']),kg=x=>{const g=group(x.flowProperty['@id']);return g?.units?.find(u=>u.name==='kg');},mass=(flow.flowProperties||[]).find(x=>kg(x)&&/mass/i.test(store.get('FlowProperty',x.flowProperty['@id'])?.name))||(flow.flowProperties||[]).find(kg);if(!mass)return null;
  const from=(flow.flowProperties||[]).find(x=>x.flowProperty['@id']===p.flowProperty?.['@id'])||flow.flowProperties.find(x=>x.isRefFlowProperty),unit=group(from.flowProperty['@id'])?.units?.find(u=>u['@id']===p.unit?.['@id'])||{conversionFactor:1};
  return p.amount*unit.conversionFactor/from.conversionFactor*mass.conversionFactor/kg(mass).conversionFactor;
}
export function epdProblems(store,epd){
  const list=[],t=epdTable(store,epd);if(!epd.modules?.length)list.push(['none']);
  for(const m of t.modules){if(m.missing)list.push(['missing',m.name]);else if(m.flow&&epd.product?.flow?.name&&m.flow!==epd.product.flow.name)list.push(['flow',m.name,m.flow]);if(m.incomplete)list.push(['partial',m.name]);}
  if(t.modules.length>1)for(const r of t.rows){const gaps=t.modules.filter((m,i)=>!m.missing&&r.values[i]===null).map(m=>m.name);if(gaps.length)list.push(['gap',r.name,gaps.join(', ')]);}
  if(new Set(t.modules.map(m=>m.method).filter(Boolean)).size>1)list.push(['methods']);
  if(epd.validUntil&&epd.validUntil<new Date().toISOString().slice(0,10))list.push(['expired',epd.validUntil]);
  return list;
}

// An EPD from a calculated product system: one module and one result for each of its analysis groups.
export function epdOf(engine,{result,name}){
  const s=engine.state(result),text=String(name||'').trim().slice(0,200);if(!text)throw invalid('A name is required');
  if(!s.method)throw invalid('Calculate with an impact method first');if(!s.groups?.some(g=>g.name?.trim()&&g.processes?.length))throw invalid('This product system has no analysis groups');
  const store=engine.store,ref=(type,id)=>{const o=engine.object(type,id);return o?{'@type':type,'@id':id,name:o.name}:undefined;},flow=store.need('Flow',s.reference['@id']),main=flow.flowProperties.find(p=>p.isRefFlowProperty)||flow.flowProperties[0],unit=store.referenceUnit(main.flowProperty['@id']);
  const quantity={flow:{...ref('Flow',flow['@id']),flowType:flow.flowType},flowProperty:ref('FlowProperty',main.flowProperty['@id']),unit:{'@type':'Unit','@id':unit['@id'],name:unit.name},amount:Math.abs(s.demand)},parts=new Map();
  for(const c of s.categories.filter(c=>!s.dead.has(c.id)))for(const r of engine.groups({result,category:c.id}).rows){if(!parts.has(r.name))parts.set(r.name,[]);parts.get(r.name).push({indicator:ref('ImpactCategory',c.id),amount:r.amount});}
  const note=incompleteness(s.summary),results=[...parts].map(([part,impactResults])=>({...note,'@type':'Result','@id':randomUUID(),name:text+' - '+part,version:'01.00.000',category:'',...(s.system&&{productSystem:ref('ProductSystem',s.system['@id'])}),impactMethod:ref('ImpactMethod',s.method),flowResults:[{...quantity,isInput:flow.flowType==='WASTE_FLOW',isRefFlow:true}],impactResults}));
  const epd={'@type':'Epd','@id':randomUUID(),name:text,version:'01.00.000',category:'',product:quantity,modules:[...parts.keys()].map((part,i)=>({name:part,multiplier:1,result:{'@type':'Result','@id':results[i]['@id'],name:results[i].name}}))};
  return {epd,results};
}

// The workbook of openLCA: section titles in column A, names in B, values in C and units in D.
export function epdSheets(store,epd){
  const sheets=[],get=(type,r)=>r?.['@id']?store.get(type,r['@id'])||r:null,actors=new Map(),sources=new Map(),actor=r=>{const o=get('Actor',r);if(o)actors.set(o['@id'],o);return o?.name;},source=r=>{const o=get('Source',r);if(o)sources.set(o['@id'],o);return o?.name;};
  const sheet=(name,build)=>{const s={name,rows:[],bold:[],head:-1,widths:[5,40,70,15]};build({section:t=>{s.bold.push(s.rows.length);s.rows.push([t||'']);},field:(l,v,u)=>s.rows.push(['',l,v??'',u??'']),blank:()=>s.rows.push([])});sheets.push(s);};
  const meta=(w,o)=>{w.field('UUID',o['@id']);w.field('Category',o.category);w.field('Version',o.version);w.field('Last change',o.lastChange);w.field('Tags',(o.tags||[]).join(','));w.field('Description',o.description);};
  const p=epd.product,mass=massOf(store,p),place=get('Location',epd.location),t=epdTable(store,epd),indicators=t.rows.map(r=>store.get('ImpactCategory',r.id)).filter(Boolean);
  sheet('EPD - Information',w=>{
    w.section('General information');w.field('Name',epd.name);meta(w,epd);w.blank();
    w.section('Declared product');w.field('Flow',p?.flow?.name);w.field('Amount',p?.amount,p?.unit?.name);if(mass!==null&&!/^kg$/i.test(p.unit?.name||''))w.field('Mass',mass,'kg');w.blank();
    w.section('Time and location');w.field('Publication date',epd.validFrom);w.field('Valid until',epd.validUntil);w.field('Location',place&&[place.code,place.name].filter(Boolean).join(' - '));w.blank();
    w.section('Technology');w.field('Manufacturing description',epd.manufacturing);w.field('Product usage description',epd.productUsage);w.blank();
    w.section('Publication and ownership');w.field('Declaration owner / Manufacturer',actor(epd.manufacturer));w.field('Program operator',actor(epd.programOperator));w.field('Registration number',epd.registrationId);w.field('Original EPD',source(epd.originalEpd));w.field('URN',epd.urn);w.blank();
    w.section('Modeling and validation');w.field('EPD type',epdTypes[epd.epdType]);w.field('PCR',source(epd.pcr));w.field('Data generator',actor(epd.dataGenerator));w.field('Verifier',actor(epd.verifier));w.field('Use advice',epd.useAdvice);
  });
  sheets.push({name:'EPD - Results',rows:[['Indicator','Code','Unit',...t.modules.map(m=>m.name)],...t.rows.map(r=>[r.name,r.code,r.unit,...r.values]),...(t.modules.some(m=>m.incomplete)?[[],['Based on incomplete results: '+t.modules.filter(m=>m.incomplete).map(m=>m.name).join(', ')]]:[])],widths:[50,15,15,...t.modules.map(()=>15)]});
  sheet('EPD - Modules',w=>{for(const m of t.modules){
    const r=m.result&&store.get('Result',m.result);w.section(m.name);if(!r){w.blank();continue;}
    const main=r.flowResults?.find(f=>f.isRefFlow);w.field('Result',r.name);if(m.multiplier!==1)w.field('Result multiplier',m.multiplier);meta(w,r);if(r.productSystem)w.field('Product system',r.productSystem.name);if(r.impactMethod)w.field('LCIA method',r.impactMethod.name);
    w.field('Reference flow',main?.flow?.name);w.field('Amount',main?.amount,main?.unit?.name);w.blank();
  }});
  sheet('Indicators',w=>{for(const c of indicators){w.section(c.name+(c.code?' ('+c.code+')':''));meta(w,c);w.field('Code',c.code);w.field('Source',source(c.source));w.field('Reference unit',c.refUnit);w.field('Impact direction',{INPUT:'Input',OUTPUT:'Output'}[c.direction]);w.blank();}});
  sheet('Sources',w=>{for(const s of [...sources.values()].sort((a,b)=>natural(a.name,b.name))){w.section(s.name);meta(w,s);w.field('URL',s.url);w.field('Text reference',s.textReference);w.field('Year',s.year);w.field('External file',s.externalFile);w.blank();}});
  sheet('Contacts',w=>{for(const a of [...actors.values()].sort((a,b)=>natural(a.name,b.name))){w.section(a.name);meta(w,a);for(const [l,k] of [['Address','address'],['City','city'],['Zip code','zipCode'],['Country','country'],['Email','email'],['Telefax','telefax'],['Telephone','telephone'],['Website','website']])w.field(l,a[k]);w.blank();}});
  return sheets;
}
