import {addPlaces} from './maps.js';
import {ui,L,E,call,say,button,field,select,toast,attempt,dialog,ask,kinds,basics,kindName,two,number,icon,mark} from './ui.js';
import {enter,glide,opening,still} from './motion.js';
import {editor} from './editors.js';
import {calculation,scenarios,sensitivityView} from './results.js';
import {assistantPanel} from './assistant.js';
import {databasePage,findPage} from './database.js';
import {toolsPage} from './tools.js';
import {balancePage} from './balance.js';
import {optimisePage} from './optimise.js';
import {updatePage} from './update.js';
import {fromZotero} from './zotero.js';
import {paperPage,reviewPage} from './paper.js';
import {openShared} from './team.js';
import {addOpenEpd} from './openepd.js';
import {addModel} from './dynamics.js';
import {addFlowSheet} from './industry.js';
import {openFiles,choose,offer,modes,readable,exportFormats,exportFile,acceptDrops,resume} from './files.js';

export const app={state:null,tabs:[],active:null,expanded:new Set(),kind:'ProductSystem',query:''};
const root=document.querySelector('#app');
let nav,tabbar,stage,side,assistant=null,navSeq=0,timer,shownKind=null;

let shownDatabase;
export async function refresh(){
  app.state=await call('state');
  // Undo in a message belongs to the database it came from.
  if(shownDatabase!==app.state.database){shownDatabase=app.state.database;document.querySelector('.toast')?.remove();}
  paintHeader();assistant?.paint();await paintNav();
}
export function current(){
  const t=app.active;if(!t)return null;
  return {kind:t.kind,...(t.id&&{id:t.id}),title:t.title,...t.describe?.()};
}
export function open(kind,id,title,options={}){
  const key=kind+'|'+(id||'')+(options.key||'');
  let tab=app.tabs.find(t=>t.key===key);
  if(!tab){
    tab={key,kind,id,name:title,get title(){return typeof this.name==='function'?this.name():this.name;},node:E('section','page'),dirty:false};
    tab.changed=(dirty=true)=>{if(tab.dirty!==dirty){tab.dirty=dirty;paintTabs();}};
    tab.rename=t=>{tab.name=t;paintTabs();};
    app.tabs.push(tab);
    tab.load=attempt(async()=>{
      const wait=setTimeout(()=>{if(!tab.node.childNodes.length)tab.node.append(E('p','thinking',L('Loading…','加载中…')));},150);
      try{await (views[kind]||editor)(tab,options);}catch(e){tab.node.replaceChildren(E('p','empty',e.message));}finally{clearTimeout(wait);}
    });
    tab.load();
  }
  if(kind==='find'&&app.active!==tab)app.before=app.active;
  app.active=tab;paintTabs();return tab;
}
export async function close(tab){
  if(tab.dirty&&!await ask(L('Unsaved changes','未保存的修改'),L('Close "'+tab.title+'" and lose the changes?','关闭「'+tab.title+'」并放弃修改？'),L('Close without saving','不保存并关闭')))return;
  const i=app.tabs.indexOf(tab);if(i<0)return;
  app.tabs.splice(i,1);if(app.active===tab)app.active=app.tabs[Math.min(i,app.tabs.length-1)]||null;paintTabs();
}
export function dropTabs(test=()=>true){app.tabs=app.tabs.filter(t=>!test(t));if(!app.tabs.includes(app.active))app.active=app.tabs.at(-1)||null;paintTabs();}
// Reopens clean tabs after the model changed somewhere else.
export function reloadTabs(except){for(const t of app.tabs)if(t!==except&&!t.dirty&&!['calculation'].includes(t.kind))t.load();}
function showSide(show,keep){
  root.classList.toggle('no-side',!show);if(show&&side.inert)enter(side,{x:20,y:0,duration:280});side.inert=!show;if(keep)remember('side',show);
  root.querySelector('header [aria-pressed]')?.setAttribute('aria-pressed',String(show));}
