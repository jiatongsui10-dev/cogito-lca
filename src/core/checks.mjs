import {invalid} from './errors.mjs';
import {scope} from './formula.mjs';
import {epdTypes} from './epd.mjs';
import {checkComposition} from './balance.mjs';

// Checks of data sets edited by hand, one per type. They keep out what a calculation or an openLCA file could not use.
const text=(v,max=255)=>typeof v==='string'?v.trim().slice(0,max):'';
const nameKey=n=>/^[\p{L}_][\p{L}\p{N}_]*$/u.test(n||'');
const finite=(v,what)=>{if(typeof v!=='number'||!Number.isFinite(v))throw invalid(what+' needs a number');return v;};
const positive=(v,what)=>{if(!(finite(v,what)>0))throw invalid(what+' must be positive');return v;};
const unique=(list,key,what)=>{const seen=new Set();for(const x of list){const k=key(x);if(seen.has(k))throw invalid(what+' "'+(x.name||k)+'" is listed twice');seen.add(k);}};
export const globalScope=store=>scope(store.all('Parameter').filter(p=>p.parameterScope!=='PROCESS_SCOPE'&&p.parameterScope!=='IMPACT_SCOPE'));

const fields={LOG_NORMAL_DISTRIBUTION:['geomMean','geomSd'],NORMAL_DISTRIBUTION:['mean','sd'],UNIFORM_DISTRIBUTION:['minimum','maximum'],TRIANGLE_DISTRIBUTION:['minimum','mode','maximum']};
// What is wrong with a distribution: the field, its value and the reason. Nothing is changed, so the check of a whole database uses it too.
export function uncertaintyFault(u){
  if(!u||u.distributionType===undefined||u.distributionType===null||u.distributionType==='NO_DISTRIBUTION')return null;
  const list=Object.hasOwn(fields,u.distributionType)&&fields[u.distributionType],fault=(reason,...keys)=>({reason,field:keys.join(', '),value:keys.map(k=>u[k]===undefined||u[k]===null?'':String(u[k])).join(', ')});
  if(!list)return fault('unknown','distributionType');
  const empty=list.filter(k=>typeof u[k]!=='number'||!Number.isFinite(u[k]));if(empty.length)return fault('number',...empty);
  if(list.includes('geomSd')&&!(u.geomSd>0))return fault('geomSd','geomSd');
  if(list.includes('sd')&&u.sd<0)return fault('sd','sd');
  return list.slice(1).some((k,i)=>list[0]==='minimum'&&!(u[list[i]]<=u[k]))?fault('order',...list):null;
}
// Every distribution of a data set that cannot be used, with the place it stands in.
export function uncertaintyFaults(o){
  const found=[],look=(x,at)=>{const f=uncertaintyFault(x?.uncertainty);if(f)found.push({at:at||'?',...f});},all=(list,name)=>{for(const x of Array.isArray(list)?list:[])look(x,name(x));};
  if(o['@type']==='Parameter'){if(o.isInputParameter!==false)look(o,o.name);return found;}
  all(o.exchanges,e=>e.flow?.name);all(o.impactFactors,f=>f.flow?.name);all(o.parameters?.filter?.(p=>p.isInputParameter!==false),p=>p.name);
  for(const s of o.parameterSets||[])all(s.parameters,p=>(s.name||'?')+' / '+p.name);
  return found;
}
export function checkUncertainty(x,what){
  const f=uncertaintyFault(x.uncertainty);if(!f)return;
  if(f.reason==='unknown'){delete x.uncertainty;return;}
  throw invalid({number:'The uncertainty of '+what+' needs a number',geomSd:'The uncertainty of '+what+' needs a positive geometric standard deviation',sd:'The uncertainty of '+what+' needs a standard deviation of 0 or more',order:'The limits of the uncertainty of '+what+' are in the wrong order'}[f.reason]);
}
export function checkParameters(list=[]){
  for(const p of list){
    if(!nameKey(p.name))throw invalid('Parameter name "'+(p.name||'')+'" may only hold letters, digits and _');
    if(p.isInputParameter===false)delete p.uncertainty;else checkUncertainty(p,'"'+p.name+'"');
  }
  unique(list,p=>p.name.toLowerCase(),'Parameter');
}
const groupOf=(store,property)=>store.get('UnitGroup',store.get('FlowProperty',property)?.unitGroup?.['@id']);
const flowsWith=(store,property)=>[...store.holding(property,'Flow')].map(r=>JSON.parse(r.json)).filter(f=>f.flowProperties?.some(p=>p.flowProperty?.['@id']===property));
const propertiesOf=(store,group)=>store.all('FlowProperty').filter(p=>p.unitGroup?.['@id']===group);

