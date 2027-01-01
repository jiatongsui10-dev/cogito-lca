// Opens the door for scripts and AI programs, runs a script, a query and formulas. Usage: node test/ui-tools.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync,readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright'),out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-tools-')),port=19000+process.pid%700;
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1500,height:1000},locale:'en-US',acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
const call=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
const rpc=async(method,params)=>(await fetch('http://127.0.0.1:'+port,{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})).json(),ai=async(name,args)=>(await fetch('http://127.0.0.1:'+port+'/tool',{method:'POST',body:JSON.stringify({name,args})})).json();
const view=page.locator('.stage>.page'),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),shot=async n=>{await page.waitForTimeout(300);await page.screenshot({path:path.join(out,'tools-'+n+'.png')});},part=n=>view.locator('.segments').getByRole('button',{name:n,exact:true}).click();
try{
  page.setDefaultTimeout(9000);await page.goto(app.url);await page.getByRole('button',{name:'Open the demo'}).click();await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();
  await page.locator('header').getByRole('button',{name:'Tools'}).click();await view.getByText('Off',{exact:true}).waitFor();
  await view.getByLabel('Port').fill(String(port));await view.getByLabel(/^Scripts may change/).check();await view.getByLabel(/^AI programs/).check();await b('Switch on').click();await b('Allow',box).click();
  await view.getByText('On, at port '+port).waitFor();await view.getByText('Not used yet').waitFor();
  await ai('lca_propose',{title:'Draft from outside',reason:'A test',operations:[{op:'create_flow',name:'Outside flow',flowType:'product',property:'Mass'}]});
  await view.getByText('Draft from outside').waitFor();await page.locator('header .badge').getByText('1').waitFor();await shot('connections');
  await b('Confirm and save').click();await view.getByText('Saved').first().waitFor();assert.equal((await call('list',{type:'Flow',query:'Outside flow'})).length,1);await page.locator('header .badge').waitFor({state:'detached'});
  // What a script changes appears in the lists by itself.
  await rpc('data/put',{'@type':'Process',...(await rpc('data/get',(await rpc('data/get/descriptors',{'@type':'Process'})).result[0])).result,'@id':'from-script',name:'Made by a script'});
  await page.locator('nav').getByRole('button',{name:/^Processes/}).click();await page.locator('nav .tree summary').first().click().catch(()=>{});await page.locator('nav input[type=search]').fill('script');await page.locator('nav').getByText('Made by a script').waitFor({timeout:9000});
  await part('Python scripts');await shot('scripts-new');await view.getByLabel('Name of the script').fill('Totals');await b('Run').click();await view.getByText(/Finished in/).waitFor({timeout:20000});
  assert.match(await view.locator('.output').textContent(),/kg CO|GWP|warming|climate/i);await shot('scripts');
  // Examples, completion, and a script written for openLCA's own editor.
  await view.getByLabel('Examples').selectOption({label:'Inputs without a supplier'});const area=view.getByLabel('Script',{exact:true});await page.waitForFunction(()=>document.querySelector('.code').value.includes('defaultProvider'));
  await area.fill('');await area.pressSequentially('lca.');await view.locator('.words li').first().waitFor();await page.keyboard.press('ArrowDown');await shot('scripts-words');await page.keyboard.press('Enter');assert.equal(await area.inputValue(),'lca.get(');
  await area.fill('from org.openlca.core.database import ProcessDao\nfor p in ProcessDao(db).getAll():\n    print p.name\nApp.openEditor(p)');await b('Check for openLCA').click();await view.getByText(/4 lines have to be rewritten/).waitFor();await shot('scripts-check');await view.getByLabel('Name of the script').fill('Old');await b('Save').click();await page.locator('.toast').getByText('Saved',{exact:true}).waitFor();
  await view.getByLabel('Script',{exact:true}).fill('raise SystemExit(3)');await part('SQL');await b('Leave',box).click();
  await b('Run').click();await view.locator('table.sql-rows tbody tr').first().waitFor();await shot('sql');
  const w=page.waitForEvent('download');await b('CSV').click();assert.match(readFileSync(await (await w).path()).toString(),/process.*exchanges.*inputs/);
  await view.getByLabel('Query').fill('DROP TABLE objects');await b('Run').click();await page.getByText('Only queries that read are possible here').waitFor();
  await part('Formulas');await view.locator('.answers').getByText('1,086.956522').waitFor();await view.getByLabel('Formulas').fill('x = 2^3^2\nx + nothing_here');await view.locator('.answers .wrong').waitFor();await view.locator('.answers').getByText('x = 64').waitFor();await shot('formulas');
  await part('Log');await view.getByText('data/put').first().waitFor();await shot('log');
  await part('Connections');await b('Switch off').click();await view.getByText('Off',{exact:true}).waitFor();await assert.rejects(rpc('runtime/version'));
  await page.evaluate(async()=>{(await import('/ui.js')).ui.language='zh';});for(const n of ['Python scripts','Python 脚本']){const x=view.locator('.segments').getByRole('button',{name:n,exact:true});if(await x.count())await x.click();}await view.getByText('脚本使用本机的 Python').waitFor();await shot('zh');
  assert.deepEqual(errors,[]);console.log('Tools pages work');
}catch(e){await shot('failed');console.log(errors);console.error(e);process.exitCode=1;}finally{await browser.close();app.close();}
