import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {startServer} from '../src/server.mjs';import {client} from './formats/client.mjs';import {readWorkbook} from '../src/files/sheet.mjs';
const close=(a,b)=>assert.ok(Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b)),a+' ≠ '+b);
test('projects: variants, weighting, records, Excel and packages',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'cogito-project-')),app=await startServer({dir}),{api,wait,send}=client(app);
  try{
    await api('db.create',{name:'P',content:'demo'});const [s]=await api('list',{type:'ProductSystem'}),get=async(type,id)=>(await api('get',{type,id})).object;
    const m=await get('ImpactMethod','demo-indicators');m.nwSets=[{'@type':'NwSet','@id':'w',name:'World',weightedScoreUnit:'pt',factors:[{impactCategory:m.impactCategories[0],normalisationFactor:4,weightingFactor:3},{impactCategory:m.impactCategories[1],normalisationFactor:.5,weightingFactor:1}]}];await api('save',{object:m});
    const sys=await get('ProductSystem',s.id);sys.parameterSets=[{name:'Baseline',isBaseline:true,parameters:[{name:'power_use',value:9,context:{'@type':'Process','@id':sys.refProcess['@id']}}]}];await api('save',{object:sys});
    const f=await api('project.system',{id:s.id});assert.equal(f.redefs[0].value,9);assert.ok(f.parameters.some(p=>p.name==='power_use'&&p.value===9));
    const v=(name,value,amount=1)=>({name,productSystem:{'@type':'ProductSystem','@id':s.id,name:s.name},amount,unit:f.unit,flowProperty:f.flowProperty,allocationMethod:'USE_DEFAULT_ALLOCATION',parameterRedefs:value?[{name:'power_use',value,context:{'@type':'Process','@id':sys.refProcess['@id'],name:'x'}}]:[]});
    const o={'@type':'Project',name:'Compare',impactMethod:{'@type':'ImpactMethod','@id':m['@id'],name:m.name},nwSet:{'@type':'NwSet','@id':'w',name:'World'},variants:[v('Now',0),v('More power',3.8),v('Double',0,2),{...v('Off',1),isDisabled:true}]};
    const saved=(await api('save',{object:o})).object,r=await api('project.run',{object:saved});assert.deepEqual(r.variants.map(x=>x.name),['Now','More power','Double']);
    // Only the values of the variant count, not the baseline of the system.
    const direct=await api('calculate',{target:{type:'ProductSystem',id:s.id},method:m['@id'],parameters:{[sys.refProcess['@id']+'::power_use']:3.8}});r.variants[1].impacts.forEach((i,k)=>close(i.amount,direct.impacts[k].amount));
    close(r.variants[2].impacts[0].amount,2*r.variants[0].impacts[0].amount);
    const [a,b]=r.variants[0].impacts,w=r.variants[0].weighed;close(w.rows[0].normalised,a.amount/4);close(w.score,a.amount/4*3+b.amount/.5);
    for(const c of r.categories){const x=r.contributions[c.id];r.variants.forEach((q,i)=>close(x.processes.reduce((t,p)=>t+p.values[i],0)+x.rest[i],q.impacts.find(z=>z.id===c.id).amount));}
    const book=await readWorkbook(Buffer.from((await api('project.excel',{result:r})).data,'base64')),table=book.find(x=>x.name==='Results').rows;assert.ok(table.some(row=>row[0]===a.name&&Math.abs(+row[2]-a.amount)<1e-12));
    saved.recorded=await api('project.record',{result:r});const again=(await api('save',{object:saved})).object;assert.equal((await api('project.compare',{recorded:again.recorded,result:await api('project.run',{object:again})})).same,true);
    // Costs only where the project asks for them.
    assert.equal(r.costs,undefined);let euro=(await api('list',{type:'Currency'}))[0];if(!euro){euro=(await api('save',{object:{'@type':'Currency',name:'Euro',code:'EUR',conversionFactor:1}})).object;await api('currency.reference',{id:euro['@id']});}
    const root=await get('Process',sys.refProcess['@id']),input=root.exchanges.find(e=>e.isInput&&e.flow.name.startsWith('Electricity'))||root.exchanges.find(e=>e.isInput);input.costValue=2;input.currency={'@type':'Currency','@id':euro['@id']||euro.id};await api('save',{object:root});
    const paid=await api('project.run',{object:{...again,isWithCosts:true}}),alone=await api('calculate',{target:{type:'ProductSystem',id:s.id},method:null});assert.equal(paid.costs.currency,'EUR');close(paid.variants[2].costs.net,2*paid.variants[0].costs.net);assert.ok(alone.costs.net);
    const spent=paid.contributions['cost:net'];close(spent.processes.reduce((t,p)=>t+p.values[2],0)+spent.rest[2],paid.variants[2].costs.net);delete input.costValue;delete input.currency;await api('save',{object:root});
    // The package holds everything and gives the same result in a new database, and says so if something changed.
    const pack=async leave=>{const {id}=await api('project.package',{id:again['@id'],leave});const j=await wait(id);const d=Buffer.from(await (await fetch('http://127.0.0.1:'+app.port+'/download?id='+id)).arrayBuffer()),file=path.join(dir,'study'+leave.length+'.zip');writeFileSync(file,d);return {file,left:j.result.left};};
    const whole=await pack([]),part=await pack(['Demo']);assert.equal(whole.left,0);assert.ok(part.left>8);
    await send([whole.file]);const copy=await get('Project',again['@id']);assert.ok(copy.recorded);let d=await api('project.compare',{recorded:copy.recorded,result:await api('project.run',{object:copy})});assert.equal(d.same,true);assert.ok(d.rows.length>=6);
    const p=(await api('list',{type:'Process',query:'gas boiler'}))[0],q=await get('Process',p.id);q.exchanges.find(e=>/dioxide/.test(e.flow.name)).amount*=2;await api('save',{object:q});
    d=await api('project.compare',{recorded:copy.recorded,result:await api('project.run',{object:copy})});assert.equal(d.same,false);
    // A package without background data works in a database that has them.
    await api('db.open',{name:'P'});assert.ok((await send([part.file],{into:true})).result.kept>3);
    await assert.rejects(api('save',{object:{...o,'@id':undefined,variants:[v('A',0),v('A',0)]}}),/listed twice/);
  }finally{app.close();}
});
