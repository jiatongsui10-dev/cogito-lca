import {randomUUID} from 'node:crypto';
import {invalid} from './errors.mjs';
import {massOf} from './epd.mjs';
import {keyOf,quantityOf} from './industry.mjs';

// Environmental product declarations as openEPD files, the format of EC3 and other databases for building materials.
const text=(v,n=255)=>typeof v==='string'?v.trim().slice(0,n):'',ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name});
export const methods=['EF 3.1','EF 3.0','EF 2.0','TRACI 2.2','TRACI 2.1','TRACI 2.0','TRACI 1.0','IPCC AR6','IPCC AR5','EN 15978:2011','CML 2016','CML 2012','CML 2007','CML 2001','CML 1992','ReCiPe 2016','ReCiPe 2008','USEtox 2.12','GWP-GHG','LIME2','Unknown LCIA'];
export function methodOf(name){
  const s=String(name||'').toLowerCase().replace(/environmental footprint/g,'ef').replace(/en ?15804.*?a2/g,m=>/\bef\b/.test(name.toLowerCase())?m:'ef 3.0');
  return methods.slice(0,-1).find(m=>{const [a,b]=m.toLowerCase().split(/ (?=\S+$)/);return b&&new RegExp('\\b'+a+'\\b').test(s)&&new RegExp('(?:\\b|v)'+b.replace('.','\\.')+'(?!\\d)').test(s);})||'Unknown LCIA';
}
// Code, name, units and names in LCA databases. The specific ones stand before the general ones.
const co2='kgCO2e',mj='MJ',kg='kg';
export const indicators=[
  ['gwp-biogenic','Global warming, biogenic',[co2],/(climate|warming|gwp).*bio/],['gwp-luluc','Global warming, land use and land use change',[co2],/(climate|warming|gwp).*(land|luluc)/],['gwp-fossil','Global warming, fossil',[co2],/(climate|warming|gwp).*fossil/],['GWP-GHG','Global warming without biogenic CO2',[co2],/gwp.?ghg/],['gwp','Global warming, total',[co2],/climate|global warming|gwp/],
  ['odp','Ozone depletion',['kgCFC11e'],/ozone.*deplet|\bodp\b/],['ap','Acidification',['molHe','kgSO2e'],/acidif|\bap\b/],['ep-fresh','Eutrophication, freshwater',['kgPO4e'],/(eutroph|\bep\b).*fresh|fresh.*eutroph/],['ep-terr','Eutrophication, terrestrial',['molNe'],/(eutroph|\bep\b).*terr|terr.*eutroph/],['ep-marine','Eutrophication, marine',['kgNe'],/(eutroph|\bep\b).*marin|marin.*eutroph/],['ep','Eutrophication',['kgNe'],/eutroph|\bep\b/],
  ['pocp','Photochemical ozone formation',['kgNMVOCe','kgO3e'],/photochem|smog|ozone.*(form|creat)|\bpocp\b/],['ADP-mineral','Use of minerals and metals',['kgSbe'],/mineral|metal|\badp.?(e|m)/],['ADP-fossil','Use of fossil resources',[mj],/(resource|deplet|adp).*fossil|fossil.*(resource|deplet|fuel)|\badpf/],['WDP','Water use',['m3AWARE'],/water|\bwdp\b/],
  ['PM','Particulate matter',['AnnualPerCapita'],/particul|\bpm\b/],['IRP','Ionising radiation',['kBqU235e'],/ioni[sz]ing|\birp\b/],['ETP-fw','Ecotoxicity, freshwater',['CTUe'],/ecotox|\betp/],['HTP-nc','Human toxicity, non-cancer',['CTUh'],/tox.*non.?c|non.?c.*tox|\bhtp.?nc/],['HTP-c','Human toxicity, cancer',['CTUh'],/tox.*canc|canc.*tox|\bhtp.?c/],['SQP','Land use, soil quality',['Point'],/land use|soil|\bsqp\b/],
  ...[['bcrp','Biogenic carbon removals, product'],['bcep','Biogenic carbon emissions, product'],['bcrk','Biogenic carbon removals, packaging'],['bcek','Biogenic carbon emissions, packaging'],['bcew','Biogenic carbon emissions, waste burnt in production'],['co2-e-calc','Emissions of calcination'],['co2-r-carb','Removals of carbonation'],['co2-nrwc','Emissions of burnt non-renewable waste'],['co2-rwc','Emissions of burnt renewable waste']].map(([c,n])=>[c,n,['kgCO2',co2],/$^/]),
  ...[['RPRe','Renewable primary energy, as energy',mj,'pere|rpre'],['RPRm','Renewable primary energy, as material',mj,'perm|rprm'],['RPRt','Renewable primary energy, total',mj,'pert|rprt'],['NRPRe','Non-renewable primary energy, as energy',mj,'penre|nrpre'],['NRPRm','Non-renewable primary energy, as material',mj,'penrm|nrprm'],['NRPRt','Non-renewable primary energy, total',mj,'penrt|nrprt'],['sm','Secondary material',kg,'sm'],['rsf','Renewable secondary fuels',mj,'rsf'],['nrsf','Non-renewable secondary fuels',mj,'nrsf'],['re','Recovered energy',mj,'re'],['fw','Net use of fresh water','m3','fw']].map(([c,n,u,p])=>[c,n,[u],new RegExp('\\b('+p+')\\b'),'resource_uses']),
  ...[['twd','Waste disposed, total',kg,'twd'],['rwd','Radioactive waste disposed',kg,'rwd'],['hwd','Hazardous waste disposed',kg,'hwd'],['nhwd','Non-hazardous waste disposed',kg,'nhwd'],['hlrw','High-level radioactive waste',kg,'hlrw'],['illrw','Intermediate and low-level radioactive waste',kg,'illrw'],['cru','Components for re-use',kg,'cru'],['mr','Materials for recycling',kg,'mr|mfr'],['mer','Materials for energy recovery',kg,'mer'],['ee','Exported electricity',mj,'eee?'],['eh','Exported heat',mj,'eh|eet']].map(([c,n,u,p])=>[c,n,[u],new RegExp('\\b('+p+')\\b'),'output_flows'])
].map(([code,name,units,match,part='impacts'])=>({code,name,units,match,part}));
const plain=u=>{
  const s=String(u||'').toLowerCase().replace(/equivalents?|equiv|eqv?/g,'e').replace(/[\s().,+²³*_-]/g,c=>c==='³'?'3':'').replace(/₂/g,'2');
  return /^m3.*(depriv|aware|worlde)/.test(s)?'m3aware':/^(disease|deaths?$)/.test(s)?'annualpercapita':/^(pt|points?|dimensionless|sqp)$/.test(s)?'point':s.startsWith('mj')?'mj':/^m3/.test(s)?'m3':s;
};
// How to turn a value in one unit into another. Phosphorus and phosphate differ by their molar masses.
export function unitFactor(from,to){const a=plain(from),b=plain(to);return a===b?1:a==='kgpe'&&b==='kgpo4e'?94.9714/30.97376:a==='kgpo4e'&&b==='kgpe'?30.97376/94.9714:null;}
const unitFor=(i,unit)=>{for(const u of i.units){const f=unitFactor(unit,u);if(f!==null)return {unit:u,factor:f};}return null;};
// Pairs impact categories of a database with openEPD indicators: by code first, then by name. Units must agree.
export function pair(categories){
  const out=new Map(),taken=new Set(),free=()=>categories.filter(c=>!out.has(c['@id'])),bind=(c,i)=>{out.set(c['@id'],i.code);taken.add(i.code);};
  for(const c of categories){const i=indicators.find(i=>i.code.toLowerCase()===String(c.code||'').trim().toLowerCase());if(i&&!taken.has(i.code)&&unitFor(i,c.refUnit))bind(c,i);}
  for(const i of indicators){if(taken.has(i.code)||i.code==='ep'&&taken.has('ep-marine'))continue;const c=free().filter(c=>unitFor(i,c.refUnit)&&(i.match.test(String(c.name).toLowerCase())||i.match.test(String(c.code||'').toLowerCase()))).sort((a,b)=>a.name.length-b.name.length)[0];if(c)bind(c,i);}
  return out;
}

