import {ui,L,E,faultText,call,sheet,button,icon,field,select,number,percent,toast,attempt,dialog,ask,picker,save,kinds,basics,kindName,flowTypes,two,mark,say,fill} from './ui.js';
import {online} from './online.js';
import {app,open,refresh,reloadTabs,dropTabs,home,resetAssistant,newDatabase,commands} from './app.js';
import {glide} from './motion.js';
import {removeButton} from './forms.js';
import {follow} from './analysis.js';
import {exportFile,choose,openFiles,libraryTable} from './files.js';
import {compare,team,openShared} from './team.js';

// Everything that concerns a database as a whole.
const size=n=>n>=1e9?number(n/1e9,3)+' GB':number(Math.max(n/1e6,.01),3)+' MB';
const table=(heads,rows,name='')=>E('div','scroll',E('table',name,E('thead',{},E('tr',{},heads.map(h=>E('th',{},h)))),E('tbody',{},rows)));
const link=(type,id,name)=>button(name||id,()=>open(type,id,name),'link');
const clean=()=>{if(app.tabs.some(t=>t.dirty))throw Error(L('Save or close the open changes first','请先保存或关闭未保存的修改'));};
const busy=async(b,run)=>{const old=[...b.childNodes];b.disabled=true;b.replaceChildren(L('Working…','处理中…'));try{return await run();}catch(e){toast(e.message);}finally{b.disabled=false;b.replaceChildren(...old);}};
const sets=n=>L(n.toLocaleString()+(n===1?' data set':' data sets'),n.toLocaleString()+' 个数据集');
const working=(label,run,style='',props)=>{const b=button(label,()=>busy(b,run),style,props);return b;};
async function changed(text,batch){
  await refresh();reloadTabs();
  toast(text,batch&&{label:L('Undo','撤销'),run:attempt(async()=>{await call('undo',{batch});await refresh();reloadTabs();})});
}
const excel=async(name,rows)=>{const {data}=await call('table.excel',{name,rows});save(name+'.xlsx',new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));};

const parts={
  databases:[['Databases','数据库'],databases],tables:[['Tables','数据表'],tables],check:[['Check','检查'],check],
  replace:[['Replace','批量替换'],replace],mapping:[['Flow mapping','流映射'],mapping],move:[['Move a model','迁移模型'],move],compare:[['Compare','比较'],compare],online:[['Online data','在线数据'],online],team:[['Team','协作'],team]
};
export function databasePage(tab,{part}={}){
  const s=tab.state??={part:part||'databases'},body=E('div',{}),any=!!app.state.database,shown=any?Object.entries(parts):[];if(!any)s.part='databases';
  const bar=E('div','segments',shown.map(([k,[t]])=>E('button',{type:'button','aria-pressed':String(k===s.part),onclick:()=>{s.part=k;paint();}},two(t))));
  const paint=()=>{for(const [i,[k]] of shown.entries())bar.childNodes[i].setAttribute('aria-pressed',String(k===s.part));bar.querySelector('.mark')?.remove();glide(bar,bar.querySelector('[aria-pressed=true]'));const at=E('div',{});body.replaceChildren(at);return attempt(()=>parts[s.part][1](at,s,tab))();};
  fill(tab.node,E('h1',{},any?app.state.database:L('Databases','数据库')),any&&bar,body);return paint();
}

