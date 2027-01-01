// Faults in the data as they appear in the window, in English and Chinese. Usage: node test/ui-silent.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync,readdirSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';import {Store} from '../src/core/store.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-silent-'));
writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:'/none',codexPath:'/none',theme:'light'}));
const app=await startServer({dir}),browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1440,height:1100},deviceScaleFactor:2,locale:'en-US'}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
const view=page.locator('.stage>.page:visible').first(),call=(m,a={})=>page.evaluate(async([m,a])=>(await import('/ui.js')).call(m,a),[m,a]),shot=async n=>{await page.waitForTimeout(350);await page.screenshot({path:path.join(out,'silent-'+n+'.png')});};
try{
  await page.goto(app.url);await page.getByRole('button',{name:'Open the demo'}).click();await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();
  const get=async(type,id)=>(await call('get',{type,id})).object,[{id}]=await call('list',{type:'ProductSystem'}),s=await get('ProductSystem',id),p=await get('Process',s.refProcess['@id']),at={'@type':'Process','@id':p['@id']};
  // The editor refuses such data. They come from files and other programs, so another program writes them here.
  const other=new Store(path.join(dir,'databases',readdirSync(path.join(dir,'databases')).find(f=>f.endsWith('.sqlite')))),put=o=>{other.write(o);other.bump();};
  // An input without an amount, a price without a currency, a factor without a value, and a saved value for a parameter that was renamed.
  p.exchanges.find(e=>e.isInput&&!e.amountFormula&&!e.isQuantitativeReference).amount=null;Object.assign(p.exchanges.find(e=>e.isQuantitativeReference),{costValue:5});put(p);
  s.parameterSets=[{name:'Lab values',isBaseline:true,parameters:[{name:'power_usage',value:3,context:at}]}];put(s);
  const c=await get('ImpactCategory','demo-gwp100');for(const f of c.impactFactors)delete f.value;put(c);
  const open=key=>page.evaluate(async([id,key])=>{const {open,refresh}=await import('/app.js');await refresh();open('calculation',key,()=>'Result',{target:{type:'ProductSystem',id,name:'Battery recycling'}});},[id,key]),words=async()=>(await view.locator('.finding').allInnerTexts()).join('\n');
  await open('en');await view.getByRole('button',{name:/^Calculate/}).last().click();await view.locator('.impacts tbody tr').first().waitFor();let text=await words();
  for(const t of [/The amount of ".+" is not a number, so it counts as 0/,/There is no parameter "power_usage" in ".+", so the value given for it has no effect/,/The price of ".+" has no usable currency and is missing in the costs/])assert.match(text,t);
  assert.doesNotMatch(await view.locator('.impacts').innerText(),/\bComplete\b/);await shot('en');
  await page.evaluate(async()=>{(await import('/ui.js')).ui.language='zh';});await open('zh');await view.getByRole('button',{name:/^计算/}).last().click();await view.locator('.impacts tbody tr').first().waitFor();text=await words();
  for(const t of ['的数量不是数值，按 0 计入','中没有参数「power_usage」','没有可用的货币，未计入成本'])assert.ok(text.includes(t),t+'\n'+text);assert.doesNotMatch(text,/so it counts|There is no|missing in/);await shot('zh');
  // A loop that cannot supply itself gives no number at all, and says which process it is.
  const q=await get('Process',p['@id']),own=q.exchanges.find(e=>e.isQuantitativeReference);q.exchanges.push({...own,internalId:999,isQuantitativeReference:false,isInput:own.flow.flowType==='WASTE_FLOW'?false:true,amount:own.amount*2,costValue:undefined,defaultProvider:at});put(q);
  await open('loop');await view.getByRole('button',{name:/^计算/}).last().click();await page.getByText(/该循环对自身产品的需求超过其产量/).first().waitFor();await shot('loop');
  other.close();assert.deepEqual(errors,[]);console.log('Faults in the data are shown in both languages');
}catch(e){console.log(errors);await shot('failure');throw e;}finally{await browser.close();app.close();}