// ---- Reading
export function readOpenEpd(store,input){
  let d;try{d=JSON.parse(String(input).replace(/^\ufeff/,''));}catch{}
  if(!d||typeof d!=='object'||!/^openepd$/i.test(d.doctype||'')||!text(d.product_name))throw invalid('This file is not an openEPD declaration');
  const sets=Object.entries(d.impacts||{}).map(([method,set])=>({method:text(method,100),rows:rowsOf(set,'impacts')})).filter(s=>s.method&&s.rows.length),more=[...rowsOf(d.resource_uses,'resource_uses'),...rowsOf(d.output_flows,'output_flows')];
  if(more.length){if(!sets.length)sets.push({method:'Unknown LCIA',rows:[]});sets[0].rows.push(...more);}
  if(!sets.length)throw invalid('This declaration holds no results');
  const all=store.all('ImpactMethod'),id=keyOf('openEPD',text(d.id)||JSON.stringify([d.product_name,d.date_of_issue,d.manufacturer?.name]));
  for(const s of sets){const m=s.method==='Unknown LCIA'?null:all.find(m=>text(m.code).toLowerCase()===s.method.toLowerCase())||all.find(m=>methodOf(m.name)===s.method);s.target=m?m['@id']:'';s.pairs=m?pairsFor(store,s,m['@id']):{};}
  const q=x=>x&&typeof x==='object'&&Number.isFinite(+x.qty)&&+x.qty>0?{amount:+x.qty,unit:text(x.unit,100)||'kg'}:null,declared=q(d.declared_unit)||q(d.kg_per_declared_unit);if(!declared)throw invalid('This declaration has no declared unit');
  return {id,here:!!store.get('Epd',id),name:text(d.product_name),declared,maker:text(d.manufacturer?.name),until:day(d.valid_until),methods:all.map(m=>({id:m['@id'],name:m.name})),sets};
}
const day=v=>/^\d{4}-\d\d-\d\d/.exec(typeof v==='string'?v:'')?.[0]||'';
function rowsOf(set,part){
  const out=[];
  for(const [code,scopes] of Object.entries(set&&typeof set==='object'?set:{})){
    const values={};let unit='';for(const [scope,m] of Object.entries(scopes&&typeof scopes==='object'?scopes:{}))if(m&&typeof m==='object'&&!Array.isArray(m)&&typeof m.mean==='number'){values[scope.slice(0,50)]=m.mean;const u=text(m.unit,50);if(unit&&u&&u!==unit)throw invalid('"'+code+'" has values in different units');unit||=u;}
    if(Object.keys(values).length)out.push({code:code.slice(0,50),name:indicators.find(i=>i.code.toLowerCase()===code.toLowerCase())?.name||code,unit:unit||indicators.find(i=>i.code.toLowerCase()===code.toLowerCase())?.units[0]||'',values,part});
  }
  return out;
}
export function pairsFor(store,set,method){
  const categories=(store.need('ImpactMethod',method).impactCategories||[]).map(c=>store.get('ImpactCategory',c['@id'])).filter(Boolean),by=new Map([...pair(categories)].map(([id,code])=>[code.toLowerCase(),categories.find(c=>c['@id']===id)])),out={};
  for(const r of set.rows){const c=by.get(r.code.toLowerCase())||r.code==='ep'&&by.get('ep-marine')||r.code==='ep-marine'&&by.get('ep');if(c&&unitFactor(r.unit,c.refUnit)!==null)out[r.code]={id:c['@id'],name:c.name};}
  return out;
}
// Every value of the file is kept: where the database has no matching category, one is made.
export function openEpdWrites(store,{text:input,targets={},pairs={}}){
  const d=JSON.parse(String(input).replace(/^\ufeff/,'')),r=readOpenEpd(store,input);if(r.here)throw invalid('This declaration is already in the database');
  const writes=new Map(),put=o=>{writes.set(o['@id'],{type:o['@type'],id:o['@id'],object:o});return o;},look=(type,id)=>store.get(type,id)||writes.get(id)?.object,version='01.00.000';
  const path=text(d.product_classes?.['io.cqd.ec3']||Object.values(d.product_classes||{}).find(v=>typeof v==='string'),500).split(/[\\/<>]+/).map(s=>s.trim()).filter(Boolean).join('/');
  const actor=o=>{const name=text(o?.name);if(!name)return undefined;const id=keyOf(text(o.ref)||name);return ref(look('Actor',id)||put({'@type':'Actor','@id':id,name,version,website:text(o.web_domain),description:text(o.ref)}));};
  const p=d.pcr&&text(d.pcr.name),pcrId=p&&keyOf('pcr',text(d.pcr.id)||text(d.pcr.ref)||p),pcr=p&&ref(look('Source',pcrId)||put({'@type':'Source','@id':pcrId,name:p,version,url:text(d.pcr.ref)}));
  // The product: measured in the declared unit, and in mass where the file gives one.
  const q=quantityOf(store,r.declared.unit,put),flowProperties=[{'@type':'FlowPropertyFactor',flowProperty:q.property,conversionFactor:1,isRefFlowProperty:true}],mass=+d.kg_per_declared_unit?.qty,massUnit=mass>0&&quantityOf(store,text(d.kg_per_declared_unit.unit,20)||'kg',put);
  if(massUnit&&massUnit.property['@id']!==q.property['@id'])flowProperties.push({'@type':'FlowPropertyFactor',flowProperty:massUnit.property,conversionFactor:mass*massUnit.factor/(r.declared.amount*q.factor),isRefFlowProperty:false});
  const flow=put({'@type':'Flow','@id':randomUUID(),name:r.name,category:path,version,flowType:'PRODUCT_FLOW',description:text(d.product_description,20000),flowProperties}),product={flow:{...ref(flow),flowType:'PRODUCT_FLOW'},flowProperty:q.property,unit:q.unit,amount:r.declared.amount};
  const modules=[],several=r.sets.length>1;
  for(const s of r.sets){
    const target=targets[s.method]??s.target,chosen=pairs[s.method]||(target===s.target?s.pairs:target?pairsFor(store,s,target):{});let method=target?store.need('ImpactMethod',target):null;const own=[];
    const category=row=>{
      const c=chosen[row.code]?.id&&store.need('ImpactCategory',chosen[row.code].id);if(c){const f=unitFactor(row.unit,c.refUnit);if(f===null)throw invalid('"'+c.name+'" is not measured in '+row.unit);return {c,f};}
      const id=keyOf('openEPD',s.method,row.code,row.unit),old=look('ImpactCategory',id)||put({'@type':'ImpactCategory','@id':id,name:row.name,code:row.code,refUnit:row.unit,category:'openEPD/'+s.method.replaceAll('/','|'),version,impactFactors:[]});own.push(ref(old));return {c:old,f:1};
    };
    const rows=s.rows.map(row=>({row,...category(row)}));
    if(!method){const id=keyOf('openEPD','method',s.method),old=look('ImpactMethod',id),have=new Set((old?.impactCategories||[]).map(c=>c['@id'])),list=[...old?.impactCategories||[],...own.filter(c=>!have.has(c['@id']))];method=old&&list.length===have.size?old:put({...old,'@type':'ImpactMethod','@id':id,name:s.method+' (openEPD)',code:s.method,category:'openEPD',version,impactCategories:list});}
    for(const scope of [...new Set(s.rows.flatMap(x=>Object.keys(x.values)))].sort()){
      const name=(r.name+' - '+scope+(several?' - '+s.method:'')).slice(-255),result=put({'@type':'Result','@id':randomUUID(),name,category:path,version,description:'From an openEPD file'+(text(d.id)?': '+text(d.id):''),impactMethod:ref(method),flowResults:[{...product,isInput:false,isRefFlow:true}],impactResults:rows.filter(x=>x.row.values[scope]!==undefined).map(x=>({indicator:ref(x.c),amount:x.row.values[scope]*x.f}))});
      modules.push({name:scope,multiplier:1,result:ref(result)});
    }
  }
  const put2=(k,v)=>v?{[k]:v}:{},epd=put({'@type':'Epd','@id':r.id,name:r.name,category:path,version,description:text(d.lca_discussion,20000),product,modules,...put2('urn',text(d.id)&&'openEPD:'+text(d.id)),...put2('validFrom',day(d.date_of_issue)),...put2('validUntil',day(d.valid_until)),...put2('registrationId',text(d.program_operator_doc_id)),...put2('manufacturer',actor(d.manufacturer)),...put2('verifier',actor(d.third_party_verifier)),...put2('programOperator',actor(d.program_operator)),...put2('dataGenerator',actor(d.epd_developer)),...put2('pcr',pcr)});
  return {epd,writes:[...writes.values()]};
}

