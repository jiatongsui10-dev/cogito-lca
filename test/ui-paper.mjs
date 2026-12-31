// Builds a model from a paper with a stand-in for Claude Code and checks it line by line. Usage: node test/ui-paper.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync,writeFileSync,chmodSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright'),out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-paper-')),fake=fileURLToPath(new URL('./fake-claude.mjs',import.meta.url));chmodSync(fake,0o755);
writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:fake,codexPath:'/none',engine:'claude',theme:'light'}));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1600,height:1000},locale:'en-US'}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
const call=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
const view=page.locator('.stage>.page:visible').first(),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),shot=async n=>{await page.waitForTimeout(400);await page.screenshot({path:path.join(out,'paper-'+n+'.png')});};
try{
  const maker=await browser.newPage();await maker.setContent(`<body style="font-family:serif"><h1>Recycling of spent NMC black mass</h1><p>The functional unit is the treatment of 1 kg of black mass.</p><div style="page-break-after:always"></div><h2>Table 2. Inventory for 1 t of black mass</h2><table cellpadding=8><tr><th>Input</th><th>Amount</th><th>Unit</th></tr><tr><td>Sulfuric acid (98%)</td><td>1,150</td><td>kg</td></tr><tr><td>Electricity</td><td>850</td><td>kWh</td></tr></table><p>处理 1 kg 黑粉消耗碳酸钠 0.38 kg。</p></body>`);
  const file=path.join(dir,'paper.pdf');await maker.pdf({path:file});await maker.close();
  await call('db.create',{name:'P',content:'demo'});await call('db.allowAi',{allow:true});const {id}=await call('save',{object:{'@type':'Source',name:'Li et al. 2024'}});
  await page.goto(app.url);await page.getByRole('heading',{name:'P',exact:true}).waitFor();await page.evaluate(async id=>(await import('/app.js')).open('Source',id,'Li et al. 2024'),id);
  await view.locator('input[type=file]').setInputFiles(file);await b('Read').waitFor();await b('Build a model…').click();await box.getByText('can read the text of these 2 pages').waitFor();await box.getByRole('textbox').last().fill('Table 2');await shot('share');await b('Share and start',box).click();
  await page.getByRole('button',{name:'Check line by line'}).click();await view.locator('.review-row.doubtful').waitFor();await view.locator('.paper-mark').first().waitFor();await view.getByText('The amount does not follow').waitFor();
  assert.match(await view.locator('.review-rows>.note').textContent(),/5 numbers, 2 found in the paper, 2 to check, 1 estimates/);await shot('review');
  // The slip of the decimal point is corrected, the row without a place is left out, the estimate stays one.
  await b('Use 0.85').click();await view.getByLabel('I compared this with the paper').check();await view.getByLabel(/^Take over: Heat/).uncheck();await view.getByRole('button',{name:/Soda ash/}).click();await view.locator('blockquote').getByText('碳酸钠').waitFor();await view.locator('.paper-mark').first().waitFor();await shot('checked');
  assert.match(await view.locator('.review-rows>.note').textContent(),/0 to check/);await b('Save').click();await view.locator('.exchanges').getByText('Sulfuric acid').waitFor();
  const p=(await call('get',{type:'Process',id:(await call('list',{type:'Process',query:'Black mass leaching'}))[0].id})).object;assert.deepEqual(p.exchanges.map(e=>e.amount),[1,1.15,.85,.38,.2]);assert.equal(p.exchanges[2].evidence.checked,true);
  // From a saved number back to the paper.
  await view.getByRole('button',{name:'Details of Electricity, medium voltage'}).click();await b('Show in the paper',box).click();await view.locator('.paper-mark').first().waitFor();assert.equal(await view.getByLabel('Page',{exact:true}).inputValue(),'2');await shot('source');
  await page.evaluate(async()=>{(await import('/ui.js')).ui.language='zh';});await b('Build a model…').click();await box.getByText('共享并开始').waitFor();await shot('zh');
  assert.deepEqual(errors,[]);console.log('Models from papers work');
}catch(e){await shot('failed');console.log(errors);console.error(e);process.exitCode=1;}finally{await browser.close();app.close();}
