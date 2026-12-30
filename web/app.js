import {ui,L,E,call,upload,exportAll,button,field,select,toast,attempt,dialog,ask,save,kinds,two,number,icon,mark} from './ui.js';
import {enter,glide,still} from './motion.js';
import {editor} from './editors.js';
import {calculation,scenarios,sensitivityView} from './results.js';
import {assistantPanel} from './assistant.js';

export const app={state:null,tabs:[],active:null,expanded:new Set(),kind:'ProductSystem',query:''};
const root=document.querySelector('#app');
let nav,tabbar,stage,side,assistant=null,navSeq=0,timer,shownKind=null;

export async function refresh(){app.state=await call('state');paintHeader();assistant?.paint();await paintNav();}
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
function showSide(show){root.classList.toggle('no-side',!show);side.inert=!show;root.querySelector('header [aria-pressed]')?.setAttribute('aria-pressed',String(show));}
// Shows every open tab in the new language. Views redraw what they hold (tab.kept): nothing is calculated again and no edit is lost.
async function relabelTabs(){
  const top=stage.scrollTop;paintTabs();
  await Promise.all(app.tabs.map(async t=>{t.relabel=true;try{await t.load();}finally{t.relabel=false;}}));
  stage.scrollTop=top;
}
export function askAssistant(text){showSide(true);assistant.ask(text);}

const views={
  calculation,scenarios,sensitivity:sensitivityView,
  history:async tab=>{
    const rows=await call('history');
    const who={person:L('You','你'),assistant:L('Assistant, confirmed by you','助手（经你确认）'),import:L('Import','导入')};
    tab.node.replaceChildren(E('h1',{},L('Change history','修改记录')),E('p','lead',L('Each confirmed change can be undone, newest first.','每次确认的修改都可撤销，请从最新的开始。')),
      rows.length?E('table',{},E('thead',{},E('tr',{},[L('Time','时间'),L('Change','修改'),L('By','来源'),L('Objects','对象数'),''].map(t=>E('th',{},t)))),E('tbody',{},rows.map(r=>E('tr',{class:r.undone?'faded':''},
        E('td',{},new Date(r.at).toLocaleString()),E('td',{},r.label),E('td',{},who[r.actor]||r.actor),E('td','num',r.objects||''),
        E('td',{},r.undone?L('Undone','已撤销'):r.actor==='import'?'':button(L('Undo','撤销'),attempt(async()=>{await call('undo',{batch:r.id});toast(L('Undone','已撤销'));await refresh();dropTabs(t=>!t.dirty&&t!==tab);tab.load();}),'small'))))))
      :E('p','empty',L('No changes yet','还没有修改')));
  }
};

