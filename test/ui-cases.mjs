// Opens the research cases, runs a project and a balance, in both languages, both themes and a narrow window. Usage: node test/ui-cases.mjs <output folder>
import {createRequire} from 'node:module';import {mkdtempSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright'),out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-cases-'));writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:'/none',codexPath:'/none',theme:'light'}));
const app=await startServer({dir}),browser=await chromium.launch(),errors=[];
const wide=page=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
const visit=async(name,options,theme)=>{
  const page=await browser.newPage({locale:'en-US',...options,colorScheme:theme}),shot=n=>page.waitForTimeout(400).then(()=>page.screenshot({path:path.join(out,'cases-'+name+'-'+n+'.png')}));
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/400/.test(m.text()))errors.push(m.text());});page.setDefaultTimeout(8000);
  const zh=options.locale==='zh-CN',t=(en,cn)=>zh?cn:en;
  try{
    await page.goto(app.url);const first=page.getByRole('button',{name:t('Open the research cases','打开研究案例')});
    if(!(await fetch(app.url+'').then(()=>page.locator('.stats').isVisible())))await first.click().catch(()=>{});
    await page.locator('.stats').waitFor();assert.ok(await wide(page)<=0,name+': the start page is too wide');await shot('start');
    await page.locator('.stats').getByRole('button').first().click().catch(()=>{});await page.getByText('Lithium carbonate, two routes').first().click();
    await page.locator('.stage .page').waitFor();await page.locator('.stage').getByRole('button',{name:t('Calculate','计算')}).first().click();await page.getByText(/Climate change, GWP100/).first().waitFor();await shot('project');
    assert.ok(await wide(page)<=0,name+': the project is too wide');console.log(name+' works');
  }catch(e){await shot('failed');throw e;}finally{await page.close();}
};
try{
  await visit('light',{viewport:{width:1500,height:1000}},'light');
  await visit('scale125',{viewport:{width:1200,height:720},deviceScaleFactor:1.25},'dark');
  await visit('scale150-zh',{viewport:{width:1000,height:640},deviceScaleFactor:1.5,locale:'zh-CN'},'dark');
  await visit('narrow',{viewport:{width:760,height:800}},'light');
  assert.deepEqual(errors,[]);
}catch(e){console.log(errors);console.error(e);process.exitCode=1;}finally{await browser.close();app.close();}
