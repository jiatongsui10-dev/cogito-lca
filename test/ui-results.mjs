// Every view of a result, the simulations and the exports in a browser: node test/ui-results.mjs <output folder>
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {startServer} from '../src/server.mjs';
import {client} from './formats/client.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2]||tmpdir(),app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'cogito-results-'))}),{api}=client(app);
await api('db.create',{name:'Results',content:'demo'});
const [system]=await api('list',{type:'ProductSystem'}),get=async(type,id)=>(await api('get',{type,id})).object,save=object=>api('save',{object}),ref=(t,o)=>({'@type':t,'@id':o['@id']||o.id,name:o.name});
// The demo gets everything that a result can show: costs, scores, social data, tags, groups, two parameter sets and a weighting set.
const add=async o=>{const r=await save(o);return get(o['@type'],r.id||r['@id']||r.object?.['@id']);};
let euro=(await api('list',{type:'Currency'}))[0];if(!euro){euro=await add({'@type':'Currency',name:'Euro',code:'EUR',conversionFactor:1});await api('currency.reference',{id:euro['@id']});}
const dq=await add({'@type':'DQSystem',name:'Pedigree',hasUncertainties:false,indicators:[1,2].map(p=>({name:['Reliability','Time'][p-1],position:p,scores:[1,2,3,4,5].map(s=>({position:s,label:'Score '+s}))}))});
const unit=(await api('list',{type:'UnitGroup'}))[0],group=await get('UnitGroup',unit.id);
const soc=await add({'@type':'SocialIndicator',name:'Fair salary',activityVariable:'Working time',activityQuantity:group.defaultFlowProperty,activityUnit:{'@type':'Unit','@id':group.units[0]['@id'],name:'h'},unitOfMeasurement:'%'});
for(const [i,x] of (await api('list',{type:'Location'})).entries())await save({...await get('Location',x.id),latitude:50-i*12,longitude:9+i*25});
const list=await api('list',{type:'Process'}),levels=['LOW_RISK','HIGH_RISK','NO_DATA'];
for(const [i,x] of list.entries()){
  const p=await get('Process',x.id);p.tags=[i%2?'own data':'literature'];p.exchangeDqSystem=ref('DQSystem',dq);p.dqSystem=ref('DQSystem',dq);p.dqEntry='(2;3)';
  p.exchanges.forEach((e,k)=>{e.dqEntry='('+(1+k%5)+';2)';});const q=p.exchanges.find(e=>e.isQuantitativeReference);q.costValue=3+i;q.currency=ref('Currency',euro);
  p.socialAspects=[{socialIndicator:ref('SocialIndicator',soc),activityValue:.2*(i+1),riskLevel:levels[i%3],rawAmount:'10'}];await save(p);
}
const method=await get('ImpactMethod','demo-indicators');method.nwSets=[{'@id':'nw',name:'World 2020',weightedScoreUnit:'Pt',factors:method.impactCategories.map((c,i)=>({impactCategory:c,normalisationFactor:100*(i+1),weightingFactor:.5}))}];await save(method);
const s=await get('ProductSystem',system.id),params=await api('parameters',{target:{type:'ProductSystem',id:system.id}});
const own=params.find(p=>p.key.includes('::')),[at,name]=own.key.split('::'),redef=value=>[{name,value,context:{'@type':'Process','@id':at}}];
s.parameterSets=[{name:'Today',isBaseline:true,parameters:redef(own.value)},{name:'Future',isBaseline:false,parameters:redef(own.value*.8)}];
s.analysisGroups=[{name:'Own site',color:'#aa3300',processes:[ref('Process',s.refProcess)]},{name:'Energy',processes:list.filter(p=>/lectric|eat/.test(p.name)).map(p=>ref('Process',p))}].filter(g=>g.processes.length);await save(s);

