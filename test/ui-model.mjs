// Edits the supply chain of a product system through the interface. Usage: node test/ui-model.mjs <output folder>
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-model-'));
writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:'/none',codexPath:'/none',theme:'light'}));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1100},locale:'en-US',acceptDownloads:true});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.setDefaultTimeout(6000);
const view=page.locator('.stage>.page'),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),node=n=>view.locator('.canvas .node',{hasText:n}),shot=async n=>{await page.waitForTimeout(350);await page.screenshot({path:path.join(out,'model-'+n+'.png')});};
const call=(m,a={})=>page.evaluate(async([m,a])=>(await import('/ui.js')).call(m,a),[m,a]),system=async()=>(await call('get',{type:'ProductSystem',id:(await call('list',{type:'ProductSystem'}))[0].id})).object;
const saved=async()=>{await page.locator('.toast').waitFor({state:'detached'}).catch(()=>{});await page.keyboard.press('Control+s');await page.locator('.toast').getByText('Saved',{exact:true}).waitFor();};
const total=async(o={})=>{const s=(await call('list',{type:'ProductSystem'}))[0].id;return call('calculate',{target:{type:'ProductSystem',id:s,...o},method:'demo-indicators'});};
try{
  await page.goto(app.url);await page.getByRole('button',{name:'Open the demo'}).click();await page.locator('.recent').getByRole('button',{name:/Battery recycling/}).click();await node('Hydromet').waitFor();
  const before=(await total()).impacts[0].amount;
  // Leave an input out, with a reason. The unsaved system is then fixed on saving.
  await node('Hydromet').click();await view.locator('.inputs tr',{hasText:'Soda ash'}).getByLabel(/^Supplier of/).click();await box.getByLabel('Reason').fill('Below 1% of the mass');await b('Leave out on purpose',box).click();
  await view.locator('.inputs tr',{hasText:'Below 1%'}).waitFor();await saved();let s=await system();assert.equal(s.linking,'given');assert.equal(s.cutoffs[0].reason,'Below 1% of the mass');assert.ok(s.processLinks.length>10);
  let r=await total();assert.ok(r.warnings.some(w=>w.code==='cut-off'));assert.ok(r.impacts[0].amount<before);assert.equal(r.impacts[0].status,'valid');
  // Link it again by dragging, and undo and repeat it.
  await node('Hydromet').waitFor();const drag=async()=>{const a=await node('Soda ash').locator('.port').boundingBox(),c=await node('Hydromet').boundingBox();await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();await page.mouse.move(c.x+c.width/2,c.y+c.height/2,{steps:6});await page.mouse.up();};
  await drag();await view.locator('.inputs tr',{hasText:'Soda ash'}).getByRole('button',{name:/Supplier of/}).getByText('Soda ash production').waitFor();await shot('1-graph');
  await b('Undo').click();await view.locator('.inputs tr',{hasText:'Below 1%'}).waitFor();await drag();await view.locator('.inputs tr',{hasText:'Below 1%'}).waitFor({state:'detached'});
  // Groups, a note and a position of its own.
  await node('Electricity').click();await view.getByLabel('Analysis group').selectOption('+');await box.getByLabel('Name').fill('Energy');await b('Create',box).click();await node('Electricity').locator('.stripe').waitFor();
  await node('Heat production').click();await view.getByLabel('Analysis group').selectOption('Energy');await node('Heat production').locator('.stripe').waitFor();
  await b('Note').click();await box.locator('textarea').fill('Primary data from the pilot plant 中试数据');await b('Apply',box).click();await view.locator('.memo').waitFor();
  const p=await node('Lorry').boundingBox();await page.mouse.move(p.x+60,p.y+12);await page.mouse.down();await page.mouse.move(p.x+90,p.y+60,{steps:5});await page.mouse.up();
  await saved();s=await system();assert.equal(s.cutoffs,undefined);assert.equal(s.analysisGroups[0].processes.length,2);assert.equal(s.layout.notes.length,1);assert.equal(Object.keys(s.layout.nodes).length,1);
  r=await total();assert.ok(Math.abs(r.impacts[0].amount-before)<1e-9*Math.abs(before));const g=await call('groups',{result:r.id,category:r.impacts[0].id});assert.deepEqual(g.rows.map(x=>x.name).sort(),['Energy','Top']);assert.ok(Math.abs(g.rows.reduce((a,x)=>a+x.amount,0)-g.total)<1e-9);await node('Lorry').waitFor();await shot('2-groups');
  // Images.
  for(const [type,head] of [['SVG','<svg'],['PNG','\x89PNG']]){await b('Image…').click();const wait=page.waitForEvent('download');await b(type,box).click();const file=await (await wait).path();assert.ok(readFileSync(file,'latin1').startsWith(head));if(type==='PNG')writeFileSync(path.join(out,'model-image.png'),readFileSync(file));}
  // Parameter sets.
  await view.locator('summary',{hasText:'Parameter sets'}).click();await b('Parameter set').click();const add=async(n,v)=>{await b('Parameter').last().click();await box.locator('.pick',{hasText:n}).click();await view.getByLabel('Value of '+n).last().fill(v);};await add('power_use','1.9');
  await b('Parameter set').click();await view.getByLabel('Value of power_use').last().fill('3.8');await saved();s=await system();assert.deepEqual(s.parameterSets.map(x=>[x.name,!!x.isBaseline,x.parameters[0].value]),[['Baseline',true,1.9],['Set 1',false,3.8]]);assert.ok((await total({set:'Set 1'})).impacts[0].amount>before);
  // The page for results offers both sets and the shares of the groups.
  await b('Calculate').click();await view.locator('.impacts').waitFor();const first=await view.locator('.impacts tbody .num').first().textContent();
  await view.locator('.setup-line').click();await view.getByLabel('Parameter set').selectOption('Set 1');await b('Calculate').click();await page.waitForFunction(t=>document.querySelector('.stage>.page .impacts tbody .num').textContent!==t,first);
  await view.locator('.segments').getByRole('button',{name:'By group'}).click();await view.locator('.bars').getByText('Energy').waitFor();await shot('results');
  await page.locator('.tabs').getByText(/^Battery recycling/).first().click();await view.locator('.title').waitFor();
  // Remove a process with its suppliers, then build the chain again with options.
  await node('Lithium').click();await b('Remove with suppliers').click();await node('Lithium').waitFor({state:'detached'});await node('Soda ash').waitFor();await saved();await view.locator('.segments').getByRole('button',{name:'Check'}).click();await view.getByText('No supplier (1)').waitFor();await shot('3-check');
  await view.locator('.segments').getByRole('button',{name:'Table'}).click();await view.locator('.field',{hasText:/^Show/}).locator('select').selectOption('open');await view.locator('.inputs tr',{hasText:'Lithium carbonate'}).waitFor();await shot('4-table');
  await b('Build supply chain…').click();await box.getByLabel(/Suppliers set in/).selectOption('ONLY');await b('Build',box).click();await page.locator('.toast').getByText(/links and 1 processes added/).waitFor();await saved();assert.ok(Math.abs((await total()).impacts[0].amount-before)<1e-9*Math.abs(before));
  // Suppliers chosen at every calculation, with one of them set for this system.
  await view.locator('summary',{hasText:'Settings'}).click();await b('Choose suppliers again').click();await view.locator('.links-note select').selectOption('auto');await node('Hydromet').click();await view.locator('.inputs tr',{hasText:'Heat'}).getByLabel(/^Supplier of/).click();await b('Leave open',box).click();await saved();s=await system();assert.equal(s.linking,'auto');assert.equal(s.overrides.length,1);
  r=await total();assert.ok(r.warnings.some(w=>w.code==='unlinked'&&/Heat/.test(w.text)));
  await page.evaluate(async()=>{const {ui}=await import('/ui.js'),{app}=await import('/app.js');ui.language='zh';await app.active.load();});await node('Hydromet').waitFor();await shot('5-chinese');
  const left=await view.evaluate(el=>[...el.querySelectorAll('button,label>span,h3,p,th')].map(x=>x.textContent.trim()).filter(t=>/^[A-Za-z][A-Za-z ,.…]{5,}$/.test(t)&&!/^[^.]*, [a-z]|acid|ash|wastewater|production|recycling|transport|treatment|Energy|Baseline|natural gas/i.test(t)));assert.deepEqual(left,[]);
  assert.deepEqual(errors,[]);console.log('Model workflow passed');
}catch(e){console.log(errors);await shot('failure');throw e;}finally{await browser.close();app.close();}