async function databases(at,s,tab){
  const rows=await call('db.details'),folders=[...new Set(rows.map(r=>r.folder))].sort((a,b)=>(a==='')-(b==='')||a.localeCompare(b));
  const again=async()=>{await refresh();await tab.load();};
  const into=attempt(async n=>{clean();await call('db.open',{name:n});dropTabs();resetAssistant();await refresh();home();});
  const named=(title,value,label,run)=>{const name=E('input',{value,maxLength:80}),d=dialog(title,field(L('Name','名称'),name),[working(label,async()=>{await run(name.value);d.close();},'primary')]);name.select();};
  const backups=async r=>{
    const list=E('div',{}),kinds={daily:L('Daily','每日'),import:L('Before an import','导入前'),own:L('Your own','手动')},on=E('input',{type:'checkbox',onchange:attempt(e=>call('backups.daily',{on:e.target.checked}))});
    const show=async()=>{const b=await call('backups.list',{name:r.name});on.checked=b.daily;fill(list,table([L('Made','时间'),L('Kind','类型'),L('Size','大小'),''],b.rows.map(x=>E('tr',{},E('td',{},new Date(x.at).toLocaleString()),E('td',{},kinds[x.kind]),E('td','num',size(x.size)),E('td','row',
      button(L('Open as a copy','打开为副本'),()=>named(L('Open the backup','打开备份'),(r.name+' '+x.at.slice(0,10)).slice(0,80),L('Open','打开'),async to=>{clean();await call('backups.restore',{name:r.name,file:x.file,to});d.close();dropTabs();resetAssistant();await refresh();home();toast(L('The backup is open as "'+to+'"','备份已打开为「'+to+'」'));}),'small'),
      removeButton(new Date(x.at).toLocaleString(),attempt(async()=>{if(await ask(L('Delete the backup','删除备份'),L('Delete this backup for good?','永久删除此备份？'),L('Delete','删除'))){await call('backups.remove',{name:r.name,file:x.file});await show();}})))))),!b.rows.length&&E('p','empty',L('No backups yet','还没有备份')));};
    const d=dialog(L('Backups of ','备份：')+r.name,[E('p','note',L('A backup holds the whole database with its history. It opens as a database of its own and never replaces the current one. The last seven daily backups stay (two for databases above 500 MB).','备份包含整个数据库及其修改记录，打开后为独立的数据库，不会覆盖当前数据库。保留最近七个每日备份（500 MB 以上的数据库保留两个）。')),list,E('label','check',on,E('span',{},L('Back up every database once a day after changes, and before an import','数据库有修改时每日备份一次，并在导入前备份')))],
      [working(L('Back up now','立即备份'),async()=>{await call('backups.make',{name:r.name});await show();toast(L('Backup made','备份完成'));},'primary')]);await show();
  };
  const manage=r=>{
    const act=(label,run,style)=>button(label,()=>{d.close();attempt(run)();},style);
    const d=dialog(r.name,[E('p','note',size(r.size)+' · '+L('last changed ','最后修改：')+new Date(r.changed).toLocaleString()),E('div','actions',[
      act(L('Copy','复制'),()=>named(L('Copy ','复制 ')+r.name,r.name+L(' copy',' 副本'),L('Copy','复制'),async to=>{await call('db.copy',{name:r.name,to});await again();toast(L('Copied','已复制'));})),
      act(L('Rename','重命名'),()=>{if(r.open)clean();named(L('Rename ','重命名 ')+r.name,r.name,L('Rename','重命名'),async to=>{await call('db.rename',{name:r.name,to});if(r.open){dropTabs(t=>t!==tab);resetAssistant();}await again();});}),
      act(L('Group','分组'),()=>{
        const g=E('input',{value:r.folder,maxLength:80,placeholder:L('No group','未分组')}),x=dialog(L('Group of ','分组：')+r.name,field(L('Group','分组'),g,folders.filter(Boolean).join(', ')),[button(L('Save','保存'),attempt(async()=>{await call('db.folder',{name:r.name,folder:g.value});x.close();await again();}),'primary')]);g.focus();}),
      act(L('Compact','压缩'),async()=>{toast(L('Working…','处理中…'));const k=await call('db.compact',{name:r.name});await again();toast(L('Now '+size(k.after)+', before '+size(k.before),'现为 '+size(k.after)+'，原为 '+size(k.before)));}),
      act(L('Backups','备份'),()=>backups(r)),
      r.libraries?.length&&act(L('Libraries','库'),()=>{const x=dialog(L('Libraries in ','库：')+r.name,libraryTable(r.libraries),[button(L('Close','关闭'),()=>x.close(),'primary')]);}),
      r.open&&act(L('Save as .zolca','另存为 .zolca'),()=>exportFile('zolca')),
      act(L('Delete','删除'),async()=>{
        if(r.open)clean();const sure=E('input',{placeholder:r.name,'aria-label':L('Name of the database','数据库名称')}),go=working(L('Delete for good','永久删除'),async()=>{await call('db.remove',{name:r.name});x.close();if(r.open){dropTabs(t=>t!==tab);resetAssistant();}await again();if(r.open)home();},'primary');
        go.disabled=true;sure.oninput=()=>{go.disabled=sure.value!==r.name;};
        const x=dialog(L('Delete ','删除 ')+r.name,[E('p',{},L('The database, its history and its backups are deleted and cannot be restored. Type its name to confirm.','数据库、修改记录及备份将被删除且无法恢复。请输入名称以确认。')),sure],[button(L('Cancel','取消'),()=>x.close()),go]);sure.focus();})
    ].filter(Boolean))]);
  };
  const bad=app.state.broken;
  fill(at,bad&&E('div','finding error',E('span',{},say(bad.error)),button(L('Backups of ','备份：')+bad.name,()=>attempt(backups)({name:bad.name}),'small')),E('div','row',button(mark('plus',L('New database','新建数据库')),newDatabase,'primary'),button(mark('open',L('Open a database file','打开数据库文件')),()=>choose(openFiles)),button(L('Open a shared database','打开共享数据库'),openShared)),
    folders.map(f=>[folders.length>1||f?E('h3',{},f||L('No group','未分组')):null,table([L('Name','名称'),L('Size','大小'),L('Last changed','最后修改'),''],rows.filter(r=>r.folder===f).map(r=>E('tr',{},
      E('td',{},r.open?E('strong',{},r.name+L(' (open)','（已打开）')):button(r.name,()=>into(r.name),'link')),E('td','num',size(r.size)),E('td',{},new Date(r.changed).toLocaleString()),E('td',{},button(L('Manage','管理'),()=>manage(r),'small',{'aria-label':L('Manage ','管理 ')+r.name})))),'databases')]).flat(),
    !rows.length&&E('p','empty',L('No databases yet','还没有数据库')));
}

