// Where things stand on the pages: what is in sight, what folds away, and what comes back after a restart. Usage: node test/ui-layout.mjs <output folder>
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {startServer} from '../src/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2]||tmpdir(),dir=mkdtempSync(path.join(tmpdir(),'cogito-layout-'));
writeFileSync(path.join(dir,'settings.json'),JSON.stringify({claudePath:'/none',codexPath:'/none',theme:'light'}));
let app=await startServer({dir});const browser=await chromium.launch(),context=await browser.newContext({viewport:{width:1440,height:940},locale:'en-US',acceptDownloads:true}),page=await context.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.setDefaultTimeout(6000);
const view=page.locator('.stage>.page'),b=(name,at=view)=>at.getByRole('button',{name,exact:true}),item=name=>page.getByRole('menuitem',{name,exact:true}),y=async l=>(await l.boundingBox()).y,focused=()=>page.evaluate(()=>document.activeElement.textContent),shot=async n=>{await page.waitForTimeout(400);await page.screenshot({path:path.join(out,'layout-'+n+'.png')});};
const search=async text=>{await page.keyboard.press('Control+k');const i=view.locator('.find input');await i.waitFor();await page.waitForFunction(()=>document.activeElement?.matches('.find input'));await i.fill(text);return i;};
const primary=()=>page.locator('.btn.primary:visible').count();
try{
  await page.goto(app.url);await page.getByRole('button',{name:'Open the demo'}).click();await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();
  // A calculation page without a target offers the product systems, and one click calculates. Exactly one main button.
  await page.locator('.topbar').getByRole('button',{name:'Calculate'}).click();await view.getByText('Product systems',{exact:true}).waitFor();assert.equal(await primary(),1);await shot('empty');
  await view.locator('.start').first().click();await view.locator('.impacts').waitFor();await view.locator('.setup-line').waitFor();assert.equal(await view.locator('.starts').count(),0);assert.equal(await primary(),1);
  assert.match(await view.locator('.setup-line').innerText(),/^Battery recycling, 1 kg treated\s*1 kg · Demo indicators.* · As set in each process/);
  // Values changed after the calculation do not reach a scenario of the result that is shown.
  await view.locator('.setup-line').click();await view.getByText('Parameters for this run').click();await view.getByLabel('nickel_recovery').fill('0.5');await b('Save as scenario').click();await b('Save',page.locator('dialog[open]')).click();await page.locator('dialog').waitFor({state:'detached'});
  const [kept,shown]=await page.evaluate(async()=>{const {call}=await import('/ui.js'),[s]=await call('list',{type:'ProductSystem'});return [(await call('scenario.list'))[0].impacts[0].amount,(await call('calculate',{target:{type:'ProductSystem',id:s.id},method:'demo-indicators'})).impacts[0].amount];});assert.equal(kept,shown);
  await view.locator('.setup-line').click();assert.match(await view.locator('.setup-line').innerText(),/1 parameter changed\s*Changed, not calculated yet/);
  // Credits in the Sankey diagram are hatched, on screen and in the saved picture.
  await view.locator('.segments').getByRole('button',{name:'Sankey diagram'}).click();await view.locator('.edge.credit').first().waitFor();await view.getByText(/Hatched bands and dashed lines are credits/).waitFor();await view.locator('.network').scrollIntoViewIfNeeded();await shot('sankey');
  for(const type of ['SVG','PNG']){const wait=page.waitForEvent('download');await b('Save as '+type).click();const file=readFileSync(await (await wait).path());writeFileSync(path.join(out,'layout-credits.'+type.toLowerCase()),file);if(type==='SVG'){const text=file.toString(),id=/<pattern[^>]* id="([^"]+)"/.exec(text)[1];assert.ok(text.includes('url(&quot;#'+id)||text.includes('url(#'+id));}}
  // Actions of the page the search was called from, in either language.
  await search('CSV');const wait=page.waitForEvent('download');await page.keyboard.press('Enter');assert.match((await wait).suggestedFilename(),/^Battery recycling.*\.csv$/);await view.locator('.impacts').waitFor();
  await search('');await shot('actions');await search('深色');await b('Switch to dark colours').waitFor();await page.keyboard.press('Enter');await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');await search('switch to light');await page.keyboard.press('Enter');await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
  await search('nickel');await view.locator('.found .link').first().waitFor();await page.keyboard.press('ArrowDown');assert.match(await focused(),/nickel/i);await page.keyboard.press('ArrowUp');assert.equal(await page.evaluate(()=>document.activeElement.matches('.find input')),true);
  // The diagram stands above the folded settings, which say what is in them.
  await page.locator('nav .item',{hasText:'Battery recycling'}).click();await view.locator('.canvas .node').nth(3).waitFor();const settings=view.locator('summary',{hasText:'Settings'});assert.ok(await y(view.locator('.canvas'))<await y(settings));assert.match(await settings.innerText(),/Hydrometallurgical battery recycling · 1 kg · suppliers fixed when saved/);assert.equal(await view.getByLabel('Functional amount').isVisible(),false);
  await shot('system');await settings.click();await view.getByLabel('Category').waitFor();await shot('settings');
  // Three actions in sight, the others in a list that works with the keyboard.
  assert.deepEqual(await view.locator('.page-head .btn').allInnerTexts(),['More','Calculate','Save']);await b('More').focus();await page.keyboard.press('Enter');await item('Balance').waitFor();await shot('menu');assert.equal(await focused(),'Balance');await page.keyboard.press('ArrowDown');assert.equal(await focused(),'Optimise');await page.keyboard.press('ArrowUp');await page.keyboard.press('ArrowUp');assert.equal(await focused(),'Delete');
  await page.keyboard.press('Escape');await page.locator('.menu').waitFor({state:'detached'});assert.equal(await focused(),'More');await b('More').click();await item('Copy').waitFor();await page.waitForTimeout(200);await b('More').click();await page.locator('.menu').waitFor({state:'detached'});
  // Rows of a process: the usual kind of flow on demand, uncertainty and credits always, and nothing moves.
  await page.locator('nav .kinds').getByRole('button',{name:/^Processes/}).click();await page.locator('nav .item',{hasText:'Hydrometallurgical'}).click();const row=view.locator('.exchanges tr',{hasText:'Sulfuric acid'}),seen=l=>l.evaluate(e=>+getComputedStyle(e).opacity);await row.waitFor();await page.mouse.move(5,5);await page.waitForTimeout(250);
  assert.equal(await seen(row.locator('.quiet')),0);await row.getByText('± uncertain').waitFor();const before=(await row.boundingBox()).height;await row.hover();await page.waitForTimeout(250);assert.equal(await seen(row.locator('.quiet')),1);assert.equal((await row.boundingBox()).height,before);await shot('process');
  await view.locator('.exchanges').getByText(/credit/).first().waitFor();assert.equal(await view.locator('.exchanges .quiet',{hasText:'credit'}).count(),0);
  // A new system starts with its settings.
  await page.locator('nav .kinds').getByRole('button',{name:/^Product systems/}).click();await page.locator('nav').getByRole('button',{name:'New',exact:true}).click();await view.getByText('Reference process').waitFor();
  // After a restart at another address, the columns and the last calculations are still there.
  await page.locator('.rail').getByRole('button',{name:'Data tree'}).click();await page.waitForTimeout(200);app.close();app=await startServer({dir});page.removeAllListeners('console');page.on('dialog',d=>d.accept());await page.goto(app.url);await page.getByRole('heading',{name:'Demo battery recycling'}).waitFor();
  assert.equal(await page.locator('nav').isVisible(),false);await page.locator('.topbar').getByRole('button',{name:'Calculate'}).click();await view.getByText('Calculated last').waitFor();assert.equal(await view.locator('.start').count(),1);
  // Three widths in both themes: nothing is cut off at the side, and the text keeps its contrast.
  const go=async(kind,name)=>page.evaluate(async([kind,name])=>{const {open}=await import('/app.js'),{call}=await import('/ui.js'),r=(await call('list',{type:kind,query:name}))[0];if(name==='result')return;open(kind,r.id,r.name);},[kind,name]);
  for(const theme of ['light','dark']){
    await page.evaluate(async t=>{const {call}=await import('/ui.js'),{refresh}=await import('/app.js');await call('settings',{theme:t});document.documentElement.dataset.theme=t;await refresh();},theme);
    for(const width of [1440,1240,980]){
      await page.setViewportSize({width,height:900});
      for(const [kind,name,ready] of [['ProductSystem','Battery','.canvas .node'],['Process','Hydromet','.exchanges tr'],['calculation','','.setup-line']]){
        if(kind==='calculation'){await page.evaluate(async()=>{const {open}=await import('/app.js'),{call}=await import('/ui.js'),[s]=await call('list',{type:'ProductSystem'});open('calculation','',()=>'Result',{key:'wide',target:{type:'ProductSystem',id:s.id,name:s.name}});});}else await go(kind,name);
        await view.locator(ready).first().waitFor();await shot([theme,width,kind].join('-'));
        if(kind==='ProductSystem'){const c=await view.locator('.canvas').boundingBox();for(const n of await view.locator('.canvas .node>rect:first-child').all()){const r=await n.boundingBox();assert.ok(r.x>=c.x&&r.x+r.width<=c.x+c.width,'the diagram fits at '+width);}}
        const wide=await page.evaluate(()=>{const s=document.querySelector('.stage');return [s.scrollWidth-s.clientWidth,document.querySelector('.topbar').scrollWidth-innerWidth];});assert.ok(wide.every(x=>x<=0),theme+' '+width+' '+kind+' '+wide);
      }
      await search('');await shot([theme,width,'search'].join('-'));
    }
    const weak=await page.evaluate(()=>{
      const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true}),rgb=(v,under)=>{c.fillStyle=under;c.fillRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].slice(0,3);},lum=x=>{const [r,g,b]=x.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
      const css=getComputedStyle(document.documentElement),v=n=>css.getPropertyValue(n).trim(),bad=[];
      for(const [text,over,on] of [['--ink2','--raised',''],['--ink','--raised','--chosen'],['--err','--raised','--chosen'],['--accent','--surface',''],['--accent','--canvas',''],['--ink2','--surface',''],['--ink2','--canvas',''],['--ink3','--canvas',''],['--warn','--canvas','--warnbg']]){
        const hex=x=>`rgb(${x.join(' ')})`,ground=on?hex(rgb(v(on),v(over))):v(over),[a,b]=[lum(rgb(v(text),ground)),lum(rgb(ground,ground))],ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);if(ratio<4.5)bad.push([text,over,on,ratio.toFixed(2)]);}
      return bad;});
    assert.deepEqual(weak,[],theme);
  }
  assert.deepEqual(errors,[]);console.log('Layout passed');
}catch(e){console.log(errors);await shot('failure');throw e;}finally{await browser.close();app.close();}
