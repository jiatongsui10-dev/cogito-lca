// Ranges over several parameters, groups from a template, trial draws, coverage of a method and similar categories in the window. Usage: node test/ui-compare.mjs <output folder>
import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-compare-'));
writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:'/none',codexPath:'/none',theme:'light'}));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US',acceptDownloads:true});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.setDefaultTimeout(6000);
const view=page.locator('.stage>.page'),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),shot=async n=>{await page.waitForTimeout(350);await page.screenshot({path:path.join(out,'compare-'+n+'.png')});};
const call=(m,a={})=>page.evaluate(async([m,a])=>(await import('/ui.js')).call(m,a),[m,a]),open=(type,id,name)=>page.evaluate(async a=>{const {open,refresh}=await import('/app.js');await refresh();open(...a);},[type,id,name]);
try{
  await page.goto(app.url);await page.getByRole('button',{name:'Open the demo'}).click();await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();
  const [s]=await call('list',{type:'ProductSystem'}),get=async(type,id)=>(await call('get',{type,id})).object,sys=await get('ProductSystem',s.id);
  // Groups: a template, then the processes, then what is left without a group.
  await open('ProductSystem',s.id,s.name);await view.locator('details',{hasText:'Analysis groups'}).locator('summary').first().click();await b('From a template…').click();
  await box.getByLabel('A1',{exact:false}).first().waitFor();await box.getByText(/not from this program/).waitFor();await shot('1-modules');
  await box.getByLabel('Template').selectOption('recycling');await box.getByText(/not a standard/).waitFor();await box.getByLabel('Thermal treatment').uncheck();await b('Add the groups',box).click();await box.waitFor({state:'detached'});
  assert.equal(await view.locator('table.groups tbody tr').count(),10);assert.equal(await view.locator('table.groups input[value="Thermal treatment"]').count(),0);
  await b('Assign processes…').click();const first=box.locator('tbody select').first(),label=await first.getAttribute('aria-label');const before=await box.locator('p.note').first().textContent();await first.selectOption('Energy supply');assert.notEqual(await box.locator('p.note').first().textContent(),before);await shot('2-assign');await b('Done',box).click();
  await view.locator('table.groups tr',{hasText:label.slice('Group of '.length)}).waitFor();await page.keyboard.press('Control+s');await page.locator('.toast').getByText('Saved',{exact:true}).waitFor();
  assert.equal((await get('ProductSystem',s.id)).analysisGroups.find(g=>g.name==='Energy supply').processes.length,1);
  // Result: groups, coverage, range.
  await page.evaluate(async id=>{const {open}=await import('/app.js');open('calculation','',()=>'Result',{target:{type:'ProductSystem',id,name:'Battery recycling'}});},s.id);
  await b('Calculate').click();await view.locator('.impacts tbody tr').first().waitFor();
  await b('Sensitivity and uncertainty').click();await view.locator('.tornado tbody tr').first().waitFor();await view.locator('.ranges').scrollIntoViewIfNeeded();
  const rows=view.locator('.ranges tbody tr'),set=async(i,from,to)=>{await rows.nth(i).getByLabel('From',{exact:true}).fill(String(from));await rows.nth(i).getByLabel('To',{exact:true}).fill(String(to));};
  await set(0,1,2);await b('Parameter').click();await set(1,0.5,1);await view.getByLabel('Steps').fill('5');await view.getByText('5 calculations').waitFor();await b('Calculate the range').click();await view.locator('.scan tbody tr').nth(4).waitFor();
  assert.deepEqual(await view.locator('.scan tbody tr').nth(2).locator('td').allTextContents().then(a=>a.slice(0,3)),['3','1.5','0.75']);await shot('3-range');
  const w=page.waitForEvent('download');await b('Excel').click();const zip=await JSZip.loadAsync(readFileSync(await(await w).path()));assert.match(await zip.file('xl/workbook.xml').async('string'),/Settings.*Steps.*Problems/s);
  await view.getByLabel('Change them').selectOption('1');await view.getByText('25 calculations').waitFor();await b('Calculate the range').click();await view.locator('.crossed tbody tr').nth(4).waitFor();assert.equal(await view.locator('.crossed tbody tr').first().locator('td').count(),5);await shot('4-combinations');
  await view.getByLabel('Steps').fill('60');await view.getByText('3,600 combinations',{exact:false}).waitFor();assert(await b('Calculate the range').isDisabled());
  // Trial draws before a distribution is saved.
  const root=await get('Process',sys.refProcess['@id']);await open('Process',root['@id'],root.name);const unsure=view.getByRole('button',{name:/^Uncertainty of /}).first();await unsure.click();
  await box.getByLabel('Distribution').selectOption('NORMAL_DISTRIBUTION');await box.getByLabel('Standard deviation').fill('100');await box.getByLabel('Count draws above').fill('50');await b('Try it',box).click();await box.locator('svg.histogram').waitFor();await box.getByText(/opposite sign/).waitFor();await box.getByText(/above your upper limit/).waitFor();await shot('5-trial');
  await box.getByLabel('Standard deviation').fill('-1');assert.equal(await box.locator('svg.histogram').count(),0);await b('Try it',box).click();await box.getByText(/cannot be used/).waitFor();await b('Cancel',box).click();
  assert.equal(JSON.stringify((await get('Process',root['@id'])).parameters),JSON.stringify(root.parameters));
  // Coverage of an impact category, and categories like it.
  await page.evaluate(async id=>{const {open}=await import('/app.js');open('calculation','',()=>'Result 2',{target:{type:'ProductSystem',id,name:'Battery recycling'}});},s.id);
  if(!await view.locator('.impacts tbody tr').count())await b('Calculate').click();await view.locator('.impacts tbody tr').first().waitFor();await b('Coverage').click();await view.locator('.filters select').selectOption({index:1});await view.locator('table.coverage tbody tr').first().waitFor();await shot('6-coverage');
  const c=(await call('list',{type:'ImpactCategory'}))[0];await open('ImpactCategory',c.id,c.name);await view.locator('details',{hasText:'Similar categories'}).locator('summary').first().click();await b('Compare with all categories').click();await page.waitForTimeout(600);await shot('7-similar');
  // Chinese: no English sentence is left in the new parts.
  await page.evaluate(async()=>{const {ui}=await import('/ui.js'),{app}=await import('/app.js');ui.language='zh';});await open('ProductSystem',s.id,s.name);await page.evaluate(async()=>{const {app}=await import('/app.js');await app.active.load();});await view.locator('details',{hasText:'分析组'}).first().waitFor();await view.getByRole('button',{name:'从模板添加…'}).click();await box.getByText('并非程序',{exact:false}).or(box.getByText('而非本程序',{exact:false})).waitFor();await shot('8-chinese');
  assert.deepEqual(errors,[]);console.log('Ranges, groups, trial draws and coverage work in the window');
}catch(e){console.log(errors);await shot('failure');throw e;}finally{await browser.close();app.close();}
