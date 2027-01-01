// Makes an EPD from a calculation and by hand in the interface. Usage: node test/ui-epd.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync,statSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright'),out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-epd-'));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1100},locale:'en-US',acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(9000);
const call=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
const view=page.locator('.stage>.page:visible').first(),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),shot=async n=>{await page.waitForTimeout(300);await page.screenshot({path:path.join(out,'epd-'+n+'.png')});},pick=async t=>{await box.locator('input').fill(t);await box.locator('.pick').filter({hasText:t}).first().click();};
try{
  await call('db.create',{name:'E',content:'demo'});const s=(await call('get',{type:'ProductSystem',id:(await call('list',{type:'ProductSystem'}))[0].id})).object,list=await call('list',{type:'Process'}),p=x=>({'@type':'Process','@id':x.id,name:x.name});
  s.analysisGroups=[{name:'A3',processes:[s.refProcess]},{name:'A1',processes:list.filter(x=>x.id!==s.refProcess['@id']).slice(0,5).map(p)}];await call('save',{object:s,lastChange:s.lastChange||''});
  await page.goto(app.url);await page.getByRole('heading',{name:'E',exact:true}).waitFor();await page.evaluate(async([id,name])=>(await import('/app.js')).open('ProductSystem',id,name),[s['@id'],s.name]);await b('Calculate').click();await view.locator('form,.page-head,main').first().waitFor().catch(()=>{});
  await view.getByRole('button',{name:'Calculate'}).last().click();await view.locator('table.impacts').waitFor();await view.getByRole('button',{name:'More exports'}).click();
  await box.getByLabel('Name').fill('Battery EPD');await box.getByLabel('Type').selectOption('Epd');await b('Save data set',box).click();await page.locator('.toast').getByRole('button',{name:'Open'}).click();
  await view.locator('.epd-values tbody tr').nth(1).waitFor();assert.deepEqual(await view.locator('.epd-values th.num').allTextContents(),['A1','A3']);await shot('made');
  const number=async()=>+(await view.locator('.epd-values tbody tr').first().locator('.num').first().textContent()).replace('−','-').replace(/,/g,''),before=await number();
  await view.getByLabel('Amount').first().fill('10');await page.waitForTimeout(400);assert.ok(Math.abs(await number()/before-10)<.001);
  await view.getByText('Publication',{exact:true}).click();await view.getByLabel('Published on').fill('2024-01-01');await view.getByLabel('Valid until').fill('2025-01-01');await view.getByText('This EPD has expired on 2025-01-01.').waitFor();
  await view.getByText('Rules and verification').click();await view.getByLabel('Kind of data').selectOption('SPECIFIC_DATASET');await b('Save').click();await page.getByText('Saved').first().waitFor();
  const w=page.waitForEvent('download');await b('Excel').click();assert.ok(statSync(await (await w).path()).size>3000);await shot('page');
  await view.locator('.grid .link').first().click();await view.getByLabel(/^Value of/).first().waitFor();await shot('result');
  // A result and an EPD by hand.
  await page.evaluate(async()=>(await import('/app.js')).fresh('Result'));await view.getByLabel('Name',{exact:true}).first().fill('By hand');await view.locator('.pickfield').filter({hasText:'Choose'}).first().click();await pick('Sulfuric acid');
  await view.locator('.field').filter({hasText:'Impact method'}).getByRole('button').first().click();await box.locator('.pick').first().click();await b('All categories of the method').click();await view.getByLabel(/^Value of/).first().fill('12.5');await b('Save').click();await page.waitForTimeout(700);
  const made=(await call('list',{type:'Result'})).find(r=>r.name==='By hand');assert.equal((await call('get',{type:'Result',id:made.id})).object.impactResults[0].amount,12.5);
  await page.evaluate(async()=>(await import('/app.js')).fresh('Epd'));await view.getByLabel('Name',{exact:true}).first().fill('Second');await view.locator('.pickfield').first().click();await pick('Sulfuric acid');await b('Module').click();await pick('By hand');await view.getByText('12.5').waitFor();
  await page.evaluate(async()=>{(await import('/ui.js')).ui.language='zh';});await b('Save').click();await page.waitForTimeout(800);assert.equal((await call('list',{type:'Epd'})).length,2);await shot('zh');
  assert.deepEqual(errors,[]);console.log('EPD pages work');
}catch(e){await shot('failed');console.log(errors);console.error(e);process.exitCode=1;}finally{await browser.close();app.close();}
