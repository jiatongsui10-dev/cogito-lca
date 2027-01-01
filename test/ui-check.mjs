// Incomplete results, fixed suppliers and the comparison with openLCA in a browser, with a stand-in for openLCA: node test/ui-check.mjs <output folder>
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
import JSZip from 'jszip';
import {client} from './formats/client.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2]||tmpdir(),app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'cogito-check-'))}),{api,send}=client(app);
await api('db.create',{name:'Check',content:'demo'});
const [system]=await api('list',{type:'ProductSystem'}),get=async(type,id)=>(await api('get',{type,id})).object,save=object=>api('save',{object});
// One category gets a factor for another place only, and one category is missing in the database.
const c=await get('ImpactCategory','demo-gwp100'),place=(await api('list',{type:'Location'}))[0],used=c.impactFactors.find(f=>/Methane/.test(f.flow.name))||c.impactFactors[1];
used.location={'@type':'Location','@id':place.id,name:place.name};await save(c);
const m=await get('ImpactMethod','demo-indicators');m.impactCategories.push({'@type':'ImpactCategory','@id':'gone',name:'Land use',refUnit:'m2a'});
// The editor refuses such a method, a file can bring one.
await assert.rejects(save(m),/not in this database/);
const zip=new JSZip(),given=path.join(mkdtempSync(path.join(tmpdir(),'cogito-given-')),'method.zip');zip.file('olca-schema.json','{"version":2}');zip.file('lcia_methods/'+m['@id']+'.json',JSON.stringify(m));
writeFileSync(given,await zip.generateAsync({type:'nodebuffer'}));await send([given],{into:true,mode:'replace'});
const brought=await get('ImpactMethod',m['@id']);brought.description='Edited after the import';await save(brought);
const kept=await save(await get('ProductSystem',system.id));assert.equal(kept.choices.stored,true);
const own=await api('calculate',{target:{type:'ProductSystem',id:system.id},method:'demo-indicators'});
assert.deepEqual(own.impacts.map(i=>i.status),['partial','valid','unavailable']);
const seen=[],fake=createServer(async(req,res)=>{
  let body='';for await(const x of req)body+=x;const {id,method,params}=JSON.parse(body);seen.push(method);
  const s=await get('ProductSystem',system.id),row=(i,amount,x)=>({impactCategory:{'@id':i.id,name:i.name,refUnit:i.unit,...x},amount});
  const result=method==='data/get'?(params['@type']==='ProductSystem'?{...s,version:'02.00.000'}:await get(params['@type'],params['@id'])):method==='result/calculate'||method==='result/state'?{'@id':'r',isReady:true}:
    method==='result/total-impacts'?[row(own.impacts[0],own.impacts[0].amount*1.02),row(own.impacts[1],own.impacts[1].amount,{'@id':'other'}),row(own.impacts[2],3)]:null;
  res.end(JSON.stringify({jsonrpc:'2.0',id,result}));
}).listen(0,'127.0.0.1');await new Promise(f=>fake.once('listening',f));
const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:940},deviceScaleFactor:2,locale:'en-US',acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
const shot=async n=>{await page.waitForTimeout(500);await page.screenshot({path:path.join(out,n+'.png')});},b=n=>page.getByRole('button',{name:n});
const download=async button=>{const [d]=await Promise.all([page.waitForEvent('download'),button.click()]);return readFileSync(await d.path(),'utf8');};
try{
  await page.goto(app.url);await page.getByRole('heading',{name:'Check'}).waitFor();await b(system.name).first().click();await page.locator('.stage summary').getByText(/\d+ fixed links/).waitFor();
  await page.locator('.stage>.page').getByRole('button',{name:'Calculate',exact:true}).click();await page.locator('.bar-row').first().waitFor();
  assert.equal(await page.locator('.impacts .state').count(),2);await page.getByText('Has factors only for single places').first().waitFor();await shot('partial');
  const file=await download(b('Export CSV'));assert.match(file,/partial,"?place-only/);assert.match(file,/Land use,,m2a,unavailable/);
  await b('Compare with openLCA').click();await page.getByLabel('Port').fill(String(fake.address().port));await page.locator('dialog').getByRole('button',{name:'Compare',exact:true}).click();
  await page.locator('.checked tbody tr').nth(3).waitFor();const text=await page.locator('dialog').innerText();
  for(const t of ['differs','Only in Cogito LCA','Only in openLCA','No result in Cogito LCA','Version of the product system','not verified'])assert.ok(text.includes(t),t);
  await shot('compare');assert.match(await download(page.locator('dialog').getByRole('button',{name:'Export CSV'})),/only-theirs/);
  assert.deepEqual(errors,[]);console.log('Check workflow passed');
}catch(e){await page.screenshot({path:path.join(out,'failed.png')});console.error(e.message,errors);process.exitCode=1;}
finally{await browser.close();fake.close();app.close();}