// Shows every open tab in the new language. Views redraw what they hold (tab.kept): nothing is calculated again and no edit is lost.
async function relabelTabs(){
  const top=stage.scrollTop;paintTabs();
  await Promise.all(app.tabs.map(async t=>{t.relabel=true;try{await t.load();}finally{t.relabel=false;}}));
  stage.scrollTop=top;
}
// Only one main button at a time: a calculation page has its own, so the one in the header steps back there.
function paintCalculate(){
  const b=root.querySelector('.topbar [data-calculate]');if(!b)return;const here=app.active?.kind==='calculation',text=here?L('New calculation','新建计算'):L('Calculate','计算');
  b.classList.toggle('primary',!here);b.title=text;b.lastChild.textContent=text;
}
function showTree(show,keep){
  root.classList.toggle('no-tree',!show);if(show&&nav.inert)enter(nav,{x:-16,y:0,duration:280});nav.inert=!show;if(keep)remember('tree',show);
  root.querySelector('.rail [aria-expanded]')?.setAttribute('aria-expanded',String(show));
}
// Which columns stand open is a habit of the person at this computer, not a part of the database.
// The service keeps it: the address of the window changes at every start of the app, and with it what the browser stores.
function remember(name,on){call('settings',{columns:{[name]:on}}).catch(()=>{});}
const remembered=(name,otherwise)=>app.state.columns?.[name]??otherwise;
export function askAssistant(text){showSide(true);assistant.ask(text);}

const views={
  calculation,scenarios,sensitivity:sensitivityView,database:databasePage,find:findPage,tools:toolsPage,balance:balancePage,optimise:optimisePage,update:updatePage,paper:paperPage,review:reviewPage,
  history:async tab=>{
    const rows=await call('history');
    const who={person:L('You','你'),assistant:L('Assistant, confirmed by you','助手（经你确认）'),import:L('Import','导入'),script:L('Script','脚本')};
    tab.node.replaceChildren(E('h1',{},L('Change history','修改记录')),E('p','lead',L('Each confirmed change can be undone, newest first.','每次确认的修改都可撤销，请从最新的开始。')),
      rows.length?E('table',{},E('thead',{},E('tr',{},[L('Time','时间'),L('Change','修改'),L('By','来源'),L('Objects','对象数'),''].map(t=>E('th',{},t)))),E('tbody',{},rows.map(r=>E('tr',{class:r.undone?'faded':''},
        E('td',{},new Date(r.at).toLocaleString()),E('td',{},r.label),E('td',{},who[r.actor]||r.actor),E('td','num',r.objects||''),
        E('td',{},r.undone?L('Undone','已撤销'):r.actor==='import'?'':button(L('Undo','撤销'),attempt(async()=>{await call('undo',{batch:r.id});toast(L('Undone','已撤销'));await refresh();dropTabs(t=>!t.dirty&&t!==tab);tab.load();}),'small'))))))
      :E('p','empty',L('No changes yet','还没有修改')));
  }
};