function paintHeader(){
  const s=app.state,header=root.querySelector('header');
  const list=select([...s.databases.map(n=>[n,n]),['+',L('New database…','新建数据库…')]],s.database,async e=>{
    const v=e.target.value;e.target.value=s.database;
    if(v==='+')return create();
    if(app.tabs.some(t=>t.dirty)&&!await ask(L('Unsaved changes','未保存的修改'),L('Switch the database and lose unsaved changes?','切换数据库并放弃未保存的修改？'),L('Switch','切换')))return;
    await attempt(async()=>{app.state=await call('db.open',{name:v});dropTabs();assistant.reset();await refresh();home();})();
  },{'aria-label':L('Database','数据库')});
  const tool=(name,text,run,style='',props={})=>button(mark(name,text),run,style,{title:text,...props});
  header.replaceChildren(E('strong','brand',E('img',{src:'mark.svg',alt:''}),'Cogito LCA'),s.database?list:E('span'),
    E('span','grow'),
    s.database&&tool('calculate',L('Calculate','计算'),()=>open('calculation','',()=>L('Calculation','计算'),{key:Date.now()}),'primary'),
    s.database&&tool('scenarios',L('Scenarios','情景'),()=>open('scenarios','',()=>L('Scenarios','情景'))),
    s.database&&tool('history',L('History','记录'),()=>open('history','',()=>L('History','记录'))),
    s.database&&tool('transfer',L('Import / export','导入 / 导出'),transfer),
    tool('settings',L('Settings','设置'),settings),
    s.database&&tool('assistant',L('Assistant','助手'),()=>showSide(side.inert),'',{'aria-pressed':String(!side.inert)}));
}
async function paintNav(){
  const seq=++navSeq,s=app.state;
  if(!s.database){nav.replaceChildren();return;}
  const rows=await call('list',{type:app.kind,query:app.query,limit:100000});
  if(seq!==navSeq)return;
  const tabs=E('div','kinds',Object.entries(kinds).map(([k,t])=>E('button',{type:'button','aria-pressed':String(k===app.kind),onclick:()=>{app.kind=k;paintNav();}},icon(k),E('span',{},two(t)),E('small',{},(s.counts[k]||0).toLocaleString()))));
  const search=nav.querySelector('input')||E('input',{type:'search',oninput:e=>{app.query=e.target.value;clearTimeout(timer);timer=setTimeout(attempt(paintNav),180);}});
  search.placeholder=L('Search','搜索');
  const tree={rows:[],sub:new Map()};
  for(const r of rows){let at=tree;for(const part of (r.category||'').split('/').filter(Boolean)){if(!at.sub.has(part))at.sub.set(part,{rows:[],sub:new Map(),path:(at.path||app.kind)+'/'+part});at=at.sub.get(part);}at.rows.push(r);}
  const count=n=>n.rows.length+[...n.sub.values()].reduce((a,x)=>a+count(x),0);
  const small=rows.length<=60||!!app.query;
  function branch(node){
    const out=[];
    for(const [name,sub] of [...node.sub].sort((a,b)=>a[0].localeCompare(b[0]))){
      const head=E('summary',{},E('span',{},name),E('small',{},count(sub))),d=E('details',{open:app.expanded.has(sub.path)||(small&&!app.expanded.has('-'+sub.path))},head);
      const fill=()=>{if(d.childNodes.length===1)d.append(E('div','branch',branch(sub)));};
      d.ontoggle=()=>{app.expanded[d.open?'add':'delete'](sub.path);app.expanded[d.open?'delete':'add']('-'+sub.path);if(d.open)fill();};
      // Filled before it opens, so the height can move.
      head.onclick=fill;if(d.open)fill();out.push(d);
    }
    let offset=0;const more=()=>{const part=node.rows.slice(offset,offset+200);offset+=200;return part.map(item);};
    out.push(...more());
    if(offset<node.rows.length){const b=button(L('Show more','显示更多'),()=>{b.before(...more());if(offset>=node.rows.length)b.remove();},'small');out.push(b);}
    return out;
  }
  const item=r=>E('button',{type:'button',class:'item',title:r.name+'\n'+r.id,'aria-current':String(app.active?.id===r.id),'data-id':r.id,onclick:()=>open(app.kind,r.id,r.name)},E('span',{},r.name),E('small',{},app.kind==='Parameter'?number(r.value):r.location||r.unit||''));
  const add=app.kind==='ImpactMethod'?null:button(mark('plus',L('New','新建')),()=>fresh(app.kind),'small');
  const box=E('div','tree',branch(tree),!rows.length&&E('p','empty',app.query?L('Nothing found','没有找到'):L('Nothing here yet','暂无内容')));
  const top=nav.querySelector('.tree')?.scrollTop||0,focus=document.activeElement===search;
  nav.replaceChildren(tabs,E('div','nav-tools',E('span','search',icon('search'),search),add),box);box.scrollTop=top;if(focus)search.focus();
  glide(nav,tabs.querySelector('[aria-pressed=true]'));if(shownKind!==app.kind)enter(box,{y:4,duration:160});shownKind=app.kind;
}
function paintTabs(){
  tabbar.replaceChildren(...app.tabs.map(t=>E('div',{class:'tab','aria-selected':String(t===app.active)},E('button',{type:'button',title:t.title,onclick:()=>{app.active=t;paintTabs();}},(t.dirty?'● ':'')+t.title),E('button',{type:'button',class:'x','aria-label':L('Close','关闭')+' '+t.title,onclick:()=>close(t)},'×'))));
  tabbar.hidden=!app.tabs.length;
  const chosen=tabbar.querySelector('[aria-selected=true]');chosen?.scrollIntoView({block:'nearest',inline:'nearest'});glide(tabbar,chosen);
  if(app.active&&!app.active.seen){app.active.seen=true;enter(chosen,{y:8,duration:180});}
  if(!app.active)home();
  else if(stage.firstChild!==app.active.node||stage.childNodes.length>1){
    const left=app.tabs.find(t=>t.node===stage.firstChild);if(left)left.scroll=stage.scrollTop;
    stage.replaceChildren(app.active.node);stage.scrollTop=app.active.scroll||0;enter(app.active.node,{y:5,duration:180});
  }
  for(const b of nav.querySelectorAll('.item'))b.setAttribute('aria-current',String(b.dataset.id===app.active?.id));
}
function home(){
  if(app.active)return;
  const s=app.state;
  if(!s?.database){
    stage.replaceChildren(E('div','welcome',E('img',{src:'mark.svg',alt:'',class:'logo'}),E('h1',{},L('Start with a database','从数据库开始')),
      E('p',{},L('Open the demo to see a complete battery recycling model, or start empty and import your own data.','打开示例可查看完整的电池回收模型，也可新建空库再导入自己的数据。')),
      E('div','row',button(L('Open the demo','打开示例'),attempt(async()=>{const n=L('Demo battery recycling','示例 电池回收');app.state=await call(s.databases.includes(n)?'db.open':'db.create',{name:n,content:'demo'});await refresh();home();}),'primary'),button(L('New empty database','新建空数据库'),create)),
      s.databases.length?[E('h3',{},L('Your databases','已有数据库')),E('div','recent',s.databases.map(n=>E('div',{},button(n,attempt(async()=>{await call('db.open',{name:n});await refresh();home();}),'link'))))]:null));
    enter(stage.firstChild,{y:8,duration:260});return;
  }
  const c=s.counts;
  const systems=E('div',{});
  const first=!stage.querySelector('.stats');
  stage.replaceChildren(E('div','welcome',E('h1',{},s.database),
    s.demo&&E('p','note',L('Demo data. Apart from the GWP100 factors, the numbers are invented.','示例数据。除 GWP100 因子外，数值均为虚构。')),
    E('div','stats',Object.entries(kinds).map(([k,t])=>E('button',{type:'button',onclick:()=>{app.kind=k;paintNav();}},icon(k),E('strong',{},(c[k]||0).toLocaleString()),E('span',{},two(t))))),
    E('div','row',button(mark('calculate',L('Calculate','计算')),()=>open('calculation','',()=>L('Calculation','计算'),{key:Date.now()}),'primary'),button(mark('plus',L('New process','新建过程')),()=>fresh('Process')),button(mark('transfer',L('Import data','导入数据')),transfer)),systems));
  if(first)enter(stage.firstChild,{y:8,duration:260});
  attempt(async()=>{
    const rows=await call('list',{type:'ProductSystem',limit:6});if(!rows.length)return;
    systems.replaceChildren(E('h3',{},two(kinds.ProductSystem)),E('div','recent',rows.map(r=>E('div',{},button(r.name,()=>open('ProductSystem',r.id,r.name),'link'),button(L('Calculate','计算'),()=>open('calculation','',()=>L('Calculation','计算'),{key:Date.now(),target:{type:'ProductSystem',id:r.id,name:r.name}}),'small')))));
  })();
}
const freshNames={Flow:['New flow','新建流'],Process:['New process','新建过程'],ProductSystem:['New product system','新建产品系统'],Parameter:['New parameter','新建参数']};
export function fresh(kind){open(kind,'',()=>L(...freshNames[kind]),{create:true,key:Date.now()});}
function create(){
  const name=E('input',{maxLength:80}),content=select([['empty',L('Empty, with units','空库，含单位')],['demo',L('Demo battery recycling','示例 电池回收')]]);
  const d=dialog(L('New database','新建数据库'),[field(L('Name','名称'),name),field(L('Content','内容'),content)],[button(L('Create','创建'),attempt(async()=>{
    await call('db.create',{name:name.value,content:content.value});d.close();dropTabs();assistant.reset();await refresh();home();}),'primary')]);
  name.focus();
}
function transfer(){
  const file=E('input',{type:'file',accept:'.zip'}),mode=select([['keep',L('Keep the version already here','保留现有版本')],['replace',L('Replace with the imported version','用导入版本覆盖')]]);
  const status=E('p','note'),port=E('input',{type:'number',value:8080,min:1024,max:65535}),remote=E('div','remote');
  const report=r=>L(r.added+' added, '+r.updated+' updated, '+r.kept+' kept','新增 '+r.added+'，更新 '+r.updated+'，保留 '+r.kept);
  const done=async r=>{status.textContent=report(r);await refresh();reloadTabs();home();};
  const busy=(b,fn)=>async()=>{b.disabled=true;status.textContent=L('Working…','处理中…');try{await fn();}catch(e){status.textContent=e.message;}finally{b.disabled=false;}};
  const load=button(L('Import','导入'),()=>{},'primary'),connect=button(L('Connect','连接'),()=>{}),out=button(L('Export this database','导出当前数据库'),()=>{});
  load.onclick=busy(load,async()=>{if(!file.files[0])throw Error(L('Choose a file','请选择文件'));await done(await upload(file.files[0],mode.value));});
  out.onclick=busy(out,async()=>{save(app.state.database+'.zip',await exportAll());status.textContent=L('Exported. openLCA 2 can import this file as JSON-LD.','已导出。openLCA 2 可按 JSON-LD 导入该文件。');});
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
  dialog(L('Import and export','导入与导出'),[
    E('h3',{},L('From a file','从文件导入')),E('p','note',L('openLCA 2 JSON-LD packages (.zip).','openLCA 2 导出的 JSON-LD 包（.zip）。')),file,field(L('If an object already exists','对象已存在时'),mode),load,
    E('h3',{},L('From a running openLCA 2','从运行中的 openLCA 2 复制')),E('p','note',L('Open the database in openLCA and start Tools → Developer tools → IPC server.','在 openLCA 打开数据库，并启动 工具 → 开发者工具 → IPC 服务器。')),E('div','row',field(L('Port','端口'),port),connect),remote,
    E('h3',{},L('Export','导出')),out,status]);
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
addEventListener('beforeunload',e=>{if(app.tabs.some(t=>t.dirty))e.preventDefault();});
addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(!document.querySelector('dialog[open]'))app.active?.save?.();}});

nav=E('nav',{});tabbar=E('div',{class:'tabs',hidden:true});stage=E('div','stage');side=E('aside',{});
root.append(E('header',{}),nav,E('main',{},tabbar,stage),side);
assistant=assistantPanel(side);
try{
  app.state=await call('state');if(app.state.language)ui.language=app.state.language;applyTheme();
  await refresh();home();assistant.engines();
}catch(e){root.replaceChildren(E('p','empty',e.message));}
