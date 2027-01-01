import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {converter} from '../src/files/converter.mjs';
import {client} from './formats/client.mjs';

async function setup(t){
  const dir=mkdtempSync(path.join(tmpdir(),'lca-files-')),app=await startServer({dir});t.after(()=>app.close());
  const c=client(app);await c.api('db.create',{name:'d',content:'demo'});
  const total=async()=>{const [s]=await c.api('list',{type:'ProductSystem'}),[m]=await c.api('list',{type:'ImpactMethod'});return (await c.api('calculate',{target:{type:'ProductSystem',id:s.id},method:m.id})).impacts.map(i=>i.amount);};
  const keep=async(format,name)=>{const f=path.join(dir,name);writeFileSync(f,await c.take(format));return f;};
  return {...c,dir,total,keep};
}
const same=(a,b)=>{assert.equal(a.length,b.length);a.forEach((x,i)=>assert.ok(Math.abs(x-b[i])<=1e-9*Math.abs(x),x+' ≠ '+b[i]));};

test('an exported package opens as a database of its own, adds nothing twice and leaves no temporary files',async t=>{
  const {api,send,total,keep,dir}=await setup(t),want=await total(),file=await keep('jsonld','电池 a.zip');
  let r=await send([file]);assert.equal(r.result.database,'电池 a');assert.equal((await api('state')).database,'电池 a');same(await total(),want);
  r=await send([file],{into:true});assert.equal(r.result.added,0);assert.ok(r.result.kept>10);
  assert.equal((await send([file])).result.database,'电池 a 2');
  const bad=path.join(dir,'bad.zip');writeFileSync(bad,'no zip');await assert.rejects(send([bad]));
  assert.equal((await api('state')).database,'电池 a 2');assert.deepEqual(readdirSync(path.join(dir,'temp')),[]);
});
test('every export format reads back',{skip:!converter()&&'build the converter first: node converter/build.mjs'},async t=>{
  const {api,send,total,keep}=await setup(t),want=await total(),n=(await api('state')).counts.Process;
  for(const [format,name] of [['zolca','a.zolca'],['ecospold1','b.zip'],['ilcd','c.zip'],['simapro','d.zip'],['excel','e.zip']]){
    await api('db.open',{name:'d'});const r=await send([await keep(format,name)]);assert.equal(r.found,format);assert.equal((await api('state')).counts.Process,n,format);
    if(format!=='zolca')continue;
    // The links are written out, because openLCA calculates nothing else.
    same(await total(),want);const {object}=await api('get',{type:'ProductSystem',id:(await api('list',{type:'ProductSystem'}))[0].id});assert.ok(object.processLinks.length>5);
  }
});