const columns={
  Parameter:()=>[['name',L('Name','名称')],['value',L('Value','数值')],['formula',L('Formula','公式')],['scope',L('Belongs to','所属')],['description',L('Description','说明')]],
  Process:()=>[['name',L('Name','名称')],['category',L('Folder','分类')],['location',L('Location','地点')],['id','ID']],
  Flow:()=>[['name',L('Name','名称')],['flowType',L('Type','类型')],['category',L('Folder','分类')],['unit',L('Unit','单位')],['location',L('Location','地点')],['cas','CAS'],['formula',L('Formula','分子式')],['id','ID']]
};
async function tables(at,s,tab){
  s.type??='Process';s.sort??='name';const box=E('div',{}),tools=E('div',{});let rows=[];
  const cols=()=>(columns[s.type]||(()=>[['name',L('Name','名称')],['category',L('Folder','分类')],['code',L('Code','代码')],['id','ID']]))(),show=(r,k)=>k==='flowType'?two(flowTypes[r[k]]):k==='scope'?r.scope||L('Global','全局'):r[k]??'';
  const chosen=()=>{
    const words=(s.query||'').toLowerCase().split(/\s+/).filter(Boolean),keys=cols().map(c=>c[0]),k=s.sort,sign=s.down?-1:1;
    return rows.filter(r=>{const t=words.length&&keys.map(k=>show(r,k)).join(' ').toLowerCase();return words.every(w=>t.includes(w));}).sort((a,b)=>sign*(k==='value'?(a.value??0)-(b.value??0):String(show(a,k)).localeCompare(String(show(b,k)))));
  };
  const paint=()=>{
    const list=chosen(),body=E('tbody',{});let n=0;
    const more=()=>{body.append(...list.slice(n,n+200).map(r=>E('tr',{},cols().map(([k])=>E('td',k==='value'?'num':k==='id'?'faded':'',k==='name'?button(r.name||r.id,()=>open(r.type||s.type,r.id,r.scope||r.name),'link'):k==='value'?number(r.value):show(r,k))),s.type==='Parameter'&&E('td',{},button(L('Rename','重命名'),()=>rename(r,tab),'small',{'aria-label':L('Rename ','重命名 ')+r.name})))));
      n+=200;if(n>=list.length)next.remove();};
    const next=button(L('Show more','显示更多'),more,'small');
    fill(box,E('p','note',L(list.length.toLocaleString()+' of '+rows.length.toLocaleString(),list.length.toLocaleString()+' / '+rows.length.toLocaleString()+' 条')),
      E('div','scroll',E('table','data-table',E('thead',{},E('tr',{},cols().map(([k,t])=>E('th',{'aria-sort':s.sort===k?(s.down?'descending':'ascending'):null},E('button',{type:'button',class:'sort',onclick:()=>{s.down=s.sort===k&&!s.down;s.sort=k;paint();}},t+(s.sort===k?(s.down?' ↓':' ↑'):'')))),s.type==='Parameter'&&E('th',{},''))),body)),next);more();
  };
  const load=async()=>{box.replaceChildren(E('p','thinking',L('Loading…','加载中…')));const type=s.type,got=await call(type==='Parameter'?'parameters.all':'table',type==='Parameter'?{}:{type});if(type!==s.type)return;rows=got;if(!cols().some(c=>c[0]===s.sort))s.sort='name';paint();};
  let timer;
  fill(tools,E('div','row filters',field(L('Data','数据'),select([['Process',two(kinds.Process)],['Flow',two(kinds.Flow)],['Parameter',L('All parameters','全部参数')],...[...Object.keys(kinds),...Object.keys(basics)].filter(k=>!columns[k]).map(k=>[k,kindName(k)])],s.type,attempt(async e=>{s.type=e.target.value;await load();}))),
    E('input',{type:'search',placeholder:L('Filter','筛选'),'aria-label':L('Filter','筛选'),value:s.query||'',oninput:e=>{s.query=e.target.value;clearTimeout(timer);timer=setTimeout(paint,150);}}),
    working(mark('download','Excel'),()=>excel(s.type==='Parameter'?L('All parameters','全部参数'):kindName(s.type),[cols().map(c=>c[1]),...chosen().map(r=>cols().map(([k])=>k==='value'?r.value:show(r,k)))]))));
  fill(at,tools,box);await load();
}
function rename(r,tab){
  const to=E('input',{value:r.name}),out=E('div',{}),args=write=>({type:r.type,id:r.id,name:r.name,to:to.value,write});
  const d=dialog(L('Rename parameter ','重命名参数 ')+r.name,[field(L('New name','新名称'),to,L('Every formula and parameter set that uses it is changed too.','所有使用它的公式和参数集会一并更改。')),out],[
    working(L('Preview','预览'),async()=>out.replaceChildren(summary(await call('bulk.rename',args(false))))),
    working(L('Rename','重命名'),async()=>{clean();const x=await call('bulk.rename',args(true));d.close();await changed(L('Renamed in ','已重命名，涉及 ')+sets(x.objects),x.batch);},'primary')]);
  to.select();
}
function summary(r){
  return E('div',{},E('p',{},r.objects?L(r.places.toLocaleString()+(r.places===1?' place in ':' places in ')+sets(r.objects),'共 '+r.objects.toLocaleString()+' 个数据集中的 '+r.places.toLocaleString()+' 处')+' ('+Object.entries(r.types).map(([k,n])=>kindName(k)+' '+n.toLocaleString()).join(', ')+')':L('Nothing would change','没有需要更改的内容')),
    r.objects>0&&!r.undo&&E('p','warn-note',L('This change is too large for the history and cannot be undone. Copy the database first.','更改范围过大，无法记入修改记录，也无法撤销。请先复制数据库。')),
    r.problems?.length?[E('p','note',L(r.problems.length+(r.more||0)+' flows are left out:',(r.problems.length+(r.more||0))+' 个流未处理：')),E('ul','problems',r.problems.slice(0,20).map(p=>E('li',{},p.flow+': '+say(p.text))))]:null,
    r.examples?.length?E('details',{},E('summary',{},L('Data sets','数据集')),E('ul','problems',r.examples.map(x=>E('li',{},x.name)))):null);
}
const permanent=async r=>r.undo||await ask(L('This cannot be undone','此操作无法撤销'),L(r.objects.toLocaleString()+' data sets change. This is too many for the history.',r.objects.toLocaleString()+' 个数据集将被更改，数量过多，无法记入修改记录。'),L('Change them','确认更改'));

