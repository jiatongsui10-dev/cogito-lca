import {L,E,call,button,field,select,toast,attempt,dialog,ask,kinds,basics,kindName,mark,fill} from './ui.js';
import {app,open,refresh,reloadTabs,dropTabs,resetAssistant} from './app.js';

// Comparing databases, and working on one database with others.
const all=()=>Object.keys({...kinds,...basics}).filter(k=>k!=='SdModel'),n=x=>x.toLocaleString(),link=(type,id,name)=>button(name||id,()=>open(type,id,name),'link');
const clean=()=>{if(app.tabs.some(t=>t.dirty))throw Error(L('Save or close the open changes first','请先保存或关闭未保存的修改'));};
const table=(heads,rows,name='')=>E('div','scroll',E('table',name,E('thead',{},E('tr',{},heads.map(h=>E('th',{},h)))),E('tbody',{},rows)));
const working=(label,run,style='',props)=>{const b=button(label,async()=>{const old=[...b.childNodes];b.disabled=true;b.replaceChildren(L('Working…','处理中…'));try{await run();}catch(e){toast(e.message);}finally{b.disabled=false;b.replaceChildren(...old);}},style,props);return b;};
async function changed(text,batch){
  await refresh();reloadTabs();
  toast(text,batch&&{label:L('Undo','撤销'),run:attempt(async()=>{await call('undo',{batch});await refresh();reloadTabs();})});
}
const key=x=>x.type+'|'+x.id,sets=x=>L(n(x)+(x===1?' data set':' data sets'),n(x)+' 个数据集');

// Field names of openLCA in the words of this program.
const words={name:['Name','名称'],description:['Description','说明'],category:['Folder','分类'],tags:['Tags','标签'],amount:['Amount','数量'],unit:['Unit','单位'],flowProperty:['Quantity','流属性'],flow:['Flow','流'],location:['Location','地点'],formula:['Formula','公式'],amountFormula:['Formula','公式'],value:['Value','数值'],uncertainty:['Uncertainty','不确定性'],
  exchanges:['Inputs and outputs','输入与输出'],isInput:['Input','输入'],isAvoidedProduct:['Avoided product','避免产品'],isQuantitativeReference:['Main product','主产品'],defaultProvider:['Supplier','供应过程'],provider:['Supplier','供应过程'],costValue:['Costs','成本'],currency:['Currency','货币'],dqEntry:['Data quality','数据质量'],evidence:['Origin of the value','数值来源'],
  parameters:['Parameters','参数'],isInputParameter:['Input parameter','输入参数'],allocationFactors:['Allocation factors','分配因子'],defaultAllocationMethod:['Allocation method','分配方法'],processDocumentation:['Documentation','文档'],processType:['Kind of process','过程类型'],socialAspects:['Social aspects','社会方面'],
  impactFactors:['Impact factors','影响因子'],impactResults:['Impacts','影响值'],flowResults:['Inputs and outputs','输入与输出'],impactCategories:['Impact categories','影响类别'],nwSets:['Normalisation and weighting','归一化与加权'],refUnit:['Unit','单位'],units:['Units','单位'],conversionFactor:['Conversion factor','换算系数'],isRefUnit:['Reference unit','参考单位'],unitGroup:['Unit group','单位组'],
  flowProperties:['Quantities','流属性'],flowType:['Kind of flow','流类型'],cas:['CAS number','CAS 号'],synonyms:['Synonyms','同义词'],processes:['Processes','过程'],processLinks:['Links','连接'],refProcess:['Main process','参考过程'],refExchange:['Main product','参考产品'],targetAmount:['Amount','数量'],targetUnit:['Unit','单位'],targetFlowProperty:['Quantity','流属性'],parameterSets:['Parameter sets','参数组'],
  analysisGroups:['Analysis groups','分析组'],linking:['Choice of suppliers','供应过程选择'],cutoffs:['Cut-offs','截断'],overrides:['Fixed suppliers','固定供应过程'],layout:['Diagram','图示'],variants:['Variants','方案'],modules:['Modules','模块'],multiplier:['Multiplier','乘数'],product:['Product','产品'],impactMethod:['Impact method','评价方法'],productSystem:['Product system','产品系统'],
  latitude:['Latitude','纬度'],longitude:['Longitude','经度'],geometry:['Shape','形状'],code:['Code','代码'],year:['Year','年份'],url:['Web address','网址'],textReference:['Full reference','完整引用'],email:['E-mail','电子邮件'],address:['Address','地址'],city:['City','城市'],country:['Country','国家'],infrastructureProcess:['Infrastructure','基础设施'],isInfrastructureProcess:['Infrastructure','基础设施'],
  dataGenerator:['Data collected by','数据采集方'],dataDocumentor:['Data entered by','数据录入方'],dataSetOwner:['Owner','所有者'],reviews:['Reviews','评审'],sources:['Sources','来源'],validFrom:['Valid from','有效期自'],validUntil:['Valid until','有效期至'],direction:['Direction','方向']};
