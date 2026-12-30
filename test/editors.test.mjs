import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {readSheet} from '../src/files/sheet.mjs';
import {evidenceText} from '../src/core/manage.mjs';
import {lookUp} from '../src/bridge/pubchem.mjs';

async function setup(t,content='demo'){
  const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-edit-'))});t.after(()=>app.close());
  const post=async(p,body,headers={})=>{const r=await fetch('http://127.0.0.1:'+app.port+p,{method:'POST',headers:{'X-Key':app.secret,...headers},body}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  const api=(m,a={})=>post('/api/'+m,JSON.stringify(a));await api('db.create',{name:'d',content});
  const find=async(type,name)=>{const row=(await api('list',{type})).find(x=>x.name===name);return row&&(await api('get',{type,id:row.id})).object;};
  const save=async object=>(await api('save',{object,...(object['@id']&&{lastChange:object.lastChange||''})})).object;
  const ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name});
  return {app,post,api,find,save,ref};
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' ≠ '+b);

test('unit groups keep one reference unit, and units in use stay',async t=>{
  const {api,find,save,ref}=await setup(t);
  const g=await save({'@type':'UnitGroup',name:'Units of pressure',units:[{'@id':'pa',name:'Pa',isRefUnit:true,conversionFactor:1},{'@id':'bar',name:'bar',conversionFactor:1e5}]});
  const p=await save({'@type':'FlowProperty',name:'Pressure',unitGroup:ref(g)});assert.equal(p.flowPropertyType,'PHYSICAL_QUANTITY');
  await assert.rejects(save({...g,units:[...g.units,{'@id':'x',name:'bar',conversionFactor:2}]}),/listed twice/);
  await assert.rejects(save({...g,units:[{...g.units[0],isRefUnit:false},g.units[1]]}),/one reference unit/);
  const mass=await find('UnitGroup','Units of mass'),kg=mass.units.find(u=>u.isRefUnit);
  await assert.rejects(save({...mass,units:mass.units.filter(u=>u!==kg).map((u,i)=>({...u,conversionFactor:1,isRefUnit:!i}))}),/still used/);
  await assert.rejects(api('remove',{type:'UnitGroup',id:g['@id']}),/Still used/);
});
test('a new reference unit or place code shows in the lists, and undo brings the old one back',async t=>{
  const {api,find,save}=await setup(t),g=await find('UnitGroup','Units of energy'),mj=g.units.find(u=>u.isRefUnit),kwh=g.units.find(u=>u.name==='kWh'),by=kwh.conversionFactor;
  const unit=async()=>(await api('list',{type:'Flow',query:'Electricity'}))[0].unit;assert.equal(await unit(),mj.name);
  for(const u of g.units){u.conversionFactor=u===kwh?1:u.conversionFactor/by;delete u.isRefUnit;}kwh.isRefUnit=true;
  const {batch}=await api('save',{object:g,lastChange:g.lastChange||''});assert.equal(await unit(),'kWh');
  await api('undo',{batch});assert.equal(await unit(),mj.name);
  const cn=await find('Location','CN');await save({...cn,code:'CHN'});assert.equal((await api('list',{type:'Process'}))[0].location,'CHN');
});
test('a flow converts between properties, and a property in use cannot be removed',async t=>{
  const {api,find,save,ref}=await setup(t),volume=await find('FlowProperty','Volume'),mass=await find('FlowProperty','Mass');
  let f=await find('Flow','Sulfuric acid');f.flowProperties.push({flowProperty:ref(volume),conversionFactor:1/1840});f=await save(f);
  const list=await api('units',{flow:f['@id']}),m3=list.find(u=>u.unit.name==='m3');assert(m3);
  const target={type:'Process',id:(await find('Process','Sulfuric acid production'))['@id']},total=async()=>(await api('calculate',{target,method:'demo-indicators',amount:1})).impacts[0].amount;
  const p=await find('Process','Sulfuric acid production'),e=p.exchanges.find(e=>e.isQuantitativeReference),before=await total();
  Object.assign(e,{amount:1/1840,unit:m3.unit,flowProperty:m3.flowProperty});await save(p);near(await total(),before);
  await assert.rejects(save({...f,flowProperties:f.flowProperties.filter(x=>x.flowProperty.name==='Mass')}),/still used/);
  await assert.rejects(save({...f,flowProperties:[...f.flowProperties,{flowProperty:ref(mass),conversionFactor:1}]}),/listed twice/);
});
test('currencies share one reference, and prices need a currency',async t=>{
  const {api,find,save,ref}=await setup(t),eur=await save({'@type':'Currency',name:'Euro',code:'EUR',conversionFactor:7}),cny=await save({'@type':'Currency',name:'Yuan',code:'CNY',conversionFactor:.125});
  assert.equal(eur.conversionFactor,1);assert.equal(cny.refCurrency['@id'],eur['@id']);
  await api('currency.reference',{id:cny['@id']});assert.equal((await find('Currency','Euro')).conversionFactor,8);assert.equal((await find('Currency','Yuan')).conversionFactor,1);
  const p=await find('Process','Soda ash production');p.exchanges[0].costFormula='2*3';await assert.rejects(save(p),/currency/);
  p.exchanges[0].currency=ref(eur);assert.equal((await save(p)).exchanges[0].costValue,6);
});
test('allocation factors follow a quantity, prices or a formula',async t=>{
  const {api,find,save,ref}=await setup(t),eur=await save({'@type':'Currency',name:'Euro',code:'EUR',conversionFactor:1}),acid=await find('Flow','Sulfuric acid'),mass=await find('FlowProperty','Mass');
  let p=await find('Process','Soda ash production');const main=p.exchanges.find(e=>e.isQuantitativeReference);
  p.exchanges.push({...main,internalId:99,isQuantitativeReference:false,amount:3,flow:ref(acid)});Object.assign(main,{costValue:30,currency:ref(eur)});Object.assign(p.exchanges.at(-1),{costValue:10,currency:ref(eur)});
  assert.deepEqual((await api('allocation.options',{object:p})).map(x=>x.name),['Mass']);
  assert.deepEqual((await api('allocation.calculate',{object:p,method:'PHYSICAL_ALLOCATION',property:mass['@id']})).map(f=>f.value),[.25,.75]);
  assert.deepEqual((await api('allocation.calculate',{object:p,method:'ECONOMIC_ALLOCATION',costs:true})).map(f=>f.value),[.75,.25]);
  assert.equal((await api('allocation.calculate',{object:p,method:'CAUSAL_ALLOCATION',property:mass['@id']})).length,2*(p.exchanges.length-2));
  p.parameters=[{name:'share',value:.4,isInputParameter:true}];p.defaultAllocationMethod='PHYSICAL_ALLOCATION';p.allocationFactors=[{allocationType:'PHYSICAL_ALLOCATION',product:ref(main.flow),formula:'share'},{allocationType:'PHYSICAL_ALLOCATION',product:ref(acid),formula:'1-share'},{allocationType:'PHYSICAL_ALLOCATION',product:{'@id':'gone'},value:1}];
  p=await save(p);assert.deepEqual(p.allocationFactors.map(f=>f.value),[.4,.6]);
  p.allocationFactors[0].formula='shar';await assert.rejects(save(p),/Unknown parameter/);
});
test('uncertainty, data quality, documentation and social aspects are checked and kept',async t=>{
  const {find,save,ref}=await setup(t);let p=await find('Process','Soda ash production');const e=p.exchanges[1];
  e.uncertainty={distributionType:'TRIANGLE_DISTRIBUTION',minimum:3,mode:2,maximum:4};await assert.rejects(save(p),/wrong order/);
  e.uncertainty={distributionType:'UNIFORM_DISTRIBUTION',minimum:'a',maximum:4};await assert.rejects(save(p),/number/);
  e.uncertainty={distributionType:'UNIFORM_DISTRIBUTION',minimum:1,maximum:4};
  const score=(position,uncertainty)=>({position,label:String(position),uncertainty}),dq=await save({'@type':'DQSystem',name:'Pedigree',hasUncertainties:true,indicators:[{name:'A',position:1,scores:[score(1,1),score(2,1.2)]},{name:'B',position:2,scores:[score(1,1),score(2,1.5)]}]});
  p.exchangeDqSystem=ref(dq);e.dqEntry='(1;3)';await assert.rejects(save(p),/does not fit/);e.dqEntry='(2;n.a.)';
  const s=await save({'@type':'SocialIndicator',name:'Fair pay'}),actor=await save({'@type':'Actor',name:'Reviewer'});
  p.socialAspects=[{socialIndicator:ref(s),riskLevel:'LOW_RISK',activityValue:2}];
  p.processDocumentation={validFrom:'2026-02-01',validUntil:'2026-01-01'};await assert.rejects(save(p),/ends before/);
  p.processDocumentation={validFrom:'2025-01-01',validUntil:'2026-01-01',reviews:[{reviewType:'Not reviewed',reviewers:[ref(actor)]}]};
  const old=p.version;await save(p);p=await find('Process',p.name);assert.notEqual(p.version,old);assert.equal(p.exchanges[1].dqEntry,'(2;n.a.)');assert.equal(p.processDocumentation.reviews[0].reviewers[0].name,'Reviewer');
  await assert.rejects(save({...dq,indicators:dq.indicators.slice(0,1)}),/in use/);
  actor.name='Dr Reviewer';await save(actor);assert.equal((await find('Process',p.name)).processDocumentation.reviews[0].reviewers[0].name,'Dr Reviewer');
});
test('impact categories take formulas, locations and uncertainty, methods take weighting',async t=>{
  const {api,find,save,ref}=await setup(t),co2=await find('Flow','Carbon dioxide, fossil'),coal=await find('Process','Heat production, gas boiler');
  let c=await save({'@type':'ImpactCategory',name:'Own',refUnit:'pt',parameters:[{name:'f',value:2,isInputParameter:true}],impactFactors:[{flow:ref(co2),formula:'f*5'}]});assert.equal(c.impactFactors[0].value,10);
  await assert.rejects(save({...c,impactFactors:[{flow:ref(co2),formula:'g'}]}),/Unknown parameter/);
  const l=(await api('units',{flow:(await find('Flow','Water, river'))['@id']}))[0];await assert.rejects(save({...c,impactFactors:[{flow:ref(co2),value:1,unit:l.unit,flowProperty:l.flowProperty}]}),/unit that fits/);
  const m=await save({'@type':'ImpactMethod',name:'Mine',impactCategories:[ref(c)],nwSets:[{'@id':'nw',name:'World',weightedScoreUnit:'pt',factors:[{impactCategory:ref(c),normalisationFactor:10,weightingFactor:.5},{impactCategory:{'@id':'other'},weightingFactor:1}]}]});
  assert.equal(m.nwSets[0].factors.length,1);await assert.rejects(save({...m,nwSets:[{name:'x',factors:[{impactCategory:ref(c),normalisationFactor:0}]}]}),/cannot be 0/);
  near((await api('calculate',{target:{type:'Process',id:coal['@id']},method:m['@id'],amount:1})).impacts[0].amount,.62);
  await assert.rejects(api('remove',{type:'ImpactCategory',id:c['@id']}),/Still used/);
});
test('copies are independent, folders move as one step',async t=>{
  const {api,find,save}=await setup(t),p=await find('Process','Hydrometallurgical battery recycling'),c=await api('copy',{type:'Process',id:p['@id']}),{object}=await api('get',{type:'Process',id:c.id});
  assert.equal(object.name,p.name+' (copy)');assert.equal(object.exchanges.length,p.exchanges.length);assert.notEqual(object.parameters[0]['@id'],p.parameters[0]['@id']);
  object.description='changed';await save(object);assert.notEqual((await find('Process',p.name)).description,'changed');
  const g=await find('UnitGroup','Units of mass'),k=(await api('get',{type:'UnitGroup',id:(await api('copy',{type:'UnitGroup',id:g['@id']})).id})).object;assert(!g.units.some(u=>k.units.some(x=>x['@id']===u['@id'])));
  await assert.rejects(api('folder.move',{type:'Process',from:'Demo',to:'Demo/x'}),/into itself/);
  const before=(await api('list',{type:'Process'})).map(r=>r.category),{batch,count}=await api('folder.move',{type:'Process',from:'Demo/Energy',to:'Power/Mix'});assert.equal(count,2);assert((await api('folders',{type:'Process'})).includes('Power/Mix'));
  await api('undo',{batch});assert.deepEqual((await api('list',{type:'Process'})).map(r=>r.category),before);
  assert((await api('usage',{type:'Flow',id:(await find('Flow','Soda ash'))['@id']})).some(u=>u.name.startsWith('Hydro')));
});
test('files stay with their source and are only given out for download',async t=>{
  const {app,post,api,save}=await setup(t),s=await save({'@type':'Source',name:'Paper',year:2024});
  await post('/attach?id='+s['@id'],'<script>1</script>',{'X-Name':encodeURIComponent('论文 1.html')});assert.equal((await api('get',{type:'Source',id:s['@id']})).file.name,'论文 1.html');
  const at='http://127.0.0.1:'+app.port+'/attached?id='+s['@id'];assert.equal((await fetch(at)).status,404);
  const r=await fetch(at+'&key='+app.secret);assert.match(r.headers.get('content-disposition'),/^attachment/);assert.equal(r.headers.get('content-type'),'application/octet-stream');assert.equal(await r.text(),'<script>1</script>');
  await assert.rejects(save({...s,url:'javascript:alert(1)'}),/http/);await api('detach',{id:s['@id']});assert.equal((await api('get',{type:'Source',id:s['@id']})).file,null);
});
test('tables are read from CSV and Excel in the usual encodings',async()=>{
  assert.deepEqual((await readSheet(Buffer.from('Flow;Amount\r\n"a;""b""";1,5\r\n')))[0].rows,[['Flow','Amount'],['a;"b"','1,5']]);
  assert.deepEqual((await readSheet(Buffer.from([0xc1,0xf7,0x2c,0xca,0xfd,0xc1,0xbf,0x0a,0x61,0x2c,0x31])))[0].rows,[['流','数量'],['a','1']]);
  const z=new JSZip();z.file('xl/workbook.xml','<workbook><sheets><sheet name="A &amp; B" sheetId="1" r:id="rId1"/></sheets></workbook>');z.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
  z.file('xl/sharedStrings.xml','<sst><si><t>Flow</t></si><si><r><t xml:space="preserve">Sulfuric </t></r><r><t>acid</t></r></si></sst>');
  z.file('xl/worksheets/sheet1.xml','<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Amount</t></is></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="2"/><c r="C3"><f>1+1</f><v>2.5E-3</v></c></row></sheetData></worksheet>');
  const [s]=await readSheet(await z.generateAsync({type:'nodebuffer'}));assert.equal(s.name,'A & B');assert.deepEqual(s.rows,[['Flow','','Amount'],[],['Sulfuric acid','',.0025]]);
  await assert.rejects(readSheet(Buffer.from('PK garbage')),/Excel/);
});
test('names of a table find their flows, others are suggested',async t=>{
  const {api}=await setup(t),r=await api('flows.match',{rows:[{name:' sulfuric ACID',input:true},{name:'Electricity medium voltage grid'},{name:'Unobtainium'}]});
  assert.equal(r[0].flow.name,'Sulfuric acid');assert.equal(r[1].flow,null);assert.equal(r[1].options[0].name,'Electricity, medium voltage');assert.deepEqual(r[2],{flow:null,options:[]});
  assert.equal(evidenceText({description:'x',evidence:{source:{name:'Li 2024'},page:'12',original:{amount:5,unit:'l',factor:1.84}}}),'x | Source: Li 2024, p. 12. Original value: 5 l × 1.84');
});
test('a PubChem answer is read without sending more than the name',async()=>{
  const asked=[],get=async url=>{asked.push(url);return {ok:true,status:200,json:async()=>url.includes('/property/')?{PropertyTable:{Properties:[{CID:1118,MolecularFormula:'H2SO4',MolecularWeight:'98.08',IUPACName:'sulfuric acid',InChIKey:'QAOWNCQODCNURD-UHFFFAOYSA-N'}]}}:{InformationList:{Information:[{Synonym:['Sulfuric acid','7664-93-9','127529-01-6x','Oil of vitriol']}]}}};};
  const r=await lookUp('sulfuric acid',get);assert.equal(r.cas,'7664-93-9');assert.equal(r.formula,'H2SO4');assert(asked.every(u=>u.startsWith('https://pubchem.ncbi.nlm.nih.gov/')));
  await assert.rejects(lookUp('x',async()=>({status:404})),/no compound/);
});
