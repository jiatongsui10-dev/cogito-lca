// Writes an openLCA library, reads it back, and reads databases and packages that use it. Usage, after "npm run converter": node test/formats/library.mjs
import {mkdtempSync,mkdirSync,writeFileSync,readdirSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import JSZip from 'jszip';import {startServer} from '../../src/server.mjs';import {client} from './client.mjs';import {converter} from '../../src/files/converter.mjs';
if(!converter())throw Error('Build the converter first: npm run converter');
const dir=mkdtempSync(path.join(tmpdir(),'lca-library-')),app=await startServer({dir}),{api,raw,send,take}=client(app),file=(n,d)=>{writeFileSync(path.join(dir,n),d);return path.join(dir,n);};
const find=async(type,query)=>(await api('get',{type,id:(await api('list',{type,query}))[0].id})).object,ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name});
const total=async(id,amount=3)=>(await api('calculate',{target:{type:'Process',id},method:'demo-indicators',amount})).impacts.map(i=>i.amount),close=(a,b)=>a.forEach((x,i)=>assert.ok(Math.abs(x-b[i])<=1e-9*Math.abs(x),x+' became '+b[i]));
try{
  await api('db.create',{name:'Demo data',content:'demo'});
  // One process with two products, so that the allocation is in the library too.
  const soda=await find('Process','Soda ash production'),acid=await find('Flow','Sulfuric acid'),main=soda.exchanges.find(e=>e.isQuantitativeReference),salt={...structuredClone(acid),'@id':'salt',name:'Salt'},made={...structuredClone(acid),name:'Salt',category:'Demo'};delete made['@id'];Object.assign(made,(await api('save',{object:made})).object);
  soda.exchanges.push({...structuredClone(main),internalId:90,isQuantitativeReference:false,amount:.5,flow:{...ref(made),flowType:'PRODUCT_FLOW'},flowProperty:made.flowProperties[0].flowProperty});delete soda.exchanges.at(-1).unit;soda.exchanges.at(-1).unit=soda.exchanges.find(x=>x.flowProperty['@id']===made.flowProperties[0].flowProperty['@id']).unit;
  soda.defaultAllocationMethod='PHYSICAL_ALLOCATION';soda.allocationFactors=[[main.flow,.7],[made,.3]].map(([f,value])=>({allocationType:'PHYSICAL_ALLOCATION',product:{...ref(f),'@type':'Flow'},value}));await api('save',{object:soda});
  // Known distributions of every kind: as written, in another unit, in a process that makes more than one unit, and on a factor.
  const dist=(k,o)=>({'@type':'Uncertainty',distributionType:k+'_DISTRIBUTION',...o}),kinds=[a=>dist('LOG_NORMAL',{geomMean:a,geomSd:1.3}),a=>dist('NORMAL',{mean:a,sd:Math.abs(a)*.2}),a=>dist('TRIANGLE',{minimum:a*.5,mode:a,maximum:a*2}),a=>dist('UNIFORM',{minimum:a*.9,maximum:a*1.1})];
  const drawn=new Map();let n=0;
  for(const row of await api('list',{type:'Process'})){
    const p=(await api('get',{type:'Process',id:row.id})).object,main=p.exchanges.find(e=>e.isQuantitativeReference);
    if(row.name.startsWith('Electricity'))for(const e of p.exchanges){e.amount*=40;delete e.amountFormula;}
    for(const e of p.exchanges)if(e!==main&&!(!e.isInput&&e.flow.flowType==='PRODUCT_FLOW')&&!e.amountFormula){
      const kind=n++%4;
      // Tonnes instead of kilograms: the library then holds 1000 times the number.
      if(e.unit?.name==='kg'&&n%3===0){const g=(await api('get',{type:'UnitGroup',id:(await api('get',{type:'FlowProperty',id:e.flowProperty['@id']})).object.unitGroup['@id']})).object,t=g.units.find(u=>u.conversionFactor===1000);if(t){e.unit=ref({...t,'@type':'Unit'});e.amount/=1000;}}
      e.uncertainty=kinds[kind](e.amount);drawn.set(p['@id']+'|'+e.flow['@id']+'|'+!!e.isInput,kind);
    }
    await api('save',{object:p});
  }
  const cat=(await api('get',{type:'ImpactCategory',id:'demo-gwp100'})).object;cat.impactFactors.forEach((f,i)=>{f.uncertainty=kinds[i%4](f.value);drawn.set('factor|'+f.flow['@id'],i%4);});await api('save',{object:cat});
  // Each one comes back with its centre on the value in the library and the same shape. A flow that occurs twice in a process is one value there.
  const shapes=async what=>{
    let seen=0,left=0;const near=(a,b)=>assert.ok(Math.abs(a-b)<=1e-9*Math.abs(b),what+': '+a+' is not '+b),look=(x,a,kind)=>{
      const u=x.uncertainty;if(!u){left++;return;}seen++;const want=kinds[kind](a);assert.equal(u.distributionType,want.distributionType);for(const k of Object.keys(want))if(k!=='@type'&&k!=='distributionType')near(u[k],want[k]);
    };
    for(const p of await api('list',{type:'Process'})){const o=(await api('get',{type:'Process',id:p.id})).object;for(const e of o.exchanges){const k=drawn.get(o['@id']+'|'+e.flow['@id']+'|'+!!e.isInput);if(k!==undefined)look(e,e.amount,k);}}
    for(const f of (await api('get',{type:'ImpactCategory',id:'demo-gwp100'})).object.impactFactors)look(f,f.value,drawn.get('factor|'+f.flow['@id']));
    return {seen,left};
  };
  const all=await api('list',{type:'Process'}),before=new Map();for(const p of all)before.set(p.id,await total(p.id));
  const zip=file('Demo data.zip',await take('library')),names=Object.keys((await JSZip.loadAsync(await (await import('node:fs/promises')).readFile(zip))).files);assert.ok(names.includes('meta.zip')&&names.some(n=>/^A\./.test(n)));
  const r=await send([zip]);assert.equal(r.found,'library');assert.notEqual((await api('state')).database,'Demo data');assert.equal((await api('list',{type:'Process'})).length,all.length);
  for(const p of all)close(before.get(p.id),await total(p.id));
  const count=await shapes('library alone'),[read]=r.result.libraries;console.log('distributions',count,read);assert.ok(count.seen>=drawn.size*.7&&read.kept>0&&read.fitted>0);assert.equal(count.left,read.left);assert.equal(count.seen,read.kept+read.fitted);
  assert.deepEqual((await api('db.details')).find(d=>d.open).libraries.map(l=>[l.name,l.kept]),[['Demo data',read.kept]]);
  // Before anything is read: what is in the files?
  const inspect=async files=>{const {id}=await api('file.start');for(const f of files){const {openAsBlob}=await import('node:fs');await raw('/file?id='+id,await openAsBlob(f),{'X-Name':encodeURIComponent(path.basename(f))});}const v=await api('file.inspect',{id});await api('file.cancel',{id});return v;};
  const look=await inspect([zip]);assert.deepEqual(look.libraries.map(l=>[l.name,l.processes,l.encrypted,l.totals,l.uncertain,l.missing.length]),[['Demo data',all.length,false,false,true,0]]);
  const change=async(name,fn)=>{const z=await JSZip.loadAsync(await (await import('node:fs/promises')).readFile(zip));fn(z);return file(name,await z.generateAsync({type:'nodebuffer'}));};
  const info=JSON.parse(await (await JSZip.loadAsync(await (await import('node:fs/promises')).readFile(zip))).file('library.json').async('string'));
  const needy=await change('needy.zip',z=>z.file('library.json',JSON.stringify({...info,name:'Other 2',dependencies:['Base 1']}))),locked=await change('locked.zip',z=>z.file('A.npz.enc','x')),sums=await change('sums.zip',z=>{for(const k of Object.keys(z.files))if(/^A\./.test(k)){z.file('INV'+k.slice(1),'x');z.remove(k);}});
  const many=await inspect([needy,zip]);assert.deepEqual(many.libraries.find(l=>l.name==='Other 2').missing,['Base 1']);assert.equal((await inspect([locked])).libraries[0].encrypted,true);assert.equal((await inspect([sums])).libraries[0].totals,true);
  await assert.rejects(send([needy]),/Other 2 needs the library Base 1/);await assert.rejects(send([locked]),/encrypted/);await assert.rejects(send([sums]),/only total results/);
  // An own process that takes from the library, as a package and as a database.
  const power=await find('Process','Electricity production'),e=power.exchanges.find(x=>x.isQuantitativeReference),flow={...structuredClone(salt),'@id':'own-flow',name:'Own product'},own={'@type':'Process','@id':'own',name:'Own',processType:'UNIT_PROCESS',exchanges:[{...structuredClone(main),internalId:1,isQuantitativeReference:true,isInput:false,amount:1,flow:ref(flow),flowProperty:flow.flowProperties[0].flowProperty,unit:main.unit},{...structuredClone(e),internalId:2,isQuantitativeReference:false,isInput:true,amount:5,defaultProvider:ref(power)}]};
  delete flow.location;const z=new JSZip();z.file('openlca.json','{"schemaVersion":2}').file('flows/own-flow.json',JSON.stringify(flow)).file('processes/own.json',JSON.stringify(own));const model=file('model.zip',await z.generateAsync({type:'nodebuffer'}));z.file('openlca.json','{"schemaVersion":2,"libraries":[{"id":"Demo data"}]}');const linked=file('linked.zip',await z.generateAsync({type:'nodebuffer'}));
  const wanted=(await total(power['@id'],5*e.amount/e.amount)).map(x=>x);
  await assert.rejects(send([linked]),/Choose the library packages/);z.file('openlca.json','{"schemaVersion":2,"libraries":[{"id":"Demo data 0"}]}');const older=file('older.zip',await z.generateAsync({type:'nodebuffer'}));assert.deepEqual((await inspect([older,zip])).missing,['Demo data 0']);await assert.rejects(send([older,zip]),/uses the openLCA library Demo data 0, which is not among/);await send([linked,zip]);close(wanted,await total('own',1));
  const cache=fileURLToPath(new URL('../../converter/cache/',import.meta.url)),jdk=readdirSync(cache).find(n=>/^jdk_[^.]*(\.\d+)*_\d$/.test(n)),java=path.join(cache,jdk,readdirSync(path.join(cache,jdk))[0],'bin','java'),work=path.join(dir,'work');mkdirSync(work);
  execFileSync(java,['-cp',path.join(cache,'lib','*'),fileURLToPath(new URL('Linked.java',import.meta.url)),zip,model,work,path.join(dir,'linked.zolca')],{stdio:'inherit',cwd:work});
  await assert.rejects(send([path.join(dir,'linked.zolca')]),/uses the openLCA library Demo data\. Choose/);await send([path.join(dir,'linked.zolca'),zip]);close(wanted,await total('own',1));for(const p of all)close(before.get(p.id),await total(p.id));assert.equal((await api('list',{type:'Process'})).length,all.length+1);assert.deepEqual(await shapes('library below a database'),count);
  console.log('Libraries work: '+all.length+' processes with the same results');
}finally{app.close();}
