import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {fakeZotero} from './fake-zotero.mjs';

test('sources from Zotero: added once, found again after a move, and never changed silently',async t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'lca-zotero-')),f=n=>path.join(dir,n);writeFileSync(f('chen.txt'),'Brine 4.1 kg CO2 per kg');writeFileSync(f('secret.key'),'no');
  const z=await fakeZotero({files:{FILE0001:f('chen.txt'),FILE0002:f('secret.key')},groups:[{id:77,name:'Battery group'}],items:{user:{
    ITEM0001:{key:'ITEM0001',itemType:'journalArticle',title:'Lithium from salt lakes',date:'2024-03-01',DOI:'10.1000/ABC.1',publicationTitle:'J. Clean. Prod.',volume:'12',issue:'3',pages:'1-9',creators:[{creatorType:'author',firstName:'Li Wei',lastName:'Chen'},{creatorType:'author',lastName:'Wang',firstName:'H.'},{creatorType:'author',name:'Team'}]},
    FILE0001:{key:'FILE0001',parentItem:'ITEM0001',itemType:'attachment',linkMode:'imported_file',filename:'chen.txt'},ITEM0002:{key:'ITEM0002',itemType:'report',title:'Report',creators:[]},FILE0002:{key:'FILE0002',parentItem:'ITEM0002',itemType:'attachment',linkMode:'linked_file',path:'C:\\x\\paper.pdf'}},'groups/77':{}}});
  const app=await startServer({dir,zoteroPort:z.port});t.after(()=>{app.close();z.close();});
  const api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  await api('db.create',{name:'Z'});assert.deepEqual((await api('zotero.libraries')).libraries.map(l=>l.id),['user','groups/77']);
  assert.deepEqual((await api('zotero.search',{library:'user',query:'lithium'})).rows.map(r=>[r.by,r.year]),[['Chen et al.',2024]]);
  let r=await api('zotero.add',{library:'user',items:['ITEM0001']});assert.equal(r.results[0].state,'added');const id=r.results[0].id,get=async()=>(await api('get',{type:'Source',id})),o=(await get()).object;
  assert.equal(o.name,'Chen et al. 2024, Lithium from salt lakes');assert.equal(o.textReference,'Chen, L. W.; Wang, H.; Team (2024). Lithium from salt lakes. J. Clean. Prod., 12(3), 1-9. https://doi.org/10.1000/abc.1');assert.equal(o.url,'https://doi.org/10.1000/abc.1');assert.equal((await get()).file.name,'chen.txt');
  // Trying again after a lost connection adds nothing.
  r=await api('zotero.add',{library:'user',items:['ITEM0001']});assert.equal(r.results[0].state,'known');assert.equal(r.batch,null);assert.equal((await api('list',{type:'Source'})).length,1);
  // Only documents are read, whatever Zotero names.
  r=await api('zotero.add',{library:'user',items:['ITEM0002']});assert.equal(r.results[0].file,false);
  assert.equal((await api('zotero.check',{id})).state,'same');
  // Another folder on the disk makes no difference. A merged item in another library is found by its content.
  renameSync(f('chen.txt'),f('moved.txt'));z.files.FILE0001=f('moved.txt');assert.equal((await api('zotero.check',{id})).state,'same');
  const u=z.items.user;z.items['groups/77']={ITEM0009:{...u.ITEM0001,key:'ITEM0009'},FILE0009:{...u.FILE0001,key:'FILE0009',parentItem:'ITEM0009',filename:'moved.txt'}};z.files.FILE0009=f('moved.txt');delete u.ITEM0001;delete u.FILE0001;
  let c=await api('zotero.check',{id});assert.equal(c.state,'moved');assert.deepEqual(c.found,{library:'groups/77',item:'ITEM0009',attachment:'FILE0009',name:'moved.txt'});await api('zotero.follow',{id});assert.equal((await api('zotero.check',{id})).state,'same');assert.equal((await get()).object.zotero.library,'groups/77');
  // A changed file is reported, and the copy here is only replaced on purpose.
  writeFileSync(f('moved.txt'),'Brine 5.0 kg');assert.equal((await api('zotero.check',{id})).state,'changed');await assert.rejects(api('zotero.follow',{id}),/differs/);assert.equal((await get()).file.size,23);await api('zotero.follow',{id,file:true});assert.equal((await get()).file.size,12);
  z.items['groups/77']={};assert.equal((await api('zotero.check',{id})).state,'gone');
  // A source that is already here is linked instead of doubled, and keeps its own words and file.
  u.ITEM0003={key:'ITEM0003',itemType:'journalArticle',title:'Ore',DOI:'10.1000/ore',creators:[]};const own=(await api('save',{object:{'@type':'Source',name:'My ore paper',url:'https://doi.org/10.1000/ORE'}})).id;r=await api('zotero.add',{library:'user',items:['ITEM0003']});assert.deepEqual([r.results[0].id,r.results[0].state,r.results[0].name],[own,'linked','My ore paper']);
  await assert.rejects(api('zotero.search',{library:'../../x'}),/does not exist/);z.on=false;await assert.rejects(api('zotero.search',{library:'user'}),/does not allow/);z.close();await assert.rejects(api('zotero.libraries'),/cannot be reached|does not allow/);
  assert.ok(z.asked.every(a=>a.startsWith('GET ')));
});
