// Writes an openLCA library, reads it back, and reads databases and packages that use it. Usage, after "npm run converter": node test/formats/library.mjs
import {mkdtempSync,mkdirSync,writeFileSync,readdirSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import JSZip from 'jszip';import {startServer} from '../../src/server.mjs';import {client} from './client.mjs';import {converter} from '../../src/files/converter.mjs';
if(!converter())throw Error('Build the converter first: npm run converter');
const dir=mkdtempSync(path.join(tmpdir(),'lca-library-')),app=await startServer({dir}),{api,send,take}=client(app),file=(n,d)=>{writeFileSync(path.join(dir,n),d);return path.join(dir,n);};
const find=async(type,query)=>(await api('get',{type,id:(await api('list',{type,query}))[0].id})).object,ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name});
const total=async(id,amount=3)=>(await api('calculate',{target:{type:'Process',id},method:'demo-indicators',amount})).impacts.map(i=>i.amount),close=(a,b)=>a.forEach((x,i)=>assert.ok(Math.abs(x-b[i])<=1e-9*Math.abs(x),x+' became '+b[i]));
try{
  await api('db.create',{name:'Demo data',content:'demo'});
  // One process with two products, so that the allocation is in the library too.
  const soda=await find('Process','Soda ash production'),acid=await find('Flow','Sulfuric acid'),main=soda.exchanges.find(e=>e.isQuantitativeReference),salt={...structuredClone(acid),'@id':'salt',name:'Salt'},made={...structuredClone(acid),name:'Salt',category:'Demo'};delete made['@id'];Object.assign(made,(await api('save',{object:made})).object);
  soda.exchanges.push({...structuredClone(main),internalId:90,isQuantitativeReference:false,amount:.5,flow:{...ref(made),flowType:'PRODUCT_FLOW'},flowProperty:made.flowProperties[0].flowProperty});delete soda.exchanges.at(-1).unit;soda.exchanges.at(-1).unit=soda.exchanges.find(x=>x.flowProperty['@id']===made.flowProperties[0].flowProperty['@id']).unit;
  soda.defaultAllocationMethod='PHYSICAL_ALLOCATION';soda.allocationFactors=[[main.flow,.7],[made,.3]].map(([f,value])=>({allocationType:'PHYSICAL_ALLOCATION',product:{...ref(f),'@type':'Flow'},value}));await api('save',{object:soda});
  const all=await api('list',{type:'Process'}),before=new Map();for(const p of all)before.set(p.id,await total(p.id));
  const zip=file('Demo data.zip',await take('library')),names=Object.keys((await JSZip.loadAsync(await (await import('node:fs/promises')).readFile(zip))).files);assert.ok(names.includes('meta.zip')&&names.some(n=>/^A\./.test(n)));
  const r=await send([zip]);assert.equal(r.found,'library');assert.notEqual((await api('state')).database,'Demo data');assert.equal((await api('list',{type:'Process'})).length,all.length);
  for(const p of all)close(before.get(p.id),await total(p.id));
  // An own process that takes from the library, as a package and as a database.
  const power=await find('Process','Electricity production'),e=power.exchanges.find(x=>x.isQuantitativeReference),flow={...structuredClone(salt),'@id':'own-flow',name:'Own product'},own={'@type':'Process','@id':'own',name:'Own',processType:'UNIT_PROCESS',exchanges:[{...structuredClone(main),internalId:1,isQuantitativeReference:true,isInput:false,amount:1,flow:ref(flow),flowProperty:flow.flowProperties[0].flowProperty,unit:main.unit},{...structuredClone(e),internalId:2,isQuantitativeReference:false,isInput:true,amount:5,defaultProvider:ref(power)}]};
  delete flow.location;const z=new JSZip();z.file('openlca.json','{"schemaVersion":2}').file('flows/own-flow.json',JSON.stringify(flow)).file('processes/own.json',JSON.stringify(own));const model=file('model.zip',await z.generateAsync({type:'nodebuffer'}));z.file('openlca.json','{"schemaVersion":2,"libraries":[{"id":"Demo data"}]}');const linked=file('linked.zip',await z.generateAsync({type:'nodebuffer'}));
  const wanted=(await total(power['@id'],5*e.amount/e.amount)).map(x=>x);
  await assert.rejects(send([linked]),/Choose the library packages/);await send([linked,zip]);close(wanted,await total('own',1));
  const cache=fileURLToPath(new URL('../../converter/cache/',import.meta.url)),jdk=readdirSync(cache).find(n=>/^jdk_[^.]*(\.\d+)*_\d$/.test(n)),java=path.join(cache,jdk,readdirSync(path.join(cache,jdk))[0],'bin','java'),work=path.join(dir,'work');mkdirSync(work);
  execFileSync(java,['-cp',path.join(cache,'lib','*'),fileURLToPath(new URL('Linked.java',import.meta.url)),zip,model,work,path.join(dir,'linked.zolca')],{stdio:'inherit',cwd:work});
  await assert.rejects(send([path.join(dir,'linked.zolca')]),/uses the openLCA library Demo data\. Choose/);await send([path.join(dir,'linked.zolca'),zip]);close(wanted,await total('own',1));for(const p of all)close(before.get(p.id),await total(p.id));assert.equal((await api('list',{type:'Process'})).length,all.length+1);
  console.log('Libraries work: '+all.length+' processes with the same results');
}finally{app.close();}
