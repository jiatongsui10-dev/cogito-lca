// Distributions that cannot be used: the editors, the check of a whole database, an import and a simulation must agree.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {Store} from '../src/core/store.mjs';import {Engine} from '../src/core/engine.mjs';import {demo} from '../src/core/sample.mjs';import {validate} from '../src/core/validate.mjs';import {checkUncertainty,uncertaintyFault} from '../src/core/checks.mjs';
import {startServer} from '../src/server.mjs';import {client} from './formats/client.mjs';
const D=(kind,o)=>({distributionType:kind+'_DISTRIBUTION',...o});
const bad=[[D('UNIFORM',{minimum:10,maximum:1}),'order','minimum, maximum','10, 1'],[D('UNIFORM',{minimum:1}),'number','maximum',''],[D('NORMAL',{mean:1,sd:-1}),'sd','sd','-1'],[D('NORMAL',{sd:1}),'number','mean',''],
  [D('LOG_NORMAL',{geomMean:1,geomSd:0}),'geomSd','geomSd','0'],[D('TRIANGLE',{minimum:1,mode:9,maximum:3}),'order','minimum, mode, maximum','1, 9, 3'],[D('TRIANGLE',{minimum:1,mode:.5,maximum:3}),'order','minimum, mode, maximum','1, 0.5, 3'],[D('NORMAL',{mean:'x',sd:1}),'number','mean','x']];
const good=[undefined,null,{},D('UNIFORM',{minimum:1,maximum:1}),D('NORMAL',{mean:-3,sd:0}),D('LOG_NORMAL',{geomMean:-2,geomSd:1.2}),D('TRIANGLE',{minimum:1,mode:1,maximum:3}),{distributionType:'NO_DISTRIBUTION'}];

test('one rule for a distribution, in the editors and in the check',()=>{
  for(const [u,reason,field,value] of bad){assert.deepEqual(uncertaintyFault(u),{reason,field,value});assert.throws(()=>checkUncertainty({uncertainty:u},'"x"'),/uncertainty of "x"/);}
  for(const u of good){const x={uncertainty:u},before=JSON.stringify(x);assert.equal(uncertaintyFault(u),null);checkUncertainty(x,'"x"');assert.equal(JSON.stringify(x),before);}
});
test('the check of a database names every place with its field, value and reason, and changes nothing',()=>{
  const s=new Store(':memory:');demo(s);assert.equal(validate(s).errors,0);const wrong=D('UNIFORM',{minimum:10,maximum:1}),odd={distributionType:'BETA_DISTRIBUTION'};
  const p=s.all('Process').find(p=>p.parameters?.length>1),c=s.all('ImpactCategory')[0],sys=s.all('ProductSystem')[0],e=p.exchanges.find(e=>!e.isQuantitativeReference);
  e.uncertainty=wrong;p.parameters[0].uncertainty=wrong;Object.assign(p.parameters[1],{isInputParameter:false,formula:'1+1',uncertainty:wrong});c.impactFactors[0].uncertainty=wrong;c.impactFactors[1].uncertainty=odd;c.parameters=[{name:'k',value:1,isInputParameter:true,uncertainty:wrong}];
  sys.parameterSets=[{name:'Low',isBaseline:true,parameters:[{name:'heat',value:1,uncertainty:wrong}]}];const g={'@type':'Parameter','@id':'g',name:'heat',value:1,isInputParameter:true,parameterScope:'GLOBAL_SCOPE',uncertainty:wrong};
  s.transaction(()=>{for(const o of [p,c,sys,g])s.write(o);});const before=s.db.prepare('SELECT json FROM objects ORDER BY id').all();
  const r=validate(s),f=r.findings.filter(f=>f.code==='uncertainty');assert.equal(r.errors,6);assert.equal(r.counts['uncertainty-kind'],1);assert.equal(r.findings.find(f=>f.code==='uncertainty-kind').level,'warning');
  assert.deepEqual(new Set(f.map(f=>f.type+' '+f.at)),new Set(['Process '+e.flow.name,'Process '+p.parameters[0].name,'ImpactCategory '+c.impactFactors[0].flow.name,'ImpactCategory k','ProductSystem Low / heat','Parameter heat']));
  for(const x of f){assert.equal(x.field,'minimum, maximum');assert.equal(x.value,'10, 1');assert.equal(x.reason,'order');}
  assert.deepEqual(s.db.prepare('SELECT json FROM objects ORDER BY id').all(),before);
});
test('a simulation names the distributions it cannot use',()=>{
  const s=new Store(':memory:');demo(s);const sys=s.all('ProductSystem')[0],target={type:'ProductSystem',id:sys['@id']},args={target,method:'demo-indicators',runs:20,seed:3};
  const p=s.get('Process',sys.refProcess['@id']),x=p.parameters[0],plain=new Engine(s).uncertainty(args);assert.equal(plain.unusable,undefined);
  x.uncertainty=D('UNIFORM',{minimum:10,maximum:1});s.transaction(()=>s.write(p));s.bump();
  const r=new Engine(s).uncertainty(args);assert.equal(r.uncertain,plain.uncertain);assert.deepEqual(r.unusable,[{owner:{type:'Process',id:p['@id'],name:p.name},at:x.name,reason:'order',field:'minimum, maximum',value:'10, 1'}]);
  assert.deepEqual(r.rows.map(r=>r.mean),plain.rows.map(r=>r.mean));
});
test('import, editor and check agree',async t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'lca-unsure-')),app=await startServer({dir});t.after(()=>app.close());const {api,send,take}=client(app);await api('db.create',{name:'d',content:'demo'});
  const p=(await api('get',{type:'Process',id:(await api('list',{type:'Process',query:'gas boiler'}))[0].id})).object,e=p.exchanges.find(e=>!e.isQuantitativeReference);e.uncertainty=D('UNIFORM',{minimum:10,maximum:1});
  await assert.rejects(api('save',{object:p}),/in the wrong order/);
  // The same value, put into a file by another program.
  const {default:JSZip}=await import('jszip'),z=await JSZip.loadAsync(await take('jsonld')),name='processes/'+p['@id']+'.json',o=JSON.parse(await z.file(name).async('string'));o.exchanges.find(x=>x.internalId===e.internalId).uncertainty=e.uncertainty;z.file(name,JSON.stringify(o));
  const file=path.join(dir,'x.zip');writeFileSync(file,await z.generateAsync({type:'nodebuffer'}));const {result}=await send([file]);
  const said=result.problems.find(([text])=>text.startsWith('Distributions with impossible values'));assert.equal(said[1],1);assert.match(said[0],new RegExp(e.flow.name+': minimum, maximum = 10, 1'));
  const {id}=await api('runs.start',{kind:'validate',args:{}});let v;do{await new Promise(f=>setTimeout(f,20));v=await api('runs.view',{id});}while(v.state==='running');assert.equal(v.result.counts.uncertainty,1);
});