// A score list such as (1;3;n.a.) must fit its data quality system.
export function checkEntry(system,entry,what){
  if(!entry||!system)return;
  const scores=/^\((.*)\)$/.exec(entry)?.[1].split(';').map(s=>s.trim());
  const count=system.indicators?.[0]?.scores?.length||0;
  if(!scores||scores.length!==(system.indicators||[]).length||scores.some(s=>s!=='n.a.'&&!(Number.isInteger(+s)&&+s>=1&&+s<=count)))throw invalid('The data quality of '+what+' does not fit "'+system.name+'"');
}
// Everything around the exchanges of a process. The exchanges themselves are checked in operations.mjs.
export function checkProcessDetails(store,o){
  const system=k=>o[k]?.['@id']?store.need('DQSystem',o[k]['@id']):(delete o[k],null);
  const own=system('dqSystem'),flows=system('exchangeDqSystem');system('socialDqSystem');
  if(!own)delete o.dqEntry;checkEntry(own,o.dqEntry,'the process');
  for(const e of o.exchanges||[]){
    const what='"'+(e.flow?.name||'?')+'"';
    checkUncertainty(e,what);
    checkEntry(flows,e.dqEntry,what);
    if(e.baseUncertainty!==undefined&&e.baseUncertainty!==null&&!(e.baseUncertainty>=1))throw invalid('The base uncertainty of '+what+' must be 1 or more');
    if(e.costValue!==undefined&&e.costValue!==null||e.costFormula){
      if(!e.costFormula)finite(e.costValue,'The price of '+what);
      if(!e.currency?.['@id'])throw invalid('Choose a currency for the price of '+what);
      store.need('Currency',e.currency['@id']);
    }
  }
  const doc=o.processDocumentation;
  if(doc?.validFrom&&doc?.validUntil&&doc.validFrom>doc.validUntil)throw invalid('The time period of the process ends before it starts');
  unique(o.socialAspects||[],a=>store.need('SocialIndicator',a.socialIndicator?.['@id'])['@id'],'Social indicator');
  for(const a of o.socialAspects||[])if(a.activityValue!==undefined&&a.activityValue!==null)finite(a.activityValue,'The activity value of "'+(a.socialIndicator?.name||'?')+'"');
}
export function checkFlow(store,o,old){
  checkComposition(o);
  const list=o.flowProperties||[];
  unique(list,p=>p.flowProperty['@id'],'Flow property');
  if(list.find(p=>p.isRefFlowProperty).conversionFactor!==1)throw invalid('The conversion factor of the reference property must be 1');
  const gone=(old?.flowProperties||[]).map(p=>p.flowProperty?.['@id']).filter(id=>!list.some(p=>p.flowProperty['@id']===id));
  if(!gone.length)return;
  for(const u of store.usedBy('Flow',o['@id'],1e6)){
    const x=store.get(u.type,u.id);
    if([...x.exchanges||[],...x.impactFactors||[]].some(e=>e.flow?.['@id']===o['@id']&&gone.includes(e.flowProperty?.['@id'])))throw invalid('A removed flow property is still used by '+u.name);
  }
}