const word=s=>s.label||(words[s.key]?L(...words[s.key]):s.key.replace(/^#/,L('Row ','行 ')).replace(/([a-z])([A-Z])/g,(_,a,b)=>a+' '+b.toLowerCase()).replace(/^[a-z]/,c=>c.toUpperCase()));
const where=path=>path.map(word).join(' › '),shown=v=>v===''?E('span','faded',L('empty','空')):v==='true'?L('Yes','是'):v==='false'?L('No','否'):v;
const fieldTable=(rows,heads,pick)=>table([...(pick?['']:[]),L('Field','字段'),...heads],rows.map(r=>E('tr',{},pick&&E('td',{},pick(r)),E('td',{},where(r.path)),E('td','value',shown(r.a)),E('td','value',shown(r.b)))),'fields');
// A row that shows its fields when it is opened.
const detail=(head,load)=>{const at=E('div','inner'),d=E('details','set',E('summary',{},head),at);d.ontoggle=()=>{if(d.open&&!at.childNodes.length){at.append(E('p','note',L('Loading…','正在加载…')));attempt(async()=>fill(at,await load()))();}};return d;};
const only=r=>E('p','note',r.before?L('Deleted','已删除'):r.after?L('New','新增'):L('This data set no longer exists','此数据集已不存在'));
const states={new:['New','新增'],changed:['Changed','已修改'],deleted:['Deleted','已删除']},tag=s=>E('span','tag '+s,L(...states[s]));

export async function compare(at,s,tab){
  const c=s.compare??={state:'',query:''},others=app.state.databases.filter(x=>x!==app.state.database);
  if(!others.length){fill(at,E('p','empty',L('This needs a second database, for example the copy of a colleague. Open its file from the start screen.','需要另一个数据库，例如同事的副本。请在开始页面打开其文件。')));return;}
  const again=()=>compare(at,s,tab),start=async()=>{Object.assign(c,{found:null,type:'',taken:new Map()});c.found=await call('compare.start',{name:c.name});c.type=all().find(t=>c.found.counts[t])||'';};
  const parts=[E('p','note',L('Shows what differs between the open database and another one, and takes data sets over. Data sets are the same if they have the same ID. The other database is not changed.','显示当前数据库与另一数据库的差异，并可取用其中的数据集。ID 相同即视为同一数据集。另一数据库不会改变。')),
    E('div','row filters',field(L('Compare with','对比数据库'),select([['',L('Choose…','选择…')],...others.map(x=>[x,x])],c.name||'',e=>{c.name=e.target.value;c.found=null;again();})),c.name&&working(c.found?L('Compare again','重新比较'):L('Compare','比较'),async()=>{await start();await again();},c.found?'':'primary'))];
  if(c.found){
    const types=all().filter(t=>c.found.counts[t]);parts.push(E('p',{},L(sets(c.found.equal)+' are the same in both.','两边相同：'+sets(c.found.equal)+'。')));
    if(!types.length)parts.push(E('p','empty',L('Nothing differs','没有差异')));
    else{
      const box=E('div',{}),go=E('div','row'),names={here:L('Only here','仅此处'),there:L('Only in '+c.name,'仅在 '+c.name),different:L('Different','不同')};
      const foot=()=>fill(go,working(L('Take over ','取用 ')+sets(c.taken.size),async()=>{clean();const r=await call('compare.take',{name:c.name,items:[...c.taken.values()]});await start();await again();await changed(L(sets(r.count)+' taken over'+(r.extra?', '+n(r.extra)+' of them because the others need them':''),'已取用 '+sets(r.count)+(r.extra?'，其中 '+n(r.extra)+' 个为所需的关联数据':'')),r.batch);},c.taken.size?'primary':'',{}),c.taken.size>0&&button(L('Clear the choice','清除选择'),()=>{c.taken.clear();list();}));
      const tick=(r,fields)=>E('input',{type:'checkbox','aria-label':L('Take over ','取用 ')+r.name,checked:c.taken.has(key(r))&&!c.taken.get(key(r)).fields,onchange:e=>{if(e.target.checked)c.taken.set(key(r),{type:r.type,id:r.id});else c.taken.delete(key(r));foot();}});
      const inside=async r=>{
        const f=await call('compare.fields',{name:c.name,type:r.type,id:r.id});if(!f.before||!f.after)return only(f);const at=E('div',{}),chosen=()=>c.taken.get(key(r))?.fields;
        const one=x=>E('input',{type:'checkbox','aria-label':L('Take over ','取用 ')+where(x.path),checked:c.taken.has(key(r))&&(!chosen()||chosen().includes(x.id)),onchange:e=>{
          const now=new Set(c.taken.has(key(r))?chosen()||f.rows.map(y=>y.id):[]);now[e.target.checked?'add':'delete'](x.id);if(now.size===f.rows.length)c.taken.set(key(r),{type:r.type,id:r.id});else if(now.size)c.taken.set(key(r),{type:r.type,id:r.id,fields:[...now]});else c.taken.delete(key(r));foot();}});
        fill(at,E('p','row',link(r.type,r.id,L('Open','打开'))),fieldTable(f.rows,[app.state.database,c.name],one));return at;
      };
      const list=attempt(async(more=0)=>{
        if(!more)c.offset=0;else c.offset+=200;const r=await call('compare.rows',{name:c.name,type:c.type,state:c.state,query:c.query,offset:c.offset}),rows=r.rows.map(x=>E('div','setrow',x.state==='here'?E('span','gap'):tick(x),detail([E('span','grow',x.name,x.other&&E('small',{},' '+c.name+': '+x.other),x.category&&E('small','block',x.category)),E('span','tag '+x.state,names[x.state])],()=>inside(x))));
        if(!more)fill(box,E('div','sets',rows),E('div','row',more));else box.firstChild.append(...rows);
        const all=r.count>c.offset+rows.length;fill(box.lastChild,all&&button(L('Show more','显示更多'),()=>list(1),'small'),c.state!=='here'&&r.count>1&&button(L('Tick all shown here','全部勾选'),attempt(async()=>{const every=(await call('compare.rows',{name:c.name,type:c.type,state:c.state||'',query:c.query,all:true})).rows,here=c.state?new Set():new Set((await call('compare.rows',{name:c.name,type:c.type,state:'here',query:c.query,all:true})).rows.map(key));for(const x of every)if(!here.has(key(x)))c.taken.set(key(x),x);list();}),'small'),E('span','note',sets(r.count)));foot();
      });
      const query=E('input',{type:'search',value:c.query,placeholder:L('Search','搜索'),'aria-label':L('Search','搜索')});let timer;query.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{c.query=query.value;list();},200);};
      parts.push(E('div','row filters',field(L('Kind','类型'),select(types.map(t=>{const k=c.found.counts[t];return [t,kindName(t)+' ('+n(k.here+k.there+k.different)+')'];}),c.type,e=>{c.type=e.target.value;list();})),field(L('Difference','差异'),select([['',L('All','全部')],...Object.entries(names)],c.state,e=>{c.state=e.target.value;list();})),field(L('Search','搜索'),query)),box,go);list();
    }
  }
  fill(at,parts);
}