function paintHeader(){
  const s=app.state,header=root.querySelector('header');
  const list=select([...s.databases.map(n=>[n,n]),['^',L('Open a database file…','打开数据库文件…')],['+',L('New database…','新建数据库…')]],s.database,async e=>{
    const v=e.target.value;e.target.value=s.database;
    if(v==='+')return newDatabase();if(v==='^')return choose(openFiles);
    if(app.tabs.some(t=>t.dirty)&&!await ask(L('Unsaved changes','未保存的修改'),L('Switch the database and lose unsaved changes?','切换数据库并放弃未保存的修改？'),L('Switch','切换')))return;
    await attempt(async()=>{app.state=await call('db.open',{name:v});dropTabs();assistant.reset();await refresh();home();})();
  },{'aria-label':L('Database','数据库')});
  const tool=(name,text,run,style='',props={})=>button(mark(name,text),run,style,{title:text,...props});
  const page=(name,text,run,kind=name)=>tool(name,text,run,'',{'data-kind':kind});
  header.replaceChildren(E('div','topbar',E('strong','brand',E('img',{src:'mark.svg',alt:''}),'Cogito LCA'),s.database?list:E('span'),
    E('span','grow'),
    s.database&&tool('calculate',L('Calculate','计算'),()=>open('calculation','',()=>L('Calculation','计算'),{key:Date.now()}),'primary',{'data-calculate':''}),
    s.database&&tool('assistant',L('Assistant','助手'),()=>showSide(side.inert,true),'',{'aria-pressed':String(!side.inert)})),
   E('div',{class:'rail',role:'group','aria-label':L('Pages','页面')},
    s.database&&tool('tree',L('Data tree','数据目录'),()=>showTree(nav.inert,true),'',{'aria-expanded':String(!nav.inert)}),
    s.database&&page('scenarios',L('Scenarios','情景'),()=>open('scenarios','',()=>L('Scenarios','情景'))),
    s.database&&page('search',L('Search','搜索'),find,'find'),
    page('database',L('Database','数据库'),()=>open('database','',()=>L('Database','数据库'))),
    (b=>{if(s.connection?.waiting)b.append(E('span','badge',s.connection.waiting));return b;})(page('tools',L('Tools','工具'),()=>open('tools','',()=>L('Tools','工具')))),
    s.database&&page('history',L('History','记录'),()=>open('history','',()=>L('History','记录'))),
    E('span','gap'),
    s.database&&tool('transfer',L('Import / export','导入 / 导出'),transfer),
    tool('settings',L('Settings','设置'),settings)));
  paintRail();
}
async function paintNav(){
  const seq=++navSeq,s=app.state;
  if(!s.database){nav.replaceChildren();return;}
  const rows=await call('list',{type:app.kind,query:app.query,limit:100000});
  if(seq!==navSeq)return;
  const entry=([k,t])=>E('button',{type:'button','aria-pressed':String(k===app.kind),onclick:()=>{app.kind=k;paintNav();}},icon(k),E('span',{},two(t)),E('small',{},(s.counts[k]||0).toLocaleString()));
  const other=app.others||app.kind in basics,tabs=E('div','kinds',Object.entries(kinds).map(entry),
    E('button',{type:'button',class:'others','aria-expanded':String(other),onclick:()=>{app.others=!other;if(!app.others&&app.kind in basics)app.kind='Process';paintNav();}},icon('chevron'),E('span',{},L('Other data','其他数据'))),other&&Object.entries(basics).map(entry));
  const search=nav.querySelector('input')||E('input',{type:'search',oninput:e=>{app.query=e.target.value;clearTimeout(timer);timer=setTimeout(attempt(paintNav),180);}});
  search.placeholder=L('Search','搜索');
  const tree={rows:[],sub:new Map()};
  for(const r of rows){let at=tree;for(const part of (r.category||'').split('/').filter(Boolean)){if(!at.sub.has(part))at.sub.set(part,{rows:[],sub:new Map(),path:(at.path||app.kind)+'/'+part});at=at.sub.get(part);}at.rows.push(r);}
  const count=n=>n.rows.length+[...n.sub.values()].reduce((a,x)=>a+count(x),0);
  const searched=!!app.query,small=rows.length<=60||searched;
  function branch(node){
    const out=[];
    for(const [name,sub] of [...node.sub].sort((a,b)=>a[0].localeCompare(b[0]))){
      const path=sub.path.slice(app.kind.length+1),head=E('summary',{},E('span',{},name),E('small',{},count(sub)),E('button',{type:'button',class:'folder',title:L('Folder','文件夹'),'aria-label':L('Folder ','文件夹 ')+name,onclick:e=>{e.preventDefault();e.stopPropagation();folder(app.kind,path);}},'⋯')),d=E('details',{open:app.expanded.has(sub.path)||(small&&!app.expanded.has('-'+sub.path))},head);
      const fill=()=>{if(d.childNodes.length===1)d.append(E('div','branch',branch(sub)));};
      // Folders that a search opened are not remembered, or all of them would stay open afterwards.
      d.ontoggle=()=>{if(d.open)fill();if(searched)return;app.expanded[d.open?'add':'delete'](sub.path);app.expanded[d.open?'delete':'add']('-'+sub.path);};
      // Filled before it opens, so the height can move.
      head.onclick=fill;if(d.open)fill();out.push(d);
    }
    let offset=0;const more=()=>{const part=node.rows.slice(offset,offset+200);offset+=200;return part.map(item);};
    out.push(...more());
    if(offset<node.rows.length){const b=button(L('Show more','显示更多'),()=>{b.before(...more());if(offset>=node.rows.length)b.remove();},'small');out.push(b);}
    return out;
  }
  const item=r=>E('button',{type:'button',class:'item',title:r.name+'\n'+r.id,'aria-current':String(app.active?.id===r.id),'data-id':r.id,onclick:()=>open(app.kind,r.id,r.name)},E('span',{},r.name),E('small',{},app.kind==='Parameter'?number(r.value):r.code||r.location||r.unit||''));
  const add=button(mark('plus',L('New','新建')),()=>fresh(app.kind),'small');
  const box=E('div','tree',branch(tree),!rows.length&&E('p','empty',app.query?L('Nothing found','没有找到'):L('Nothing here yet','暂无内容')));
  const top=nav.querySelector('.tree')?.scrollTop||0,focus=document.activeElement===search;
  nav.replaceChildren(tabs,E('div','nav-tools',E('span','search',icon('search'),search),app.kind==='Source'&&button('Zotero…',()=>fromZotero(),'small'),add),box);box.scrollTop=top;if(focus)search.focus();
  glide(nav,tabs.querySelector('[aria-pressed=true]'));if(shownKind!==app.kind)enter(box,{y:4,duration:160});shownKind=app.kind;
}
// The page that is open is marked in the rail, too.
function paintRail(){
  paintCalculate();
  const rail=root.querySelector('.rail');if(!rail)return;
  for(const b of rail.querySelectorAll('[data-kind]')){const on=b.dataset.kind===app.active?.kind;b.querySelector('.mark')?.remove();on?b.setAttribute('aria-current','true'):b.removeAttribute('aria-current');}
  glide(rail,rail.querySelector('[aria-current]'));
}
function paintTabs(){
  paintRail();
  tabbar.replaceChildren(...app.tabs.map(t=>E('div',{class:'tab','aria-selected':String(t===app.active)},E('button',{type:'button',title:t.title,onclick:()=>{app.active=t;paintTabs();}},(t.dirty?'● ':'')+t.title),E('button',{type:'button',class:'x','aria-label':L('Close','关闭')+' '+t.title,onclick:()=>close(t)},'×'))));
  tabbar.hidden=!app.tabs.length;
  const chosen=tabbar.querySelector('[aria-selected=true]');chosen?.scrollIntoView({block:'nearest',inline:'nearest'});glide(tabbar,chosen);
  if(app.active&&!app.active.seen){app.active.seen=true;enter(chosen,{y:8,duration:180});}
  if(!app.active)home();
  else if(stage.firstChild!==app.active.node||stage.childNodes.length>1){
    const left=app.tabs.find(t=>t.node===stage.firstChild);if(left)left.scroll=stage.scrollTop;
    stage.replaceChildren(app.active.node);stage.scrollTop=app.active.scroll||0;
    // A tab further right comes from the right.
    const to=app.tabs.indexOf(app.active),from=app.tabs.indexOf(left);enter(app.active.node,left&&from>=0?{x:to>from?14:-14,y:0,duration:200}:{y:6,duration:200});
  }
  for(const b of nav.querySelectorAll('.item'))b.setAttribute('aria-current',String(b.dataset.id===app.active?.id));
}
export const resetAssistant=()=>assistant.reset();
export function home(){
  if(app.active)return;
  const s=app.state;
  if(!s?.database){
    stage.replaceChildren(E('div','welcome',E('img',{src:'mark.svg',alt:'',class:'logo'}),s.broken&&E('div','finding error',E('span',{},say(s.broken.error)),button(L('Open Database','打开「数据库」'),()=>open('database','',()=>L('Database','数据库')),'small')),E('h1',{},L('Start with a database','从数据库开始')),
      E('p',{},L('Open your own database file, look at a complete battery recycling model, or start empty.','打开自己的数据库文件，查看完整的电池回收示例，或从空库开始。')),
      E('button',{type:'button',class:'drop',onclick:()=>choose(openFiles)},icon('open'),E('strong',{},L('Open a database file','打开数据库文件')),E('span',{},L('Choose files or drop them here','选择文件，或拖放到此处')),E('small',{},readable())),
      E('div','row',button(L('Open the demo','打开示例'),attempt(async()=>{const n=L('Demo battery recycling','示例 电池回收');app.state=await call(s.databases.includes(n)?'db.open':'db.create',{name:n,content:'demo'});await refresh();home();})),button(L('Open the research cases','打开研究案例'),attempt(async()=>{const n=L('Research cases','研究案例');app.state=await call(s.databases.includes(n)?'db.open':'db.create',{name:n,content:'cases'});await refresh();home();})),button(L('New empty database','新建空数据库'),newDatabase),button(L('Open a shared database','打开共享数据库'),openShared)),
      s.databases.length?[E('h3',{},L('Your databases','已有数据库')),E('div','recent',s.databases.map(n=>E('div',{},button(n,attempt(async()=>{await call('db.open',{name:n});await refresh();home();}),'link'))))]:null));
    enter(stage.firstChild,{y:8,duration:260});return;
  }
  const c=s.counts;
  const systems=E('div',{});
  const first=!stage.querySelector('.stats');
  stage.replaceChildren(E('div','welcome',E('h1',{},s.database),
    s.demo&&E('p','note',L('Demo data. Apart from the GWP100 factors, the numbers are invented.','示例数据。除 GWP100 因子外，数值均为虚构。')),
    E('div','stats',Object.entries(kinds).map(([k,t])=>E('button',{type:'button',onclick:()=>{app.kind=k;paintNav();}},icon(k),E('strong',{},(c[k]||0).toLocaleString()),E('span',{},two(t))))),
    E('div','row',button(mark('calculate',L('Calculate','计算')),()=>open('calculation','',()=>L('Calculation','计算'),{key:Date.now()}),'primary'),button(mark('plus',L('New process','新建过程')),()=>fresh('Process')),button(mark('open',L('Open a database file','打开数据库文件')),()=>choose(openFiles)),button(mark('transfer',L('Import data','导入数据')),transfer)),systems));
  if(first)enter(stage.firstChild,{y:8,duration:260});
  attempt(async()=>{
    const rows=await call('list',{type:'ProductSystem',limit:6});if(!rows.length)return;
    systems.replaceChildren(E('h3',{},two(kinds.ProductSystem)),E('div','recent',rows.map(r=>E('div',{},button(r.name,()=>open('ProductSystem',r.id,r.name),'link'),button(L('Calculate','计算'),()=>open('calculation','',()=>L('Calculation','计算'),{key:Date.now(),target:{type:'ProductSystem',id:r.id,name:r.name}}),'small')))));
  })();
}
const freshNames={Project:['New project','新建项目'],Flow:['New flow','新建流'],Process:['New process','新建过程'],ProductSystem:['New product system','新建产品系统'],Parameter:['New parameter','新建参数'],
  ImpactMethod:['New impact method','新建评价方法'],ImpactCategory:['New impact category','新建影响类别'],FlowProperty:['New flow property','新建流属性'],UnitGroup:['New unit group','新建单位组'],Location:['New location','新建地点'],Source:['New source','新建来源'],
  Actor:['New person or organisation','新建人员或机构'],Currency:['New currency','新建货币'],DQSystem:['New data quality system','新建数据质量体系'],SocialIndicator:['New social indicator','新建社会指标'],Result:['New stored result','新建结果'],Epd:['New EPD','新建 EPD'],SdModel:['New system dynamics model','新建系统动力学模型']};