const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1100},deviceScaleFactor:2,locale:'en-US',acceptDownloads:true}),errors=[];
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.setDefaultTimeout(8000);
const active=page.locator('.stage>.page:visible'),b=(n,o={})=>active.getByRole('button',{name:n,...o}),shot=async n=>{await page.waitForTimeout(450);await active.evaluate(e=>{const d=e.querySelector('.detail-view');(d||e).scrollIntoView();});await page.screenshot({path:path.join(out,n+'.png')});};
const download=async button=>{const [d]=await Promise.all([page.waitForEvent('download'),button.click()]);return {name:d.suggestedFilename(),data:readFileSync(await d.path())};},text=()=>active.innerText();
const png=d=>assert.equal(d.data.subarray(1,4).toString(),'PNG');
try{
  await page.goto(app.url);await page.getByRole('heading',{name:'Results'}).waitFor();await page.getByRole('button',{name:system.name}).first().click();await b('Calculate',{exact:true}).click();await active.locator('.bar-row').first().waitFor();
  const unfold=()=>active.locator('.setup-line[aria-expanded=false]').click();await unfold();await active.getByLabel('Normalisation and weighting').selectOption('nw');const go=async()=>{const old=await active.locator('.result-head small').first().innerText();await b('Calculate',{exact:true}).click();await page.waitForFunction(t=>!document.querySelector('.busy-line.on')&&[...document.querySelectorAll('.result-head small')].some(e=>e.innerText!==t),old);};
  await go();await b('Normalised and weighted').click();await active.getByText('Single score').waitFor();await shot('r-weighted');
  const base=await active.locator('.impacts tbody .num').first().innerText();
  await unfold();await active.getByLabel('Parameter set').selectOption('Future');await go();await page.waitForFunction(t=>[...document.querySelectorAll('.impacts tbody .num')].some(e=>e.innerText&&e.innerText!==t),base);assert.match(await active.locator('.result-head').innerText(),/World 2020 · Future/);
  await b('Data quality').click();await active.locator('.score').first().waitFor();await shot('r-quality');await active.getByLabel('Add up as').selectOption('MAXIMUM');await page.waitForTimeout(300);
  await b('Social',{exact:true}).click();await active.locator('.indicator summary').first().click();await active.getByText('Low risk').first().waitFor();await active.getByText(/Mean value, weighted by activity: 10 %/).first().waitFor();await active.locator('.chain summary').first().click();await active.locator('.chain .risk-tag').nth(1).waitFor();await active.locator('.chain input').first().check();await shot('r-social');
  await b('All processes').click();await active.getByText('Total requirement').waitFor();const rows=(await download(b('Export all as CSV'))).data.toString();assert.equal(rows.trim().split('\n').length,1+(await active.locator('.detail-view tbody tr').count()));await shot('r-all');
  await b('By place').click();await active.locator('.map circle').first().waitFor();png(await download(b('Save as PNG')));assert.match((await download(b('Save as SVG'))).data.toString(),/^﻿?<svg/);await shot('r-places');
  await b('By group').click();await active.getByLabel('Group by').selectOption('group');await active.getByText('Own site').waitFor();await active.getByLabel('Group by').selectOption('tag');await active.getByText('literature').waitFor();await shot('r-tags');
  await b('Life cycle costs').click();await b('Sankey diagram').click();await active.locator('svg .node').nth(1).waitFor();assert.equal(await b('By flow').count(),0);await shot('r-cost-sankey');
  await active.locator('.impacts tbody tr').first().click();await active.locator('.detail-head',{hasText:'Climate change'}).waitFor();await active.locator('svg .node').nth(3).waitFor();const nodes=await active.locator('svg .node').count();await active.getByLabel('Most processes').fill('3');await page.keyboard.press('Tab');await page.waitForFunction(n=>document.querySelectorAll('svg .node').length<n,nodes);assert(await active.locator('svg .node').count()<=3);
  await active.getByLabel('Most processes').fill('25');await page.keyboard.press('Tab');await active.locator('svg .node').nth(4).waitFor();png(await download(b('Save as PNG')));await shot('r-sankey');
  await b('Inventory',{exact:true}).click();await active.getByRole('row',{name:/Methane, fossil/}).getByRole('button',{name:'Trace'}).click();await active.locator('.detail-head h2',{hasText:'Methane, fossil'}).waitFor();await active.locator('.bar-row').first().waitFor();await b('Supply chain').click();await active.locator('.supply-row').nth(1).waitFor();await shot('r-flow');
  const exports=async n=>{await b('More exports').click();const d=await download(page.locator('dialog').getByRole('button',{name:n}));await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'detached'});return d;};
  const book=await exports('Excel workbook');writeFileSync(path.join(out,book.name),book.data);assert((await JSZip.loadAsync(book.data)).file('xl/workbook.xml'));const zip=await exports(/^Matrices/);writeFileSync(path.join(out,'matrices.zip'),zip.data);assert((await JSZip.loadAsync(zip.data)).file('A.npy'));
  await b('More exports').click();await page.locator('dialog').getByRole('button',{name:'Save data set'}).click();await page.locator('.toast').getByText(/^Saved: /).waitFor();
  await b('Sensitivity and uncertainty').click();await active.locator('.tornado tbody tr').first().waitFor();await active.getByLabel('Steps').fill('7');await b('Calculate the range').click();await active.locator('.line-chart circle').nth(6).waitFor();
  assert.equal((await download(b('Export CSV'))).data.toString().trim().split('\n').length,8);await shot('r-range');
  await b('Add process').click();await page.locator('dialog .pick').nth(1).click();await active.getByLabel('Runs',{exact:true}).fill('400');await b('Run Monte Carlo').click();await active.locator('.histogram').waitFor();assert.equal((await download(b('Export every run as CSV'))).data.toString().trim().split('\n').length,401);await active.locator('.histogram').scrollIntoViewIfNeeded();await page.waitForTimeout(300);await page.screenshot({path:path.join(out,'r-monte.png')});
  await active.getByLabel('Runs',{exact:true}).fill('100000');await b('Run Monte Carlo').click();await active.getByText('/ 100,000').waitFor();await b('Stop').click();await active.getByText(/Stopped before 100000/).waitFor();
  // Without a method the inventory remains.
  await page.locator('.tab button').filter({hasText:'Result:'}).first().click();await unfold();await active.getByLabel('Impact method').selectOption('');await go();await active.locator('.result-head').getByText('No method').waitFor();await b('Inventory',{exact:true}).click();await active.getByRole('row',{name:/Methane, fossil/}).waitFor();await shot('r-none');
  await b('Save as scenario').click();await page.locator('dialog').getByRole('button',{name:'Save',exact:true}).click();await page.locator('.toast').getByText('Scenario saved').waitFor();await page.locator('#app>header').getByRole('button',{name:'Scenarios'}).click();await active.locator('.scenario-table').waitFor();
  assert.deepEqual(errors,[]);console.log('Result workflow passed');
}catch(e){await page.screenshot({path:path.join(out,'failure.png')});console.error(e.message,errors);process.exitCode=1;}
await browser.close();app.close();
