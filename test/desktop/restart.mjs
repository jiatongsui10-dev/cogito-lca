// Ends the service behind the open window and looks whether the window goes on with it (Linux): xvfb-run -a node test/desktop/restart.mjs
import {createRequire} from 'node:module';import {execFileSync} from 'node:child_process';import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
const root=new URL('../../',import.meta.url).pathname,dir=mkdtempSync(path.join(tmpdir(),'lca-restart-')),pause=ms=>new Promise(f=>setTimeout(f,ms));
const need=createRequire(import.meta.url),{_electron}=need('playwright'),app=await _electron.launch({executablePath:need('electron'),args:['--no-sandbox',root],env:{...process.env,COGITO_LCA_DATA:dir}}),page=await app.firstWindow();await page.waitForLoadState('load');
try{
  await app.evaluate(({dialog})=>{globalThis.said=[];dialog.showMessageBox=async(_,o)=>{globalThis.said.push(o.message);return {response:0};};dialog.showErrorBox=(_,m)=>globalThis.said.push('GAVE UP '+m);});
  const call=(m,a={})=>page.evaluate(async([m,a])=>{const {call}=await import('/ui.js');return call(m,a);},[m,a]),said=()=>app.evaluate(()=>globalThis.said);
  const services=()=>execFileSync('ps',['-eo','pid,ppid,args'],{encoding:'utf8'}).split('\n').filter(l=>l.includes('node.mojom.NodeService')&&+l.trim().split(/\s+/)[1]===app.process().pid).map(l=>+l.trim().split(/\s+/)[0]);
  await call('db.create',{name:'Work',content:'demo'});await call('operations',{operations:[{op:'create_flow',key:'a',name:'mine',flowType:'product'}]});await page.reload();
  await page.evaluate(()=>{const i=document.createElement('textarea');i.id='unsaved';i.value='not saved yet';document.body.append(i);});
  for(let n=1;n<=3;n++){
    const [old]=services();assert.ok(old,'no service found');process.kill(old,'SIGKILL');for(let k=0;k<100&&(await said()).length<n;k++)await pause(100);
    assert.equal((await said()).length,n);assert.notEqual(services()[0],old);assert.equal((await call('state')).database,'Work');assert.ok((await call('list',{type:'Flow'})).some(f=>f.name==='mine'));assert.equal(await page.inputValue('#unsaved'),'not saved yet');
  }
  assert.ok((await said()).every(m=>/started again/.test(m)));console.log('PASS the window goes on with a new service, three times');
}finally{await app.close().catch(()=>{});}
