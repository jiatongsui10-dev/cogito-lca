// Opens files the way a person does: start screen, dropping, cancelling, damaged files. Usage: node test/ui-files.mjs <folder made by Formats.java> <output folder>
import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const [from,out=tmpdir()]=process.argv.slice(2),dir=mkdtempSync(path.join(tmpdir(),'cogito-lca-'));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1300,height:860},deviceScaleFactor:2,locale:'en-US',acceptDownloads:true});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/status of 400/.test(m.text()))errors.push(m.text());});page.setDefaultTimeout(20000);
const b=(n,o={})=>page.getByRole('button',{name:n,...o}),shot=async n=>{await page.waitForTimeout(350);await page.screenshot({path:path.join(out,n+'.png')});};
const pick=async(button,files)=>{const c=page.waitForEvent('filechooser');await button.click();await (await c).setFiles(files);};
const gone=()=>page.locator('dialog[open]').waitFor({state:'detached'});
const drop=async file=>{const t=await page.evaluateHandle(([data,name])=>{const t=new DataTransfer();t.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name));return t;},[readFileSync(file).toString('base64'),path.basename(file)]);
  for(const type of ['dragenter','dragover','drop'])await page.dispatchEvent('body',type,{dataTransfer:t});};
try{
  await page.goto(app.url);await b(/Open a database file/).waitFor();await shot('start');
  const broken=path.join(dir,'broken.zolca');writeFileSync(broken,readFileSync(path.join(from,'sample.zolca')).subarray(0,90000));
  await pick(b(/Open a database file/),broken);await page.getByText(/is damaged or not complete/).waitFor();await shot('damaged');await b('Close').last().click();await gone();
  await pick(b(/Open a database file/),path.join(from,'sample.zolca'));await page.locator('[role=progressbar]').waitFor();await shot('progress');
  await page.getByRole('heading',{name:'sample',exact:true}).waitFor();await gone();await shot('opened');
  await page.locator('nav .kinds').getByRole('button',{name:/^Processes/}).click();await page.locator('nav .item',{hasText:/^P3\b/}).first().click();await page.getByText('Outputs and credits').waitFor();
  // Dropping asks first when a database is open.
  await drop(path.join(from,'ecospold2.zip'));await page.getByText(/Open as a database of its own/).waitFor();await shot('drop');await b('Open as a database').click();
  await page.getByText('Opened, with remarks').waitFor();await shot('remarks');await b('Close').last().click();await gone();await page.getByRole('heading',{name:'ecospold2'}).waitFor();
  // Cancelling leaves the open database and no files behind.
  await pick(b('Open a database file').first(),path.join(from,'ilcd.zip'));await b('Cancel').click();await gone();await page.waitForTimeout(800);
  assert.equal(await page.locator('header select').inputValue(),'ecospold2');
  assert.deepEqual(readdirSync(path.join(dir,'temp')),[]);
  await pick(b('Open a database file').first(),path.join(from,'sample.zolca'));await page.getByRole('heading',{name:'sample 2'}).waitFor();await gone();
  for(const f of ['zolca','jsonld','ilcd','ecospold1','simapro','excel','library']){
    await b('Import / export').click();if(f==='zolca')await shot('transfer');await page.locator('dialog select').last().selectOption(f);const d=page.waitForEvent('download');await b('Export this database').click();if(f==='ecospold1'){await page.getByText('BAFU',{exact:false}).first().waitFor();await shot('ecospold1');await b('Export',{exact:true}).click();}
    const file=await d;await file.saveAs(path.join(out,'exported',f+path.extname(file.suggestedFilename())));console.log(file.suggestedFilename(),statSync(path.join(out,'exported',f+path.extname(file.suggestedFilename()))).size);await gone();
  }
  // A library package says what it holds before it is read, and what came of it afterwards.
  await pick(b('Open a database file').first(),path.join(out,'exported/library.zip'));await page.getByText('Libraries in these files').waitFor();await shot('library');await b('Read the data').click();await page.getByText('Libraries read').or(page.getByText('Opened, with remarks')).waitFor();await shot('library-read');await b('Close',{exact:true}).last().click();await gone();
  await page.locator('#app>header').getByRole('button',{name:'Settings'}).click();await page.locator('dialog select').first().selectOption('zh');await page.locator('dialog').getByRole('button',{name:'Save',exact:true}).click();await gone();
  await b('导入 / 导出').click();await shot('transfer-zh');await page.keyboard.press('Escape');await gone();
  await pick(b('打开数据库文件').first(),path.join(from,'ecospold2.zip'));await page.getByText('已打开，但有提示').waitFor();await page.getByText('文件中未能导入的过程数据集').waitFor();await shot('remarks-zh');
  assert.deepEqual(errors,[]);console.log('File workflow passed');
}catch(e){await shot('failure');console.error(e.message,errors);process.exitCode=1;}
await browser.close();app.close();