export function fresh(kind,preset){open(kind,'',()=>L(...freshNames[kind]),{create:true,preset,key:Date.now()});}
// Folders are the paths of the data sets in them, so renaming and moving is one change of all of these.
function folder(kind,path){
  const to=E('input',{value:path,maxLength:500}),d=dialog(kindName(kind)+' · '+path,[field(L('Name and place of the folder','文件夹名称与位置'),to,L('Use / between folders. With the name of an existing folder, both are joined.','用 / 分隔文件夹。填写已有文件夹的名称会将两者合并。'))],
    [button(mark('plus',L('New here','在此新建')),()=>{d.close();fresh(kind,{category:path});}),button(L('Rename or move','重命名或移动'),attempt(async()=>{
      if(app.tabs.some(t=>t.dirty&&t.kind===kind))throw Error(L('Save or close the open changes first','请先保存或关闭未保存的修改'));
      const r=await call('folder.move',{type:kind,from:path,to:to.value});d.close();await refresh();reloadTabs();
      toast(L(r.count+' data sets moved','已移动 '+r.count+' 个数据集'),{label:L('Undo','撤销'),run:attempt(async()=>{await call('undo',{batch:r.batch});await refresh();reloadTabs();})});}),'primary')]);
  to.select();
}
const find=()=>open('find','',()=>L('Search','搜索')).again?.();
// What Ctrl+K can do besides finding data. First the actions of the page it was called from, then those of the whole program.
export function commands(){
  const s=app.state,dark=document.documentElement.dataset.theme==='dark',page=(kind,icon,name)=>({label:name(),icon,run:()=>open(kind,'',name)}),from=app.tabs.includes(app.before)?app.before:null;
  const go=run=>()=>{app.active=from;paintTabs();return run();};
  return {
    here:from?{title:from.title,list:(from.commands?.()||[]).filter(c=>!c.off).map(c=>({...c,run:go(c.run)}))}:null,
    all:[{label:L('New calculation','新建计算'),icon:'calculate',run:()=>open('calculation','',()=>L('Calculation','计算'),{key:Date.now()})},
      ...['Process','ProductSystem','Flow','Project','Parameter','ImpactMethod'].map(k=>({label:L(...freshNames[k]),icon:k,run:()=>fresh(k)})),
      {label:L('Open a database file','打开数据库文件'),icon:'open',run:()=>choose(openFiles)},{label:L('New database','新建数据库'),icon:'database',run:newDatabase},{label:L('Import / export','导入 / 导出'),icon:'transfer',run:transfer},
      page('scenarios','scenarios',()=>L('Scenarios','情景')),page('database','database',()=>L('Database','数据库')),page('tools','tools',()=>L('Tools','工具')),page('history','history',()=>L('History','记录')),
      {label:dark?L('Switch to light colours','切换浅色'):L('Switch to dark colours','切换深色'),icon:'theme',also:'theme 主题 dark light 深色 浅色',stay:true,run:attempt(async()=>{app.state=await call('settings',{theme:dark?'light':'dark'});applyTheme();})},
      {label:nav.inert?L('Show the data tree','显示数据目录'):L('Hide the data tree','收起数据目录'),icon:'tree',stay:true,run:()=>showTree(nav.inert,true)},
      {label:side.inert?L('Show the assistant','显示助手'):L('Hide the assistant','收起助手'),icon:'assistant',stay:true,run:()=>showSide(side.inert,true)},
      {label:L('Settings','设置'),icon:'settings',also:'language 语言',run:settings}]};
}
export function newDatabase(){
  const name=E('input',{maxLength:80}),content=select([['empty',L('Empty, with units','空库，含单位')],['flows',L('Units and the complete openLCA flow list (68,000 flows)','单位及完整 openLCA 流清单（68,000 个流）')],['demo',L('Demo battery recycling','示例 电池回收')],['cases',L('Research cases: black mass, salt lake and spodumene lithium','研究案例：黑粉、盐湖锂与锂辉石')]]);
  const d=dialog(L('New database','新建数据库'),[field(L('Name','名称'),name),field(L('Content','内容'),content,L('The flow list is downloaded from GreenDelta on GitHub.','流清单从 GreenDelta 的 GitHub 下载。'))],[button(L('Create','创建'),attempt(async e=>{
    const b=e.target;b.disabled=true;b.textContent=L('Working…','处理中…');try{await call('db.create',{name:name.value,content:content.value});}finally{b.disabled=false;b.textContent=L('Create','创建');}d.close();dropTabs();assistant.reset();await refresh();home();}),'primary')]);
  name.focus();
}
function transfer(){
  const mode=modes(),format=select(exportFormats());
  const status=E('p','note'),port=E('input',{type:'number',value:8080,min:1024,max:65535}),remote=E('div','remote');
  const report=r=>L(r.added+' added, '+r.updated+' updated, '+r.kept+' kept','新增 '+r.added+'，更新 '+r.updated+'，保留 '+r.kept);
  const done=async r=>{status.textContent=report(r);await refresh();reloadTabs();home();};
  const busy=(b,fn)=>async()=>{b.disabled=true;status.textContent=L('Working…','处理中…');try{await fn();}catch(e){status.textContent=e.message;}finally{b.disabled=false;}};
  const connect=button(L('Connect','连接'),()=>{});
  const load=button(mark('open',L('Choose files','选择文件')),()=>choose(files=>{d.close();openFiles(files,{into:true,mode:mode.value});}),'primary'),out=button(L('Export this database','导出当前数据库'),()=>{d.close();exportFile(format.value);});
  connect.onclick=busy(connect,async()=>{
    const r=await call('olca.list',{port:+port.value});status.textContent='';
    const all=[...r.systems.map(x=>({...x,type:'ProductSystem'})),...r.methods.map(x=>({...x,type:'ImpactMethod'})),...r.processes.map(x=>({...x,type:'Process'}))],chosen=new Map();
    const q=E('input',{type:'search',placeholder:L('Search systems, methods and processes','搜索产品系统、方法和过程')}),list=E('div','pick-list');
    const copy=button('',()=>{},'primary'),label=()=>{copy.textContent=L('Copy '+chosen.size+' selected and everything they use','复制选中的 '+chosen.size+' 项及其依赖');copy.disabled=!chosen.size;};
    const paint=()=>list.replaceChildren(...all.filter(x=>(x.name+' '+x.category+' '+x.id).toLowerCase().includes(q.value.toLowerCase())).slice(0,200).map(x=>E('label','check',E('input',{type:'checkbox',checked:chosen.has(x.id),onchange:e=>{e.target.checked?chosen.set(x.id,x):chosen.delete(x.id);label();}}),E('span',{},x.name+(x.location?' · '+x.location:'')),E('small',{},two(kinds[x.type])))));
    copy.onclick=busy(copy,async()=>{
      const watch=setInterval(async()=>{const s=await call('state').catch(()=>null);if(s?.copying)status.textContent=L('Copied ','已复制 ')+s.copying.done+' / '+s.copying.known;},800);
      try{await done(await call('olca.copy',{port:+port.value,mode:mode.value,roots:[...chosen.values()].map(x=>({type:x.type,id:x.id}))}));}finally{clearInterval(watch);}
    });
    q.oninput=paint;label();paint();remote.replaceChildren(q,list,copy);
  });
  const d=dialog(L('Import and export','导入与导出'),[
    E('h3',{},L('Add a file to this database','将文件添加到当前数据库')),E('p','note',readable()),field(L('If an object already exists','对象已存在时'),mode),load,
    E('h3',{},L('Places from a map','从地图导入地点')),E('p','note',L('Adds places with their shapes from a GeoJSON or KML file.','从 GeoJSON 或 KML 文件添加带形状的地点。')),button(L('Choose a map file','选择地图文件'),()=>{d.close();addPlaces();}),
    E('h3',{},'openEPD'),E('p','note',L('Product declarations (JSON) from EC3 and other databases. For EPDs from European programmes, see Database, Online data.','来自 EC3 等数据库的产品声明（JSON）。欧洲项目的 EPD 请见「数据库」中的「在线数据」。')),button(L('Choose an openEPD file','选择 openEPD 文件'),()=>{d.close();addOpenEpd();}),
    E('h3',{},L('System dynamics model','系统动力学模型')),E('p','note',L('An XMILE file from Stella, Vensim, openLCA or another program.','来自 Stella、Vensim、openLCA 等软件的 XMILE 文件。')),button(L('Choose a model file','选择模型文件'),()=>{d.close();addModel();}),
    E('h3',{},L('Flow sheet of HSC Sim','HSC Sim 流程图')),E('p','note',L('Newer versions of HSC Sim export openLCA and ecoSpold files: add those above. This button reads the older JSON flow sheets.','新版 HSC Sim 可导出 openLCA 和 ecoSpold 文件，请在上方添加。此按钮用于读取旧版 JSON 流程图。')),button(L('Choose a flow sheet','选择流程图文件'),()=>{d.close();addFlowSheet();}),
    E('h3',{},L('From a running openLCA 2','从运行中的 openLCA 2 复制')),E('p','note',L('Open the database in openLCA and start Tools → Developer tools → IPC server.','在 openLCA 打开数据库，并启动 工具 → 开发者工具 → IPC 服务器。')),E('div','row',field(L('Port','端口'),port),connect),remote,
    E('h3',{},L('Sources from Zotero','从 Zotero 添加来源')),E('p','note',L('Takes over references and PDFs from the Zotero on this computer.','从本机的 Zotero 取用文献条目和 PDF。')),button(L('Choose items','选择条目'),()=>{d.close();fromZotero();}),
    status,E('h3',{},L('Export','导出')),field(L('Format','格式'),format,L('ecoSpold, ILCD, SimaPro CSV and Excel cannot hold everything in a model, such as product systems. Use an openLCA format for a complete copy. System dynamics models are only in openLCA databases (.zolca) and XMILE files.','ecoSpold、ILCD、SimaPro CSV 和 Excel 无法保存模型的全部内容，例如产品系统。需要完整副本请使用 openLCA 格式。系统动力学模型仅保存在 openLCA 数据库（.zolca）和 XMILE 文件中。')),out]);
}
async function settings(){
  const s=app.state,engines=E('div',{},E('p','note',L('Looking for installed assistants…','正在查找已安装的助手…')));
  const lang=select([['en','English'],['zh','简体中文']],ui.language),theme=select([['',L('Same as system','跟随系统')],['light',L('Light','浅色')],['dark',L('Dark','深色')]],s.theme);
  const inputs={};
  for(const [id,name] of [['claude','Claude Code'],['codex','Codex']])inputs[id]={path:E('input',{value:s[id+'Path'],placeholder:L('Found automatically','自动查找')}),model:E('input',{value:s.model[id]||'',placeholder:L('Default of '+name,name+' 的默认模型')})};
  const allow=E('input',{type:'checkbox',checked:s.aiAllowed,disabled:!s.database});
  const d=dialog(L('Settings','设置'),[E('div','grid2',field(L('Language','语言'),lang),field(L('Theme','主题'),theme)),
    E('h3',{},L('Assistant','助手')),engines,...Object.entries(inputs).flatMap(([id,x])=>[E('div','grid2',field((id==='claude'?'Claude Code':'Codex')+L(' path',' 路径'),x.path),field(L('Model','模型'),x.model))]),
    s.database&&E('label','check',allow,E('span',{},L('Allow the assistant to read "'+s.database+'"','允许助手读取「'+s.database+'」')))],
    [button(L('Save','保存'),attempt(async()=>{
      await call('settings',{language:lang.value,theme:theme.value,claudePath:inputs.claude.path.value.trim(),codexPath:inputs.codex.path.value.trim(),model:{claude:inputs.claude.model.value.trim(),codex:inputs.codex.model.value.trim()}});
      if(s.database&&allow.checked!==s.aiAllowed)await call('db.allowAi',{allow:allow.checked});
      const relabel=lang.value!==ui.language;ui.language=lang.value;d.close();await refresh();applyTheme();assistant.engines(true);
      if(relabel){assistant.relabel();home();await relabelTabs();}
    }),'primary')]);
  attempt(async()=>{const list=await call('ai.engines',{refresh:true});engines.replaceChildren(...list.map(e=>E('p',{},(e.found?'✓ ':'– ')+e.name+' '+(e.found?e.version:L('not found','未找到')))));})();
}
function applyTheme(){
  const t=app.state.theme,next=t||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'),root=document.documentElement;
  const set=()=>{root.dataset.theme=next;root.lang=ui.language==='zh'?'zh-CN':'en';};
  if(root.dataset.theme&&root.dataset.theme!==next&&!still()&&document.startViewTransition)document.startViewTransition(set);else set();
}
matchMedia('(prefers-color-scheme: dark)').onchange=applyTheme;
addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&app.state?.database&&!document.querySelector('dialog[open]')){e.preventDefault();find();}});
addEventListener('beforeunload',e=>{if(app.tabs.some(t=>t.dirty))e.preventDefault();});
addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(!document.querySelector('dialog[open]'))app.active?.save?.();}});

