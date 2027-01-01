// Two people share a database through a folder, in two windows, and one compares two databases. Usage: node test/ui-team.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright'),out=process.argv[2]||tmpdir(),shared=path.join(mkdtempSync(path.join(tmpdir(),'cogito-shared-')),'battery'),browser=await chromium.launch(),errors=[],people=[];
async function person(){
  const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'cogito-team-'))}),page=await (await browser.newContext({viewport:{width:1500,height:1100},locale:'en-US'})).newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(9000);
  const call=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  const view=page.locator('.stage>.page:visible').first(),box=page.locator('dialog[open]').last(),b=(name,at=view)=>at.getByRole('button',{name,exact:true});
  const x={app,page,call,view,box,b,shot:async n=>{await page.waitForTimeout(350);await page.screenshot({path:path.join(out,'team-'+n+'.png')});},toast:t=>page.locator('.toast').filter({hasText:t}).first().waitFor(),
    team:async()=>{await page.reload();await page.getByRole('button',{name:'Database',exact:true}).click();await b('Team').click();},
    edit:async(name,change)=>{const p=(await call('list',{type:'Process'})).find(p=>p.name===name),o=(await call('get',{type:'Process',id:p.id})).object;change(o);await call('save',{object:o,lastChange:o.lastChange||''});}};people.push(x);return x;
}
try{
  const ann=await person(),ben=await person(),steel='Sulfuric acid production',soda='Soda ash production';
  await ann.call('db.create',{name:'Battery',content:'demo'});await ann.page.goto(ann.app.url);await ann.team();await ann.shot('connect');
  await ann.view.getByLabel(/^Shared folder/).fill(shared);await ann.view.getByLabel(/^Your name/).fill('Ann');await ann.b('Connect this database').click();await ann.toast('A new repository was created');
  await ann.view.getByLabel('What was changed').fill('First version');await ann.shot('first');await ann.b('Save and send').click();await ann.toast('Saved and sent');await ann.view.getByText('Nothing was changed since the last version').waitFor();
  // Ben opens the shared data.
  await ben.page.goto(ben.app.url);await ben.page.waitForTimeout(500);const start=ben.page.getByRole('button',{name:'Open a shared database'});await start.click();await ben.box.getByLabel(/^Shared folder/).fill(shared);await ben.box.getByLabel('Name of your copy').fill('Battery');await ben.box.getByLabel(/^Your name/).fill('Ben');await ben.shot('open');await ben.b('Open',ben.box).click();
  await ben.b('Take over these changes').click();await ben.view.getByText('Nothing was changed since the last version').waitFor();assert.equal((await ben.call('state')).counts.Process,9);
  // Both change the same process in one field, and other things as well.
  await ann.edit(steel,o=>{o.description='Checked by Ann';o.exchanges[1].amount=.5;});await ann.edit(soda,o=>{o.name='Soda ash, Ann';});await ann.team();await ann.view.getByLabel('What was changed').fill('Acid and soda');await ann.b('Save and send').click();await ann.toast('Saved and sent');
  await ben.edit(steel,o=>{o.description='Checked by Ben';o.exchanges[0].amount=2;});await ben.team();await ben.view.getByText('You both changed these').waitFor();await ben.view.locator('.group summary').first().click();await ben.shot('conflict');
  assert.ok(await ben.b('Take over these changes').isDisabled());await ben.view.getByRole('radio',{name:'Description: Theirs'}).check();await ben.b('Take over these changes').click();await ben.toast('updated');
  let p=(await ben.call('list',{type:'Process'})).find(p=>p.name===steel),o=(await ben.call('get',{type:'Process',id:p.id})).object;assert.deepEqual([o.description,o.exchanges[0].amount,o.exchanges[1].amount],['Checked by Ann',2,.5]);
  await ben.view.locator('.setrow summary').first().click();await ben.view.locator('.fields').first().waitFor();await ben.shot('mine');await ben.view.getByLabel('What was changed').fill('Output of 2 kg');await ben.b('Save and send').click();await ben.toast('Saved and sent');
  // Ann gets it, looks at the versions and goes back to the first one.
  await ann.b('Look for changes').click();await ann.b('Take over these changes').click();await ann.toast('updated');await ann.view.getByText('Versions',{exact:true}).click();await ann.view.getByText('Acid and soda').click();await ann.view.locator('.inner .set summary').first().click();await ann.view.locator('.fields').first().waitFor();await ann.shot('versions');
  await ann.view.getByText('First version').click();await ann.view.locator('.set').filter({hasText:'First version'}).last().getByRole('button',{name:'Go back to this version'}).click();await ann.b('Go back',ann.box).click();await ann.toast('changed');assert.equal((await ann.call('list',{type:'Process'})).filter(p=>p.name===soda).length,1);
  // Two databases next to each other.
  await ann.call('db.copy',{name:'Battery',to:'Copy'});assert.equal((await ann.call('team.view')).connected,true);await ann.edit(steel,o=>{o.description='Only here';o.exchanges[0].amount=7;});await ann.team();await ann.b('Compare').click();await ann.view.getByLabel('Compare with').selectOption('Copy');await ann.view.locator('.row.filters').getByRole('button',{name:'Compare'}).click();
  await ann.view.locator('.setrow summary').first().click();await ann.view.getByRole('checkbox',{name:/Amount/}).check();await ann.shot('compare');await ann.b('Take over 1 data set').click();await ann.toast('taken over');p=(await ann.call('list',{type:'Process'})).find(p=>p.name===steel);o=(await ann.call('get',{type:'Process',id:p.id})).object;assert.equal(o.description,'Only here');assert.notEqual(o.exchanges[0].amount,7);
  await ann.call('settings',{language:'zh'});await ann.page.reload();await ann.page.getByRole('button',{name:'数据库',exact:true}).click();await ann.b('协作').click();await ann.view.getByText('你的修改').waitFor();await ann.shot('zh');
  assert.deepEqual(errors,[]);console.log('Team pages work');
}catch(e){let i=0;for(const x of people)await x.shot('failed'+ ++i).catch(()=>{});console.log(errors);console.error(e);process.exitCode=1;}finally{await browser.close();for(const x of people)x.app.close();}