const texts={
  'no-name':['No name','没有名称'],missing:['Refers to something that is not here','引用的对象不存在'],'no-reference':['No single reference flow','没有唯一的参考流'],'no-id':['An input or output without a number','输入或输出缺少编号'],'double-id':['Two inputs or outputs share a number','输入或输出编号重复'],
  'flow-property':['The flow does not have this quantity','该流没有此流属性'],unit:['The unit does not fit the quantity','单位与流属性不符'],amount:['The amount is not a number','数量不是数值'],formula:['A formula cannot be calculated','公式无法计算'],parameter:['A parameter name is not valid or is used twice','参数名称无效或重复'],
  allocation:['An allocation factor for a product or input that is not there','分配因子指向不存在的产品或交换'],'allocation-sum':['The allocation factors do not add up to 1','分配因子之和不为 1'],'allocation-none':['Several products and no allocation','多产品过程未设分配'],'no-unit':['No single reference unit','没有唯一的参考单位'],
  'bad-factor':['A conversion factor is not positive','换算系数不是正数'],'no-property':['No single reference quantity','没有唯一的参考流属性'],supplier:['The chosen supplier does not make this product','指定的供应过程不供应该产品'],link:['A supplier link does not fit','供应链接有误'],set:['No single baseline parameter set','没有唯一的基准参数集'],
  uncertainty:['A distribution is not possible','不确定性分布无效'],'uncertainty-kind':['An unknown kind of distribution, which has no effect','未知的分布类型，不起作用'],
  'double-factor':['Two factors for the same flow and place','同一流和地点有两个因子'],'double-name':['Two have the same name','名称重复'],'both-sides':['Used as an input and as an output','既作输入又作输出']
};
function check(at,s){
  const out=E('div',{}),show=r=>{
    const codes=Object.keys(r.counts),wanted=s.code&&codes.includes(s.code)?s.code:'';
    const rows=r.findings.filter(f=>!wanted||f.code===wanted);
    fill(out,r.stopped&&E('p','warn-note',L('Stopped after '+r.checked.toLocaleString()+' of '+r.total.toLocaleString()+' data sets','已停止，检查了 '+r.checked.toLocaleString()+' / '+r.total.toLocaleString()+' 个数据集')),
      E('p',{role:'status'},E('strong',{},codes.length?L(r.errors.toLocaleString()+' errors, '+r.warnings.toLocaleString()+' warnings',r.errors.toLocaleString()+' 个错误，'+r.warnings.toLocaleString()+' 个警告'):L('Nothing found','没有发现问题')),L(' in '+r.checked.toLocaleString()+' data sets','，共检查 '+r.checked.toLocaleString()+' 个数据集')),
      !!codes.length&&E('div','row filters',field(L('Show','显示'),select([['',L('Everything','全部')],...codes.map(c=>[c,two(texts[c])+' ('+r.counts[c].toLocaleString()+')'])],wanted,e=>{s.code=e.target.value;show(r);})),
        button(mark('download','Excel'),attempt(()=>excel(L('Check','检查'),[[L('Level','级别'),L('Finding','问题'),L('Detail','详情'),L('Type','类型'),L('Name','名称'),'ID',L('Place','位置'),L('Field','字段'),L('Value','原值'),L('Reason','原因')],...r.findings.map(f=>[f.level==='error'?L('Error','错误'):L('Warning','警告'),two(texts[f.code]),f.detail||'',kindName(f.type),f.name,f.id,f.at||'',f.field||'',f.value||'',f.reason?faultText(f):''])])))),
      !!rows.length&&table([L('Level','级别'),L('Finding','问题'),L('Data set','数据集')],rows.slice(0,500).map(f=>E('tr',{},E('td',f.level==='error'?'bad':'faded',f.level==='error'?L('Error','错误'):L('Warning','警告')),E('td',{},two(texts[f.code]),f.detail&&E('small','block',say(f.detail)+(f.reason?' – '+faultText(f):''))),E('td',{},link(f.type,f.id,f.name),E('small','block',kindName(f.type)))))),
      rows.length>500&&E('p','note',L('The first 500 are shown. The Excel file holds more.','仅显示前 500 条，Excel 文件包含更多。')));
  };
  let stop=false;const halt=button(L('Stop','停止'),()=>{stop=true;});
  const go=button(L('Check this database','检查当前数据库'),attempt(async()=>{
    go.disabled=true;stop=false;const text=E('p',{role:'status'},L('Starting','正在启动')),bar=E('div','bar unknown',E('i'));fill(out,text,bar,halt);
    try{const {id}=await call('runs.start',{kind:'validate',args:{}});s.check=await follow(id,r=>{if(r.total){bar.classList.remove('unknown');bar.firstChild.style.width=100*r.done/r.total+'%';text.textContent=r.done.toLocaleString()+' / '+r.total.toLocaleString();}},()=>stop);show(s.check);}
    catch(e){out.replaceChildren();throw e;}finally{go.disabled=false;}
  }),'primary');
  fill(at,E('p','note',L('Looks for broken references, wrong units, formulas that fail, allocation that does not add up and other faults in every data set. Nothing is changed.','检查所有数据集中的失效引用、单位错误、无法计算的公式、分配因子等问题。不会更改任何数据。')),E('div','row',go),out);
  if(s.check)show(s.check);
}

