// Draws, edits and runs a system dynamics model through the interface. Usage: node test/ui-dynamics.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright'),out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-sd-'));
writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:'/none',codexPath:'/none',theme:'light'}));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1100},locale:'en-US',acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.setDefaultTimeout(6000);
const view=page.locator('.stage>.page'),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),node=n=>view.locator('.canvas .node',{hasText:n}),panel=view.locator('.chosen.card'),shot=async n=>{await page.waitForTimeout(400);await page.screenshot({path:path.join(out,'dynamics-'+n+'.png'),fullPage:false});};
const call=(m,a={})=>page.evaluate(async([m,a])=>(await import('/ui.js')).call(m,a),[m,a]);
const rename=async to=>{const i=panel.getByLabel('Name',{exact:true});await i.fill(to);await i.press('Tab');await panel.locator('h3',{hasText:to}).waitFor();},equation=async t=>{await panel.locator('textarea.equation').fill(t);};
const saved=async()=>{await page.locator('.toast').waitFor({state:'detached'}).catch(()=>{});await page.keyboard.press('Control+s');await page.locator('.toast').getByText('Saved',{exact:true}).waitFor();};
const model=async()=>(await call('get',{type:'SdModel',id:(await call('list',{type:'SdModel'}))[0].id})).object;
try{
  await page.goto(app.url);await page.getByRole('button',{name:'Open the demo'}).click();await page.locator('.recent').waitFor();
  await page.evaluate(async()=>(await import('/app.js')).fresh('SdModel'));await view.locator('.canvas-hint').waitFor();await view.getByLabel('Name',{exact:true}).fill('Battery fleet 电池存量');await view.getByLabel('End').fill('20');
  // Variables with their equations. A new name is carried into the equations that use it.
  await b('Stock').click();await rename('Batteries in use');await equation('1000');await b('Flow').click();await rename('Sales');await equation('Batteries_in_use * growth');
  await view.locator('.finding.error',{hasText:'There is no variable "growth"'}).waitFor();await b('Variable').click();await rename('growth');await equation('0.08');await view.locator('.finding.error').waitFor({state:'detached'});
  await rename('Growth rate');await node('Sales').click();assert.equal(await panel.locator('textarea.equation').inputValue(),'Batteries_in_use * Growth_rate');
  await b('Flow').click();await rename('End of life');await panel.locator('textarea.equation').fill('');await b('Insert…',panel).click();await box.locator('.pick',{hasText:'Batteries in use'}).click();await panel.locator('textarea.equation').press('End');await page.keyboard.type(' / 12');
  await node('Batteries in use').click();await panel.getByLabel('Filled by').selectOption('Sales');await panel.getByLabel('Emptied by').selectOption('End of life');await panel.locator('.chip',{hasText:'End of life'}).waitFor();
  // A table over time.
  await b('Variable').click();await rename('Power use');await panel.locator('textarea.equation').fill('');await b('Add a table',panel).click();await box.getByLabel('x 2',{exact:true}).fill('20');await box.getByLabel('y 1',{exact:true}).fill('1.9');await box.getByLabel('y 2',{exact:true}).fill('1.2');await b('Apply',box).click();await b('Table: 2 points',panel).waitFor();
  // The link to a product system: amount and parameter come from the model.
  await b('Product system').click();await box.locator('.pick',{hasText:'Battery recycling'}).click();await panel.getByLabel('Amount in each time step').selectOption('End of life');await b('Parameter',panel).click();await box.locator('.pick',{hasText:'power_use'}).click();await panel.getByLabel('Variable for power_use').selectOption('Power use');
  await view.locator('.finding.error',{hasText:'Choose an impact method'}).waitFor();await view.locator('summary',{hasText:'Impact assessment'}).click();await b('Impact method').click();await box.locator('.pick',{hasText:'Demo indicators'}).click();await view.getByLabel('Costs').check();await view.locator('.finding.error').waitFor({state:'detached'});
  await b('Arrange').click();await b('Fit').click();await shot('1-diagram');
  // Dragging moves a box and keeps it there.
  const p=await node('Growth rate').boundingBox();await page.mouse.move(p.x+20,p.y+15);await page.mouse.down();await page.mouse.move(p.x+20,p.y+75,{steps:4});await page.mouse.up();
  await saved();let o=await model();assert.equal(o.variables.length,5);assert.ok(o.variables.every(v=>v.position));assert.equal(o.lca.systems[0].amountVariable,'End of life');assert.equal(o.lca.systems[0].parameters[0].variable,'Power use');
  await b('Run').click();await view.locator('.chart.time').first().waitFor();await view.locator('.finding.warning',{hasText:'has costs'}).waitFor();assert.equal(await view.locator('.chart.time').count(),2+4);await shot('2-results');
  const first=view.locator('.chart.time').first(),r=await first.boundingBox();await page.mouse.move(r.x+r.width*.6,r.y+r.height/2);await view.locator('.tip:visible').waitFor();await first.focus();await page.keyboard.press('Home');assert.match(await view.locator('.tip:visible').first().textContent(),/^0 a/);
  await view.getByText('Draw variables with the same unit together').click();assert.equal(await view.locator('.chart.time').count(),3);await view.locator('.chart-legend').first().waitFor();await view.locator('.chart.time').last().scrollIntoViewIfNeeded();await shot('3-together');
  for(const [name,head] of [['Excel','PK'],['XMILE','<?xml'],['CSV','\ufeff']]){const wait=page.waitForEvent('download');await b(name).click();const f=await (await wait).path();assert.ok(readFileSync(f,'utf8').startsWith(head),name);if(name==='XMILE')writeFileSync(path.join(out,'model.xmile'),readFileSync(f));}
  // Arrays: a dimension, one equation for each element, and a chart with a legend.
  await view.locator('summary',{hasText:'Dimensions'}).click();await b('Dimension').click();await view.getByLabel('Elements of Dimension 1').fill('NMC, LFP');await b('Variable').click();await rename('Share');await panel.getByLabel('Array over').selectOption('Dimension 1');await b('One equation for each element',panel).click();
  await panel.getByLabel('Equation of NMC').fill('0.6 - TIME / 100');await panel.getByLabel('Equation of LFP').fill('1 - Share[NMC]');await view.locator('.finding.error',{hasText:'need each other'}).waitFor();await panel.getByLabel('Equation of LFP').fill('0.4 + TIME / 100');await view.locator('.finding.error').waitFor({state:'detached'});
  await view.locator('.finding.warning',{hasText:'changed since this run'}).waitFor();await b('Run').click();await view.getByLabel('Share',{exact:true}).check();await view.locator('.chart-legend',{hasText:'LFP'}).waitFor();
  // Deleting cleans the links and can be taken back.
  await node('End of life').click();await b('Delete',panel).click();await page.locator('.toast').getByRole('button',{name:'Undo'}).click();await node('End of life').waitFor();await saved();o=await model();assert.deepEqual(o.variables[0].outflows,['End of life']);assert.equal(o.lca.systems[0].amountVariable,'End of life');
  // The table view and the way back in from a file, in Chinese and in the dark.
  await b('Table').first().click();await view.locator('.grid.equations').waitFor();await shot('4-table');
  await call('settings',{language:'zh',theme:'dark'}).catch(e=>errors.push(e.message));await page.reload();await page.locator('.recent').waitFor();
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.evaluate(async()=>(await import('/dynamics.js')).addModel())]);await chooser.setFiles(path.join(out,'model.xmile'));await node('Batteries in use').waitFor();assert.equal((await call('list',{type:'SdModel'})).length,2);
  await node('Sales').click();await panel.locator('textarea.equation').fill('Batteries_in_use *');await view.locator('.finding.error',{hasText:'方程不完整'}).waitFor();await panel.locator('textarea.equation').fill('Batteries_in_use * Growth_rate');await view.locator('.finding.error').waitFor({state:'detached'});await b('运行').click();await view.locator('.chart.time').first().waitFor();await shot('5-zh');
  await page.setViewportSize({width:820,height:1100});await shot('6-narrow');
  assert.deepEqual(errors,[]);console.log('dynamics window: all steps passed');
}catch(e){await shot('failed');console.log(e.message.slice(0,1500),errors);process.exitCode=1;}
await browser.close();app.close();process.exit();
