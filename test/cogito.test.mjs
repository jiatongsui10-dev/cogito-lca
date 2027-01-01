import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {numbersIn,stale} from '../src/core/frozen.mjs';

test('numbers in the text of a paper',()=>{
  const v=t=>numbersIn(t).map(n=>[n.text,n.value]);
  assert.deepEqual(v('of 1,234.5 kg, 3.2 × 10^-3 and 4.1×10⁻² or 5e-4, not CO2, B12 or 3.1.2'),[['1,234.5',1234.5],['3.2 × 10^-3',.0032],['4.1×10⁻²',.041],['5e-4',.0005]]);
  assert.deepEqual(v('−12.5 to 10–20%').map(x=>x[1]),[-12.5,10,20]);
});
test('old values are found at the precision of the paper, and doubtful ones are left to the person',()=>{
  const run=(id,gwp,water)=>({id,name:id,impacts:[{id:'g',name:'Climate change',unit:'kg CO2 eq',amount:gwp},{id:'w',name:'Water use',unit:'m3',amount:water}]}),pairs=[{from:run('old',1234.5678,-7.891),to:run('new',1301.2345,-6.5)}];
  const text='The climate change impact is 1,234.6 kg CO2 eq (1.23 t CO2 eq, 1235 in Table 3). Water use fell by 7.9 m3. In 2024, 12 samples were taken. Another 1.2346 × 10^3 kg CO2 eq is quoted. The old 1234 is truncated.';
  const f=stale(text,pairs).found;assert.deepEqual(f.map(x=>[x.text,x.replacement]),[['1,234.6','1,301.2'],['1.23','1.30'],['1235','1301'],['7.9','6.5'],['1.2346 × 10^3','1.3012 × 10^3']]);
  assert.equal(f[0].state,'update');assert.equal(f[3].state,'check');assert.equal(text.slice(f[0].at,f[0].at+f[0].length),'1,234.6');
  const two=stale('It is 1.50.',[{from:run('a',1.5,1.5),to:run('b',1.8,2.1)}]).found[0];assert.equal(two.state,'unclear');assert.equal(two.replacement,null);
  assert.equal(stale('Climate change: 1.5 kg CO2 eq',[{from:run('a',1.5,9),to:run('b',1.51,9)}]).found[0].state,'same');
});
let next=18450;
test('Cogito: three scenarios, a retry without doubles, sources and a preview that changes nothing',async t=>{
  const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-cogito-'))});t.after(()=>app.close());const port=next++;
  const api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  const ask=async(m,a={},headers={})=>{const r=await fetch('http://127.0.0.1:'+port+'/cogito/v1/'+m,{method:'POST',headers,body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  await api('db.create',{name:'C',content:'demo'}).catch(()=>api('db.create',{name:'C'}));
  const row=(flow,amount,unit,more={})=>({flow,amount,unit,source:'user',...more});
  await api('operations',{operations:[{op:'create_flow',key:'p',name:'Power C',flowType:'product',property:'Energy'},{op:'create_flow',key:'l',name:'Lithium C',flowType:'product',property:'Mass'},{op:'create_flow',key:'c',name:'Carbon C',flowType:'elementary',property:'Mass'},
    {op:'create_process',key:'g',name:'Grid C',reference:row('$p',1,'kWh'),parameters:[{name:'intensity',value:.5}],exchanges:[row('$c',.5,'kg',{formula:'intensity'})]},{op:'create_process',key:'m',name:'Plant C',reference:row('$l',1,'kg'),exchanges:[row('$p',10,'kWh',{input:true,provider:'$g'})]},{op:'create_system',key:'s',name:'System C',process:'$m'}]});
  const id=async(type,q)=>(await api('list',{type,query:q}))[0].id,cat=await api('save',{object:{'@type':'ImpactCategory',name:'Climate change',refUnit:'kg CO2 eq',impactFactors:[{flow:{'@type':'Flow','@id':await id('Flow','Carbon C')},value:1}]}}),method=(await api('save',{object:{'@type':'ImpactMethod',name:'Own',impactCategories:[{'@type':'ImpactCategory','@id':cat.id,name:'Climate change'}]}})).id;
  const src=await api('save',{object:{'@type':'Source',name:'Chen 2024',textReference:'Chen (2024)',url:'https://doi.org/10.1/x'}}),p=(await api('get',{type:'Process',id:await id('Process','Plant C')})).object;p.processDocumentation={...p.processDocumentation,sources:[{'@type':'Source','@id':src.id,name:'Chen 2024'}]};p.exchanges[1].evidence={source:{'@type':'Source','@id':src.id},page:4,quote:'10 kWh'};await api('save',{object:p,lastChange:p.lastChange||''});
  await api('connections.start',{port,scripts:true});await assert.rejects(ask('info'),/not allowed to connect/);await api('connections.start',{port,cogito:true});await assert.rejects(ask('info'),/Allow AI programs/);await api('db.allowAi',{allow:true});
  await assert.rejects(ask('info',{},{Origin:'http://evil.example'}));assert.equal((await ask('info')).api,1);const system=(await ask('systems')).systems.find(s=>s.name==='System C').id,[par]=(await ask('parameters',{system})).parameters.filter(p=>p.name==='intensity');
  const before=(await api('state')).revision,start=(k,v)=>ask('calculate',{request:'paper-7/'+k,system,method,name:'Grid '+v,parameters:{[par.key]:v}}),runs=[];for(const [k,v] of [['a',.5],['b',.3],['c',.0512]])runs.push(await start(k,v));
  assert.deepEqual(runs.map(r=>r.impacts[0].amount.toFixed(3)),['5.000','3.000','0.512']);assert.equal(new Set(runs.map(r=>r.run)).size,3);
  // The connection breaks, and Cogito asks again.
  const again=await start('b',.3);assert.equal(again.run,runs[1].run);assert.ok(again.repeated);assert.equal((await ask('runs')).runs.length,3);await assert.rejects(start('b',.4),/other settings/);await assert.rejects(ask('calculate',{request:'x',system,method,parameters:{nothing:1}}),/Unknown parameter/);
  const r=await ask('run',{run:runs[0].run});assert.equal(r.digest,runs[0].digest);assert.ok(r.current);assert.equal((await api('state')).revision,before);
  const s=(await ask('sources',{run:runs[0].run})).sources;assert.equal(s[0].name,'Chen 2024');assert.deepEqual([s[0].numbers[0].page,s[0].numbers[0].quote],[4,'10 kWh']);
  // The model changes. The frozen run stays, and the paper is only previewed.
  const g=(await api('get',{type:'Process',id:await id('Process','Grid C')})).object;g.parameters[0].value=.6;await api('save',{object:g,lastChange:g.lastChange||''});const fresh=await ask('calculate',{request:'new',system,method}),old=await ask('run',{run:runs[0].run});assert.equal(old.digest,r.digest);assert.equal(old.current,false);
  const text='Table 3. Climate change: 5.00 kg CO2 eq. In reply to the reviewer, the value of 5.00 is explained.',v=await ask('preview',{text,pairs:[{from:runs[0].run,to:fresh.run}]});assert.deepEqual(v.found.map(f=>f.replacement),['6.00','6.00']);
  for(const m of ['save','operations','../../api/save','toString'])await assert.rejects(ask(m,{}));
});
