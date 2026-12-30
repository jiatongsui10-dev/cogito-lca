import {L,E,call,button,field,select,number,toast,attempt,ask,picker,flowTypes,two,say,csv,save,mark as labelled} from './ui.js';
import {flash} from './motion.js';
import {open,close,refresh,reloadTabs,dropTabs,askAssistant} from './app.js';

const plain=(type,o)=>({'@type':type,'@id':o.id||o['@id'],name:o.name});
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
  const remove=o['@id']&&tab.kind!=='ImpactMethod'&&button(L('Delete','删除'),attempt(async()=>{
    if(!await ask(L('Delete','删除'),L('Delete "'+o.name+'"? You can undo this in the history.','删除「'+o.name+'」？可在修改记录中撤销。'),L('Delete','删除')))return;
    await call('remove',{type:tab.kind,id:o['@id']});tab.dirty=false;await close(tab);await refresh();reloadTabs();
  }));
  const name=E('input',{class:'title',value:o.name||'',placeholder:L('Name','名称'),maxLength:255,'aria-label':L('Name','名称'),oninput:e=>{o.name=e.target.value;touch();}});
  const actions=E('div','actions');
  page.append(E('div','page-head',name,actions));
  const text=(label,key,area)=>field(label,E(area?'textarea':'input',{value:o[key]||'',oninput:e=>{o[key]=e.target.value;touch();}}));
  if(tab.kind==='ImpactMethod'){name.readOnly=true;methodView(page,o);return;}
  actions.append(...[...(o['@id']&&['Process','ProductSystem'].includes(tab.kind)?[button(L('Calculate','计算'),()=>open('calculation','',()=>L('Calculation','计算'),{key:Date.now(),target:{type:tab.kind,id:o['@id'],name:o.name}}))]:[]),remove,saveButton].filter(Boolean));
  page.append(E('div','grid2',text(L('Category','分类'),'category'),tab.kind==='Process'?placeField(o,touch):null));
  if(tab.kind==='Flow')flowFields(page,o,touch,loaded);
  if(tab.kind==='Process')processFields(page,o,touch,loaded,tab);
  if(tab.kind==='ProductSystem')systemFields(page,o,touch,tab);
  if(tab.kind==='Parameter')parameterFields(page,o,touch);
  page.append(text(L('Description','说明'),'description',true));
}
function blank(type,preset={}){
  const o={'@type':type,name:'',category:'',description:''};
  if(type==='Process')Object.assign(o,{processType:'UNIT_PROCESS',defaultAllocationMethod:'NO_ALLOCATION',exchanges:[],parameters:[]});
  if(type==='Flow')Object.assign(o,{flowType:'PRODUCT_FLOW',flowProperties:[]});
  if(type==='Parameter')Object.assign(o,{parameterScope:'GLOBAL_SCOPE',isInputParameter:true,value:0});
  return Object.assign(o,preset);
}
function placeField(o,touch){
  const b=button(o.location?.name||L('Choose…','选择…'),()=>picker('Location',L('Location','地点'),r=>{o.location=plain('Location',r);b.textContent=r.name;touch();}),'pickfield');
  return field(L('Location','地点'),b);
}
function flowFields(page,o,touch,{providers=[],usedBy=[]}){
  const main=o.flowProperties.find(p=>p.isRefFlowProperty);
  const property=button(main?.flowProperty.name||L('Choose…','选择…'),()=>picker('FlowProperty',L('Reference property','参考流属性'),r=>{
    for(const p of o.flowProperties)p.isRefFlowProperty=false;
    o.flowProperties=[{flowProperty:plain('FlowProperty',r),isRefFlowProperty:true,conversionFactor:1}];property.textContent=r.name;touch();}),'pickfield',{disabled:!!o['@id']&&!!main});
  page.append(E('div','grid2',field(L('Type','类型'),select(Object.entries(flowTypes).map(([k,t])=>[k,two(t)]),o.flowType,e=>{o.flowType=e.target.value;touch();})),field(L('Reference property','参考流属性'),property)));
  const list=(title,rows)=>rows.length?[E('h3',{},title),E('div','links',rows.map(r=>button([r.name,r.location].filter(Boolean).join(' · '),()=>open(r.type||'Process',r.id,r.name),'link')))]:[];
  page.append(...list(L('Supplied by','供应过程'),providers),...list(L('Used by','被引用'),usedBy.filter(u=>['Process'].includes(u.type))));
}
function systemFields(page,o,touch,tab){
  const unit=E('span','unit',o.targetUnit?.name||'');
  const amount=E('input',{type:'number',step:'any',min:0,value:o.targetAmount??'',oninput:e=>{o.targetAmount=+e.target.value;touch();}});
  const process=button(o.refProcess?.name||L('Choose…','选择…'),()=>picker('Process',L('Reference process','参考过程'),attempt(async r=>{
    const {object:p}=await call('get',{type:'Process',id:r.id}),e=p.exchanges.find(e=>e.isQuantitativeReference);
    if(!e)throw Error(L('This process has no reference flow','该过程没有参考流'));
    Object.assign(o,{refProcess:plain('Process',p),refExchange:{internalId:e.internalId},targetAmount:e.amount,targetUnit:e.unit,targetFlowProperty:e.flowProperty,processes:[plain('Process',p)],processLinks:[],linking:'lock'});delete o.linksDigest;
    if(!o.name){o.name=p.name;page.querySelector('.title').value=p.name;}
    paint();process.textContent=p.name;amount.value=e.amount;unit.textContent=e.unit.name;touch();
  })),'pickfield');
  const note=E('div','links-note'),paint=()=>{
    const links=o.processLinks?.length,again=()=>{Object.assign(o,{linking:'lock',processLinks:[],processes:[o.refProcess]});touch();paint();};
    const mode=o.linking==='given'?'given':o.linking==='lock'||o.linksDigest?'lock':'auto';
    const explain={lock:['When you save, the suppliers are chosen once and kept. Later changes elsewhere in the database do not alter the supply chain unnoticed.','保存时选定供应过程并固定下来。之后数据库中的其他改动不会悄悄改变供应链。'],
      auto:['Suppliers are chosen anew at every calculation, from the provider set in each process.','每次计算时都按各过程指定的供应过程重新选择。'],given:['This system has no links. Only the reference process itself is calculated, as in openLCA.','该系统没有链接，只计算参考过程本身，与 openLCA 相同。']};
    note.replaceChildren(...links||o.processes?.length>1?[E('p','note',L((links||0)+' fixed links between '+o.processes.length+' processes. Only these links are used.',(links||0)+' 条固定链接，'+o.processes.length+' 个过程。计算只用这些链接。')),button(L('Choose suppliers again','重新选择供应过程'),again,'small')]:
      [field(L('Suppliers','供应过程'),select([['lock',L('Fixed when saved','保存时固定')],['auto',L('Chosen at every calculation','每次计算时选择')],['given',L('No suppliers','不链接')]],mode,e=>{o.linking=e.target.value;delete o.linksDigest;touch();paint();})),E('p','note',two(explain[mode]))]);
    const c=tab.choices;if(!c)return;
    if(c.error)note.append(E('p','finding warning',L('The suppliers could not be fixed: ','无法固定供应过程：')+say(c.error)));
    else if(!c.stored)note.append(E('p','finding note',L('This supply chain has '+c.links.toLocaleString()+' links, too many to store in the system. A calculation will tell you if it has changed since now.','该供应链有 '+c.links.toLocaleString()+' 条链接，过多而无法存入系统。若之后发生变化，计算时会提示。')));
    note.append(...c.warnings.slice(0,30).map(w=>E('div','finding warning',say(w.text)+(w.count>1?' ('+w.count+'×)':''))),...(c.warnings.length>30?[E('p','note',L('and '+(c.warnings.length-30)+' more','另有 '+(c.warnings.length-30)+' 条'))]:[]));
  };paint();
  page.append(E('div','grid2',field(L('Reference process','参考过程'),process),field(L('Functional amount','功能量'),E('div','row',amount,unit))),note);
}
function parameterFields(page,o,touch){
  page.append(E('div','grid2',field(L('Value','数值'),E('input',{type:'number',step:'any',value:o.value??0,disabled:o.isInputParameter===false,oninput:e=>{o.value=+e.target.value;touch();}})),
    field(L('Formula (replaces the value)','公式（代替数值）'),E('input',{value:o.isInputParameter===false?o.formula||'':'',onchange:e=>{o.formula=e.target.value.trim();o.isInputParameter=!o.formula;if(!o.formula)delete o.formula;page.querySelector('input[type=number]').disabled=!o.isInputParameter;touch();}}))));
}
function methodView(page,o){
  if(o.description)page.append(E('p','lead',o.description));
  page.append(E('table',{},E('thead',{},E('tr',{},E('th',{},L('Impact category','影响类别')),E('th',{},L('Unit','单位')),E('th',{},''))),E('tbody',{},(o.impactCategories||[]).map(c=>{
    const row=E('tr',{},E('td',{},c.name),E('td',{},c.refUnit||''),E('td',{},button(L('Factors','因子'),attempt(async()=>{
      if(row.nextSibling?.classList.contains('detail')){row.nextSibling.remove();return;}
      const {object}=await call('get',{type:'ImpactCategory',id:c['@id']}),list=object.impactFactors||[];
      row.after(E('tr','detail',E('td',{colSpan:3},E('small',{},L(list.length+' factors',list.length+' 个因子')),E('table',{},E('tbody',{},list.slice(0,300).map(f=>E('tr',{},E('td',{},f.flow?.name),E('td','num',number(f.value)),E('td',{},object.refUnit+' / '+(f.unit?.name||'')),E('td',{},f.location?.name||''))))))));
    }),'small')));return row;
  }))));
}
const allocationNames={NO_ALLOCATION:['None','不分配'],PHYSICAL_ALLOCATION:['Physical','物理'],ECONOMIC_ALLOCATION:['Economic','经济'],CAUSAL_ALLOCATION:['Causal','因果']};
function processFields(page,o,touch,{flows,review},tab){
  o.exchanges??=[];o.parameters??=[];
  const units=new Map(),isCredit=e=>e.isAvoidedProduct,type=e=>e.flow.flowType||flows[e.flow['@id']];
  const supply=e=>!isCredit(e)&&(type(e)==='PRODUCT_FLOW'&&!e.isInput||type(e)==='WASTE_FLOW'&&e.isInput);
  const box=E('div','exchanges'),checks=E('div','checks');
  let timer;
  // Formula results are recalculated by the service while typing.
  const settle=()=>{clearTimeout(timer);timer=setTimeout(async()=>{
    if(!o.exchanges.some(e=>e.amountFormula)&&!o.parameters.some(p=>p.formula)){checks.querySelector('.formula')?.remove();return;}
    try{
      const r=await call('preview',{object:o});
      for(const e of o.exchanges)if(e.amountFormula){e.amount=r.amounts[e.internalId];const el=box.querySelector('[data-value="'+e.internalId+'"]');if(el)el.textContent='= '+number(e.amount);}
      checks.querySelector('.formula')?.remove();
    }catch(e){checks.querySelector('.formula')?.remove();checks.prepend(E('p','finding error formula',e.message));}
  },250);};
  const mark=()=>{touch();settle();};
  const load=async(e,sel)=>{
    const id=e.flow['@id'];
    if(!units.has(id))units.set(id,call('units',{flow:id}));
    const list=await units.get(id).catch(()=>[]);
    if(!list.length)return;
    sel.replaceChildren(...list.map((u,i)=>E('option',{value:i},u.unit.name)));
    let i=list.findIndex(u=>u.unit['@id']===e.unit?.['@id']&&u.flowProperty['@id']===e.flowProperty?.['@id']);
    if(i<0){i=Math.max(0,list.findIndex(u=>u.reference));e.unit=list[i].unit;e.flowProperty=list[i].flowProperty;}
    sel.value=i;sel.onchange=()=>{const u=list[+sel.value];e.unit=u.unit;e.flowProperty=u.flowProperty;mark();};
  };
  function row(e){
    const amount=E('input',{value:e.amountFormula||String(e.amount??''),'aria-label':L('Amount or formula','数量或公式'),title:L('A number, or a formula with parameters','数字，或含参数的公式'),oninput:ev=>{
      const v=ev.target.value.trim(),n=Number(v);
      if(v&&Number.isFinite(n)){e.amount=n;delete e.amountFormula;shown.textContent='';}else{e.amountFormula=v;if(!v){delete e.amountFormula;e.amount=0;}}
      mark();}});
    const shown=E('small',{'data-value':e.internalId},e.amountFormula?'= '+number(e.amount):''),unit=E('select',{'aria-label':L('Unit','单位')},E('option',{},e.unit?.name||''));
    load(e,unit);
    const linked=type(e)!=='ELEMENTARY_FLOW'&&!supply(e);
    const provider=linked?button(e.defaultProvider?.name||L('Automatic','自动'),attempt(async()=>{
      const list=await call('providers',{flow:e.flow['@id']}),ids=new Set(list.map(p=>p.id));
      if(!list.length)throw Error(L('Nothing in this database supplies this flow','数据库中没有供应该流的过程'));
      picker('Process',L('Provider of ','供应过程：')+e.flow.name,r=>{e.defaultProvider=plain('Process',r);provider.textContent=r.name;mark();},{filter:r=>ids.has(r.id)});
    }),'pickfield'+(e.defaultProvider?'':' faded')):E('span','faded',supply(e)?'':'—');
    const canRef=supply(e);
    return E('tr',{class:e.isQuantitativeReference?'ref':''},
      E('td',{},canRef?E('button',{type:'button',class:'star','aria-pressed':String(!!e.isQuantitativeReference),title:L('Quantitative reference','定量参考流'),onclick:()=>{for(const x of o.exchanges)delete x.isQuantitativeReference;e.isQuantitativeReference=true;mark();paint();}},e.isQuantitativeReference?'★':'☆'):null),
      E('td',{},button(e.flow.name,()=>open('Flow',e.flow['@id'],e.flow.name),'link'),E('small',{},[two(flowTypes[type(e)]),isCredit(e)&&L('credit','抵扣')].filter(Boolean).join(' · '))),
      E('td','amount',amount,shown),E('td',{},unit),E('td',{},provider),
      E('td',{},E('input',{value:e.description||'',placeholder:L('Source or note','来源或备注'),oninput:ev=>{e.description=ev.target.value;touch();}})),
      E('td',{},button('×',()=>{o.exchanges.splice(o.exchanges.indexOf(e),1);mark();paint();},'icon',{'aria-label':L('Remove ','移除 ')+e.flow.name})));
  }
  const add=side=>picker('Flow',side==='in'?L('Add an input','添加输入'):side==='out'?L('Add an output','添加输出'):L('Add a credit for a substituted product','添加替代产品抵扣'),r=>{
    o.lastInternalId=Math.max(o.lastInternalId||0,0,...o.exchanges.map(e=>e.internalId||0))+1;
    const e={internalId:o.lastInternalId,isInput:side==='in',amount:1,flow:{...plain('Flow',r),flowType:r.flowType}};
    if(side==='credit'){e.isAvoidedProduct=true;e.isInput=r.flowType==='PRODUCT_FLOW';}
    if(!o.exchanges.some(x=>x.isQuantitativeReference)&&supply(e))e.isQuantitativeReference=true;
    o.exchanges.push(e);mark();paint();const added=box.querySelector('[data-value="'+e.internalId+'"]')?.closest('tr');if(added){added.scrollIntoView({block:'nearest'});added.querySelector('.amount input').select();flash(added);}
  },{filter:r=>side!=='credit'||r.flowType!=='ELEMENTARY_FLOW'});
  function group(title,list,buttons){
    return E('section',{},E('div','group-head',E('h3',{},title,E('small',{},list.length)),buttons),list.length?E('table','grid',E('thead',{},E('tr',{},['',L('Flow','流'),L('Amount','数量'),L('Unit','单位'),L('Provider','供应过程'),L('Source or note','来源或备注'),''].map(t=>E('th',{},t)))),E('tbody',{},list.map(row))):null);
  }
  const sorted=list=>list.slice().sort((a,b)=>!!b.isQuantitativeReference-!!a.isQuantitativeReference);
  function paint(){
    box.replaceChildren(group(L('Inputs','输入'),sorted(o.exchanges.filter(e=>e.isInput&&!isCredit(e))),button(labelled('plus',L('Input','输入')),()=>add('in'),'small')),
      group(L('Outputs and credits','输出与抵扣'),sorted(o.exchanges.filter(e=>!e.isInput||isCredit(e))),E('span','row',button(labelled('plus',L('Output','输出')),()=>add('out'),'small'),button(labelled('plus',L('Credit','抵扣')),()=>add('credit'),'small'))));
    paintAllocation();
  }
  const allocation=E('div',{});
  function paintAllocation(){
    const made=new Map(o.exchanges.filter(supply).map(e=>[e.flow['@id'],e.flow.name]));
    if(made.size<2){allocation.replaceChildren();return;}
    const kind=o.defaultAllocationMethod||'NO_ALLOCATION';o.allocationFactors??=[];
    const factor=id=>o.allocationFactors.find(f=>f.allocationType===kind&&f.product?.['@id']===id);
    allocation.replaceChildren(E('h3',{},L('Allocation','分配')),field(L('Method','方法'),select(Object.entries(allocationNames).map(([k,t])=>[k,two(t)]),kind,e=>{o.defaultAllocationMethod=e.target.value;touch();paintAllocation();})),
      ...(['PHYSICAL_ALLOCATION','ECONOMIC_ALLOCATION'].includes(kind)?[...made].map(([id,n])=>field(n,E('input',{type:'number',step:'any',min:0,max:1,value:factor(id)?.value??'',placeholder:L('Share between 0 and 1','0 到 1 之间的份额'),oninput:e=>{
        let f=factor(id);if(!f)o.allocationFactors.push(f={allocationType:kind,product:{'@type':'Flow','@id':id,name:n}});f.value=+e.target.value;touch();}}))):[]));
  }
  const params=E('div',{});
  function paintParams(){
    params.replaceChildren(E('div','group-head',E('h3',{},L('Parameters','参数'),E('small',{},o.parameters.length)),button(labelled('plus',L('Parameter','参数')),()=>{o.parameters.push({'@type':'Parameter','@id':crypto.randomUUID(),name:'p'+(o.parameters.length+1),value:1,isInputParameter:true,parameterScope:'PROCESS_SCOPE',version:'01.00.000'});mark();paintParams();},'small')),
      o.parameters.length?E('table','grid',E('thead',{},E('tr',{},[L('Name','名称'),L('Value or formula','数值或公式'),L('Description','说明'),''].map(t=>E('th',{},t)))),E('tbody',{},o.parameters.map(p=>E('tr',{},
        E('td',{},E('input',{value:p.name,oninput:e=>{p.name=e.target.value.trim();mark();}})),
        E('td',{},E('input',{value:p.isInputParameter===false?p.formula:String(p.value),oninput:e=>{const v=e.target.value.trim(),n=Number(v);if(v&&Number.isFinite(n)){p.value=n;p.isInputParameter=true;delete p.formula;}else{p.formula=v;p.isInputParameter=false;}mark();}})),
        E('td',{},E('input',{value:p.description||'',oninput:e=>{p.description=e.target.value;touch();}})),
        E('td',{},button('×',()=>{o.parameters.splice(o.parameters.indexOf(p),1);mark();paintParams();},'icon',{'aria-label':L('Remove ','移除 ')+p.name})))))):'');
  }
  paint();paintParams();
  if(review.length)checks.append(...review.map(f=>E('p','finding '+f.level,say(f.text))));
  page.append(box,params,allocation);
  if(o['@id'])page.append(E('div','group-head',E('h3',{},L('Checks','检查')),E('span','row',button(L('Export table','导出表格'),()=>save(o.name+'.csv',csv([['Side','Flow','Amount','Unit','Provider','Note'],...o.exchanges.map(e=>[isCredit(e)?'credit':e.isInput?'input':'output',e.flow.name,e.amount,e.unit?.name,e.defaultProvider?.name,e.description])])),'small'),
    button(L('Review with the assistant','让助手审查'),()=>askAssistant(L('Review the process "','审查过程「')+o.name+L('". Check completeness, units, providers and plausibility of the amounts, and list what I should verify first.','」：检查完整性、单位、供应过程和数值合理性，并列出应优先核实的项目。')),'small'))),review.length?checks:E('div',{},checks,E('p','note',L('No problems found by the rule-based check.','规则检查未发现问题。'))));
  else page.append(checks);
  tab.describe=()=>({unsaved_edits:tab.dirty});
}
