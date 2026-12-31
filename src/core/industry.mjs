import {createHash,randomUUID} from 'node:crypto';
import {invalid} from './errors.mjs';
import {massOf} from './epd.mjs';

// Files of two programs openLCA knows too: flow sheets of HSC Sim come in as processes, processes go out to One Click LCA.
export const keyOf=(...parts)=>{
  const b=createHash('md5').update(parts.map(p=>String(p??'').trim()).join('/').toLowerCase()).digest();b[6]=b[6]&15|48;b[8]=b[8]&63|128;
  return b.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/,'$1-$2-$3-$4-');
};
// HSC Sim gives flows per hour. The process holds one hour of operation: t/h becomes t, kW becomes kWh.
export const perHour=unit=>{const u=String(unit??'').trim();return !u?'unit':u.endsWith('/h')?u.slice(0,-2).trim():u+'h';};
const ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name}),symbols=u=>[u.name,...String(u.synonyms||'').split(';')].map(s=>s?.trim());
const groupOf=(store,property)=>store.get('UnitGroup',store.get('FlowProperty',property)?.unitGroup?.['@id']);
function unitOf(store,flow,name){
  for(const p of flow.flowProperties||[]){const u=groupOf(store,p.flowProperty?.['@id'])?.units?.find(u=>symbols(u).includes(name));if(u)return {flowProperty:ref({...p.flowProperty,'@type':'FlowProperty'}),unit:ref({...u,'@type':'Unit'})};}
  return null;
}
// The unit in the database with this name, and its flow property. A unit the database does not know gets a unit group and a flow property of its own.
export function quantityOf(store,name,put){
  const names=[name,name.replace('^',''),name.replace(/^(items?|pieces?|units?|each)$/i,'Item(s)')];let found=null;
  for(const n of names){for(const g of store.all('UnitGroup')){
    const u=g.units?.find(u=>symbols(u).includes(n)),p=u&&(g.defaultFlowProperty?.['@id']&&store.get('FlowProperty',g.defaultFlowProperty['@id'])||store.all('FlowProperty').find(p=>p.unitGroup?.['@id']===g['@id']));
    if(p&&(!found||p.name==='Mass'||p.name==='Energy'))found={property:ref(p),unit:{'@type':'Unit','@id':u['@id'],name:u.name},factor:u.conversionFactor??1};
  }if(found)return found;}
  const u={'@type':'Unit','@id':randomUUID(),name,conversionFactor:1,isRefUnit:true},g={'@type':'UnitGroup','@id':randomUUID(),name:'Unit '+name,version:'01.00.000',units:[u]},p=put({'@type':'FlowProperty','@id':randomUUID(),name:'Quantity of '+name,version:'01.00.000',flowPropertyType:'PHYSICAL_QUANTITY',unitGroup:ref(g)});
  put({...g,defaultFlowProperty:ref(p)});return {property:ref(p),unit:ref(u),factor:1};
}
export function readFlowSheet(store,text,mapping=[]){
  let sheet;try{sheet=JSON.parse(String(text).replace(/^\ufeff/,''))?.HSCSimFlowsheet;}catch{}
  if(!sheet||typeof sheet!=='object')throw invalid('This file is not a flow sheet of HSC Sim. Newer versions of HSC Sim export openLCA or ecoSpold files, which you can open like any other file');
  const by=new Map(mapping.map(m=>[m.from,m])),streams=[];let skipped=0;
  for(const [key,isInput] of [['input_streams',true],['output_streams',false]])for(const s of Array.isArray(sheet[key])?sheet[key]:[]){
    const name=typeof s?.name==='string'?s.name.trim().slice(0,255):'';if(!name||typeof s.value!=='number'){skipped++;continue;}
    const id=keyOf('hsc','stream',s.name,s.unit),m=by.get(id),flow=store.get('Flow',id)||m?.toHere&&store.get('Flow',m.to);
    streams.push({id,name,type:String(s.type||''),isInput,amount:s.value,unit:perHour(s.unit),main:s.type==='main product'&&!isInput,flow:flow?flow['@id']:'',flowName:flow?.name||'',
      ...(flow&&flow['@id']!==id&&{factor:m.factor,property:m.toProperty,flowUnit:m.toUnit,provider:m.provider})});
  }
  if(!streams.length)throw invalid('This flow sheet has no streams');
  return {name:String(sheet.info?.processname||'').trim().slice(0,255),streams,skipped};
}
export function flowSheetWrites(store,{name,streams}){
  name=String(name||'').trim().slice(0,255);if(!name)throw invalid('A name is required');
  if(!Array.isArray(streams)||streams.length>5000)throw invalid('This flow sheet has no streams');
  if(streams.filter(s=>s.main&&!s.isInput).length!==1)throw invalid('Choose the main product among the outputs');
  if(!(streams.find(s=>s.main&&!s.isInput).amount>0))throw invalid('The reference amount must be positive');
  const made=new Map(),news=new Map(),put=o=>{made.set(o['@id'],{type:o['@type'],id:o['@id'],object:o});return o;};
  const quantity=unit=>{if(!news.has(unit))news.set(unit,quantityOf(store,unit,put));return news.get(unit);};
  const exchanges=streams.map((s,i)=>{
    const unit=String(s.unit||'unit').slice(0,100);let flow=s.flow&&store.need('Flow',s.flow),amount=s.amount,at;if(typeof amount!=='number'||!Number.isFinite(amount))throw invalid('Amount of "'+s.name+'" must be a number');
    if(!flow){
      const id=/^[\da-f-]{36}$/.test(s.id||'')?s.id:keyOf('hsc','stream',s.name,unit),q=quantity(unit);flow=store.get('Flow',id)||made.get(id)?.object||put({'@type':'Flow','@id':id,name:String(s.name).slice(0,255),category:'HSC Flow Sheets',version:'01.00.000',flowType:'PRODUCT_FLOW',flowProperties:[{'@type':'FlowPropertyFactor',flowProperty:q.property,conversionFactor:1,isRefFlowProperty:true}]});
      at=made.has(id)?{flowProperty:q.property,unit:q.unit}:unitOf(store,flow,unit);
    }else if(typeof s.factor==='number'){
      // A mapping file says how much of the other flow one unit of the stream is.
      const p=flow.flowProperties.find(p=>p.flowProperty['@id']===s.property)||flow.flowProperties.find(p=>p.isRefFlowProperty)||flow.flowProperties[0],units=groupOf(store,p.flowProperty['@id'])?.units||[],u=units.find(u=>u['@id']===s.flowUnit)||units.find(u=>u.isRefUnit);
      amount*=s.factor;at=u&&{flowProperty:ref({...p.flowProperty,'@type':'FlowProperty'}),unit:ref({...u,'@type':'Unit'})};
    }else at=unitOf(store,flow,unit);
    if(!at)throw invalid('"'+flow.name+'" is not measured in '+unit);
    const maker=typeof s.factor==='number'&&s.provider&&store.get('Process',s.provider);
    return {internalId:i+1,flow:ref(flow),isInput:!!s.isInput,amount,...at,...(s.main&&!s.isInput&&{isQuantitativeReference:true}),...(maker&&{defaultProvider:ref(maker)})};
  });
  const process={'@type':'Process','@id':randomUUID(),name,category:'HSC Flow Sheets',version:'01.00.000',processType:'LCI_RESULT',defaultAllocationMethod:'NO_ALLOCATION',description:'From a flow sheet of HSC Sim. The amounts are those of one hour of operation.',exchanges,lastInternalId:exchanges.length};
  return {process,flows:[...made.values()]};
}

