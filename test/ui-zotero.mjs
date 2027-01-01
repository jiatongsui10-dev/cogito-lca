// Takes sources over from a stand-in for Zotero. Usage: node test/ui-zotero.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';import {fakeZotero} from './fake-zotero.mjs';
const {chromium}=createRequire(import.meta.url)('playwright'),out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-zotero-')),file=path.join(dir,'chen.txt');writeFileSync(file,'Brine 4.1 kg CO2 per kg of lithium carbonate.');
const item=(key,title,by,year)=>({key,itemType:'journalArticle',title,date:String(year),DOI:'10.1000/'+key.toLowerCase(),creators:[{creatorType:'author',lastName:by,firstName:'A.'}]});
const z=await fakeZotero({files:{FILE0001:file},groups:[{id:77,name:'Battery group'}],items:{user:{ITEM0001:item('ITEM0001','Lithium from salt lakes','Chen',2024),ITEM0002:item('ITEM0002','Spodumene leaching','Wang',2023),FILE0001:{key:'FILE0001',parentItem:'ITEM0001',itemType:'attachment',linkMode:'imported_file',filename:'chen.txt'}},'groups/77':{}}});
const app=await startServer({dir,zoteroPort:z.port}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1400,height:950},locale:'en-US'}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(9000);
const call=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
const view=page.locator('.stage>.page:visible').first(),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),shot=async n=>{await page.waitForTimeout(300);await page.screenshot({path:path.join(out,'zotero-'+n+'.png')});};
try{
  await call('db.create',{name:'Z'});await page.goto(app.url);await page.getByRole('heading',{name:'Z',exact:true}).waitFor();await b('Import / export',page).click();await b('Choose items',box).click();
  await box.getByText('Spodumene leaching').waitFor();await box.getByRole('searchbox').fill('salt');await box.getByText('Spodumene leaching').waitFor({state:'detached'});await box.getByLabel(/Lithium from salt lakes/).check();await shot('choose');await b('Add 1',box).click();
  await view.getByRole('link',{name:'Show in Zotero'}).waitFor();assert.equal(await view.getByRole('link',{name:'Show in Zotero'}).getAttribute('href'),'zotero://select/library/items/ITEM0001');await b('Check the link').click();await view.getByText('The item and its file are where they were.').waitFor();
  writeFileSync(file,'Changed');await b('Check the link').click();await view.getByText('The file in Zotero has changed.').waitFor();await shot('source');
  await b('Read').click();assert.equal(await view.getByRole('link',{name:'Open in Zotero'}).getAttribute('href'),'zotero://open-pdf/library/items/FILE0001?page=1');
  z.on=false;await b('Import / export',page).click();await b('Choose items',box).click();await page.locator('.toast').getByText(/does not allow other programs/).waitFor();
  assert.deepEqual(errors,[]);console.log('Zotero works');
}catch(e){await shot('failed');console.log(errors);console.error(e);process.exitCode=1;}finally{await browser.close();app.close();z.close();}
