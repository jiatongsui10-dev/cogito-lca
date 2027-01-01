import {L,E,ui,call,button,field,select,toast,attempt,dialog,fill,mark} from './ui.js';
import {download,modes} from './files.js';
import {open} from './app.js';

// Data of public servers: environmental product declarations, and processes of the Life Cycle Data Network.
const kinds=()=>[['processes',L('EPDs and processes','EPD 与过程')],['flows',L('Flows','流')],['lciamethods',L('Impact categories','影响类别')],['lifecyclemodels',L('Models','模型')],['flowproperties',L('Flow properties','流属性')],['unitgroups',L('Unit groups','单位组')],['sources',L('Sources','来源')],['contacts',L('Actors','参与者')]];
const made={processes:'Process',flows:'Flow',lciamethods:'ImpactCategory',lifecyclemodels:'ProductSystem',flowproperties:'FlowProperty',unitgroups:'UnitGroup',sources:'Source',contacts:'Actor'};
export async function online(at,s){
  const o=s.online??={url:'',own:'',type:'processes',text:'',stock:'',stocks:[],chosen:new Map(),found:null,loaded:new Set()},servers=await call('soda.servers'),year=new Date().getFullYear();
  if(!o.url)o.url=servers.find(x=>x.name==='ÖKOBAUDAT').url;
  const url=()=>o.url||o.own,list=E('div',{}),stocks=E('div',{}),go=button('',attempt(async()=>{
    const items=[...o.chosen.values()],v=await download(items.length===1?items[0].name:L(items.length+' data sets',items.length+' 个数据集'),{url:url(),type:o.type,items:items.map(({id,version})=>({id,version})),mode:mode.value});
    if(v){for(const i of items)o.loaded.add(i.id);o.chosen.clear();paint();}
  }),'primary'),mode=modes();
  const count=()=>{go.textContent=L('Load '+o.chosen.size+' into this database','将 '+o.chosen.size+' 项加载到当前数据库');go.disabled=!o.chosen.size;};
  const search=attempt(async(start=0)=>{
    if(!url())throw Error(L('Give the address of the server first','请先输入服务器地址'));
    fill(list,E('p','note',L('Searching…','正在搜索…')));let r;try{r=await call('soda.search',{url:url(),type:o.type,text:text.value,stock:o.stock,start,lang:ui.language});}catch(e){list.replaceChildren();throw e;}
    if(!start||!o.found)o.found=r;else o.found={...r,rows:[...o.found.rows,...r.rows]};paint();
  });
  const paint=()=>{
    count();const f=o.found;if(!f)return list.replaceChildren();
    fill(list,E('p','note',L(f.total.toLocaleString()+' found','找到 '+f.total.toLocaleString()+' 项')),f.rows.length>0&&E('div','scroll',E('table','online',E('thead',{},E('tr',{},...['',L('Name','名称'),L('Place','地点'),L('Maker or owner','制造商或所有者'),L('Valid until','有效期至')].map(t=>E('th',{},t)))),E('tbody',{},...f.rows.map(r=>E('tr',{},
      E('td',{},E('input',{type:'checkbox',checked:o.chosen.has(r.id),'aria-label':r.name,onchange:e=>{e.target.checked?o.chosen.set(r.id,r):o.chosen.delete(r.id);count();}})),
      E('td',{},o.loaded.has(r.id)?button(r.name,attempt(()=>find(r)),'link'):r.name,E('small','block',[r.kind,r.category,r.data,r.rules.join(', '),r.number].filter(Boolean).join(' · '))),E('td',{},r.place),E('td',{},r.owner),E('td',{},r.until?r.until<year?E('strong',{},r.until+L(' (expired)','（已过期）')):String(r.until):'')))))),
      f.start+50<f.total&&button(L('Show more','显示更多'),()=>search(f.start+50)));
  };
  const find=async r=>{for(const type of o.type==='processes'?['Epd','Process']:[made[o.type]])if((await call('list',{type})).some(x=>x.id===r.id))return open(type,r.id,r.name);throw Error(L('This data set is not in the database','该数据集不在数据库中'));};
  const reset=()=>{o.stock='';o.stocks=[];o.found=null;o.chosen.clear();paint();stock();};
  const stock=()=>fill(stocks,o.stocks.length?[field(L('Data stock','数据集库'),select([['',L('All','全部')],...o.stocks.map(x=>[x.id,x.name])],o.stock,e=>{o.stock=e.target.value;o.found=null;o.chosen.clear();paint();stock();})),o.stock&&button(L('Load the whole stock','加载整个数据集库'),()=>download(o.stocks.find(x=>x.id===o.stock).name,{url:url(),stock:o.stock,mode:mode.value}))]:button(L('Show data stocks','显示数据集库'),attempt(async()=>{o.stocks=await call('soda.stocks',{url:url(),lang:ui.language});if(!o.stocks.length)toast(L('This server names no data stocks','该服务器未列出数据集库'));stock();})));
  const own=E('input',{type:'url',value:o.own,placeholder:'https://',onchange:()=>{o.own=own.value.trim();reset();}}),ownField=field(L('Address','地址'),own),text=E('input',{type:'search',value:o.text,placeholder:L('Part of the name','名称的一部分'),oninput:()=>{o.text=text.value;},onkeydown:e=>{if(e.key==='Enter')search();}});ownField.hidden=!!o.url;
  const server=select([...servers.map(x=>[x.url,x.name+(x.epd?' · EPD':'')]),['',L('Another server…','其他服务器…')]],o.url,()=>{o.url=server.value;ownField.hidden=!!o.url;reset();});
  const signIn=()=>{const user=E('input',{autocomplete:'off'}),password=E('input',{type:'password',autocomplete:'off'}),d=dialog(L('Log in','登录'),[E('p','note',L('Name and password go to '+url()+' only. The login ends when Cogito LCA closes.','用户名和密码只发送到 '+url()+'。关闭 Cogito LCA 后登录失效。')),field(L('Name','用户名'),user),field(L('Password','密码'),password)],
    [button(L('Log in','登录'),attempt(async()=>{await call('soda.login',{url:url(),user:user.value.trim(),password:password.value});d.close();toast(user.value.trim()?L('Logged in','已登录'):L('Logged out','已退出登录'));}),'primary')]);user.focus();};
  fill(at,E('p','note',L('Searches public servers for product declarations and LCA data. Only your search text is sent. Check the licence of the data before you publish results with it.','在公共服务器中搜索产品声明和 LCA 数据，仅发送搜索文字。发布结果前请核对数据许可。')),
    E('div','grid2',field(L('Server','服务器'),server),ownField,field(L('Kind of data','数据类型'),select(kinds(),o.type,e=>{o.type=e.target.value;o.found=null;o.chosen.clear();paint();})),field(L('Search','搜索'),text)),
    E('div','row',button(mark('search',L('Search','搜索')),()=>search(),'primary'),button(L('Log in','登录'),signIn),stocks),list,E('div','row',field(L('If an object already exists','对象已存在时'),mode),go));
  stock();paint();
}