const columns=`MODULE|Mandatory; Choose the life-cycle module
CLASS|Formula present in this column for software import. Please drag & drop formula if a row is inserted.
EPDNUMBER|Mandatory; Exact material/process names suggested
INPUT QUANTITY|Mandatory; Amount of material, process or energy
UNIT|Mandatory; Applied unit of measurement
FACTORY-LEVEL DATA?|Optional; If you inputted factory-data, write 'Yes'
QUANTITY|This is imported into the software
MASS_PER_UNIT|Optional; Unit mass for non-energy inputs
COMMENT|Optional. Use to explain the material, its use, or any of your own notes
RESOURCE|Optional. Use for data grouping
TRANSPORT_LEG1_KM|Mandatory; For materials and waste treatment processes only
TRANSPORT METHOD, LEG 1|Mandatory; For materials and waste treatment processes only
TRANSPORT_LEG1_METHOD|=
TRANSPORT_LEG2_KM|Optional; For materials and waste treatment processes only
TRANSPORT METHOD, LEG 2|Optional; For materials and waste treatment processes only
TRANSPORT_LEG2_METHOD|=
PRODUCTION_LOSSES|Optional; Raw materials (A1) only
END OF LIFE STAGE|Mandatory; End of life (C1-C4) only
EOL_STAGE|=
OUTPUT MASS TYPE|Mandatory; Modules A3, B3/B4/B5, C3 (waste flows only)
OUTPUT_FLOW|=
USE FOR +A1/+A2/TRACI|Optional, product stage (A1-A3) only
USE_FOR_STANDARD|=
COPRODUCT_ALLOCATION|Optional, for raw materials (A1) only
BIOGENIC CARBON BALANCING|Optional; Automates biogenic carbon balancing. Can also be done manually instead.
BALANCING_OPTION|=
MODULE_C3|EOL scenario percentages recognized only if "Balance in EOL (C3,C4)" is chosen FOR BIOGENIC CARBON BALANCING
MODULE_C4|EOL scenario percentages recognized only if "Balance in EOL (C3,C4)" is chosen FOR BIOGENIC CARBON BALANCING
ENERGY BALANCING|Optional; Automates energy balancing. Can also be done manually instead.
ENERGY_BALANCING|=
ENERGY_C3|EOL scenario percentages recognized only if "Balance in EOL (C3,C4)" is chosen FOR ENERGY BALANCING
ENERGY_C4|EOL scenario percentages recognized only if "Balance in EOL (C3,C4)" is chosen FOR ENERGY BALANCING`.split('\n').map(l=>l.split('|'));
const packaging=/\b(packaging|packing|core board production|kraft paper production|wood wool production)\b/i;
const modules={waste:['A3 Manufacturing waste','PRODUCT_WASTE'],energy:['A3 Energy use','PRODUCT_ENERGY'],packaging:['A3 Packaging materials','PRODUCT_PACKAGING'],materials:['A1 Raw materials','PRODUCT_MATERIALS']};
// The import table of One Click LCA for one process. Emissions, by-products and transport have no place in it and are counted.
export function oneClick(store,process,mapping=[]){
  const by=new Map(mapping.filter(m=>m.to).map(m=>[m.from,m.to])),rows=[],left={emissions:0,products:0,transport:0},main=process.exchanges.find(e=>e.isQuantitativeReference);let unmapped=0;
  for(const e of process.exchanges){
    if(e===main)continue;const type=store.flowType(e.flow['@id']),group=groupOf(store,e.flowProperty?.['@id'])?.name||'';
    if(type==='ELEMENTARY_FLOW'){left.emissions++;continue;}if(/\*\s*length$/i.test(group)){left.transport++;continue;}if(type==='PRODUCT_FLOW'&&!e.isInput||type==='WASTE_FLOW'&&e.isInput){left.products++;continue;}
    const maker=e.defaultProvider?.['@id']&&store.get('Process',e.defaultProvider['@id']),tag=maker?maker.name+' (PROCESS)':(store.get('Flow',e.flow['@id'])?.name||e.flow.name)+' (FLOW)',id=maker?maker['@id']:e.flow['@id'],known=by.get(id);
    const kind=type==='WASTE_FLOW'?'waste':/^units of energy$/i.test(group)?'energy':maker&&packaging.test(maker.name)?'packaging':'materials';if(!known)unmapped++;
    rows.push([...modules[kind],known||id,e.amount,e.unit?.name||'','No',e.amount,'',known?tag:tag+' openLCA UUID used as EPD number',tag]);
  }
  const mass=main&&massOf(store,main);
  return {rows:rows.length,unmapped,left,sheets:[{name:'DATA',rows:[columns.map(c=>c[0]),columns.map(c=>c[1]==='='?columns[1][1]:c[1]),...rows],widths:columns.map((c,i)=>[2,8,9].includes(i)?44:22)},
    {name:'INFO',head:-1,rows:[['Declared Unit','PRODUCT_UNIT_DECLARED',main?main.amount+' '+(main.unit?.name||''):''],['Mass per declared unit, kg','PRODUCT_UNIT_DECLARED_MASS',mass??'']],widths:[32,36,20]}]};
}
