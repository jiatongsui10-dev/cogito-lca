// Adds places from a map and calculates factors for them in the interface. Usage: node test/ui-maps.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright'),out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-maps-'));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1000},locale:'en-US',acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(9000);
const call=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
const blob=(x,y,r)=>({type:'Polygon',coordinates:[Array.from({length:25},(_,i)=>[x+r*Math.cos(i%24*Math.PI/12),y+r*.7*Math.sin(i%24*Math.PI/12)])]}),write=(name,list)=>{const f=path.join(dir,name);writeFileSync(f,JSON.stringify({type:'FeatureCollection',features:list.map(([g,p])=>({type:'Feature',geometry:g,properties:p}))}));return f;};
const places=write('places.geojson',[[blob(100,35,9),{name:'West',code:'WE'}],[blob(114,33,8),{name:'East',code:'EA'}],[blob(-60,-10,6),{name:'Overseas',code:'OV'}]]),basins=write('basins.geojson',[[blob(96,36,10),{scarcity:80,name:'Dry'}],[blob(110,34,10),{scarcity:40}],[blob(120,30,9),{scarcity:5}]]);
const view=page.locator('.stage>.page:visible').first(),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),shot=async n=>{await page.waitForTimeout(300);await page.screenshot({path:path.join(out,'maps-'+n+'.png')});};
const file=async(run,f)=>{const w=page.waitForEvent('filechooser');await run();await (await w).setFiles(f);};
try{
  await page.goto(app.url);await page.getByRole('button',{name:'Open the demo'}).click();await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();
  await page.locator('header').getByRole('button',{name:'Import / export'}).click();await file(()=>b('Choose a map file',box).click(),places);await box.getByText('3 new places, 0 places get a shape').waitFor();await b('Add',box).click();await page.getByText('3 places added').waitFor();
  const west=(await call('list',{type:'Location'})).find(r=>r.name==='West');await page.evaluate(async id=>(await import('/app.js')).open('Location',id,'West'),west.id);await view.locator('.shapes .shape').waitFor();await shot('place');
  await b('Edit as text').click();await box.getByLabel('GeoJSON').fill('{"type":"nothing"}');await b('Apply',box).click();await page.getByText('This is not a shape in GeoJSON').waitFor();await b('Close',box).click();
  const c=(await call('list',{type:'ImpactCategory'})).find(r=>/Water/.test(r.name));await page.evaluate(async ([id,n])=>(await import('/app.js')).open('ImpactCategory',id,n),[c.id,c.name]);
  await view.getByText('Factors for places from a map').click();await file(()=>b('Open a map file').click(),basins);await view.getByText('3 shapes').waitFor();await b('All flows of this category').click();
  const f=view.getByLabel(/^Formula for/).first();await f.fill('scarcity / 100');await view.getByLabel('Combine scarcity').selectOption('MAXIMUM');await view.getByLabel('Combine scarcity').selectOption('WEIGHTED_AVERAGE');
  await b('Map').click();await box.locator('.shapes .shape').nth(2).waitFor({state:'attached'});await shot('map');await b('Close',box).click();
  await b('Check').click();await box.getByText('Polygon').waitFor();await box.locator('footer').getByRole('button',{name:'Close'}).click();
  const w=page.waitForEvent('download');await b('Save the setup').click();assert.equal(JSON.parse(readFileSync(await (await w).path()).toString().replace(/^\uFEFF/,'')).setup.bindings[0].formula,'scarcity / 100');
  await shot('setup');await b('Calculate for places without factors').click();await box.getByText(/factors for 3 places/).waitFor();await box.getByText(/1 place does not touch the map/).waitFor();await shot('factors');
  await b('Take over',box).click();await page.getByText('factors taken over').waitFor();await page.keyboard.press('Control+s');await page.waitForFunction(()=>!document.querySelector('.tab .dot'),null,{timeout:4000}).catch(()=>{});
  let saved;for(let i=0;i<20;i++){saved=(await call('get',{type:'ImpactCategory',id:c.id})).object.impactFactors.filter(x=>x.location);if(saved.length)break;await page.waitForTimeout(200);}
  assert.equal(new Set(saved.map(x=>x.location.name)).size,3);const e=saved.find(x=>x.location.name==='East').value;assert.ok(e>.05&&e<.4,e);
  assert.deepEqual(errors,[]);console.log('Map pages work');
}catch(e){await shot('failed');console.log(errors);console.error(e);process.exitCode=1;}finally{await browser.close();app.close();}