// A button that holds a chosen data set.
function chooser(type,title,value,then,options){
  const b=button(value?.name||L('Choose…','选择…'),()=>picker(type,title,r=>{b.textContent=r.name;then({id:r.id,name:r.name});},options),'pickfield',{title:value?.name||''});return b;
}
function replace(at,s){
  const r=s.replace??={mode:'flow',processes:true,impacts:false},out=E('div',{}),again=()=>replace(at,s);
  const flow=r.mode==='flow',box=(k,t)=>E('label','check',E('input',{type:'checkbox',checked:r[k],onchange:e=>{r[k]=e.target.checked;}}),E('span',{},t));
  const args=write=>flow?{list:[{from:r.from?.id,to:r.to?.id,factor:r.factor||undefined}],processes:r.processes,impacts:r.impacts,write}:{from:r.a?.id,to:r.b?.id,flow:r.product||undefined,write},method=flow?'bulk.flows':'bulk.supplier';
  const ready=()=>{if(flow?!r.from||!r.to:!r.a||!r.b)throw Error(L('Choose both sides','请选择替换前后的对象'));};
  const run=working(L('Replace everywhere','全部替换'),async()=>{ready();clean();const p=await call(method,args(false));out.replaceChildren(summary(p));if(!p.objects||!await permanent(p))return;const x=await call(method,args(true));out.replaceChildren();await changed(L('Replaced in ','已替换，涉及 ')+sets(x.objects),x.batch);},'primary');
  const product=E('div',{});
  if(!flow&&r.a)attempt(async()=>{const list=await call('bulk.supplied',{id:r.a.id});if(list.length>1)product.append(field(L('Product','产品'),select([['',L('All that both supply','两者都供应的全部产品')],...list.map(f=>[f.id,f.name])],r.product||'',e=>{r.product=e.target.value;})));})();
  const seg=E('div','segments',[['flow',L('A flow','流')],['supplier',L('A supplier','供应过程')]].map(([k,t])=>E('button',{type:'button','aria-pressed':String(k===r.mode),onclick:()=>{r.mode=k;again();}},t)));
  fill(at,seg,flow?[E('div','grid2',field(L('Replace this flow','将此流'),chooser('Flow',L('Replace this flow','将此流'),r.from,v=>{r.from=v;})),field(L('With this flow','替换为'),chooser('Flow',L('With this flow','替换为'),r.to,v=>{r.to=v;}))),
      field(L('Factor','系数'),E('input',{inputMode:'decimal',value:r.factor||'',placeholder:'1',oninput:e=>{r.factor=e.target.value.trim();}}),L('Amount of the new flow for 1 of the old one, in their reference units. Needed only if they measure different things.','1 单位旧流对应的新流数量（以参考单位计）。仅在两者计量不同时需要。')),
      E('div','row',box('processes',L('In processes and product systems','在过程和产品系统中')),box('impacts',L('In impact methods','在评价方法中')))]
    :[E('div','grid2',field(L('Replace this supplier','将此供应过程'),chooser('Process',L('Replace this supplier','将此供应过程'),r.a,v=>{r.a=v;r.product='';again();})),field(L('With this supplier','替换为'),chooser('Process',L('With this supplier','替换为'),r.b,v=>{r.b=v;}))),product,E('p','note',L('Only where the old one is set as the supplier. Suppliers that are chosen automatically stay so.','仅替换已明确指定旧供应过程之处，自动选择的不受影响。'))],
    E('div','row',working(L('Preview','预览'),async()=>{ready();out.replaceChildren(summary(await call(method,args(false))));}),run),out);
  glide(seg,seg.querySelector('[aria-pressed=true]'));
}

