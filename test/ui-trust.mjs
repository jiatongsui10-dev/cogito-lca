// Incomplete samples, steps, scores and records as they appear in the window. Usage: node test/ui-trust.mjs <output folder>
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-trust-'));
writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:'/none',codexPath:'/none',theme:'light'}));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1100},locale:'en-US',acceptDownloads:true});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.setDefaultTimeout(6000);
const view=page.locator('.stage>.page'),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),shot=async(n,full)=>{await page.waitForTimeout(350);if(full)await full.screenshot({path:path.join(out,'trust-'+n+'.png')});else await page.screenshot({path:path.join(out,'trust-'+n+'.png')});};
const call=(m,a={})=>page.evaluate(async([m,a])=>(await import('/ui.js')).call(m,a),[m,a]),file=async run=>{const w=page.waitForEvent('download');await run();const d=await w;return {name:d.suggestedFilename(),path:await d.path()};},segment=n=>view.locator('.segments').getByRole('button',{name:n}).click();
try{
  await page.goto(app.url);await page.getByRole('button',{name:'Open the demo'}).click();await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();
  const [s]=await call('list',{type:'ProductSystem'}),sys=(await call('get',{type:'ProductSystem',id:s.id})).object,root=sys.refProcess['@id'],put=object=>call('save',{object}),method=async factors=>{const m=(await call('get',{type:'ImpactMethod',id:'demo-indicators'})).object;m.nwSets=[{'@type':'NwSet','@id':'w',name:'World',weightedScoreUnit:'pt',factors:factors.map(([k,normalisationFactor,weightingFactor])=>({impactCategory:m.impactCategories[k],normalisationFactor,weightingFactor}))}];await put(m);};
  const p=(await call('get',{type:'Process',id:root})).object,x=p.exchanges.find(e=>e.amountFormula==='power_use'),q=p.parameters.find(p=>p.name==='power_use');x.amountFormula='sqrt(power_use - 1)';q.uncertainty={distributionType:'UNIFORM_DISTRIBUTION',minimum:.2,maximum:2.2};await put(p);await method([[0,1,1]]);
  // Samples and steps with a formula that fails.
  await page.evaluate(async id=>{const {open,refresh}=await import('/app.js');await refresh();open('calculation','',()=>'Result',{target:{type:'ProductSystem',id,name:'Battery recycling'}});},s.id);
  await view.locator('.setup-line').click();await view.getByLabel('Normalisation and weighting').selectOption('w');await b('Calculate').click();await view.locator('.impacts tbody tr').first().waitFor();
  await b('Normalised and weighted').click();await view.getByText('No factor',{exact:true}).waitFor();await view.getByText(/not an impact of 0/).waitFor();await shot('1-score');
  await b('Sensitivity and uncertainty').click();await view.locator('.tornado tbody tr').first().waitFor();
  await view.locator('h2',{hasText:'Range of one parameter'}).locator('xpath=following::select[1]').selectOption({label:'power_use · Hydrometallurgical battery recycling'});await view.getByLabel('From',{exact:true}).fill('0.5');await view.getByLabel('To',{exact:true}).fill('1.5');await view.getByLabel('Steps').fill('5');await b('Calculate the range').click();
  await view.getByText('2 of 5 steps are incomplete.',{exact:false}).waitFor();assert.equal(await view.locator('.line-chart circle.partial').count(),2);let f=await file(()=>b('Export CSV').click()),text=readFileSync(f.path,'utf8');assert.match(text,/partial.*formula/);assert.equal(text.trim().split(/\r?\n/).filter(l=>l.includes('partial')).length,2);await shot('2-range');
  await view.getByLabel('Runs',{exact:true}).fill('100');await view.getByLabel('Seed').fill('20');await b('Run Monte Carlo').click();await view.getByText(/The statistics below are not reliable: \d+ runs are incomplete/).waitFor();await view.getByText(/of 100 runs complete/).first().waitFor();
  f=await file(()=>b('Export every run as CSV').click());text=readFileSync(f.path,'utf8');const marked=text.split(/\r?\n/).filter(l=>l.includes('partial')).length;assert.ok(marked>30&&marked<60);assert.equal(text.trim().split(/\r?\n/).length,101);await view.locator('.mc').scrollIntoViewIfNeeded();await shot('3-monte-carlo');
  // A change after the run is said beside the old numbers.
  q.uncertainty=undefined;x.amountFormula='power_use';await put({...p,parameters:p.parameters.map(z=>z.name==='power_use'?{...z,uncertainty:undefined}:z)});
  // A project whose set misses a category, then other weights than recorded.
  const project=await put({'@type':'Project',name:'Scores',impactMethod:{'@type':'ImpactMethod','@id':'demo-indicators',name:'Demo'},nwSet:{'@type':'NwSet','@id':'w',name:'World'},variants:[{'@type':'ProjectVariant',name:'A',productSystem:{'@type':'ProductSystem','@id':s.id,name:s.name},amount:1,unit:sys.targetUnit,flowProperty:sys.targetFlowProperty,allocationMethod:'USE_DEFAULT_ALLOCATION'}]});
  await page.evaluate(async id=>{const {open,refresh}=await import('/app.js');await refresh();open('Project',id,'Scores');},project.object['@id']);await b('Calculate variants').click();await view.locator('.report-table').first().waitFor();
  await view.locator('.segments').getByRole('button',{name:'Weighted'}).click();await view.getByText(/This set has no factor for: Water withdrawal/).waitFor();await shot('4-weighted');await view.locator('.segments').getByRole('button',{name:'Single score'}).click();await view.getByText(/This set has no factor for: Water withdrawal/).waitFor();
  await b('Record this result').click();await page.locator('.toast').getByText(/^Recorded/).waitFor();await method([[0,1,10],[1,1,0]]);await b('Compare with the recorded result').click();await box.getByText('Values: 1 difference.').waitFor();await box.getByText('Settings: not the recorded ones.').waitFor();await box.getByText('Other score').first().waitFor();await shot('5-compare');await b('Close',box).click();
  await view.locator('.segments').getByRole('button',{name:'Single score'}).click();await view.getByText('Left out on purpose with a weight of 0: Water withdrawal').waitFor();assert.equal(await view.getByText(/This set has no factor/).count(),0);
  await b('Record this result').click();await page.locator('.toast').getByText(/^Recorded/).waitFor();await method([[0,1,10],[1,1,0]]);await b('Compare with the recorded result').click();await box.getByText('Values: all 3 are the same.').waitFor();await box.getByText(/only the version number of the impact method differs/).waitFor();await b('Close',box).click();await method([[0,1,1]]);
  await page.keyboard.press('Control+s');await page.locator('.toast').getByText('Saved',{exact:true}).waitFor();
  await page.evaluate(async()=>{const {ui}=await import('/ui.js'),{app}=await import('/app.js');ui.language='zh';await app.active.load();});await page.getByRole('button',{name:'与已记录结果比较'}).click();await box.getByText('设置：与记录不同。').waitFor();await shot('6-chinese');
  assert.deepEqual(errors,[]);console.log('Incomplete results are marked');
}catch(e){console.log(errors);await shot('failure');throw e;}finally{await browser.close();app.close();}
