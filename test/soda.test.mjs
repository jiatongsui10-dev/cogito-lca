import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {converter} from '../src/files/converter.mjs';
import {base} from '../src/bridge/soda.mjs';
import {sodaServer,epdExport} from './soda.mjs';
import {client} from './formats/client.mjs';

test('addresses of servers',()=>{
  assert.equal(base('https://a.org/X/'),'https://a.org/X/resource');assert.equal(base('https://a.org/resource'),'https://a.org/resource');
  for(const bad of ['','a.org','file:///etc/passwd','https://u:p@a.org'])assert.throws(()=>base(bad),/address of the server/);
});
test('data sets of a soda4LCA server are found and loaded with all they need',{skip:!converter()&&'build the converter first: node converter/build.mjs'},async t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'lca-soda-')),app=await startServer({dir});t.after(()=>app.close());const c=client(app),{api}=c;await api('db.create',{name:'d',content:'demo'});
  const {epd,zip}=await epdExport(c);let n=0;
  const load=async a=>{const {id}=await api('soda.fetch',a);for(;;){const v=await api('file.view',{id});if(v.state==='failed')throw Error(v.error);if(v.state==='done')return v.result;await new Promise(r=>setTimeout(r,100));}};
  for(const packed of [true,false]){
    const s=await sodaServer(zip,{packed});t.after(s.close);await api('db.create',{name:'e'+n++,content:'empty'});
    const found=await api('soda.search',{url:s.url,text:'battery epd'});assert.equal(found.total,1);assert.deepEqual([found.rows[0].id,found.rows[0].kind,found.rows[0].until],[epd['@id'],'EPD',2030]);
    const r=await load({url:s.url,type:'processes',items:found.rows});assert.ok(r.added>3);assert.deepEqual(r.problems,[]);
    const got=(await api('get',{type:'Epd',id:epd['@id']})).object,view=await api('epd.view',{object:got});
    assert.equal(got.product.amount,epd.product.amount);assert.equal(got.modules.length,1);assert.ok(view.rows.length&&view.rows.every(x=>Number.isFinite(x.values[0])));
    if(packed)assert.ok(!s.seen.some(x=>/flows\//.test(x)));else assert.ok(s.seen.some(x=>/GET flows\//.test(x)));
    assert.equal((await api('soda.stocks',{url:s.url}))[0].name,'Main');
    await assert.rejects(load({url:s.url,stock:'cab29b8f-a13c-4c43-bcb1-673b8bdd1ad4'}),/login/);await assert.rejects(api('soda.login',{url:s.url,user:'ann',password:'x'}),/did not accept/);
    await api('soda.login',{url:s.url,user:'ann',password:'secret'});const all=await load({url:s.url,stock:'cab29b8f-a13c-4c43-bcb1-673b8bdd1ad4'});assert.ok(all.added+all.kept>5);
    assert.deepEqual(readdirSync(path.join(dir,'temp')),[]);
  }
  await assert.rejects(api('soda.search',{url:'http://127.0.0.1:9'}),/cannot be reached/);await assert.rejects(api('soda.login',{url:'http://a.org',user:'a',password:'b'}),/only sent/);
});