async function mapping(at,s,tab){
  const m=s.mapping??={list:[],show:'',query:'',processes:true,impacts:false},out=E('div',{}),box=E('div',{});
  const file=E('input',{type:'file',hidden:true,accept:'.csv,.txt',onchange:attempt(async()=>{const f=file.files[0];file.value='';if(!f)return;const [t]=await sheet(f);m.list=await call('mapping.read',{rows:t.rows});m.show='';m.name=f.name;await mapping(at,s,tab);})});
  const pending=x=>!x.to||x.toHere===false;
  const paint=()=>{
    const q=m.query.toLowerCase(),rows=m.list.filter(x=>(m.show==='here'?x.fromHere:m.show==='open'?x.fromHere&&pending(x):m.show==='unsure'?x.unsure:true)&&(!q||((x.fromName||'')+' '+(x.toName||'')).toLowerCase().includes(q)));
    fill(box,E('p','note',L(m.list.length.toLocaleString()+' flows, '+m.list.filter(x=>x.fromHere).length.toLocaleString()+' of them in this database, '+m.list.filter(x=>x.fromHere&&pending(x)).length.toLocaleString()+' of these without a match','共 '+m.list.length.toLocaleString()+' 个流，其中 '+m.list.filter(x=>x.fromHere).length.toLocaleString()+' 个在当前数据库中，'+m.list.filter(x=>x.fromHere&&pending(x)).length.toLocaleString()+' 个尚无对应')),
      table([L('Flow','流'),L('Becomes','替换为'),L('Factor','系数'),''],rows.slice(0,300).map(x=>E('tr',{},
        E('td',x.fromHere?'':'faded',x.fromName||x.from||'—',E('small','block',[x.fromCategory,x.fromUnitName].filter(Boolean).join(' · ')||(x.fromHere?'':L('Not in this database','不在当前数据库中')))),
        E('td',{},chooser('Flow',L('Becomes','替换为'),x.to?{name:(x.toName||x.to)+(x.toHere===false?L(' (not here)','（不在此库）'):'')}:null,v=>{Object.assign(x,{to:v.id,toName:v.name,toHere:true,toUnit:'',toProperty:'',unsure:false});paint();},{query:x.to?'':x.fromName||''}),E('small','block',x.unsure?L('Please check. ','请核对。')+(x.toCategory||''):x.toCategory||'')),
        E('td','num',E('input',{class:'short',inputMode:'decimal',value:x.factor??1,'aria-label':L('Factor of ','系数：')+(x.fromName||x.from),oninput:e=>{const n=Number(e.target.value);e.target.setAttribute('aria-invalid',String(!n||!Number.isFinite(n)));x.factor=n;}})),
        E('td',{},button('×',()=>{m.list.splice(m.list.indexOf(x),1);paint();},'icon',{'aria-label':L('Remove ','移除 ')+(x.fromName||x.from)})))),'mapping'),
      rows.length>300&&E('p','note',L('The first 300 are shown. Use the filter to see others.','仅显示前 300 条，可用筛选查看其他。')));
  };
  const propose=attempt(async()=>{
    const all=await call('list',{type:'Flow',limit:200000}),paths=new Map();for(const f of all)if(f.flowType==='ELEMENTARY_FLOW'){const p=(f.category||'').split('/');for(let i=1;i<=Math.min(2,p.length);i++){const k=p.slice(0,i).join('/');if(k)paths.set(k,(paths.get(k)||0)+1);}}
    const list=[...paths].sort((a,b)=>a[0].localeCompare(b[0])).map(([k,n])=>[k,k+' ('+n.toLocaleString()+')']);if(!list.length)throw Error(L('This database has no folders with elementary flows','该数据库没有包含基本流的文件夹'));
    const from=select(list),to=select([['',L('All other folders','其他所有文件夹')],...list]),d=dialog(L('Propose a mapping','建议映射'),[E('p','note',L('Finds the namesakes of the flows in one folder, by name, synonym, CAS number and compartment.','按名称、同义词、CAS 号和环境介质，为一个文件夹中的流查找对应流。')),field(L('Flows to replace','要替换的流'),from),field(L('Look in','查找范围'),to)],
      [working(L('Propose','建议'),async()=>{m.list=await call('mapping.propose',{from:from.value,to:to.value});m.name='';m.show='';d.close();await mapping(at,s,tab);},'primary')]);
  });
  const usable=()=>m.list.filter(x=>x.from&&x.to&&x.toHere!==false&&!(x.fromHere===false)),args=write=>({list:usable().map(({from,to,factor,fromUnit,fromProperty,toUnit,toProperty,provider})=>({from,to,factor,fromUnit,fromProperty,toUnit,toProperty,provider})),processes:m.processes,impacts:m.impacts,write,label:'Flow mapping'+(m.name?' '+m.name:'')});
  const tick=(k,t)=>E('label','check',E('input',{type:'checkbox',checked:m[k],onchange:e=>{m[k]=e.target.checked;}}),E('span',{},t));
  fill(at,E('p','note',L('Replaces many flows at once, for example those of an older flow list. openLCA mapping files can be opened and saved.','一次替换多个流，例如旧版流清单中的流。可打开和保存 openLCA 映射文件。')),
    E('div','row',file,button(mark('open',L('Open a mapping file','打开映射文件')),()=>file.click()),button(L('Propose','建议'),propose),button(mark('plus',L('Add a flow','添加流')),()=>picker('Flow',L('Flow to replace','要替换的流'),r=>{m.list.unshift({from:r.id,fromName:r.name,fromCategory:r.category,fromHere:true,factor:1,to:''});mapping(at,s,tab);})),
      !!m.list.length&&button(mark('download',L('Save as a file','保存为文件')),attempt(async()=>save(m.name||L('flow mapping.csv','流映射.csv'),new Blob([(await call('mapping.write',{list:m.list})).text],{type:'text/csv;charset=utf-8'}))))),
    m.list.length?[E('div','row filters',field(L('Show','显示'),select([['',L('All','全部')],['here',L('In this database','当前数据库中的')],['open',L('Without a match','尚无对应')],['unsure',L('To check','待核对')]],m.show,e=>{m.show=e.target.value;paint();})),E('input',{type:'search',placeholder:L('Filter','筛选'),'aria-label':L('Filter','筛选'),value:m.query,oninput:e=>{m.query=e.target.value;paint();}})),box,
      E('div','row',tick('processes',L('In processes and product systems','在过程和产品系统中')),tick('impacts',L('In impact methods','在评价方法中'))),
      E('div','row',working(L('Preview','预览'),async()=>out.replaceChildren(summary(await call('bulk.flows',args(false))))),
        working(L('Apply the mapping','应用映射'),async()=>{clean();const p=await call('bulk.flows',args(false));out.replaceChildren(summary(p));if(!p.objects||!await permanent(p))return;const x=await call('bulk.flows',args(true));out.replaceChildren();await changed(L('Replaced in ','已替换，涉及 ')+sets(x.objects),x.batch);},'primary'),
        working(L('Remove old flows nothing uses','移除不再使用的旧流'),async()=>{clean();const x=await call('bulk.unused',{ids:usable().map(x=>x.from)});await changed(L(x.removed+' flows removed','已移除 '+x.removed+' 个流'),x.batch);})),out]:null);
  if(m.list.length)paint();
}

