import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startServer} from '../src/server.mjs';
import {Store} from '../src/core/store.mjs';
import {demo} from '../src/core/sample.mjs';

async function setup(t){
  const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-test-'))});t.after(()=>app.close());
  const raw=(p,body,headers={})=>fetch('http://127.0.0.1:'+app.port+p,{method:'POST',headers:{'X-Key':app.secret,...headers},body:JSON.stringify(body)});
  const api=async(m,a={})=>{const r=await raw('/api/'+m,a),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  return {app,raw,api};
}
const wait=async(api,id)=>{for(;;){const r=await api('ai.view',{id});if(r.state!=='running')return r;await new Promise(f=>setTimeout(f,60));}};

test('requests without the key, tools without a running conversation and odd names are refused',async t=>{
  const {raw,api}=await setup(t);
  assert.equal((await raw('/api/state',{},{'X-Key':'no'})).status,403);
  assert.equal((await raw('/tool',{name:'lca_overview'})).status,403);
  assert.equal((await raw('/api/constructor',{})).status,404);
  for(const name of ['../x','a/b','C:x','','con'])await assert.rejects(api('db.create',{name}),/name/);
  await assert.rejects(api('list',{type:'Flow'}),/Open or create/);
});
test('stale edits and deleting objects in use are refused, undo restores a delete',async t=>{
  const {api}=await setup(t);await api('db.create',{name:'d',content:'demo'});
  const [row]=await api('list',{type:'Process',query:'boiler'}),{object}=await api('get',{type:'Process',id:row.id}),old=object.lastChange||'';
  object.description='one';await api('save',{object,lastChange:old});
  await assert.rejects(api('save',{object,lastChange:old}),/changed elsewhere/);
  await assert.rejects(api('remove',{type:'Process',id:row.id}),/Still used/);
  const [sys]=await api('list',{type:'ProductSystem'}),{batch}=await api('remove',{type:'ProductSystem',id:sys.id});
  assert.equal((await api('list',{type:'ProductSystem'})).length,0);
  await api('undo',{batch});assert.equal((await api('list',{type:'ProductSystem'})).length,1);
});
test('the assistant needs consent and only drafts, and a draft is refused when something it uses is gone',async t=>{
  const {api}=await setup(t);await api('db.create',{name:'d',content:'demo'});
  await api('settings',{claudePath:fileURLToPath(new URL('./fake-claude.mjs',import.meta.url))});
  await assert.rejects(api('ai.start',{engine:'claude',prompt:'x'}),/Allow/);
  await api('db.allowAi',{allow:true});
  const before=(await api('state')).revision,r=await wait(api,(await api('ai.start',{engine:'claude',prompt:'x'})).id);
  assert.equal(r.state,'done',r.error);assert.equal(r.proposals.length,1);assert.equal((await api('state')).revision,before);
  const stale=await wait(api,(await api('ai.start',{engine:'claude',prompt:'x'})).id);
  const {saved}=await api('ai.accept',{id:r.proposals[0].id});assert.equal(saved.length,2);
  await assert.rejects(api('ai.accept',{id:r.proposals[0].id}),/already/);
  // The second draft uses the electricity process, which is removed before it is confirmed.
  for(;;){
    const [sys]=await api('list',{type:'ProductSystem'}),list=await api('list',{type:'Process'});
    if(sys)await api('remove',{type:'ProductSystem',id:sys.id});
    for(const p of list)await api('remove',{type:'Process',id:p.id}).catch(()=>{});
    const left=await api('list',{type:'Process'});if(left.length===list.length||!left.length)break;
  }
  assert.ok(!(await api('list',{type:'Process',query:'demo mix'})).length);
  await assert.rejects(api('ai.accept',{id:stale.proposals[0].id}),/no longer/);
});
test('copying from openLCA over IPC brings every dependency and gives the same result',async t=>{
  const source=new Store(':memory:');demo(source);
  const ipc=createServer(async(req,res)=>{
    let b='';for await(const c of req)b+=c;const {id,method,params:p}=JSON.parse(b);
    const result=method==='data/get'?source.get(p['@type'],p['@id']):method==='data/get/descriptors'?source.all(p['@type']):null;
    res.end(JSON.stringify({jsonrpc:'2.0',id,result}));
  });
  await new Promise(f=>ipc.listen(0,'127.0.0.1',f));t.after(()=>{ipc.closeAllConnections();ipc.close();});
  const {api}=await setup(t),port=ipc.address().port;await api('db.create',{name:'copy'});
  const l=await api('olca.list',{port});
  await api('olca.copy',{port,roots:[{type:'ProductSystem',id:l.systems[0].id},{type:'ImpactMethod',id:l.methods[0].id}]});
  const r=await api('calculate',{target:{type:'ProductSystem',id:l.systems[0].id},method:l.methods[0].id});
  assert.equal(r.check.processes,9);assert.equal(r.warnings.length,0);assert.ok(Math.abs(r.impacts[0].amount+1.2694540650668)<1e-10);
});
test('the window keeps its columns and the last calculations of each database, and refuses anything else',async t=>{
  const {api}=await setup(t);await api('db.create',{name:'d',content:'demo'});
  let s=await api('settings',{columns:{side:true,tree:false,other:true,wide:'x'},theme:'dark'});assert.deepEqual(s.columns,{side:true,tree:false});
  s=await api('settings',{columns:{side:'yes'}});assert.deepEqual(s.columns,{side:true,tree:false});assert.equal(s.theme,'dark');assert.deepEqual(s.recent,[]);
  for(const id of ['a','b','a'])s=await api('settings',{recent:{type:'Process',id}});s=await api('settings',{recent:{type:'Flow',id:'f'}});
  assert.deepEqual(s.recent.map(r=>r.id),['a','b']);
  for(let i=0;i<12;i++)s=await api('settings',{recent:{type:'ProductSystem',id:'s'+i}});assert.equal(s.recent.length,8);assert.equal(s.recent[0].id,'s11');
  s=await api('db.create',{name:'e',content:'empty'});assert.deepEqual(s.recent,[]);
  await api('db.open',{name:'d'});s=await api('db.rename',{name:'d',to:'d2'});assert.equal(s.database,'d2');assert.equal(s.recent[0].id,'s11');
});