// ---- Writing
export function exportTable(store,epd){
  const sets=new Map();
  for(const m of epd.modules||[]){const r=m.result?.['@id']&&store.get('Result',m.result['@id']);if(!r)continue;const id=r.impactMethod?.['@id']||'';if(!sets.has(id))sets.set(id,{id,name:r.impactMethod?.name||'',method:methods.find(x=>x.toLowerCase()===text(id&&store.get('ImpactMethod',id)?.code).toLowerCase())||methodOf(r.impactMethod?.name),categories:new Map()});
    for(const x of r.impactResults||[]){const c=x.indicator?.['@id']&&store.get('ImpactCategory',x.indicator['@id']);if(c)sets.get(id).categories.set(c['@id'],c);}}
  return [...sets.values()].map(s=>{const list=[...s.categories.values()],found=pair(list);return {id:s.id,name:s.name,method:s.method,rows:list.map(c=>({id:c['@id'],name:c.name,unit:c.refUnit||'',code:found.get(c['@id'])||'',codes:indicators.filter(i=>unitFor(i,c.refUnit)).map(i=>i.code)}))};});
}
export function toOpenEpd(store,epd,table=exportTable(store,epd)){
  const p=epd.product,get=(type,r)=>r?.['@id']?store.get(type,r['@id']):null,org=r=>{const a=get('Actor',r);return a?{name:a.name,...(a.website&&{web_domain:a.website.replace(/^https?:\/\/(www\.)?/,'').replace(/\/.*$/,'')})}:undefined;};
  if(!p?.flow?.['@id']||!(p.amount>0)||!p.unit?.name)throw invalid('The declared product needs a flow, an amount and a unit');
  const mass=massOf(store,p),pcr=get('Source',epd.pcr),flow=get('Flow',p.flow),time=v=>/^\d{4}-\d\d-\d\d/.test(v||'')?v.slice(0,10)+'T00:00:00Z':undefined,parts={impacts:{},resource_uses:{},output_flows:{}};let values=0;
  for(const s of table){
    const code=new Map(s.rows.filter(r=>r.code).map(r=>[r.id,indicators.find(i=>i.code===r.code)]));if(new Set(code.values()).size<code.size)throw invalid('Two impact categories have the same openEPD indicator');
    for(const m of epd.modules){const r=get('Result',m.result);if(!r||(r.impactMethod?.['@id']||'')!==s.id)continue;
      for(const x of r.impactResults||[]){
        const i=code.get(x.indicator?.['@id']);if(!i)continue;const u=unitFor(i,store.get('ImpactCategory',x.indicator['@id']).refUnit);if(!u)throw invalid('"'+x.indicator.name+'" is not measured in '+i.units.join(' or '));
        const at=i.part==='impacts'?(parts.impacts[s.method]??={}):parts[i.part],set=at[i.code]??={},name=/^a1\W*(to|-|a2)\W*a?3$/i.test(m.name)?'A1A2A3':m.name;set[name]={mean:(set[name]?.mean||0)+(x.amount||0)*(m.multiplier??1)*u.factor,unit:u.unit};values++;
      }}
  }
  if(!values)throw invalid('No impact category has an openEPD indicator');
  const doc={doctype:'openEPD',openepd_version:'0.1',...(/^openEPD:/.test(epd.urn||'')&&{id:epd.urn.slice(8)}),version:1,language:'en',private:true,product_name:epd.name.slice(0,200),product_description:flow?.description||undefined,lca_discussion:epd.description||undefined,date_of_issue:time(epd.validFrom),valid_until:time(epd.validUntil),declared_unit:{qty:p.amount,unit:p.unit.name},...(mass>0&&{kg_per_declared_unit:{qty:mass,unit:'kg'}}),
    ...(epd.category&&{product_classes:{'io.cqd.ec3':epd.category.split('/').join(' >> ')}}),manufacturer:org(epd.manufacturer),third_party_verifier:org(epd.verifier),program_operator:org(epd.programOperator),epd_developer:org(epd.dataGenerator),program_operator_doc_id:epd.registrationId||undefined,...(pcr&&{pcr:{name:pcr.name}}),...parts};
  return {doc:JSON.parse(JSON.stringify(doc)),left:table.flatMap(s=>s.rows.filter(r=>!r.code).map(r=>r.name)),guessed:table.some(s=>s.method==='Unknown LCIA')};
}