const hows={id:['Same ID','ID 相同'],name:['Same name and place','名称和地点相同'],unsure:['Please check','请核对'],none:['Not found','未找到'],own:['Chosen by you','由你选择']};
async function move(at,s,tab){
  const m=s.move??={},others=app.state.databases.filter(n=>n!==app.state.database),out=E('div',{}),again=()=>move(at,s,tab);
  if(!others.length){fill(at,E('p','empty',L('This needs a second database: open the new one, then move the model from the old one into it.','需要另一个数据库：请打开新数据库，再从旧数据库迁移模型。')));return;}
  const pickFrom=select([['',L('Choose…','选择…')],...others.map(n=>[n,n])],m.name||'',attempt(async e=>{for(const k of Object.keys(m))delete m[k];m.name=e.target.value;if(m.name){m.source=await call('migrate.source',{name:m.name});m.folders=new Set();m.systems=new Set();}again();}));
  const parts=[E('p','note',L('Copies your own processes and product systems from another database into the one that is open, for example one with a newer ecoinvent. Their suppliers are looked up here by ID, then by name, place and product. The other database is not changed.','将你自己的过程和产品系统从另一数据库复制到当前数据库，例如含新版 ecoinvent 的数据库。供应过程先按 ID，再按名称、地点和产品查找。原数据库不会改变。')),field(L('Take the model from','模型来源'),pickFrom)];
  const tick=(set,key,label,note)=>E('label','check',E('input',{type:'checkbox',checked:set.has(key),onchange:e=>{set[e.target.checked?'add':'delete'](key);m.plan=null;m.done=null;}}),E('span',{},label,note&&E('small',{},' '+note)));
  if(m.source){
    parts.push(E('h3',{},L('Product systems','产品系统')),m.source.systems.length?E('div','ticks',m.source.systems.map(x=>tick(m.systems,x.id,x.name))):E('p','empty',L('None','无')),
      E('h3',{},L('Folders with your own processes','你自己的过程所在文件夹')),E('p','note',L('Do not tick the background database.','请勿勾选背景数据库。')),E('div','ticks',m.source.folders.map(f=>tick(m.folders,f.name,f.name||L('No folder','未分类'),f.count.toLocaleString()))),
      E('div','row',working(L('Look up the suppliers','查找供应过程'),async()=>{m.plan=await call('migrate.plan',{name:m.name,folders:[...m.folders],systems:[...m.systems]});m.done=null;again();},m.plan?'':'primary')));
  }
  if(m.plan&&!m.done){
    const p=m.plan,open=p.suppliers.filter(x=>x.how==='none').length,unsure=p.suppliers.filter(x=>x.how==='unsure').length;
    const pickSupplier=x=>picker('Process',L('Supplier of ','供应过程：')+x.product,attempt(async r=>{
      const gives=await call('bulk.supplied',{id:r.id}),set=f=>{Object.assign(x,{to:r.id,toName:r.name,toLocation:r.location||'',toFlow:f.id,how:'own'});again();};if(!gives.length)throw Error(L('This process supplies nothing','该过程不供应任何产品'));
      const same=gives.find(f=>f.id===x.flow)||gives.find(f=>f.name===x.product)||(gives.length===1&&gives[0]);if(same)set(same);else picker('Flow',L('Which product?','哪个产品？'),set,{rows:gives});
    }),{query:x.name});
    parts.push(E('h2',{},L('What will happen','将要执行的操作')),E('p',{},L('Copied are: processes '+p.processes+', product systems '+p.systems+'. Suppliers from the background '+p.suppliers.length+': '+open+' not found, '+unsure+' to check.','将复制 '+p.processes+' 个过程和 '+p.systems+' 个产品系统。背景供应过程共 '+p.suppliers.length+' 个：'+open+' 个未找到，'+unsure+' 个待核对。')),
      p.replaced?E('p','warn-note',L(p.replaced+' of these processes are here already and are overwritten.','其中 '+p.replaced+' 个过程已存在，将被覆盖。')):null,
      E('p','note',L('Flows: '+p.flows.same+' are the same here, '+p.flows.named+' have another ID here and are matched by name, '+p.flows.copied+' are copied.','流：'+p.flows.same+' 个相同，'+p.flows.named+' 个 ID 不同、按名称匹配，'+p.flows.copied+' 个将复制。')),
      !!p.suppliers.length&&table([L('Supplier there','原供应过程'),L('Supplier here','当前供应过程'),L('Match','匹配')],p.suppliers.slice(0,1000).map(x=>E('tr',{},E('td',{},x.name+(x.location?' · '+x.location:''),E('small','block',x.product+' → '+x.users.slice(0,3).join(', ')+(x.users.length>3?' …':''))),
        E('td',{},button(x.to?x.toName+(x.toLocation?' · '+x.toLocation:''):L('Choose…','选择…'),()=>pickSupplier(x),'pickfield')),E('td',x.how==='none'?'bad':x.how==='unsure'?'warned':'faded',two(hows[x.how])))),'suppliers'),
      open?E('p','note',L('Without a supplier, its burden is missing in the result. The inputs concerned are listed afterwards.','没有供应过程时，结果将缺少其负荷。相关输入会在完成后列出。')):null,
      E('div','row',working(L('Copy the model here','将模型复制到此处'),async()=>{clean();m.done=await call('migrate.run',{name:m.name,folders:[...m.folders],systems:[...m.systems],suppliers:p.suppliers.map(({supplier,flow,to,toFlow})=>({supplier,flow,to,toFlow}))});await changed(L('The model is here now','模型已复制到当前数据库'),m.done.batch);},'primary')));
  }
  if(m.done){
    const d=m.done,methods=m.source.methods,method=select(methods.map(x=>[x.id,x.name]));
    parts.push(E('h2',{},L('The model is here now','模型已复制到当前数据库')),E('ul','problems',d.systems.map(x=>E('li',{},link('ProductSystem',x.id,x.name),x.error?' – '+say(x.error):''))),
      d.open.length?[E('p','warn-note',L(d.open.length+' inputs have no supplier:',d.open.length+' 个输入没有供应过程：')),E('ul','problems',d.open.slice(0,100).map(x=>E('li',{},x.process+' ← '+x.flow+' ('+x.supplier+')')))]:null,
      d.systems.length&&methods.length?E('div','row filters',field(L('Compare the results of both versions with','比较两个版本的结果，方法'),method),working(L('Compare','比较'),async()=>{
        const list=[];for(const x of d.systems)if(!x.error)list.push([x,await call('migrate.compare',{name:m.name,system:x.id,method:method.value})]);
        fill(out,list.map(([x,c])=>[E('h3',{},x.name),table([L('Impact category','影响类别'),m.name,app.state.database,L('Change','变化')],c.rows.map(r=>E('tr',{},E('td',{},r.name),E('td','num',number(r.before)+' '+(r.unit||'')),E('td','num',r.after===null?'—':number(r.after)+' '+(r.unit||'')),E('td','num',r.change===null?'—':(r.change>0?'+':'')+percent(r.change)))))]).flat());
      })):null,out);
  }
  fill(at,parts);
}

