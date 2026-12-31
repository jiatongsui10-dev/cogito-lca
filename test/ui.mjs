// Drives the real interface in a browser. Usage: node test/ui.mjs <output folder>
import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync,chmodSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-lca-'));
writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:fileURLToPath(new URL('./fake-claude.mjs',import.meta.url)),codexPath:'/none',engine:'claude',theme:'light'}));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:940},deviceScaleFactor:2,locale:'en-US',acceptDownloads:true});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
page.setDefaultTimeout(8000);
const settled=()=>page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
const shot=async n=>{await settled();await page.screenshot({path:path.join(out,n+'.png')});},b=(n,o={})=>page.getByRole('button',{name:n,...o});
const active='.stage>.page';
try{
  assert.equal((await fetch(app.url.split('?')[0])).status,403);
  await page.goto(app.url);await b('Open the demo').click();await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();await shot('1-home');
  // The data tree folds away and its place in the window goes to the page; the choice is remembered.
  await b('Data tree').click();await page.locator('nav').waitFor({state:'hidden'});await page.reload();await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();assert.equal(await page.locator('nav').isVisible(),false);await b('Data tree').click();await page.locator('nav').waitFor({state:'visible'});
  await b('Battery recycling, 1 kg treated').first().click();await page.locator(active).getByRole('button',{name:'Calculate',exact:true}).click();
  await page.getByText('By process').waitFor();await page.locator('.bar-row').first().waitFor();await shot('2-result');
  const total=await page.locator('.impacts tbody tr').first().locator('.num').innerText();
  await b('Supply chain').click();await page.locator('.supply-row').nth(4).waitFor();await shot('3-tree');
  await b('Sankey diagram').click();await page.locator('svg .node').nth(3).waitFor();await shot('4-network');
  await b('Inventory').click();await page.getByRole('cell',{name:'Methane, fossil'}).waitFor();
  await b('Save as scenario').click();await page.locator('dialog').getByRole('button',{name:'Save',exact:true}).click();await page.locator('dialog').waitFor({state:'detached'});
  // The settings folded after the calculation. A change is marked until it is calculated.
  const setup=page.locator(active).locator('.setup-line');assert.match(await setup.innerText(),/1 kg · Demo indicators.*As set in each process/s);assert.equal(await page.locator('.setup').first().isVisible(),false);assert.equal(await page.locator('.btn.primary:visible').count(),1);await setup.click();
  await page.getByText('Parameters for this run').click();await page.getByLabel('nickel_recovery').fill('0.6');await page.getByLabel('Regionalised').check();assert.match(await setup.innerText(),/regionalised · 1 parameter changed\s*Changed, not calculated yet/);await page.locator('.setup').getByRole('button',{name:'Calculate',exact:true}).click();
  await page.waitForFunction(t=>{const x=document.querySelector('.impacts tbody .num');return x&&x.innerText!==t;},total);
  assert.match(await page.locator('.result-head').innerText(),/regionalised/);await b('Save as scenario').click();await page.locator('dialog input').fill('Low nickel recovery');await page.locator('dialog').getByRole('button',{name:'Save',exact:true}).click();await page.locator('dialog').waitFor({state:'detached'});
  await page.locator('#app>header').getByRole('button',{name:'Scenarios'}).click();await page.locator('.scenario-table tbody tr').nth(1).waitFor();await shot('5-scenarios');
  await page.locator('.tab button').filter({hasText:'Result:'}).first().click();await b('Sensitivity and uncertainty').click();await page.locator('.tornado tbody tr').first().waitFor();
  await page.getByLabel('Runs',{exact:true}).fill('300');await b('Run Monte Carlo').click();await page.getByRole('columnheader',{name:'Median'}).waitFor();await shot('6-sensitivity');
  // Without automatic links only the reference process counts, as in openLCA.
  await page.locator('nav .kinds').getByRole('button',{name:/^Product systems/}).click();await page.locator('nav').getByRole('button',{name:/^Battery recycling/}).last().click();
  await page.locator('.page:visible').locator('summary',{hasText:'Settings'}).click();await page.locator('.page:visible').getByLabel(/^Suppliers/).selectOption('given');await page.getByText('Only the reference process itself is calculated').waitFor();await page.locator('.page:visible').getByLabel(/^Suppliers/).selectOption('lock');
  await page.keyboard.press('Control+s');await page.locator('.toast').getByText('Saved',{exact:true}).waitFor();await page.getByText(/fixed links between \d+ processes/).waitFor();await shot('6b-links');
  await page.locator('nav .kinds').getByRole('button',{name:/^Processes/}).click();await page.locator('nav .item').filter({hasText:'Hydrometallurgical'}).click();await page.getByText('Outputs and credits').waitFor();await page.waitForTimeout(400);await shot('7-process');
  assert.equal(await page.locator('.tab[aria-selected=true]').getByText('●').count(),0,'opening a process must not change it');
  await b('Input',{exact:true}).click();await page.locator('dialog .pick').first().waitFor();await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'detached'});
  for(const state of ['visible','hidden','visible']){await b('Assistant',{exact:true}).click();await page.locator('aside').waitFor({state});}
  const heat=page.locator('.exchanges tr',{hasText:'Heat, natural gas'}).getByLabel('Amount or formula');
  await heat.fill('2 * power_use');await page.getByText('= 3.8').waitFor();await page.keyboard.press('Control+s');await page.locator('.toast').getByText('Saved').waitFor();
  await page.locator('#app>header').getByRole('button',{name:'History'}).click();await b('Undo').last().click();await page.getByRole('cell',{name:'Undone'}).waitFor();
  await b(/^Allow for/).click();await page.locator('.composer textarea').fill('Build a cathode drying step that uses 2 kWh per kg');await b('Send').click();
  await page.locator('.proposal').waitFor();await b('Send').waitFor();await shot('8-assistant');
  await b('Confirm and save').click();await page.locator('.card-actions').getByText('Saved').waitFor();await page.locator('.card-actions .link').first().click();await page.locator('.title').waitFor();
  assert.equal(await page.locator('.title').inputValue(),'Cathode drying');await shot('9-confirmed');
  // Unsaved text, the shown result and the simulation must survive a change of language, without a new calculation.
  await page.locator('.page textarea').last().fill('Unsaved text');let calculations=0;page.on('request',r=>{if(/\/api\/(calculate|sensitivity|uncertainty|runs.start)$/.test(r.url()))calculations++;});
  const visit=async n=>{await page.locator('.tab button:not(.x)').nth(n).click();await settled();return page.locator(active).innerText();},numbers=t=>t.match(/[−\d][\d.,e−]*\d/g).join(' ');
  const before=[await visit(1),await visit(2),await visit(3)];await page.locator('.tab button:not(.x)').last().click();
  await b('Settings').click();await page.locator('dialog').getByLabel('Language').selectOption('zh');await page.locator('dialog').getByLabel('Theme').selectOption('dark');await page.locator('dialog').getByRole('button',{name:'Save',exact:true}).click();
  await page.locator('dialog').waitFor({state:'detached'});await page.locator('.kinds').getByText('过程').waitFor();await page.waitForTimeout(400);await shot('10-chinese-dark');
  assert.equal(await page.locator('.page textarea').last().inputValue(),'Unsaved text');assert(await page.locator('.page-head').getByRole('button',{name:'保存'}).isEnabled());
  const titles=(await page.locator('.tabs').innerText());for(const t of ['结果：','情景','敏感性：','记录'])assert(titles.includes(t),t);
  for(const n of [1,2,3]){const text=await visit(n);assert.match(text,/影响类别/);assert.doesNotMatch(text,/Impact category|Parameter|Scenario\b|Median|By process/);if(n!==2)assert.equal(numbers(text),numbers(before[n-1]));await shot('11-chinese-'+n);}
  assert.equal(calculations,0);assert.match(await page.locator('aside').innerText(),/个步骤[\s\S]*已保存/);
  await page.locator('#app>header').getByRole('button',{name:'设置'}).click();await page.locator('dialog select').first().selectOption('en');await page.locator('dialog').getByRole('button',{name:'保存',exact:true}).click();await page.locator('dialog').waitFor({state:'detached'});
  await page.waitForFunction(()=>/^Result: /m.test(document.querySelector('.tabs').innerText));for(const n of [1,2,3])assert.equal(await visit(n),before[n-1]);assert.equal(calculations,0);
  await page.locator('#app>header').getByRole('button',{name:'Settings'}).click();await page.locator('dialog select').first().selectOption('zh');await page.locator('dialog').getByRole('button',{name:'Save',exact:true}).click();await page.locator('dialog').waitFor({state:'detached'});
  await page.locator('.tab button:not(.x)').last().click();await page.locator('.kinds').getByText('过程').waitFor();
  // Export, add the file to the same database, then open it as a database of its own.
  await b('导入 / 导出').click();await page.locator('dialog select').last().selectOption('jsonld');const d=page.waitForEvent('download');await b('导出当前数据库').click();await (await d).saveAs(path.join(out,'export.zip'));
  await page.locator('dialog[open]').waitFor({state:'detached'});
  await b('导入 / 导出').click();{const c=page.waitForEvent('filechooser');await b('选择文件').click();await (await c).setFiles(path.join(out,'export.zip'));}await page.getByText(/新增 0，更新 0/).waitFor();
  // With reduced motion nothing may move, and every view still has to work.
  await page.emulateMedia({reducedMotion:'reduce'});await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'detached'});
  await page.locator('.tab button').filter({hasText:'结果：'}).first().click();await page.locator('.segments button').nth(4).click();await page.locator('.bar-row').first().waitFor();
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
  assert.deepEqual(errors,[]);console.log('UI workflow passed');
}catch(e){await shot('failure');console.error(e.message,errors);process.exitCode=1;}
await browser.close();app.close();
