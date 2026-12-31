// Reads a flow sheet of HSC Sim and writes a One Click LCA table in the interface. Usage: node test/ui-industry.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync,statSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright'),out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-ind-'));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1000},locale:'en-US',acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(9000);
const call=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
const box=page.locator('dialog[open]').last(),b=(name,at)=>at.getByRole('button',{name,exact:true}),shot=async n=>{await page.waitForTimeout(300);await page.screenshot({path:path.join(out,'industry-'+n+'.png')});};
try{
  await call('db.create',{name:'E',content:'demo'});await page.goto(app.url);await page.getByRole('heading',{name:'E',exact:true}).waitFor();
  const file=path.join(dir,'leach.json');writeFileSync(file,JSON.stringify({HSCSimFlowsheet:{info:{processname:'Leaching of black mass'},input_streams:[{name:'Black mass',unit:'t/h',value:2,type:'raw material'},{name:'Power',unit:'kW',value:150}],output_streams:[{name:'Leach solution',unit:'t/h',value:9},{name:'Residue',unit:'t/h',value:.5}]}}));
  await page.getByRole('button',{name:'Import / export'}).first().click();const w=page.waitForEvent('filechooser');await b('Choose a flow sheet',box).click();await (await w).setFiles(file);
  await box.getByText('Black mass').waitFor();await b('Create the process',box).click();await page.getByText('Choose the main product among the outputs').first().waitFor();
  await box.getByLabel('Main product: Leach solution').check();await shot('sheet');await b('Create the process',box).click();
  const view=page.locator('.stage>.page:visible').first();await view.getByRole('button',{name:'Leach solution',exact:true}).waitFor();await shot('process');
  await b('One Click LCA',view).click();await shot('oneclick');const d=page.waitForEvent('download');await b('Export',box).click();assert.ok(statSync(await (await d).path()).size>2000);await page.getByText('2 rows exported',{exact:false}).first().waitFor();
  assert.deepEqual(errors,[]);console.log('Industry files work');
}catch(e){await shot('failed');console.log(errors);console.error(e);process.exitCode=1;}finally{await browser.close();app.close();}
