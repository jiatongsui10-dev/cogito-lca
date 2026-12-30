// Writes data sets with every editable field to an openLCA database and reads them back with GreenDelta's library.
// Usage, after "npm run converter": node test/formats/roundtrip.mjs
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../../src/server.mjs';import {converter} from '../../src/files/converter.mjs';
if(!converter())throw Error('Build the converter first: npm run converter');
const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-round-'))}),at='http://127.0.0.1:'+app.port;
const post=async(p,body,h={})=>{const r=await fetch(at+p,{method:'POST',headers:{'X-Key':app.secret,...h},body}),d=await r.json();if(!r.ok)throw Error(d.error);return d;},api=(m,a={})=>post('/api/'+m,JSON.stringify(a));
const ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name}),find=async(type,name)=>{const row=(await api('list',{type})).find(x=>x.name===name);return (await api('get',{type,id:row.id})).object;},save=async o=>(await api('save',{object:o,...(o['@id']&&{lastChange:o.lastChange||''})})).object;
const wait=async id=>{for(;;){const j=await api('file.view',{id});if(j.state==='failed')throw Error(j.error);if(j.state==='done')return j;await new Promise(f=>setTimeout(f,150));}};
try{
  await api('db.create',{name:'a',content:'demo'});const made=[],keep=async o=>{const s=await save(o);made.push(s);return s;};
  const mass=await find('FlowProperty','Mass'),volume=await find('FlowProperty','Volume'),hours=(await api('quantities')).find(q=>q.name==='Duration'),acid=await find('Flow','Sulfuric acid');
  const source=await keep({'@type':'Source',name:'Paper',year:2024,url:'https://example.org',textReference:'A 2024',category:'Papers/New',tags:['x','y'],otherProperties:{note:'z'}}),actor=await keep({'@type':'Actor',name:'Someone',address:'Road 1',city:'Beijing',country:'CN',email:'a@example.org',telefax:'1',telephone:'2',website:'https://example.org',zipCode:'100'});
  const place=await keep({'@type':'Location',name:'Europe',code:'RER-X',latitude:50.5,longitude:10.25}),eur=await keep({'@type':'Currency',name:'Euro',code:'EUR',conversionFactor:1}),cny=await keep({'@type':'Currency',name:'Yuan',code:'CNY',conversionFactor:.125});
  const group=await keep({'@type':'UnitGroup',name:'Units of value',units:[{'@id':'u-1',name:'v',isRefUnit:true,conversionFactor:1,synonyms:['val','w']},{'@id':'u-2',name:'kv',conversionFactor:1000}]}),value=await keep({'@type':'FlowProperty',name:'Value',flowPropertyType:'ECONOMIC_QUANTITY',unitGroup:ref(group)});
  const score=(p,u)=>({position:p,label:'L'+p,description:'D'+p,uncertainty:u}),dq=await keep({'@type':'DQSystem',name:'Pedigree',hasUncertainties:true,source:ref(source),indicators:[1,2].map(i=>({name:'I'+i,position:i,scores:[score(1,1),score(2,1.5)]}))});
  const social=await keep({'@type':'SocialIndicator',name:'Pay',activityVariable:'hours',unitOfMeasurement:'%',evaluationScheme:'e',activityQuantity:{'@type':'FlowProperty','@id':hours.id,name:hours.name},activityUnit:{'@type':'Unit','@id':hours.units[0].id,name:hours.units[0].name}});
  acid.flowProperties.push({flowProperty:ref(volume),conversionFactor:.0005},{flowProperty:ref(value),conversionFactor:2});Object.assign(acid,{cas:'7664-93-9',formula:'H2SO4',synonyms:'a; b',location:ref(place),isInfrastructureFlow:true});await keep(acid);
  const p=await find('Process','Soda ash production'),main=p.exchanges.find(e=>e.isQuantitativeReference),first=p.exchanges.find(e=>!e.isQuantitativeReference);
  Object.assign(first,{uncertainty:{distributionType:'TRIANGLE_DISTRIBUTION',minimum:1,mode:2,maximum:4},costFormula:'2*3',currency:ref(cny),dqEntry:'(1;2)',baseUncertainty:1.05,location:ref(place),evidence:{source:ref(source),page:'12'}});
  p.exchanges.push({...structuredClone(main),internalId:50,isQuantitativeReference:false,flow:{...ref(acid),flowType:'PRODUCT_FLOW'},costValue:4,currency:ref(eur)});
  p.parameters=[{'@type':'Parameter','@id':'par-1',name:'s',value:.4,isInputParameter:true,parameterScope:'PROCESS_SCOPE',uncertainty:{distributionType:'NORMAL_DISTRIBUTION',mean:.4,sd:.1}}];
  p.defaultAllocationMethod='CAUSAL_ALLOCATION';p.allocationFactors=[[main.flow,'s'],[acid,'1-s']].flatMap(([f,formula])=>[{allocationType:'PHYSICAL_ALLOCATION',product:ref({...f,'@type':'Flow'}),formula},{allocationType:'CAUSAL_ALLOCATION',product:ref({...f,'@type':'Flow'}),exchange:{internalId:first.internalId},value:.5}]);
  Object.assign(p,{location:ref(place),dqSystem:ref(dq),dqEntry:'(2;n.a.)',exchangeDqSystem:ref(dq),socialDqSystem:ref(dq),isInfrastructureProcess:true,socialAspects:[{socialIndicator:ref(social),riskLevel:'VERY_HIGH_RISK',rawAmount:'5',activityValue:3,quality:'(1;1)',comment:'c',source:ref(source)}]});
  p.processDocumentation={validFrom:'2025-01-01',validUntil:'2026-06-30',...Object.fromEntries(['timeDescription','geographyDescription','technologyDescription','inventoryMethodDescription','modelingConstantsDescription','completenessDescription','dataSelectionDescription','dataTreatmentDescription','samplingDescription','dataCollectionDescription','useAdvice','projectDescription','intendedApplication','restrictionsDescription'].map(k=>[k,'text '+k])),
    sources:[ref(source)],dataSetOwner:ref(actor),dataGenerator:ref(actor),dataDocumentor:ref(actor),publication:ref(source),creationDate:'2026-01-02',isCopyrightProtected:true,flowCompleteness:[{aspect:'Climate change',value:'All relevant flows quantified'}],
    reviews:[{reviewType:'Independent external review',details:'d',report:ref(source),reviewers:[ref(actor)],scopes:[{name:'Raw data',methods:['Mass balance']}],assessment:[{aspect:'Overall quality',value:'Good'}]}],complianceDeclarations:[{system:ref(source),comment:'c',aspects:[{aspect:'Overall compliance',value:'Fully compliant'}]}]};
  await keep(p);
  const unit=(await api('units',{flow:main.flow['@id']}))[1],cat=await keep({'@type':'ImpactCategory',name:'Own',code:'O',refUnit:'pt',direction:'INPUT',source:ref(source),parameters:[{'@type':'Parameter','@id':'par-2',name:'f',value:3,isInputParameter:true,parameterScope:'IMPACT_SCOPE'}],impactFactors:[{flow:ref({...main.flow,'@type':'Flow'}),formula:'f*2',unit:unit.unit,flowProperty:unit.flowProperty,location:ref(place),uncertainty:{distributionType:'LOG_NORMAL_DISTRIBUTION',geomMean:6,geomSd:1.2}}]});
  await keep({'@type':'ImpactMethod',name:'Mine',code:'M',source:ref(source),impactCategories:[ref(cat)],nwSets:[{'@type':'NwSet','@id':'nw-1',name:'World',weightedScoreUnit:'pt',factors:[{impactCategory:ref(cat),normalisationFactor:10,weightingFactor:.5}]}]});
  const {id}=await api('file.export',{format:'zolca'});await wait(id);const file=Buffer.from(await (await fetch(at+'/download?id='+id)).arrayBuffer());
  const job=await api('file.start');await post('/file?id='+job.id,file,{'X-Name':'b.zolca'});await api('file.open',{id:job.id});await wait(job.id);
  // openLCA 2.7.1 loses the source of an impact method when it reads a file, so that field is not compared.
  delete made.at(-1).source;
  // Everything that was written must be there again. openLCA adds fields of its own and orders some lists differently.
  const lost=[],key=x=>JSON.stringify([x?.['@id'],x?.internalId,x?.aspect,x?.allocationType,x?.product?.['@id'],x?.exchange?.internalId,x?.name,x?.flowProperty?.['@id'],x?.position]);
  const compare=(a,b,where)=>{
    if(a===undefined||a===null||a===''||a===false||Array.isArray(a)&&!a.length)return;
    if(Array.isArray(a)){if(!Array.isArray(b)||a.length!==b.length)return lost.push(where+' has another length');const B=b.map(x=>typeof x==='object'?[key(x),x]:[x,x]);a.forEach((x,i)=>{const k=typeof x==='object'?key(x):x,hit=B.find(y=>y[0]===k);compare(x,hit?hit[1]:b[i],where+'['+i+']');});return;}
    if(typeof a==='object'){for(const [k,v] of Object.entries(a))if(!['lastChange','version','@type','evidence','lastInternalId','flowType','refUnit'].includes(k)||k==='refUnit'&&!a['@type'])compare(v,b?.[k],where+'.'+k);return;}
    if(typeof a==='number'?!(Math.abs(a-b)<1e-12*Math.max(1,Math.abs(a))):a!==b&&!(typeof b==='string'&&b.startsWith(a)))lost.push(where+': '+JSON.stringify(a)+' became '+JSON.stringify(b));
  };
  for(const o of made){const back=(await api('get',{type:o['@type'],id:o['@id']})).object;compare(o,back,o['@type']+' '+o.name);if(o===made.at(-3)){const e=back.exchanges.find(e=>e.internalId===first.internalId);assert.match(e.description,/Source: Paper, p\. 12/);}}
  console.log(made.length+' data sets compared, '+lost.length+' differences');for(const l of lost)console.log('  '+l);process.exitCode=lost.length?1:0;
}finally{app.close();}
