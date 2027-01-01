// Compares variants, writes a report and passes a study on through the interface. Usage: node test/ui-projects.mjs <output folder>
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-project-'));
writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:'/none',codexPath:'/none',theme:'light'}));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1100},locale:'en-US',acceptDownloads:true});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.setDefaultTimeout(6000);
const view=page.locator('.stage>.page'),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),shot=async(n,full)=>{await page.waitForTimeout(350);if(full)await full.screenshot({path:path.join(out,'project-'+n+'.png')});else await page.screenshot({path:path.join(out,'project-'+n+'.png')});};
const call=(m,a={})=>page.evaluate(async([m,a])=>(await import('/ui.js')).call(m,a),[m,a]),saved=async()=>{await page.locator('.toast').waitFor({state:'detached'}).catch(()=>{});await page.keyboard.press('Control+s');await page.locator('.toast').getByText('Saved',{exact:true}).waitFor();},file=async run=>{const w=page.waitForEvent('download');await run();const d=await w;return {name:d.suggestedFilename(),path:await d.path()};},segment=n=>view.locator('.segments').getByRole('button',{name:n}).click();
try{
  await page.goto(app.url);await page.getByRole('button',{name:'Open the demo'}).click();await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();
  const m=(await call('get',{type:'ImpactMethod',id:'demo-indicators'})).object;m.nwSets=[{'@type':'NwSet','@id':'w',name:'World',weightedScoreUnit:'pt',factors:m.impactCategories.map((c,i)=>({impactCategory:c,normalisationFactor:i?.5:4,weightingFactor:i?1:3}))}];await call('save',{object:m});
  await page.locator('.kinds').getByRole('button',{name:/^Projects/}).click();await page.locator('.nav-tools').getByRole('button',{name:'New'}).click();await view.locator('.title').fill('Recycling options');
  await b('Impact method').click();await box.locator('.pick').first().click();await view.getByLabel('Normalisation and weighting').selectOption('w');
  await b('Variant').click();await box.locator('.pick').first().click();await view.locator('.variants').waitFor();await b('Parameter').click();await box.locator('.pick',{hasText:'power_use'}).click();await view.getByLabel(/^power_use/).waitFor();
  await b('Duplicate').click();await view.getByLabel('Name of the variant').nth(1).fill('More power');await view.getByLabel(/^power_use/).nth(1).fill('3.8');await view.locator('.page-head').click();await b('Duplicate').first().click();await view.getByLabel('Name of the variant').nth(1).fill('Poor recovery');
  await b('Parameter').click();await box.locator('.pick',{hasText:'nickel_recovery'}).click();await view.getByLabel(/^nickel_recovery/).nth(1).fill('0.6');
  await b('Calculate variants').click();await view.locator('.report-table').first().waitFor();await shot('1-setup');
  await segment('Relative');await view.locator('svg.chart').waitFor();await segment('Contributions');await view.locator('.chart-legend').waitFor();await shot('2-contributions');let f=await file(()=>b('Figure PNG').click());assert.equal(readFileSync(f.path)[1],0x50);writeFileSync(path.join(out,'project-figure.png'),readFileSync(f.path));
  await segment('Single score');await view.locator('svg.chart').waitFor();f=await file(()=>b('Excel').click());assert.match(f.name,/\.xlsx$/);writeFileSync(path.join(out,'project.xlsx'),readFileSync(f.path));
  await b('Record this result').click();await page.locator('.toast').getByText(/^Recorded/).waitFor();await saved();await view.getByText(/^Recorded .*Cogito LCA/).waitFor();
  await b('Compare with the recorded result').click();await box.getByText('Values: all 9 are the same.').waitFor();await box.getByText('Settings: the same as recorded.').waitFor();await b('Close',box).click();
  await view.locator('summary',{hasText:'Report'}).click();await view.getByLabel('Text of Interpretation').fill('More power raises the result.\n\n<b>Not markup</b>');await b('Preview').click();await view.locator('.report').waitFor();
  f=await file(()=>b('Save as HTML').click());const html=readFileSync(f.path,'utf8');writeFileSync(path.join(out,'report.html'),html);assert.ok(html.includes('&lt;b&gt;Not markup')&&!/<script|https?:\/\/(?!www\.w3\.org)/.test(html));
  const p2=await browser.newPage({viewport:{width:900,height:1000}});await p2.goto('file://'+path.join(out,'report.html'));await p2.screenshot({path:path.join(out,'project-3-report.png'),fullPage:true});await p2.close();
  await saved();await b('Package for others…').click();await box.getByLabel(/^Demo/).waitFor();f=await file(()=>b('Create the package',box).click());assert.match(f.name,/-study\.zip$/);
  await page.evaluate(async()=>{const {ui}=await import('/ui.js'),{app}=await import('/app.js');ui.language='zh';await app.active.load();});await view.locator('.variants').waitFor();await page.waitForTimeout(300);await shot('4-chinese');
  const left=await view.evaluate(el=>[...el.querySelectorAll('button,.field>span,h2,h3,h4,p,th')].filter(x=>!x.closest('.prose')).map(x=>x.textContent.trim()).filter(t=>/^[A-Za-z][A-Za-z ,.…]{5,}$/.test(t)&&!/power|recover|Recycling|recycling|Climate|Water|Battery/i.test(t)));assert.deepEqual(left.filter(t=>!/^(Goal|Impact|Param|Result|Compar|Contrib|Interp|Complete|Reprod)/.test(t)),[]);
  assert.deepEqual(errors,[]);console.log('Project workflow passed');
}catch(e){console.log(errors);await shot('failure');throw e;}finally{await browser.close();app.close();}