// Finds something in every kind of data.
// Finds data, and what can be done. Both languages find an action, whichever the window shows.
export function findPage(tab){
  const s=tab.state??={query:''},out=E('div',{}),acts=E('div','commands');let timer,seq=0;
  const paint=()=>{
    const q=s.query.trim().toLowerCase(),words=q.split(/\s+/).filter(Boolean),{here,all}=commands(),was=ui.language;
    // The names in the other language, so that "dark" and "深色" both work.
    ui.language=was==='zh'?'en':'zh';const other=commands();ui.language=was;
    const fits=(list,twin)=>list.filter((c,i)=>words.every(w=>[c.label,twin[i].label,c.also].join(' ').toLowerCase().includes(w)));
    const group=(title,list)=>list.length>0&&E('section',{},E('h3',{},title),E('div','command-list',list.map(c=>E('button',{type:'button',class:'command',onclick:()=>{c.run();if(c.stay)paint();}},icon(c.icon),E('span',{},c.label)))));
    fill(acts,here&&group(L('On the page ','页面操作：')+(was==='zh'?'「'+here.title+'」':'"'+here.title+'"'),fits(here.list,other.here.list)),group(L('Actions','操作'),fits(all,other.all)));
  };
  const load=attempt(async()=>{
    paint();const n=++seq;if(!s.query.trim()){out.replaceChildren();return;}const found=await call('find',{query:s.query});if(n!==seq)return;
    fill(out,found.length?found.map(g=>E('section','found',E('h3',{},kindName(g.type)+' ',E('small',{},g.count.toLocaleString())),E('ul','problems',g.rows.map(r=>E('li',{},link(g.type,r.id,r.name),E('small',{},' '+[two(flowTypes[r.flowType]),r.location,r.code,r.category].filter(Boolean).join(' · '))))),g.count>g.rows.length&&E('p','note',L((g.count-g.rows.length).toLocaleString()+' more. Add another word to narrow it down.','另有 '+(g.count-g.rows.length).toLocaleString()+' 条，可增加关键词缩小范围。')))):acts.childNodes.length?'':E('p','empty',L('Nothing found','没有找到')));
  });
  const input=E('input',{type:'search',value:s.query,placeholder:L('Name, folder, place, code, ID or an action','名称、分类、地点、代码、ID 或操作'),'aria-label':L('Search all data and actions','搜索全部数据和操作'),oninput:e=>{s.query=e.target.value;paint();clearTimeout(timer);timer=setTimeout(load,180);}});
  // Down goes into the list and up comes back. Enter takes the first entry, but only once something was typed.
  const rows=()=>[...tab.node.querySelectorAll('.command,.found .link')];
  tab.node.onkeydown=e=>{
    if(e.isComposing)return;const list=rows(),at=list.indexOf(document.activeElement);
    if(e.key==='Enter'&&e.target===input){if(s.query.trim()&&acts.querySelector('.command')){e.preventDefault();acts.querySelector('.command').click();}else if(s.query.trim()&&list[0]){e.preventDefault();list[0].click();}}
    else if(e.key==='ArrowDown'&&at<list.length-1){e.preventDefault();list[at+1].focus();}else if(e.key==='ArrowUp'&&at>=0){e.preventDefault();(list[at-1]||input).focus();}
  };
  tab.again=()=>{paint();input.focus();input.select();};
  fill(tab.node,E('h1',{},L('Search and actions','搜索与操作')),E('div','find',input),acts,out);setTimeout(()=>input.focus());return load();
}
