// Edits every kind of data through the interface. Usage: node test/ui-editors.mjs <output folder>
import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-edit-'));
writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:'/none',codexPath:'/none',theme:'light'}));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1000},deviceScaleFactor:2,locale:'en-US',acceptDownloads:true});
await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(app.url).origin});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.setDefaultTimeout(6000);
const settled=()=>page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
const shot=async n=>{await settled();await page.screenshot({path:path.join(out,'edit-'+n+'.png')});};
const view=page.locator('.stage>.page'),box=page.locator('dialog[open]').last(),b=(n,at=view)=>at.getByRole('button',{name:n,exact:typeof n==='string'}),kind=n=>page.locator('.kinds').getByRole('button',{name:new RegExp('^'+n)}).click();
const fresh=async(k,name)=>{await kind(k);await page.locator('.nav-tools').getByRole('button',{name:'New'}).click();await view.locator('.title').fill(name);};
const saved=async()=>{await page.locator('.toast').waitFor({state:'detached'}).catch(()=>{});await page.keyboard.press('Control+s');await page.locator('.toast').getByText('Saved',{exact:true}).waitFor();await page.locator('.tab[aria-selected=true]').getByText('●').waitFor({state:'detached'});await page.locator('.toast').evaluate(t=>t.remove());};
const pick=async(name,at=view)=>{await at.getByRole('button',{name:name[0],exact:true}).first().click();await box.locator('.pick',{hasText:name[1]}).first().click();};
const paste=async(at,text)=>{await at.focus();await page.evaluate(t=>navigator.clipboard.writeText(t),text);await page.keyboard.press('Control+v');};
const stored=async(type,name)=>page.evaluate(async([type,name])=>{const {call}=await import('/ui.js'),row=(await call('list',{type})).find(r=>r.name===name);return (await call('get',{type,id:row.id})).object;},[type,name]);
try{
  await page.goto(app.url);await page.getByRole('button',{name:'Open the demo'}).click();await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();await page.getByRole('button',{name:'Other data'}).click();
  // Units and a quantity of their own.
  await fresh('Unit groups','Units of pressure');for(const [n,f] of [['Pa'],['bar','100000']]){await b('Unit').click();const r=view.locator('.grid tbody tr').last();await r.getByLabel('Name').fill(n);if(f)await r.getByLabel(/^Conversion/).fill(f);}
  await saved();await view.locator('.star').nth(1).click();assert.equal(await view.getByLabel('Conversion factor of Pa').inputValue(),'0.00001');await shot('1-units');await saved();
  await fresh('Flow properties','Pressure');await pick(['Unit group','Units of pressure']);await saved();
  await fresh('Currencies','Euro');await view.getByLabel('Code').fill('EUR');await saved();await view.getByText('This is the reference currency').waitFor();
  await fresh('Currencies','Yuan');await view.getByLabel('Code').fill('CNY');await view.getByLabel(/^Conversion factor/).fill('0.125');await saved();
  await fresh('Actors','Reviewer A');await view.getByLabel('City').fill('Beijing');await saved();
  await fresh('Sources','Li 2024');await view.getByLabel('Year').fill('2024');await saved();{const c=page.waitForEvent('filechooser');await b('Attach a file…').click();await (await c).setFiles({name:'li.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')});}await view.getByRole('link',{name:'li.pdf'}).waitFor();
  {const d=page.waitForEvent('download');await view.getByRole('link',{name:'li.pdf'}).click();assert.equal((await d).suggestedFilename(),'li.pdf');}
  await fresh('Locations','Europe');await view.getByLabel('Code').fill('RER');await view.getByLabel('Latitude').fill('95');await page.keyboard.press('Control+s');await page.locator('.toast').getByText('latitude').waitFor();await view.getByLabel('Latitude').fill('50');await saved();
  await fresh('Social indicators','Fair salary');await saved();
  await fresh('Data quality','Pedigree');await view.getByLabel('Scores have uncertainty factors').check();for(const n of ['Reliability','Completeness']){await b('Indicator').click();await view.locator('.matrix tbody tr').last().getByLabel('Indicator').fill(n);}
  await view.getByLabel('Uncertainty factor Reliability 3').fill('1.2');await view.locator('.matrix tbody tr').last().getByLabel(/^Uncertainty factor .* ?2$/).fill('1.1');await shot('2-quality');await saved();
  // A process with everything around its amounts.
  await kind('Processes');await page.locator('nav .item',{hasText:'Soda ash'}).click();await view.getByText('Outputs and credits').waitFor();
  await view.locator('summary',{hasText:'Data quality'}).click();await pick(['System for the process','Pedigree']);await view.getByLabel('Reliability').selectOption('2');await pick(['System for inputs and outputs','Pedigree']);
  await b('Details of Heat, natural gas').click();await box.getByLabel('Reliability').selectOption('3');await box.getByLabel('Completeness').selectOption('2');await b('Use as uncertainty',box).click();assert.match(await box.getByLabel('Geometric standard deviation').inputValue(),/^1\.2284/);
  await box.getByLabel(/^Cost or revenue/).fill('19');await box.getByText('2 Euro / MJ').waitFor();await pick(['Source','Li 2024'],box);await box.getByLabel('Page',{exact:true}).fill('12');await shot('3-details');await b('Apply',box).click();await view.getByText(/uncertain · 19 Euro · \(3;2\) · evidence/).waitFor();
  await view.locator('summary',{hasText:'Documentation'}).click();await view.getByLabel('Valid from').fill('2025-01-01');await view.getByLabel('Technology',{exact:true}).fill('Solvay process');await pick(['Generated by','Reviewer A']);
  await view.locator('summary',{hasText:'Reviews and'}).click();await b('Review').click();await view.getByLabel('Kind of review').selectOption('Independent external review');await b('Add Reviewers').click();await box.locator('.pick').first().click();await b('Scope').click();await view.getByLabel('Mass balance').check();await view.getByLabel('Overall quality').selectOption('Good');await view.getByLabel('Climate change').selectOption('All relevant flows quantified');await shot('4-review');
  await view.locator('summary',{hasText:'Social aspects'}).click();await b('Indicator').click();await box.locator('.pick').first().click();await view.getByLabel('Risk level').selectOption('LOW_RISK');
  await saved();let p=await stored('Process','Soda ash production');
  assert.deepEqual([p.dqEntry,p.processDocumentation.reviews[0].scopes[0].methods[0],p.processDocumentation.flowCompleteness[0].aspect,p.socialAspects[0].riskLevel,p.processDocumentation.dataGenerator.name],['(2;n.a.)','Mass balance','Climate change','LOW_RISK','Reviewer A']);
  // A second product, and shares that follow the price or a formula.
  await b('Output').click();await box.locator('input').fill('Sulfuric acid');await box.locator('.pick').first().click();await b('Calculate factors…').click();await b('Calculate',box).click();await view.getByLabel('Sulfuric acid Physical').waitFor();assert.equal(await view.getByLabel('Sulfuric acid Physical').inputValue(),'0.5');
  await view.getByLabel('Sulfuric acid Economic').fill('1/4');await view.getByLabel('Soda ash Economic').fill('0.75');await view.locator('tfoot').getByText('1',{exact:true}).nth(1).waitFor();await view.locator('summary',{hasText:'Causal factors'}).click();await view.getByLabel('Heat, natural gas → Soda ash').fill('1');await shot('5-allocation');await saved();
  p=await stored('Process','Soda ash production');assert.equal(p.allocationFactors.find(f=>f.formula).value,.25);assert.equal(p.allocationFactors.filter(f=>f.allocationType==='CAUSAL_ALLOCATION').length,1);
  // Spreadsheet keys and a copied column.
  const cells=view.locator('section').first().getByLabel('Amount or formula'),old=await cells.nth(1).inputValue();await paste(cells.nth(0),'1.5\n2.5');assert.deepEqual([await cells.nth(0).inputValue(),await cells.nth(1).inputValue()],['1.5','2.5']);
  await page.locator('.toast').getByRole('button',{name:'Undo'}).click();assert.equal(await cells.nth(1).inputValue(),old);await cells.nth(0).focus();await page.keyboard.press('Enter');await page.keyboard.press('Control+d');assert.equal(await cells.nth(1).inputValue(),await cells.nth(0).inputValue());
  // An inventory from a table: a known flow, a foreign unit, a new flow and a line that is no number.
  await fresh('Processes','Leaching');const rows='Side\tName\tAmount\tUnit\tSource\tPage\noutput\tNickel sulfate, battery grade\t1\tkg\t\t\ninput\tElectricity, medium voltage\t2.5\tkWh\tLi 2024\t7\ninput\tSulfuric acid\t0.5\tl\tLi 2024\t8\ninput\tBlack mass\t2,000\tg\t\t\ninput\tTotal\tn/a\t\t\t';
  await b('From a table').click();await box.locator('textarea').fill(rows);await b('Continue',box).click();await box.getByText('no number: n/a').waitFor();await shot('6-columns');await b('Match with the database',box).click();
  await box.getByLabel('Factor for Sulfuric acid').fill('1.84');await box.getByLabel('Reason for the factor').fill('density');await b('Create 1 missing flows…',box).click();await b('Create',box).click();await box.getByText('Use ').waitFor({state:'detached'}).catch(()=>{});await box.locator('.review .pickfield',{hasText:'Black mass'}).waitFor();await shot('7-match');await b('Add 4 rows',box).click();await view.locator('.exchanges tbody tr').nth(3).waitFor();await saved();
  p=await stored('Process','Leaching');const by=n=>p.exchanges.find(e=>e.flow.name===n);assert.equal(by('Sulfuric acid').amount,.92);assert.deepEqual(by('Sulfuric acid').evidence.original,{amount:.5,unit:'l',factor:1.84,note:'density'});assert.equal(by('Sulfuric acid').unit.name,'kg');assert.equal(by('Black mass').amount,2000);assert.equal(by('Black mass').unit.name,'g');assert(by('Nickel sulfate, battery grade').isQuantitativeReference);assert.equal(by('Electricity, medium voltage').evidence.source.name,'Li 2024');await shot('8-process');
  // Methods with own categories and weighting.
  await fresh('Impact methods','Own method');await b('New category').click();await box.getByLabel('Name').fill('Warming');await box.getByLabel('Reference unit').fill('kg CO2 eq');await b('Create',box).click();await view.getByRole('button',{name:'Warming',exact:true}).waitFor();await b('Set').click();await view.getByLabel('Warming normalisation').fill('8000');await view.getByLabel('Warming weighting').fill('0.2');await saved();await shot('9-method');
  await view.getByRole('button',{name:'Warming',exact:true}).click();await b('Factor').click();await box.locator('input').fill('Methane');await box.locator('.pick').first().click();await view.getByLabel('Factor of Methane, fossil').fill('29.8');await view.getByRole('button',{name:/^Uncertainty of Methane/}).click();await box.getByLabel('Distribution').selectOption('NORMAL_DISTRIBUTION');await b('Apply',box).click();await view.getByText('Impact factors').waitFor();await saved();
  const c=await stored('ImpactCategory','Warming');assert.equal(c.impactFactors[0].value,29.8);assert.equal(c.impactFactors[0].uncertainty.mean,29.8);assert.equal(c.impactFactors[0].unit.name,'kg');
  // Copy, tags, use, and moving a folder.
  await kind('Flows');await page.locator('nav .item',{hasText:'Soda ash'}).click();await view.locator('.title').waitFor();await page.waitForFunction(()=>document.querySelector('.stage .title')?.value==='Soda ash');await b('Copy').click();await page.waitForFunction(()=>document.querySelector('.stage .title')?.value==='Soda ash (copy)');
  await view.locator('summary',{hasText:'More'}).click();await view.getByLabel(/^Tags/).fill('a, b');await b('Property').last().click();await saved();assert.deepEqual((await stored('Flow','Soda ash (copy)')).tags,['a','b']);await b('Find').click();await view.getByText('Not used anywhere').waitFor();await shot('10-flow');
  await page.locator('.tree summary',{hasText:'Emission to air'}).hover();await page.getByLabel('Folder Emission to air').click();await box.locator('input').fill('Elementary flows/Air');await b('Rename or move',box).click();await page.locator('.toast').getByText('3 data sets moved').waitFor();await page.locator('.tree summary',{hasText:/^Air/}).waitFor();
  // Every page once in Chinese, with nothing left in English.
  await page.evaluate(()=>import('/ui.js').then(m=>m.call('settings',{language:'zh'})));await page.reload();await page.goto(app.url);await page.getByRole('button',{name:'其他数据'}).click();
  for(const n of ['影响类别','流属性','单位组','地点','来源','人员','货币','数据质量体系','社会指标','过程','评价方法','流']){await page.locator('.kinds').getByRole('button',{name:new RegExp('^'+n+'(\\s|\\d|与|$)')}).first().click();await page.waitForTimeout(120);const at=page.locator('nav .item');const name=(await at.first().getAttribute('title')).split('\n')[0];await at.first().click();await page.waitForFunction(n=>document.querySelector('.stage .title')?.value===n,name);
    for(const s of await view.locator('.section>summary').all())await s.click();await page.waitForTimeout(150);
    const words=await view.evaluate(v=>[...v.querySelectorAll('.field>span:first-child,h3,h4,th,summary strong,.actions .btn,.note,.group-head .btn.small')].map(e=>[...e.childNodes].filter(x=>x.nodeType===3||x.tagName==='SPAN').map(x=>x.textContent).join('')).filter(t=>/[a-z]{4,}/i.test(t)&&!/^ID /.test(t)&&!/[\u4e00-\u9fff]/.test(t)));assert.deepEqual(words,[],n);if(n==='过程')await shot('11-chinese');}
  assert.deepEqual(errors.filter(e=>!/400/.test(e)),[]);console.log('Editors workflow passed');
}catch(e){await shot('failure');console.error(e.message.slice(0,1500),e.stack.split('\n').find(l=>l.includes('ui-editors')),errors);process.exitCode=1;}
await browser.close();app.close();