// The server may ask for a password. It is kept until the program is closed, and never stored.
async function net(run){
  for(;;)try{return await run();}catch(e){
    if(!e.signIn)throw e;
    const ok=await new Promise(done=>{
      const user=E('input',{autocomplete:'username'}),password=E('input',{type:'password',autocomplete:'current-password'}),d=dialog(L('Sign in to the server','登录服务器'),[E('p','note',e.message),field(L('User name','用户名'),user),field(L('Password or access token','密码或访问令牌'),password,L('Kept until this program is closed, and not saved.','仅保留到程序关闭，不会保存。'))],[button(L('Cancel','取消'),()=>d.close()),button(L('Sign in','登录'),attempt(async()=>{await call('team.signIn',{user:user.value,password:password.value});done(true);d.close();}),'primary')]);
      d.addEventListener('close',()=>done(false));password.onkeydown=x=>{if(x.key==='Enter')d.querySelector('footer .primary').click();};user.focus();
    });
    if(!ok)throw Error(L('Not signed in','未登录'));
  }
}
const lead=()=>L('Everyone works on a copy of the database and saves versions of it. The versions meet in a shared place: a folder that all of you can reach, or a Git server such as the openLCA Collaboration Server, GitLab or GitHub. openLCA can use the same repository.','每个人使用数据库的一份副本，并保存其版本。各版本汇集在共享位置：大家都能访问的文件夹，或 Git 服务器，例如 openLCA Collaboration Server、GitLab 或 GitHub。openLCA 可使用同一仓库。');
const addressField=input=>field(L('Shared folder or web address','共享文件夹或网址'),input,L('For example \\\\server\\lca\\battery or https://server.org/group/repository. A new folder becomes a repository.','例如 \\\\server\\lca\\battery 或 https://server.org/group/repository。新文件夹将成为仓库。'));
export function openShared(){
  const address=E('input',{spellcheck:false}),name=E('input',{}),database=E('input',{maxLength:80}),d=dialog(L('Open a shared database','打开共享数据库'),[E('p','note',lead()),addressField(address),field(L('Name of your copy','本地副本名称'),database),field(L('Your name, as others will see it','你的名字（其他人可见）'),name)],[button(L('Cancel','取消'),()=>d.close()),
    working(L('Open','打开'),async()=>{clean();await call('team.open',{address:address.value,name:name.value,database:database.value});dropTabs();resetAssistant();await refresh();d.close();open('database','',()=>L('Database','数据库'),{part:'team'});},'primary')]);address.focus();
}
export async function team(at,s,tab){
  const t=s.team??={message:'',choices:{}},again=()=>team(at,s,tab);let o=await call('team.view');
  if(!o.connected){
    const address=E('input',{spellcheck:false}),name=E('input',{}),email=E('input',{type:'email'});
    fill(at,E('p','note',lead()),addressField(address),E('div','grid2',field(L('Your name, as others will see it','你的名字（其他人可见）'),name),field(L('E-mail (optional, others can see it)','电子邮件（可选，其他人可见）'),email)),
      E('div','row',working(L('Connect this database','连接此数据库'),async()=>{const r=await call('team.connect',{address:address.value,name:name.value,email:email.value});t.fresh=!r.created;await again();if(r.created)toast(L('A new repository was created in this folder','已在此文件夹中创建新仓库'));},'primary'),button(L('Open a shared database','打开共享数据库'),openShared)));return;
  }
  const look=async()=>{o=await net(()=>call('team.fetch'));t.plan=null;t.choices={};};
  if(t.fresh||!t.looked){t.fresh=false;t.looked=true;try{await look();}catch(e){t.problem=e.message;}}
  const main=E('div',{}),parts=[E('div','row',E('p','grow note',o.address+' · '+o.name),working(L('Look for changes','检查更新'),async()=>{t.problem='';await look();await again();toast(o.behind?L('New versions have arrived','有新版本'):L('Nothing new','没有新内容'));}),
    button(L('Settings','设置'),()=>{const name=E('input',{value:o.name}),email=E('input',{value:o.email}),d=dialog(L('Work in a team','团队协作'),[field(L('Your name, as others will see it','你的名字（其他人可见）'),name),field(L('E-mail (optional, others can see it)','电子邮件（可选，其他人可见）'),email),E('p','note',L('Disconnecting leaves this database and the shared data as they are.','断开连接后，此数据库和共享数据均保持不变。'))],[
      button(L('Disconnect','断开连接'),attempt(async()=>{if(o.ahead&&!await ask(L('Disconnect','断开连接'),L(o.ahead+' of your versions were not sent yet. They are lost, the data stay.','你有 '+o.ahead+' 个版本尚未发送，这些版本会丢失，数据会保留。'),L('Disconnect','断开连接')))return;await call('team.disconnect');delete s.team;d.close();again();})),button(L('Save','保存'),attempt(async()=>{await call('team.person',{name:name.value,email:email.value});d.close();again();}),'primary')]);}))];
  if(t.problem)parts.push(E('p','warn-note',t.problem));
  if(o.libraries.length)parts.push(E('p','warn-note',L('This repository also uses openLCA libraries, which are not part of it: '+o.libraries.join(', ')+'. Open their packages under Import / export.','此仓库还使用未包含在内的 openLCA 库：'+o.libraries.join('、')+'。请在「导入 / 导出」中打开其数据包。')));
  fill(at,parts,main);
  if(o.behind)main.append(await arrivals(t,o,again));
  main.append(await own(t,o,again,look),versions(again));
}
async function arrivals(t,o,again){
  const p=t.plan??=await call('team.incoming',{choices:t.choices}),box=E('section','board'),open=()=>p.conflicts.filter(c=>!ready(c)).length;
  // Where both changed the same data set, a choice is needed for every field that both changed.
  const ready=c=>{const x=t.choices[key(c)];return x?.keep||c.fields?.length&&c.fields.every(f=>x?.fields?.[f.id]);};
  const go=working('',async()=>{
    clean();const r=await call('team.merge',{choices:t.choices,expect:p.there,label:L('Get changes of others','获取他人的修改')});t.plan=null;t.choices={};await again();
    await changed(L(sets(r.count)+' updated','已更新 '+sets(r.count)),r.batch);
    if(r.lacking){const d=dialog(L('Some data are missing','缺少部分数据'),[E('p',{},L(sets(r.lacking)+' that the new ones refer to are neither here nor in the repository. Ask the sender, or import the background database they come from.','新数据所引用的 '+sets(r.lacking)+' 既不在此处，也不在仓库中。请询问发送者，或导入其所属的背景数据库。')),E('ul','problems',r.missing.map(m=>E('li',{},kindName(m.type)+': '+m.name+' ← '+m.by)))],[button(L('Close','关闭'),()=>d.close(),'primary')]);}
  },'primary');
  const paint=()=>{const k=open();go.disabled=k>0;go.textContent=L('Take over these changes','采用这些修改');note.textContent=k?L('Decide first about '+sets(k)+' that you and others changed.','请先决定 '+sets(k)+'：你和他人都作了修改。'):'';},note=E('span','note');
  const conflict=c=>{
    const x=()=>t.choices[key(c)]??={},group='c'+Math.random(),side=(k,label)=>button(label,()=>{t.choices[key(c)]=c.whole?{keep:k}:{fields:Object.fromEntries(c.fields.map(f=>[f.id,k]))};draw();},'small'),at=E('div','conflict');
    const draw=()=>{
      const now=x();fill(at,E('div','row',E('strong','grow',c.name,E('small',{},' '+kindName(c.type))),!c.whole&&[side('mine',L('All mine','全部用我的')),side('theirs',L('All theirs','全部用对方的'))]),
        c.whole?E('div','row',[['mine',c.mine?L('Keep my version','保留我的版本'):L('Leave it deleted','保持删除')],['theirs',c.theirs?L('Take their version','采用对方版本'):L('Delete it, as they did','按对方的操作删除')]].map(([k,l])=>E('label','check',E('input',{type:'radio',name:group,checked:now.keep===k,onchange:()=>{t.choices[key(c)]={keep:k};paint();}}),E('span',{},l))))
        :table([L('Field','字段'),L('Before','之前'),L('Mine','我的'),L('Theirs','对方的')],c.fields.map((f,i)=>E('tr',{},E('td',{},where(f.path)),E('td','value',shown(f.base)),['mine','theirs'].map(k=>E('td','value',E('label','check',E('input',{type:'radio',name:group+i,'aria-label':where(f.path)+': '+(k==='mine'?L('Mine','我的'):L('Theirs','对方的')),checked:now.fields?.[f.id]===k,onchange:()=>{(x().fields??={})[f.id]=k;paint();}}),E('span',{},shown(f[k]))))))),'fields'));paint();
    };draw();return at;
  };
  const rows=(title,list,inner,count=list.length)=>list.length>0&&E('details','group',E('summary',{},title+' ('+n(count)+')'),E('div','sets',list.slice(0,300).map(inner),list.length>300&&E('p','note',L('The first 300 are shown','仅显示前 300 个'))));
  fill(box,E('h2',{},L('Changes from others','他人的修改')),p.conflicts.length>0&&[E('h3',{},L('You both changed these','双方都作了修改')),...p.conflicts.map(conflict)],
    rows(L('New or changed','新增或修改'),p.changes,c=>detail([E('span','grow',c.name,E('small',{},' '+kindName(c.type))),tag(c.state)],async()=>{const f=await call('team.fields',{type:c.type,id:c.id,from:o.based,to:p.there});return f.before&&f.after?fieldTable(f.rows,[L('Before','之前'),L('Now','现在')]):only(f);}),p.changed),
    rows(L('Your changes and theirs are combined','双方的修改将合并'),p.combined,c=>detail([E('span','grow',c.name,E('small',{},' '+kindName(c.type)))],async()=>fieldTable(c.fields,[L('Now here','当前'),L('Combined','合并后')]))),
    p.kept.length>0&&E('p','note',L('They deleted these, but data here still need them, so they stay: ','对方已删除，但此处仍需要，因此保留：')+p.kept.slice(0,20).map(k=>k.name+' ('+k.by+')').join(', ')),E('div','row',go,note));
  paint();return box;
}
async function own(t,o,again,look){
  const {rows}=await call('team.status'),box=E('section','board'),shared=rows.filter(r=>!r.withheld),held=rows.filter(r=>r.withheld);
  t.off??=new Set();const chosen=()=>shared.filter(r=>!t.off.has(key(r))).map(({type,id})=>({type,id}));
  const message=E('input',{value:t.message,maxLength:500,oninput:e=>{t.message=e.target.value;},'aria-label':L('What was changed','修改内容')});
  const save=async send=>{
    clean();let items=chosen();const need=(await call('team.needs',{items})).rows;
    if(need.length){
      const yes=await new Promise(done=>{const d=dialog(L('These are needed as well','还需要这些数据'),[E('p',{},L('The chosen data sets refer to '+sets(need.length)+' that others do not have yet.','所选数据集引用了他人尚未拥有的 '+sets(need.length)+'。')),E('ul','problems',need.slice(0,200).map(x=>E('li',{},kindName(x.type)+': '+x.name)))],[button(L('Leave them out','不包含'),()=>{done(false);d.close();}),button(L('Include them','一并包含'),()=>{done(true);d.close();},'primary')]);d.addEventListener('close',()=>done(null));});
      if(yes===null)return;if(yes)items=[...items,...need.map(({type,id})=>({type,id}))];
    }
    await call('team.commit',{items,message:t.message});t.message='';let sent=false;
    try{if(send){await net(()=>call('team.push'));sent=true;}}finally{if(!sent&&send)await look().catch(()=>{});await again();}toast(sent?L('Saved and sent','已保存并发送'):L('Version saved','版本已保存'));
  };
  const line=r=>E('div','setrow',E('input',{type:'checkbox','aria-label':r.name,checked:!t.off.has(key(r)),onchange:e=>{t.off[e.target.checked?'delete':'add'](key(r));count();}}),detail([E('span','grow',r.name,r.category&&E('small','block',r.category)),tag(r.state)],async()=>{
    const f=await call('team.fields',{type:r.type,id:r.id});return [E('p','row',r.state!=='deleted'&&link(r.type,r.id,L('Open','打开')),r.state!=='new'&&button(L('Discard this change','放弃此修改'),attempt(async()=>{clean();const x=await call('team.restore',{items:[{type:r.type,id:r.id}]});await again();await changed(L('Discarded','已放弃'),x.batch);}),'small')),f.before&&f.after?fieldTable(f.rows,[L('Last version','上一版本'),L('Now','现在')]):only(f)];}));
  const groups=all().map(type=>[type,shared.filter(r=>r.type===type)]).filter(g=>g[1].length),totals=[];
  const count=()=>{for(const f of totals)f();const k=chosen().length;what.textContent=sets(k)+L(' ticked',' 已勾选');for(const b of [keep,both])b.disabled=!k;},what=E('span','note'),keep=working(L('Save version','保存版本'),()=>save(false)),both=working(L('Save and send','保存并发送'),()=>save(true),'primary');
  const group=([type,list])=>{
    const box=E('input',{type:'checkbox','aria-label':L('All: ','全部：')+kindName(type),onclick:e=>e.stopPropagation(),onchange:e=>{for(const r of list)t.off[e.target.checked?'delete':'add'](key(r));for(const i of at.querySelectorAll('.setrow>input'))i.checked=e.target.checked;count();}}),at=E('div','sets');let seen=0;
    const more=()=>{next.remove();at.append(...list.slice(seen,seen+100).map(line));seen+=100;if(seen<list.length)at.append(next);},next=button(L('Show more','显示更多'),more,'small');
    totals.push(()=>{const k=list.filter(r=>!t.off.has(key(r))).length;box.checked=k===list.length;box.indeterminate=k>0&&k<list.length;});
    const d=E('details','group',E('summary',{},box,E('span','grow',kindName(type)+' ('+n(list.length)+')'),list.filter(r=>r.state==='new').length>=50&&button(L('Never send the new ones','不发送新增项'),attempt(async e=>{e.preventDefault();e.stopPropagation();await call('team.withhold',{items:list.filter(r=>r.state==='new').map(({type,id})=>({type,id})),on:true});again();}),'small',{title:L('For example a licensed background database that everyone has already','例如每个人都已拥有的授权背景数据库')})),at);
    d.open=shared.length<=30;more();return d;
  };
  fill(box,E('h2',{},L('Your changes','你的修改')),!shared.length?E('p','empty',o.head?L('Nothing was changed since the last version','自上一版本以来没有修改'):L('Nothing to send yet','暂无可发送的内容')):[!o.head&&!o.behind&&E('p','warn-note',L('Everyone who can open the repository gets these data. Send licensed background data, such as ecoinvent, only to people who hold the licence.','能打开此仓库的人都会得到这些数据。ecoinvent 等授权背景数据只能发送给持有许可的人。')),...groups.map(group),field(L('What was changed','修改内容'),message),E('div','row',both,keep,what)],
    held.length>0&&E('p','row note',L(sets(held.length)+' are never sent.',sets(held.length)+' 不会发送。'),button(L('Send them after all','仍要发送'),attempt(async()=>{await call('team.withhold',{items:held.map(({type,id})=>({type,id})),on:false});again();}),'link')),
    o.ahead>0&&E('div','row',working(L('Send','发送')+' ('+o.ahead+')',async()=>{try{await net(()=>call('team.push'));toast(L('Sent','已发送'));}finally{await look().catch(()=>{});await again();}},shared.length?'':'primary'),E('span','note',L('Saved versions that others do not have yet','他人尚未获得的已保存版本'))));
  if(shared.length)count();return box;
}
function versions(again){
  const at=E('div',{}),box=E('details','board',E('summary',{},E('h2',{},L('Versions','版本'))),at),marks={mine:L('not sent','未发送'),theirs:L('not taken over','未采用')};
  box.ontoggle=()=>{if(!box.open||at.childNodes.length)return;attempt(async()=>{
    const {versions:list}=await call('team.history');if(!list.length){fill(at,E('p','empty',L('No versions yet','还没有版本')));return;}
    fill(at,E('div','sets',list.map(v=>detail([E('span','grow',v.message.split('\n')[0],E('small','block',v.author+' · '+new Date(v.at).toLocaleString())),marks[v.state]&&E('span','tag',marks[v.state])],async()=>{
      const r=await call('team.version',{id:v.id});return [E('p','row',v.state!=='theirs'&&button(L('Go back to this version','恢复到此版本'),attempt(async()=>{clean();if(!await ask(L('Go back to this version','恢复到此版本'),L('The database gets the content of this version. Changes that were not saved as a version are lost, but you can undo this step in the history. Data sets that were never shared stay.','数据库将恢复为此版本的内容。未保存为版本的修改会丢失，但可在记录中撤销此操作。从未共享的数据集会保留。'),L('Go back','恢复')))return;const x=await call('team.restore',{commit:v.id});await again();await changed(L(sets(x.count)+' changed','已更改 '+sets(x.count)),x.batch);}),'small'),E('span','note',sets(r.count))),
        E('div','sets',r.rows.slice(0,300).map(x=>detail([E('span','grow',x.name,E('small',{},' '+kindName(x.type))),tag(x.state)],async()=>{const f=await call('team.fields',{type:x.type,id:x.id,from:'parent',to:v.id});return [v.state!=='theirs'&&x.state!=='deleted'&&E('p','row',button(L('Bring this data set back','恢复此数据集'),attempt(async()=>{clean();const y=await call('team.restore',{commit:v.id,items:[{type:x.type,id:x.id}]});await again();await changed(L('Brought back','已恢复'),y.batch);}),'small')),f.before&&f.after?fieldTable(f.rows,[L('Before','之前'),L('In this version','此版本')]):only(f)];})))];}))));
  })();};
  return box;
}
