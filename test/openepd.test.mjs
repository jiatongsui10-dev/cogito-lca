import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {methodOf,pair,unitFactor} from '../src/core/openepd.mjs';

const m=(mean,unit)=>({mean,unit}),file={doctype:'openEPD',openepd_version:'0.1',id:'EC3TEST1',product_name:'Cement CEM I',product_description:'Grey',declared_unit:{qty:1,unit:'t'},kg_per_declared_unit:{qty:1000,unit:'kg'},date_of_issue:'2024-02-24T00:00:00Z',valid_until:'2029-02-24T00:00:00Z',
  product_classes:{'io.cqd.ec3':'ConstructionMaterials >> Cement'},manufacturer:{web_domain:'maker.example',name:'Maker'},program_operator:{name:'Operator'},program_operator_doc_id:'EPD-1',pcr:{name:'PCR cement'},
  impacts:{'EF 3.1':{gwp:{A1A2A3:m(850,'kgCO2e'),A4:m(12,'kgCO2e'),C_scenarios:[]},'ep-fresh':{A1A2A3:m(.3066,'kgPO4e')},bcrp:{A1A2A3:m(-3,'kgCO2')}},'TRACI 2.1':{gwp:{A1A2A3:m(840,'kgCO2e')}}},resource_uses:{RPRe:{A1A2A3:m(500,'MJ')}},output_flows:{hwd:{A1A2A3:m(.1,'kg')}}};
async function setup(t){
  const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-oe-'))});t.after(()=>app.close());
  const api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};await api('db.create',{name:'d',content:'demo'});
  return {api,get:async(type,id)=>(await api('get',{type,id})).object};
}
test('names of methods, categories and units',()=>{
  for(const [name,want] of [['EF 3.1 EN15804','EF 3.1'],['Environmental Footprint v3.0 (adapted)','EF 3.0'],['EN 15804 + A2','EF 3.0'],['TRACI 2.1','TRACI 2.1'],['ReCiPe 2016 v1.03, midpoint (H)','ReCiPe 2016'],['CML-IA baseline','Unknown LCIA'],['IPCC 2021 AR6','IPCC AR6'],['My method','Unknown LCIA']])assert.equal(methodOf(name),want,name);
  const list=[['Climate change','kg CO2 eq','gwp'],['Climate change - Biogenic','kg CO2 eq','gwp-biogenic'],['Climate change - Fossil','kg CO2-Eq','gwp-fossil'],['Climate change - Land use and LU change','kg CO2 eq','gwp-luluc'],['Ozone depletion','kg CFC11 eq','odp'],['Acidification','mol H+ eq','ap'],['Eutrophication, freshwater','kg P eq','ep-fresh'],['Eutrophication, marine','kg N eq','ep-marine'],['Eutrophication, terrestrial','mol N eq','ep-terr'],['Photochemical ozone formation','kg NMVOC eq','pocp'],['Resource use, minerals and metals','kg Sb eq','ADP-mineral'],['Resource use, fossils','MJ','ADP-fossil'],['Water use','m3 depriv.','WDP'],['Particulate matter','disease inc.','PM'],['Ionising radiation','kBq U-235 eq','IRP'],['Ecotoxicity, freshwater','CTUe','ETP-fw'],['Human toxicity, cancer','CTUh','HTP-c'],['Human toxicity, non-cancer','CTUh','HTP-nc'],['Land use','Pt','SQP'],['Something else','kg',undefined]];
  const got=pair(list.map(([name,refUnit],i)=>({'@id':String(i),name,refUnit})));list.forEach(([name,,want],i)=>assert.equal(got.get(String(i)),want,name));
  assert.equal(unitFactor('kg SO2 eq','kgCO2e'),null);assert.ok(Math.abs(unitFactor('kg P eq','kgPO4e')-3.0662)<1e-3);
});
test('an openEPD file is read with every value, and written again',async t=>{
  const {api,get}=await setup(t),text=JSON.stringify(file),r=await api('openepd.read',{text});assert.deepEqual(r.sets.map(s=>[s.method,s.rows.length]),[['EF 3.1',5],['TRACI 2.1',1]]);
  const made=await api('openepd.create',{text}),epd=await get('Epd',made.id);assert.deepEqual([epd.validFrom,epd.validUntil,epd.category,epd.registrationId,epd.manufacturer.name,epd.product.unit.name,epd.urn],['2024-02-24','2029-02-24','ConstructionMaterials/Cement','EPD-1','Maker','t','openEPD:EC3TEST1']);
  assert.deepEqual(epd.modules.map(m=>m.name),['A1A2A3','A4','A1A2A3']);const flow=await get('Flow',epd.product.flow['@id']);assert.equal(flow.flowProperties.length,1);
  await assert.rejects(api('openepd.create',{text}),/already in the database/);for(const type of ['Epd','Flow','Result','ImpactCategory','ImpactMethod','Actor','Source'])for(const x of (await api('list',{type})).filter(x=>/Cement|openEPD|Maker|PCR/.test(x.name+x.category)))await get(type,x.id);
  const {table}=await api('openepd.table',{id:made.id}),w=await api('openepd.write',{id:made.id,table});assert.deepEqual(w.left,[]);assert.equal(w.doc.id,'EC3TEST1');assert.deepEqual(w.doc.kg_per_declared_unit,{qty:1000,unit:'kg'});
  const want=structuredClone(file.impacts);delete want['EF 3.1'].gwp.C_scenarios;assert.deepEqual(w.doc.impacts,want);assert.deepEqual(w.doc.resource_uses,file.resource_uses);assert.deepEqual(w.doc.output_flows,file.output_flows);assert.deepEqual(w.doc.product_classes,file.product_classes);
  if(process.env.OPENEPD_OUT)writeFileSync(process.env.OPENEPD_OUT,JSON.stringify(w.doc));
  assert.ok(epd.lastChange);await api('save',{object:epd,lastChange:epd.lastChange});await api('undo',{batch:made.batch}).catch(()=>{});
});
test('categories of the database are used where they fit',async t=>{
  const {api,get}=await setup(t),text=JSON.stringify(file),method=(await api('list',{type:'ImpactMethod'}))[0],pairs=await api('openepd.pairs',{text,set:'TRACI 2.1',method:method.id});assert.match(pairs.gwp.name,/GWP100/);
  const made=await api('openepd.create',{text,targets:{'TRACI 2.1':method.id}}),epd=await get('Epd',made.id),last=await get('Result',epd.modules[2].result['@id']);assert.equal(last.impactMethod['@id'],method.id);assert.deepEqual([last.impactResults[0].indicator['@id'],last.impactResults[0].amount],[pairs.gwp.id,840]);
  await assert.rejects(api('openepd.read',{text:'{"doctype":"x"}'}),/not an openEPD/);await assert.rejects(api('openepd.read',{text:JSON.stringify({...file,impacts:{},resource_uses:{},output_flows:{}})}),/no results/);
});
