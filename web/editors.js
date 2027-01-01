import {compositionSection} from './balance.js';
import {L,E,call,button,field,select,number,toast,attempt,ask,picker,flowTypes,two,kindName,menu,mark as labelled} from './ui.js';
import {open,close,refresh,reloadTabs,dropTabs} from './app.js';
import {refOf as plain,line,text as textField,check,refField,grid,head,removeButton,numeric,section,uncertaintyFields} from './forms.js';
import {records,blanks} from './records.js';
import {modelSection,parameterSets} from './model.js';
import {projectPage} from './projects.js';
import {processFields} from './process.js';

export async function editor(tab,{create,preset}={}){
  const loaded=tab.relabel&&tab.kept?tab.kept:create&&!tab.id?{object:blank(tab.kind,preset),flows:{},review:[]}:await call('get',{type:tab.kind,id:tab.id});
  tab.kept=loaded;
  const o=loaded.object,before=o.lastChange||'';
  const page=tab.node;page.replaceChildren();
  const keep=attempt(async()=>{
    if(!tab.dirty)return;
    const r=await call('save',{object:o,...(o['@id']&&{lastChange:before})});
    const old=tab.key;tab.id=r.id;tab.key=tab.kind+'|'+r.id;tab.dirty=false;tab.rename(r.object.name);
    toast(L('Saved','已保存'),{label:L('Undo','撤销'),run:attempt(async()=>{await call('undo',{batch:r.batch});await refresh();if(old===tab.key)tab.load();else dropTabs(t=>t===tab);reloadTabs(tab);})});
    tab.choices=r.choices;await refresh();await tab.load();tab.choices=null;reloadTabs(tab);
  });
  tab.save=keep;
  const saveButton=button(L('Save','保存'),keep,'primary',{disabled:!tab.dirty});
  const touch=()=>{tab.changed();saveButton.disabled=false;};
  const remove=attempt(async()=>{
    if(!await ask(L('Delete','删除'),L('Delete "'+o.name+'"? You can undo this in the history.','删除「'+o.name+'」？可在修改记录中撤销。'),L('Delete','删除')))return;
    await call('remove',{type:tab.kind,id:o['@id']});tab.dirty=false;await close(tab);await refresh();reloadTabs();
  });
  const name=E('input',{class:'title',value:o.name||'',placeholder:L('Name','名称'),maxLength:255,'aria-label':L('Name','名称'),oninput:e=>{o.name=e.target.value;touch();}});
  const actions=E('div','actions');
  page.append(E('div','page-head',name,actions));
  const text=(label,key,area)=>field(label,E(area?'textarea':'input',{value:o[key]||'',oninput:e=>{o[key]=e.target.value;touch();}}));
  const copy=attempt(async()=>{
    if(tab.dirty)throw Error(L('Save the changes first','请先保存修改'));
    const r=await call('copy',{type:tab.kind,id:o['@id']});await refresh();open(tab.kind,r.id,r.name);
  });
  const model=o['@id']&&['Process','ProductSystem'].includes(tab.kind),calculate=()=>open('calculation','',()=>L('Calculation','计算'),{key:Date.now(),target:{type:tab.kind,id:o['@id'],name:o.name}});
  const further=!o['@id']?[]:[...(model?[{label:L('Balance','元素平衡'),icon:'balance',run:()=>open('balance',o['@id'],()=>L('Balance: ','元素平衡：')+o.name,{type:tab.kind})},{label:L('Optimise','优化'),icon:'optimise',run:()=>open('optimise',o['@id'],()=>L('Optimise: ','优化：')+o.name,{type:tab.kind})}]:[]),{label:L('Copy','复制'),icon:'copy',run:copy}];
  actions.append(...[further.length>0&&menu(L('More','更多'),[...further,{label:L('Delete','删除'),icon:'trash',run:remove,danger:true}]),model&&button(L('Calculate','计算'),calculate),saveButton].filter(Boolean));
  // The same actions for the search with Ctrl+K. Deleting is left out: it should not be one wrong Enter away.
  tab.commands=()=>[{label:L('Save','保存'),icon:'save',run:keep,off:!tab.dirty},...(model?[{label:L('Calculate','计算'),icon:'calculate',run:calculate}]:[]),...further];
  const place=['Process','Flow'].includes(tab.kind);
  if(tab.kind!=='ProductSystem')page.append(E('div','grid2',folderField(o,tab.kind,touch),place?refField(L('Location','地点'),o,'location','Location',touch):null));
  if(tab.kind==='Flow')flowFields(page,o,touch,loaded,tab);
  if(tab.kind==='Process')processFields(page,o,touch,loaded,tab);
  records[tab.kind]?.(page,o,touch,loaded,tab);
  if(tab.kind==='Project')projectPage(page,o,touch,loaded,tab);
  if(tab.kind==='ProductSystem')systemFields(page,o,touch,tab);
  if(tab.kind==='Parameter')parameterFields(page,o,touch);
  page.append(text(L('Description','说明'),'description',true),section(tab,'more',L('More','更多'),(o.tags||[]).join(', '),()=>moreFields(o,touch,tab)));
}
const folders=new Map();
export function folderField(o,type,touch){
  const id='folders-'+type,list=E('datalist',{id});
  const input=line(o,'category',touch,{list:id,placeholder:L('Folder/Subfolder','文件夹/子文件夹'),onfocus:attempt(async()=>{
    if(!folders.has(type))folders.set(type,call('folders',{type}).finally(()=>setTimeout(()=>folders.delete(type),2000)));
    list.replaceChildren(...(await folders.get(type)).map(value=>E('option',{value})));})});
  return field(L('Category','分类'),E('span',{},input,list));
}
function moreFields(o,touch,tab){
  const props=E('div',{}),used=E('div','links');
  const paint=()=>{
    const all=o.otherProperties||{},set=(k,v)=>{(o.otherProperties??={})[k]=v;touch();};
    props.replaceChildren(head(L('Additional properties','附加属性'),Object.keys(all).length,button(labelled('plus',L('Property','属性')),()=>{let i=1;while('property'+i in all)i++;set('property'+i,'');paint();},'small')),
      grid([L('Name','名称'),L('Value','值'),''],Object.entries(all).map(([k,v])=>{let key=k;return E('tr',{},E('td',{},E('input',{value:k,'aria-label':L('Name','名称'),onchange:e=>{const n=e.target.value.trim();if(!n||n!==key&&n in o.otherProperties){e.target.value=key;return;}
        o.otherProperties=Object.fromEntries(Object.entries(o.otherProperties).map(([a,b])=>[a===key?n:a,b]));key=n;touch();}})),
        E('td',{},E('input',{value:typeof v==='string'?v:JSON.stringify(v),'aria-label':L('Value','值'),oninput:e=>{let x=e.target.value;if(typeof v!=='string')try{x=JSON.parse(x);}catch{}set(key,x);}})),
        E('td',{},removeButton(k,()=>{delete o.otherProperties[key];if(!Object.keys(o.otherProperties).length)delete o.otherProperties;touch();paint();})));}))||'');
  };paint();
  return [E('div','grid2',field(L('Tags, separated by commas','标签，用逗号分隔'),E('input',{value:(o.tags||[]).join(', '),oninput:e=>{const t=e.target.value.split(/[,，]/).map(x=>x.trim()).filter(Boolean);if(t.length)o.tags=t;else delete o.tags;touch();}})),
      textField(L('Version','版本'),o,'version',touch,{placeholder:'01.00.000'})),
    o['@id']&&E('p','note','ID '+o['@id']+(o.lastChange?' · '+L('last change ','最近修改 ')+new Date(o.lastChange).toLocaleString():'')+(o.library?' · '+L('library ','库 ')+o.library:'')),props,
    o['@id']&&head(L('Where it is used','使用位置'),undefined,button(L('Find','查找'),attempt(async e=>{
      const b=e.target;b.disabled=true;
      try{const rows=await call('usage',{type:tab.kind,id:o['@id']});
        used.replaceChildren(...rows.length?rows.map(r=>button(r.name+' · '+kindName(r.type),()=>open(r.type,r.id,r.name),'link')):[E('p','note',L('Not used anywhere','未被使用'))],...(rows.length===200?[E('p','note',L('Only the first 200 are listed','仅列出前 200 个'))]:[]));
      }finally{b.disabled=false;}
    }),'small')),used];
}
function blank(type,preset={}){
  const o={'@type':type,name:'',category:'',description:''};
  if(type==='Process')Object.assign(o,{processType:'UNIT_PROCESS',defaultAllocationMethod:'NO_ALLOCATION',exchanges:[],parameters:[]});
  if(type==='Flow')Object.assign(o,{flowType:'PRODUCT_FLOW',flowProperties:[]});
  if(type==='Parameter')Object.assign(o,{parameterScope:'GLOBAL_SCOPE',isInputParameter:true,value:0});
  return Object.assign(o,structuredClone(blanks[type]||{}),preset);
}
function flowFields(page,o,touch,{providers=[],usedBy=[]},tab){
  const table=E('div',{});
  const add=()=>picker('FlowProperty',L('Flow property','流属性'),r=>{
    if(o.flowProperties.some(p=>p.flowProperty['@id']===r.id))return;
    o.flowProperties.push({'@type':'FlowPropertyFactor',flowProperty:plain('FlowProperty',r),conversionFactor:1,...(!o.flowProperties.length&&{isRefFlowProperty:true})});touch();paint();});
  // Another reference property changes the meaning of all factors, so they are converted.
  const main=p=>{const by=p.conversionFactor;if(!(by>0))return;for(const x of o.flowProperties){x.conversionFactor=x===p?1:+(x.conversionFactor/by).toPrecision(15);delete x.isRefFlowProperty;}p.isRefFlowProperty=true;touch();paint();};
  const paint=()=>{
    const ref=o.flowProperties.find(p=>p.isRefFlowProperty)?.flowProperty.name;
    table.replaceChildren(head(L('Flow properties','流属性'),o.flowProperties.length,button(labelled('plus',L('Property','属性')),add,'small')),
      grid(['',L('Property','属性'),L('Conversion factor','换算系数'),''],o.flowProperties.map(p=>E('tr',{class:p.isRefFlowProperty?'ref':''},
        E('td',{},E('button',{type:'button',class:'star','aria-pressed':String(!!p.isRefFlowProperty),title:L('Reference property','参考流属性'),onclick:()=>main(p)},p.isRefFlowProperty?'★':'☆')),
        E('td',{},button(p.flowProperty.name,()=>open('FlowProperty',p.flowProperty['@id'],p.flowProperty.name),'link')),
        E('td',{},numeric(p,'conversionFactor',touch,{disabled:!!p.isRefFlowProperty,'aria-label':L('Conversion factor of ','换算系数：')+p.flowProperty.name})),
        E('td',{},p.isRefFlowProperty?null:removeButton(p.flowProperty.name,()=>{o.flowProperties.splice(o.flowProperties.indexOf(p),1);touch();paint();})))),'narrow3')||E('p','note',L('A flow needs a reference property, such as mass.','流需要一个参考流属性，例如质量。')),
      o.flowProperties.length>1?E('p','note',L('How much of each property belongs to one reference unit of '+ref+'.','一个「'+ref+'」参考单位对应的各属性数量。')):'');
  };paint();
  const details=E('div',{}),drawDetails=()=>details.replaceChildren(E('div','grid3',textField(L('CAS number','CAS 号'),o,'cas',touch),textField(L('Chemical formula','化学式'),o,'formula',touch),textField(L('Synonyms, separated by ;','同义词，用 ; 分隔'),o,'synonyms',touch)));drawDetails();
  const look=button(L('Look up in PubChem','在 PubChem 查询'),attempt(async()=>{
    const q=o.cas||o.name;if(!q)throw Error(L('Give a name or a CAS number first','请先填写名称或 CAS 号'));
    if(!await ask('PubChem',L('Send "'+q+'" to PubChem, a public database in the USA?','将「'+q+'」发送到美国公共数据库 PubChem？'),L('Look up','查询')))return;
    look.disabled=true;
    try{
      const r=await call('pubchem',{query:q}),had=(o.synonyms||'').split(';').map(s=>s.trim()).filter(Boolean),names=[...new Set([...had,r.iupac,...r.synonyms].filter(n=>n&&n.toLowerCase()!==o.name.toLowerCase()))];
      if(!await ask(L('Use this compound?','采用此化合物？'),[r.synonyms[0]||r.iupac,r.formula,r.cas&&'CAS '+r.cas,r.weight&&r.weight+' g/mol','PubChem CID '+r.cid].filter(Boolean).join(' · '),L('Fill in empty fields','填入空白字段')))return;
      o.cas||=r.cas;o.formula||=r.formula;o.synonyms=names.join('; ');if(r.inchikey)(o.otherProperties??={})['InChI-Key']??=r.inchikey;drawDetails();touch();
    }finally{look.disabled=false;}
  }),'small');
  page.append(E('div','grid2',field(L('Type','类型'),select(Object.entries(flowTypes).map(([k,t])=>[k,two(t)]),o.flowType,e=>{o.flowType=e.target.value;touch();})),check(L('Infrastructure','基础设施'),o,'isInfrastructureFlow',touch)),table,head(L('Substance','物质'),undefined,look),details,compositionSection(o,touch,tab));
  const list=(title,rows)=>rows.length?[E('h3',{},title),E('div','links',rows.map(r=>button([r.name,r.location].filter(Boolean).join(' · '),()=>open(r.type||'Process',r.id,r.name),'link')))]:[];
  page.append(...list(L('Supplied by','供应过程'),providers),...list(L('Used by','被引用'),usedBy.filter(u=>['Process'].includes(u.type))));
}
function systemFields(page,o,touch,tab){
  const unit=E('span','unit',o.targetUnit?.name||'');
  const amount=E('input',{type:'number',step:'any',min:0,value:o.targetAmount??'',oninput:e=>{o.targetAmount=+e.target.value;touch();paint();}});
  const process=button(o.refProcess?.name||L('Choose…','选择…'),()=>picker('Process',L('Reference process','参考过程'),attempt(async r=>{
    const {object:p}=await call('get',{type:'Process',id:r.id}),e=p.exchanges.find(e=>e.isQuantitativeReference);
    if(!e)throw Error(L('This process has no reference flow','该过程没有参考流'));
    Object.assign(o,{refProcess:plain('Process',p),refExchange:{internalId:e.internalId},targetAmount:e.amount,targetUnit:e.unit,targetFlowProperty:e.flowProperty,processes:[plain('Process',p)],processLinks:[],linking:'lock'});delete o.linksDigest;
    if(!o.name){o.name=p.name;page.querySelector('.title').value=p.name;}
    paint();process.textContent=p.name;amount.value=e.amount;unit.textContent=e.unit.name;touch();drawChain();
  })),'pickfield');
  const chain=E('div',{}),drawChain=()=>chain.replaceChildren(modelSection(o,touch,tab));
  const note=E('div','links-note'),said=E('div',{});
  // A new system needs its settings first. Afterwards the diagram has the room.
  if(!o.refProcess)(tab.opened??=new Set()).add('settings');
  const settings=section(tab,'settings',L('Settings','设置'),'',()=>[E('div','grid2',field(L('Reference process','参考过程'),process),field(L('Functional amount','功能量'),E('div','row',amount,unit))),E('div','grid2',folderField(o,tab.kind,touch)),note]);
  const paint=()=>{
    const links=o.processLinks?.length,again=()=>{Object.assign(o,{linking:'lock',processLinks:[],processes:[o.refProcess]});tab.model=null;touch();paint();drawChain();};
    const mode=o.linking==='given'?'given':o.linking==='lock'||o.linksDigest?'lock':'auto';
    const explain={lock:['When you save, the suppliers are chosen once and kept. Later changes elsewhere in the database do not alter the supply chain unnoticed.','保存时选定供应过程并固定下来。之后数据库中的其他改动不会悄悄改变供应链。'],
      auto:['Suppliers are chosen anew at every calculation, from the provider set in each process.','每次计算时都按各过程指定的供应过程重新选择。'],given:['This system has no links. Only the reference process itself is calculated, as in openLCA.','该系统没有链接，只计算参考过程本身，与 openLCA 相同。']};
    settings.note([o.refProcess?.name,Number.isFinite(o.targetAmount)&&number(o.targetAmount)+' '+(o.targetUnit?.name||''),links||o.processes?.length>1?L((links||0)+' fixed links',(links||0)+' 条固定链接'):mode==='given'?L('no suppliers: only the reference process is calculated','不链接：只计算参考过程本身'):mode==='auto'?L('suppliers chosen at every calculation','每次计算时选择供应过程'):L('suppliers fixed when saved','保存时固定供应过程')].filter(Boolean).join(' · '));
    note.replaceChildren(...links||o.processes?.length>1?[E('p','note',L((links||0)+' fixed links between '+o.processes.length+' processes. Only these links are used.',(links||0)+' 条固定链接，'+o.processes.length+' 个过程。计算只用这些链接。')),button(L('Choose suppliers again','重新选择供应过程'),again,'small')]:
      [field(L('Suppliers','供应过程'),select([['lock',L('Fixed when saved','保存时固定')],['auto',L('Chosen at every calculation','每次计算时选择')],['given',L('No suppliers','不链接')]],mode,e=>{o.linking=e.target.value;delete o.linksDigest;touch();paint();drawChain();})),E('p','note',two(explain[mode]))]);
    // What went wrong with the suppliers is said on the page itself, not inside the folded settings.
    const c=tab.choices;said.replaceChildren();if(!c)return;
    if(c.error)said.append(E('p','finding warning',L('The suppliers could not be fixed: ','无法固定供应过程：')+say(c.error)));
    else if(!c.stored)said.append(E('p','finding note',L('This supply chain has '+c.links.toLocaleString()+' links, too many to store in the system. A calculation will tell you if it has changed since now.','该供应链有 '+c.links.toLocaleString()+' 条链接，过多而无法存入系统。若之后发生变化，计算时会提示。')));
    said.append(...c.warnings.slice(0,30).map(w=>E('div','finding warning',say(w.text)+(w.count>1?' ('+w.count+'×)':''))),...(c.warnings.length>30?[E('p','note',L('and '+(c.warnings.length-30)+' more','另有 '+(c.warnings.length-30)+' 条'))]:[]));
  };paint();drawChain();
  page.append(...o.refProcess?[said,chain,settings]:[settings,said,chain],parameterSets(o,touch,tab));
}
function parameterFields(page,o,touch){
  const value=numeric(o,'value',touch,{disabled:o.isInputParameter===false}),unsure=uncertaintyFields(o,()=>o.value);
  const paint=()=>{value.disabled=o.isInputParameter===false;unsure.hidden=value.disabled;};
  unsure.addEventListener('input',touch);unsure.addEventListener('change',touch);paint();
  page.append(E('div','grid2',field(L('Value','数值'),value),
    field(L('Formula (replaces the value)','公式（代替数值）'),E('input',{value:o.isInputParameter===false?o.formula||'':'',oninput:e=>{o.formula=e.target.value.trim();o.isInputParameter=!o.formula;if(!o.formula)delete o.formula;else delete o.uncertainty;paint();touch();}}))),unsure);
}