export const checks={
  UnitGroup(store,o,old){
    const units=o.units||[],main=units.filter(u=>u.isRefUnit);
    if(main.length!==1)throw invalid('A unit group needs one reference unit');
    for(const u of units){
      u['@type']='Unit';u.name=text(u.name);
      if(!u.name)throw invalid('A unit needs a name');
      if(!/^[\w.:-]{1,128}$/.test(u['@id']||''))throw invalid('Unit "'+u.name+'" has no valid ID');
      positive(u.conversionFactor,'The conversion factor of "'+u.name+'"');
    }
    unique(units,u=>u.name,'Unit');unique(units,u=>u['@id'],'Unit');
    if(main[0].conversionFactor!==1)throw invalid('The conversion factor of the reference unit must be 1');
    if(o.defaultFlowProperty?.['@id']){
      const p=store.need('FlowProperty',o.defaultFlowProperty['@id']);
      if(p.unitGroup?.['@id']!==o['@id'])throw invalid('"'+p.name+'" does not use this unit group');
    }else delete o.defaultFlowProperty;
    if(!old)return;
    for(const u of old.units||[])if(!units.some(x=>x['@id']===u['@id'])){
      const users=store.usedBy('UnitGroup',u['@id'],5).filter(x=>x.id!==o['@id']);
      if(users.length)throw invalid('Unit "'+u.name+'" is still used by '+users[0].name);
    }
    // The factors between two quantities of a flow count in reference units, so a new reference unit would change them without a word.
    if(old.units?.find(u=>u.isRefUnit)?.['@id']!==main[0]['@id'])for(const p of propertiesOf(store,o['@id'])){
      const f=flowsWith(store,p['@id']).find(f=>f.flowProperties.length>1);
      if(f)throw invalid('The reference unit cannot change: "'+f.name+'" converts '+p.name+' into another quantity');
    }
  },
  FlowProperty(store,o,old){
    store.need('UnitGroup',o.unitGroup?.['@id']);
    if(!['PHYSICAL_QUANTITY','ECONOMIC_QUANTITY'].includes(o.flowPropertyType))o.flowPropertyType='PHYSICAL_QUANTITY';
    if(old&&old.unitGroup?.['@id']!==o.unitGroup['@id']&&store.usedBy('FlowProperty',o['@id'],2).some(u=>u.type!=='UnitGroup'))throw invalid('The unit group of a flow property in use cannot change');
  },
  Source(store,o){if(o.year!==undefined&&o.year!==null&&!Number.isInteger(o.year))throw invalid('The year needs a whole number');if(o.url&&!/^https?:\/\//i.test(o.url)&&/^[a-z][\w+.-]*:/i.test(o.url))throw invalid('The link must start with http:// or https://');},
  Actor(){},
  Location(store,o,old){
    o.code=text(o.code,40);
    if(!o.code&&(!old||old.code))throw invalid('A location needs a code');
    if(o.code!==old?.code&&store.list('Location').some(l=>l.id!==o['@id']&&l.code===o.code))throw invalid('Another location has the code "'+o.code+'"');
    for(const [k,limit] of [['latitude',90],['longitude',180]])if(o[k]!==undefined&&o[k]!==null&&!(Math.abs(finite(o[k],'The '+k))<=limit))throw invalid('The '+k+' must lie between -'+limit+' and '+limit);
  },
  Currency(store,o){
    o.code=text(o.code,20);if(!o.code)throw invalid('A currency needs a code');
    positive(o.conversionFactor,'The conversion factor');
    const all=store.all('Currency').filter(c=>c['@id']!==o['@id']),main=all.find(c=>c.refCurrency?.['@id']===c['@id'])||all.find(c=>c.refCurrency)?.refCurrency;
    if(!main)o.conversionFactor=1;
    o.refCurrency=main?{'@type':'Currency','@id':main['@id'],name:main.name}:{'@type':'Currency','@id':o['@id'],name:o.name};
  },
  DQSystem(store,o,old){
    const list=o.indicators||[];if(!list.length)throw invalid('A data quality system needs an indicator');
    const count=list[0].scores?.length||0;if(!count)throw invalid('A data quality system needs scores');
    list.sort((a,b)=>a.position-b.position).forEach((x,i)=>{
      x.position=i+1;x.name=text(x.name);if(!x.name)throw invalid('An indicator needs a name');
      if(x.scores?.length!==count)throw invalid('Every indicator needs the same number of scores');
      x.scores.sort((a,b)=>a.position-b.position).forEach((s,j)=>{s.position=j+1;if(o.hasUncertainties&&!(s.uncertainty>=1))throw invalid('The uncertainty factors of "'+x.name+'" must be 1 or more');});
    });
    if(old&&((old.indicators||[]).length!==list.length||(old.indicators?.[0]?.scores?.length||0)!==count)&&store.usedBy('DQSystem',o['@id'],1).length)throw invalid('The number of indicators and scores of a system in use cannot change');
  },
  // A stored result: one product, and the impacts and flows that belong to it.
  Result(store,o){
    if(!o.productSystem?.['@id'])delete o.productSystem;if(!o.impactMethod?.['@id'])delete o.impactMethod;
    unique(o.impactResults??=[],r=>{const c=store.need('ImpactCategory',r.indicator?.['@id']);finite(r.amount,'The value of "'+c.name+'"');return c['@id'];},'Impact category');
    const main=(o.flowResults??=[]).filter(f=>f.isRefFlow);if(main.length!==1)throw invalid('A result needs one product');
    for(const f of o.flowResults){
      const flow=store.need('Flow',f.flow?.['@id']);finite(f.amount,'The amount of "'+flow.name+'"');const property=f.flowProperty?.['@id']||flow.flowProperties?.find(p=>p.isRefFlowProperty)?.flowProperty?.['@id'];
      if(!flow.flowProperties?.some(p=>p.flowProperty?.['@id']===property)||f.unit&&!groupOf(store,property)?.units?.some(u=>u['@id']===f.unit['@id']))throw invalid('Choose a unit that fits "'+flow.name+'"');
    }
    if(!(main[0].amount>0))throw invalid('The amount of the product must be positive');if(store.get('Flow',main[0].flow['@id']).flowType==='ELEMENTARY_FLOW')throw invalid('The product of a result cannot be an elementary flow');
  },
  Epd(store,o){
    for(const k of ['manufacturer','verifier','pcr','programOperator','location','originalEpd','dataGenerator'])if(!o[k]?.['@id'])delete o[k];
    if(!Object.hasOwn(epdTypes,o.epdType||''))delete o.epdType;
    if(o.product?.flow?.['@id']){const f=store.need('Flow',o.product.flow['@id']);if(!(finite(o.product.amount,'The declared amount')>0))throw invalid('The declared amount must be positive');const p=o.product.flowProperty?.['@id'];
      if(p&&(!f.flowProperties?.some(x=>x.flowProperty?.['@id']===p)||o.product.unit&&!groupOf(store,p)?.units?.some(u=>u['@id']===o.product.unit['@id'])))throw invalid('Choose a unit that fits "'+f.name+'"');}else throw invalid('Choose the declared product');
    for(const m of o.modules??=[]){m.name=text(m.name);if(!m.name)throw invalid('A module needs a name');if(m.multiplier===undefined||m.multiplier===null)m.multiplier=1;finite(m.multiplier,'The multiplier of "'+m.name+'"');store.need('Result',m.result?.['@id']);}
    const seen=new Set();for(const m of o.modules){const k=m.name.toLowerCase()+'|'+m.result['@id'];if(seen.has(k))throw invalid('Module "'+m.name+'" is listed twice with the same result');seen.add(k);}
    for(const k of ['validFrom','validUntil'])if(!o[k])delete o[k];if(o.validFrom&&o.validUntil&&String(o.validFrom).slice(0,10)>String(o.validUntil).slice(0,10))throw invalid('The EPD ends before it is published');
  },
  SocialIndicator(store,o){
    if(!o.activityQuantity?.['@id']){delete o.activityQuantity;delete o.activityUnit;return;}
    const units=groupOf(store,store.need('FlowProperty',o.activityQuantity['@id'])['@id'])?.units||[];
    if(!units.some(u=>u['@id']===o.activityUnit?.['@id']))throw invalid('Choose a unit of the activity variable');
  },
  ImpactMethod(store,o,old){
    const list=o.impactCategories||[];
    // A file may name a category that it does not contain. That is reported in results and must not block other edits.
    for(const c of list)if(!old?.impactCategories?.some(x=>x['@id']===c?.['@id']))store.need('ImpactCategory',c?.['@id']);
    unique(list,c=>c['@id'],'Impact category');
    for(const s of o.nwSets||[]){
      s.name=text(s.name);if(!s.name)throw invalid('A normalisation and weighting set needs a name');
      s.factors=(s.factors||[]).filter(f=>list.some(c=>c['@id']===f.impactCategory?.['@id']));
      for(const f of s.factors)for(const [k,what] of [['normalisationFactor','normalisation'],['weightingFactor','weighting']]){
        if(f[k]===null||f[k]===undefined)delete f[k];else finite(f[k],'The '+what+' factor of "'+f.impactCategory.name+'"');
        if(k==='normalisationFactor'&&f[k]===0)throw invalid('A normalisation factor cannot be 0');
      }
    }
    unique(o.nwSets||[],s=>s.name,'Normalisation and weighting set');
  },
  ImpactCategory(store,o){
    if(!['INPUT','OUTPUT'].includes(o.direction))delete o.direction;
    checkParameters(o.parameters);
    const local=scope(o.parameters||[],globalScope(store)),groups=new Map();
    for(const p of o.parameters||[])p.value=local.look(p.name.toLowerCase(),p.name);
    for(const f of o.impactFactors||[]){
      const flow=store.need('Flow',f.flow?.['@id']),what='"'+flow.name+'"';
      if(f.formula?.trim())f.value=local.evaluate(f.formula);else{delete f.formula;finite(f.value,'The factor of '+what);}
      checkUncertainty(f,what);
      if(!f.unit&&!f.flowProperty)continue;
      const main=(flow.flowProperties||[]).find(p=>p.isRefFlowProperty)||flow.flowProperties?.[0],property=f.flowProperty?.['@id']||main?.flowProperty?.['@id'];
      if(!groups.has(property))groups.set(property,groupOf(store,property));
      if(!flow.flowProperties?.some(p=>p.flowProperty?.['@id']===property)||f.unit&&!groups.get(property)?.units?.some(u=>u['@id']===f.unit['@id']))throw invalid('Choose a unit that fits '+what);
    }
  }
};