nav=E('nav',{});tabbar=E('div',{class:'tabs',hidden:true});stage=E('div','stage');side=E('aside',{});
root.append(E('header',{}),nav,E('main',{},tabbar,stage),side);showSide(false);
assistant=assistantPanel(side);
try{
  app.state=await call('state');if(app.state.language)ui.language=app.state.language;applyTheme();
  // An assistant that nobody asked yet leaves its room to the page, unless there is plenty.
  if(!matchMedia('(max-width:1060px)').matches&&remembered('side',innerWidth>=1680))showSide(true);
  if(!remembered('tree',true))showTree(false);
  opening();await refresh();home();assistant.engines();acceptDrops();if(app.state.job)resume(app.state.job);
  // A script or an AI program can change something while this window is open.
  setInterval(async()=>{
    if(!app.state.connection||document.hidden||document.querySelector('dialog[open]'))return;
    const now=await call('state').catch(()=>null);if(!now||now.database!==app.state.database)return;
    if(now.revision!==app.state.revision){await refresh();for(const t of app.tabs)if(!t.dirty&&!['calculation','tools'].includes(t.kind))t.load();}
    else if(now.connection?.waiting!==app.state.connection?.waiting||!now.connection)await refresh();
  },4000);
}catch(e){root.replaceChildren(E('p','empty',e.message));}
