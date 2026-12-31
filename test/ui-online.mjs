// Finds a product declaration on a (small local) soda4LCA server and loads it in the interface. Usage: node test/ui-online.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';import {client} from './formats/client.mjs';import {sodaServer,epdExport} from './soda.mjs';
const {chromium}=createRequire(import.meta.url)('playwright'),out=process.argv[2]||tmpdir(),app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'cogito-online-'))}),c=client(app);
const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1000},locale:'en-US'}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(9000);let s;
const view=page.locator('.stage>.page:visible').first(),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),shot=async n=>{await page.waitForTimeout(300);await page.screenshot({path:path.join(out,'online-'+n+'.png')});};
try{
  await c.api('db.create',{name:'d',content:'demo'});s=await sodaServer((await epdExport(c)).zip);await c.api('db.create',{name:'E',content:'empty'});
  await page.goto(app.url);await page.getByRole('heading',{name:'E',exact:true}).waitFor();await page.evaluate(async()=>(await import('/app.js')).openDatabase?.('online'));
  if(!await b('Online data').count())await page.locator('nav,aside,header').getByRole('button',{name:/^Database/}).first().click();await b('Online data').click();
  await view.getByLabel('Server').selectOption('');await view.getByLabel('Address').fill(s.url);await view.getByLabel('Address').blur();await view.getByLabel('Search',{exact:true}).fill('battery');await b('Search').click();
  await view.getByLabel('Battery EPD').check();await shot('found');await b('Load 1 into this database').click();await b('Battery EPD').waitFor({timeout:40000});
  await b('Show data stocks').click();await view.getByLabel('Data stock').selectOption({label:'Main'});await b('Load the whole stock').click();await box.getByText('asks for a login').waitFor();await b('Close',box).last().click();
  await b('Log in').click();await box.getByLabel('Name').fill('ann');await box.getByLabel('Password').fill('secret');await b('Log in',box).click();await page.getByText('Logged in').first().waitFor();
  await b('Search').click();await b('Battery EPD').click();await view.locator('.epd-values tbody tr').first().waitFor();await shot('epd');
  assert.deepEqual(errors,[]);console.log('Online data works');
}catch(e){await shot('failed');console.log(errors);console.error(e);process.exitCode=1;}finally{await browser.close();s?.close();app.close();}
