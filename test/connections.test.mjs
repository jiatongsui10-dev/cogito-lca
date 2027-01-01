import {examples,scriptReport,completions,sqlWords} from '../web/script-help.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';
import {spawnSync,spawn} from 'node:child_process';
import {request} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {startServer} from '../src/server.mjs';
import {readPackage} from '../src/core/exchange-zip.mjs';

let next=18200+process.pid%700;
async function setup(t,options){
  const dir=mkdtempSync(path.join(tmpdir(),'lca-connect-')),app=await startServer({dir});t.after(()=>app.close());
  const api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  await api('db.create',{name:'d',content:'demo'});const port=next++;
  if(options)await api('connections.start',{port,...options});
  const rpc=async(method,params)=>(await fetch('http://127.0.0.1:'+port,{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:7,method,params})})).json();
  return {dir,app,api,port,rpc};
}
const python=['python3','python'].find(c=>spawnSync(c,['--version']).status===0);

test('nothing listens until the user opens the connection, and web pages are refused',async t=>{
  const {api,port,rpc}=await setup(t);
  await assert.rejects(rpc('runtime/version'));
  await assert.rejects(api('connections.start',{port}),/who may connect/);await assert.rejects(api('connections.start',{port:80,scripts:true}),/port/);
  assert.equal((await api('connections.start',{port,scripts:true})).open,true);
  assert.equal((await rpc('runtime/version')).result.version,'2.1.0');
  const raw=headers=>new Promise((resolve,reject)=>{const r=request({port,host:'127.0.0.1',method:'POST',headers},x=>{x.resume();resolve(x.statusCode);});r.on('error',reject);r.end('{}');});
  assert.equal(await raw({Origin:'https://example.org'}),403);assert.equal(await raw({Origin:'null'}),403);assert.equal(await raw({Host:'example.org:'+port}),403);assert.equal(await raw({}),200);
  assert.equal((await fetch('http://127.0.0.1:'+port+'/tool',{method:'POST',body:'{"name":"lca_overview"}'})).status,403);
  await api('connections.stop');await assert.rejects(rpc('runtime/version'));
});
test('a script reads and calculates, but changes nothing without permission',async t=>{
  const {api,rpc}=await setup(t,{scripts:true}),[sys]=(await rpc('data/get/descriptors',{'@type':'ProductSystem'})).result,[method]=(await rpc('data/get/descriptors',{'@type':'ImpactMethod'})).result;
  const ours=await api('calculate',{target:{type:'ProductSystem',id:sys['@id']},method:method['@id']}),state=(await rpc('result/calculate',{target:sys,impactMethod:method,allocation:'USE_DEFAULT_ALLOCATION'})).result;
  assert.ok(state.isReady);const {result:totals}=await rpc('result/total-impacts',{'@id':state['@id']});
  for(const i of ours.impacts)assert.ok(Math.abs(totals.find(x=>x.impactCategory['@id']===i.id).amount-i.amount)<=1e-9*Math.abs(i.amount));
  // The result in the window is still there after many calculations of a script.
  for(let i=0;i<8;i++)await rpc('result/calculate',{target:sys,impactMethod:method});
  assert.ok((await api('contributions',{result:ours.id,category:ours.impacts[0].id})).processes.length);
  assert.equal((await rpc('data/put',{'@type':'Actor',name:'x'})).error.code,403);assert.equal((await rpc('data/delete',sys)).error.code,403);
  assert.equal((await rpc('nothing/here')).error.code,-32601);assert.equal((await rpc('result/total-impacts',{'@id':'gone'})).error.code,404);assert.equal((await rpc('result/calculate',{})).error.code,500);
  await rpc('result/dispose',{'@id':state['@id']});assert.equal((await rpc('result/state',{'@id':state['@id']})).result.error,'does not exist');
  const log=await api('log');assert.ok(log.rows.some(r=>r.from==='script'&&r.level==='warning'&&/data\/put/.test(r.text)));
});
test('changes of a script can be undone, and what is in use stays',async t=>{
  const {dir,api,rpc}=await setup(t,{scripts:true,write:true}),[process]=(await rpc('data/get/descriptors',{'@type':'Process'})).result,{result:p}=await rpc('data/get',process);
  p.description='from a script';assert.equal((await rpc('data/put',p)).result['@id'],p['@id']);assert.equal((await api('get',{type:'Process',id:p['@id']})).object.description,'from a script');
  const [last]=await api('history');assert.equal(last.actor,'script');await api('undo',{batch:last.id});assert.notEqual((await api('get',{type:'Process',id:p['@id']})).object.description,'from a script');
  const used=p.exchanges[0].flow;assert.match((await rpc('data/delete',{'@type':'Flow','@id':used['@id']})).error.message,/Still used/);
  const made=(await rpc('data/create/system',{process,config:{providerLinking:'PREFER_DEFAULTS'}})).result,system=(await rpc('data/get',made)).result;assert.ok(system.processLinks.length);
  const file=path.join(dir,'out.zip');assert.match((await rpc('export/json-ld',{path:file,models:[made]})).result,/Exported/);
  const {objects}=await readPackage(readFileSync(file));assert.ok(objects.some(o=>o['@type']==='ProductSystem')&&objects.some(o=>o['@type']==='UnitGroup'));
  assert.match((await rpc('export/json-ld',{path:file,models:[made]})).error.message,/already exists/);
  // Simulation: one value after the other under the same ID.
  const [method]=(await rpc('data/get/descriptors',{'@type':'ImpactMethod'})).result,s=(await rpc('result/simulate',{target:made,impactMethod:method,allocation:'USE_DEFAULT_ALLOCATION'})).result,one=async()=>(await rpc('result/total-impacts',{'@id':s['@id']})).result[0].amount;
  const a=await one();assert.equal((await rpc('result/simulate/next',{'@id':s['@id']})).result['@id'],s['@id']);assert.ok(Number.isFinite(a)&&Number.isFinite(await one()));
});
test('AI programs read with permission and only draft changes',async t=>{
  const {api,port}=await setup(t,{ai:true}),http=new Client({name:'test',version:'1'});await http.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:'+port+'/mcp')));t.after(()=>http.close());
  const ask=async(c,name,args={})=>{const r=await c.callTool({name,arguments:args});if(r.isError)throw Error(r.content[0].text);return JSON.parse(r.content[0].text);};
  assert.ok((await http.listTools()).tools.some(x=>x.name==='lca_propose'));
  await assert.rejects(ask(http,'lca_overview'),/Allow AI programs/);await api('db.allowAi',{allow:true});
  const {systems,methods}=await ask(http,'lca_overview'),r=await ask(http,'lca_calculate',{target_type:'ProductSystem',target_id:systems[0].id,method_id:methods[0].id});
  const up=await ask(http,'lca_upstream',{result_id:r.result_id,category_id:r.impacts[0].id});assert.ok(up.inputs.length&&up.self.percent===100);
  assert.ok((await ask(http,'lca_usage',{type:'Process',id:up.self&&(await ask(http,'lca_contributions',{result_id:r.result_id,category_id:r.impacts[0].id})).processes[0].id})).used_by.length);
  // The same through the program that AI clients start themselves.
  const stdio=new Client({name:'test',version:'1'});await stdio.connect(new StdioClientTransport({command:process.execPath,args:['--no-warnings',fileURLToPath(new URL('../src/ai/mcp.mjs',import.meta.url))],env:{...process.env,COGITO_LCA_PORT:String(port)}}));t.after(()=>stdio.close());
  await ask(stdio,'lca_propose',{title:'New flow',operations:[{op:'create_flow',name:'From outside',flowType:'product',property:'Mass'}]});
  assert.equal((await api('list',{type:'Flow',query:'From outside'})).length,0);
  const {proposals:[p]}=await api('connections.view');assert.equal((await api('state')).connection.waiting,1);await api('ai.accept',{id:p.id});assert.equal((await api('list',{type:'Flow',query:'From outside'})).length,1);
  assert.equal((await api('state')).connection.waiting,0);
});
test('SQL reads only, and formulas know the global parameters',async t=>{
  const {api}=await setup(t),r=await api('console.sql',{text:"-- all\nSELECT process,SUM(is_input) AS n FROM exchanges GROUP BY process ORDER BY n DESC;"});
  assert.deepEqual(r.columns,['process','n']);assert.ok(r.rows.length>3&&r.rows[0][1]>0);
  for(const v of ['processes','flows','impact_categories','impact_factors','impact_methods','product_systems','parameters'])assert.ok((await api('console.sql',{text:'SELECT * FROM '+v})).columns.length>2);
  for(const text of ['DELETE FROM objects','PRAGMA journal_mode=DELETE','WITH x AS (SELECT 1) DELETE FROM objects',''])await assert.rejects(api('console.sql',{text}));
  await assert.rejects(api('console.sql',{text:'SELECT xyz FROM processes'}),/SQL: no such column/);
  const slow=api('console.sql',{text:'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n) SELECT SUM(i) FROM n'});slow.catch(()=>{});await new Promise(f=>setTimeout(f,400));await assert.rejects(api('console.sql',{text:'SELECT 1'}),/Wait until/);await api('console.stop');await assert.rejects(slow,/Stopped/);
  const {object}={object:{'@type':'Parameter',name:'share',parameterScope:'GLOBAL_SCOPE',isInputParameter:true,value:.4}};await api('save',{object});
  assert.deepEqual((await api('console.formula',{text:'x = 2 * share\n\nX + 1  # comment\n-2^2\nmissing + 1'})).rows.map(r=>r&&(r.value??'!')),[.8,null,1.8,4,'!']);
});
test('scripts are kept as files and run with the Python of the computer',{skip:!python},async t=>{
  const {dir,api}=await setup(t),end=async id=>{for(;;){const r=await api('scripts.view',{id});if(r.state!=='running')return r;await new Promise(f=>setTimeout(f,50));}};
  await assert.rejects(api('scripts.save',{name:'../x',text:''}),/name/);await api('scripts.save',{name:'First',text:'x'});
  await api('scripts.save',{name:'Totals',old:'First',text:"from cogito_lca import lca\ns = lca.list('ProductSystem')[0]['name']\nm = lca.list('ImpactMethod')[0]['name']\nr = lca.calculate(s, m)\nprint(len(r.impacts()) > 0, r.contributions(list(r.impacts())[0])[0][1] != 0, len(r.flows()) > 0, '中文')\n"});
  assert.deepEqual((await api('scripts.list')).scripts.map(s=>s.name),['Totals']);assert.ok(existsSync(path.join(dir,'scripts','Totals.py')));
  await assert.rejects(api('scripts.run',{name:'Totals'}),/connection/);await api('connections.start',{port:next++,scripts:true});
  const r=await end((await api('scripts.run',{name:'Totals'})).id);assert.equal(r.text.trim(),'True True True 中文',r.text);assert.equal(r.state,'done');
  await api('scripts.save',{name:'Loop',text:'while True: pass'});const {id}=await api('scripts.run',{name:'Loop'});assert.equal((await api('scripts.stop',{id})).state,'stopped');
  await api('scripts.save',{name:'Bad',text:'print(1/0)'});const bad=await end((await api('scripts.run',{name:'Bad'})).id);assert.equal(bad.state,'failed');assert.match(bad.text,/ZeroDivisionError/);
});
test('every example script runs',{skip:!python},async t=>{
  const {api}=await setup(t),end=async id=>{for(;;){const r=await api('scripts.view',{id});if(r.state!=='running')return r;await new Promise(f=>setTimeout(f,50));}};await api('connections.start',{port:next++,scripts:true,write:true});
  for(const [i,x] of examples.entries()){await api('scripts.save',{name:'E'+i,text:x.text});const r=await end((await api('scripts.run',{name:'E'+i})).id);assert.equal(r.state,'done',x.name[0]+': '+r.text);if(i!==3)assert.ok(r.text.trim().length>10,x.name[0]);if(i===2)assert.equal(new Set(r.text.trim().split('\n').slice(1).map(l=>l.split('\t')[2])).size,5);assert.equal(scriptReport(x.text).state,'runs',x.name[0]);}
});
test('the check of a script names what openLCA\'s own editor allows and this one does not',()=>{
  const own=`from org.openlca.core.database import ProcessDao  # Java
from org.openlca.core.math import SystemCalculator, CalculationSetup
"""db.getAll(nothing)
App.open()"""
dao = ProcessDao(db)
text = 'App.open() and db.insert(x)'
for p in dao.getAll():
    log.info(p.refId)
result = SystemCalculator(db).calculateFull(setup)
print result.getTotalImpactResults()
db.insert(p)
App.openEditor(p)`,r=scriptReport(own),at=id=>r.found.find(f=>f.id===id)?.lines.map(l=>l.n);
  assert.equal(r.state,'parts');assert.deepEqual(at('java'),[1,2]);assert.deepEqual(at('window'),[12]);assert.deepEqual(at('write'),[11]);assert.deepEqual(at('python2'),[10]);assert.deepEqual(at('field'),[8]);assert.deepEqual(at('log'),[8]);assert.ok(at('dao').includes(5));assert.equal(at('file'),undefined);
  assert.equal(scriptReport('import olca_ipc as ipc\nclient = ipc.Client(8080)\nprint(client)').state,'runs');assert.equal(scriptReport('x = 1').state,'plain');assert.equal(scriptReport('import olca').state,'change');
  assert.deepEqual(completions('lca.').list[0],'list(');assert.deepEqual(completions("lca.list('Pro").list,['Process','ProductSystem','Project']);assert.ok(completions("lca.call('result/to").list.includes('result/total-impacts'));assert.deepEqual(completions("p['exch").list,['exchanges']);assert.deepEqual(completions('yield_rate = 1\nyie').list,['yield_rate']);assert.deepEqual(completions("x = 'Pro").list,[]);
  assert.deepEqual(sqlWords({processes:'id, name'},'SELECT na').list,['name']);
});
test("openLCA's own Python client works",{skip:!python||spawnSync(python,['-c','import olca_ipc']).status!==0&&'olca-ipc is not installed'},async t=>{
  const {dir,port}=await setup(t,{scripts:true,write:true});
  const out=await new Promise(resolve=>{const c=spawn(python,[fileURLToPath(new URL('./ipc/client.py',import.meta.url)),String(port),dir],{env:{...process.env,NO_PROXY:'localhost,127.0.0.1'}});let s='';c.stdout.on('data',d=>s+=d);c.stderr.on('data',d=>s+=d);c.on('close',()=>resolve(s));});
  assert.match(out,/Python client works/,out);
});
