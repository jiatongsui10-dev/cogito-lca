import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,existsSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {startServer} from '../src/server.mjs';import {client} from './formats/client.mjs';import {objects,table} from '../src/files/reference.mjs';
test('manage databases and bring a model into another one',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'cogito-move-')),app=await startServer({dir}),{api}=client(app),file=n=>path.join(dir,'databases',n+'.sqlite');
  try{
    await api('db.create',{name:'Old',content:'demo'});const main=(await api('list',{type:'Process',query:'Hydrometallurgical'}))[0],[s]=await api('list',{type:'ProductSystem'}),o=(await api('get',{type:'Process',id:main.id})).object;o.category='Mine/Recycling';
    const power=(await api('list',{type:'Process',query:'Electricity production'}))[0];await api('save',{object:o});
    await api('db.copy',{name:'Old',to:'New'});await assert.rejects(api('db.copy',{name:'Old',to:'new'}),/already exists/);await api('db.open',{name:'New'});
    // The newer background database: another ID for the electricity process and its flow, a smaller emission, and none of the own processes.
    await api('remove',{type:'ProductSystem',id:s.id});await api('remove',{type:'Process',id:main.id});
    const p=(await api('get',{type:'Process',id:power.id})).object,f=(await api('get',{type:'Flow',id:p.exchanges.find(e=>e.isQuantitativeReference).flow['@id']})).object;
    const again=async(type,o)=>{const {id}=await api('copy',{type,id:o['@id']}),c=(await api('get',{type,id})).object;c.name=o.name;return c;};
    const nf=await again('Flow',f);await api('save',{object:nf});await api('bulk.flows',{list:[{from:f['@id'],to:nf['@id']}],write:true});
    const q=await again('Process',(await api('get',{type:'Process',id:power.id})).object);for(const e of q.exchanges)if(!e.isInput&&!e.isQuantitativeReference)e.amount/=2;await api('save',{object:q});await api('bulk.supplier',{from:power.id,to:q['@id'],write:true}).catch(()=>{});await api('remove',{type:'Process',id:power.id});
    const src=await api('migrate.source',{name:'Old'});assert.ok(src.folders.some(x=>x.name==='Mine'&&x.count===1));const choice={name:'Old',folders:['Mine'],systems:[s.id]},plan=await api('migrate.plan',choice);
    assert.equal(plan.processes,1);const by=n=>plan.suppliers.find(x=>x.name===n);assert.equal(by(power.name)?.how??'name','name');assert.ok(plan.suppliers.every(x=>x.to));
    const done=await api('migrate.run',{...choice,suppliers:plan.suppliers});assert.equal(done.systems.length,1);assert.ok(!done.systems[0].error);
    const c=await api('migrate.compare',{name:'Old',system:s.id,method:'demo-indicators'});assert.equal(c.rows.length,2);assert.ok(c.rows[0].change);assert.equal(c.rows[0].status,'valid');
    assert.equal((await api('migrate.plan',choice)).replaced,1);await api('undo',{batch:done.batch});assert.equal((await api('list',{type:'ProductSystem'})).length,0);
    await api('db.folder',{name:'New',folder:'Tests'});let st=await api('db.rename',{name:'New',to:'Newer'});assert.equal(st.database,'Newer');assert.ok(!existsSync(file('New')));assert.equal((await api('db.details')).find(d=>d.name==='Newer').folder,'Tests');
    const k=await api('db.compact',{name:'Newer'});assert.ok(k.after<=k.before);st=await api('db.remove',{name:'Newer'});assert.equal(st.database,'');assert.deepEqual(st.databases,['Old']);await api('db.open',{name:'Old'});
    await assert.rejects(api('db.remove',{name:'../x'}),/Choose a name/);
  }finally{app.close();}
});
test('read the list of reference flows',()=>{
  const t=(...r)=>table(r.join('\n')),list=objects({unit_groups:t('ID,Name,Description,Category,Default flow property,Reference unit','g,Units of mass,,T,Mass,kg'),units:t('ID,Name,Description,Conversion factor,Synonyms,Unit group','k,kg,Kilogram,1.0,,Units of mass','x,t,"Tonne, metric",1000,ton;tonne,Units of mass'),flow_properties:t('ID,Name,Description,Category,Unit group,Property type','p,Mass,,T,Units of mass,physical'),flows:t('ID,Name,Description,Category,Flow type,CAS number,Chem. formula,Reference flow property','f,"1,2-Dichloroethane","a ""b""",E/air,elementary,1,C,Mass'),currencies:t('ID,Name,Description,Category,Reference currency,Currency code,Conversion factor','c,Euro,,,Euro,EUR,1'),locations:t('ID,Name,Description,Category,Code,Latitude,Longitude','l,Germany,,,DE,51,10')});
  assert.equal(list[0].units.find(u=>u.isRefUnit).name,'kg');const f=list.at(-1);assert.equal(f.name,'1,2-Dichloroethane');assert.equal(f.description,'a "b"');assert.equal(f.flowProperties[0].flowProperty['@id'],'p');
});
