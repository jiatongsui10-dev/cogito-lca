import {L,E,call,button,field,select,number,toast,attempt,picker,dialog,flowTypes,two,say,csv,save,mark as labelled} from './ui.js';
import {oneClick} from './industry.js';
import {flash} from './motion.js';
import {open,askAssistant} from './app.js';
import {refOf,text,long,numeric,formulaInput,date,word,check,refField,refList,head,grid,removeButton,section,uncertaintyFields,uncertaintyText,parameterTable,sheetKeys,dqSystem,dqFields,dqSpread} from './forms.js';
import {inventoryWizard} from './inventory.js';
import {showEvidence} from './paper.js';

const methods={PHYSICAL_ALLOCATION:['Physical','物理'],ECONOMIC_ALLOCATION:['Economic','经济'],CAUSAL_ALLOCATION:['Causal','因果']};
export function processFields(page,o,touch,{flows,review,places={}},tab){
  o.exchanges??=[];o.parameters??=[];
  const units=new Map(),isCredit=e=>e.isAvoidedProduct,type=e=>e.flow.flowType||flows[e.flow['@id']];
  const supply=e=>!isCredit(e)&&(type(e)==='PRODUCT_FLOW'&&!e.isInput||type(e)==='WASTE_FLOW'&&e.isInput);
  const box=E('div','exchanges'),checks=E('div','checks'),nextId=()=>{o.lastInternalId=Math.max(o.lastInternalId||0,0,...o.exchanges.map(e=>e.internalId||0))+1;return o.lastInternalId;};
  let timer;
  // Formula results are recalculated by the service while typing.
  const settle=()=>{clearTimeout(timer);timer=setTimeout(async()=>{
    if(!o.exchanges.some(e=>e.amountFormula||e.costFormula)&&!o.parameters.some(p=>p.formula)&&!o.allocationFactors?.some(f=>f.formula)){checks.querySelector('.formula')?.remove();return;}
    try{
      const r=await call('preview',{object:o});
      for(const e of o.exchanges)if(e.amountFormula){e.amount=r.amounts[e.internalId];const el=box.querySelector('[data-value="'+e.internalId+'"]');if(el)el.textContent='= '+number(e.amount);}
      o.allocationFactors?.forEach((f,i)=>{if(f.formula)f.value=r.shares[i];});sums();
      checks.querySelector('.formula')?.remove();
    }catch(e){checks.querySelector('.formula')?.remove();checks.prepend(E('p','finding error formula',e.message));}
  },250);};
  const mark=()=>{touch();settle();};
  const unitsOf=id=>{if(!units.has(id))units.set(id,call('units',{flow:id}));return units.get(id);};
  const load=async(e,sel)=>{
    const list=await unitsOf(e.flow['@id']).catch(()=>[]);
    if(!list.length)return;
    sel.replaceChildren(...list.map((u,i)=>E('option',{value:i},u.unit.name)));
    let i=list.findIndex(u=>u.unit['@id']===e.unit?.['@id']&&u.flowProperty['@id']===e.flowProperty?.['@id']);
    if(i<0){i=Math.max(0,list.findIndex(u=>u.reference));e.unit=list[i].unit;e.flowProperty=list[i].flowProperty;}
    sel.value=i;sel.onchange=()=>{const u=list[+sel.value];e.unit=u.unit;e.flowProperty=u.flowProperty;mark();};
  };
  const facts=e=>[uncertaintyText(e.uncertainty)&&'±\u00a0'+L('uncertain','不确定性'),(e.costFormula||Number.isFinite(e.costValue))&&(e.costFormula||number(e.costValue))+' '+(e.currency?.name||''),e.dqEntry,e.location?.name,e.evidence&&L('evidence','有出处')].filter(Boolean).join(' · ');
  function row(e){
    const amount=E('input',{'data-col':'amount',value:e.amountFormula||String(e.amount??''),'aria-label':L('Amount or formula','数量或公式'),title:L('A number, or a formula with parameters','数字，或含参数的公式'),oninput:ev=>{
      const v=ev.target.value.trim(),n=Number(v);
      if(v&&Number.isFinite(n)){e.amount=n;delete e.amountFormula;shown.textContent='';}else{e.amountFormula=v;if(!v){delete e.amountFormula;e.amount=0;}}
      mark();}});
    const shown=E('small',{'data-value':e.internalId},e.amountFormula?'= '+number(e.amount):''),unit=E('select',{'aria-label':L('Unit','单位')},E('option',{},e.unit?.name||''));
    load(e,unit);
    const linked=type(e)!=='ELEMENTARY_FLOW'&&!supply(e);
    const provider=linked?button(e.defaultProvider?.name||L('Automatic','自动'),attempt(async()=>{
      const here=o.location&&(await call('get',{type:'Location',id:o.location['@id']}).catch(()=>null))?.object.code,near=p=>p.location&&p.location===here;
      const list=(await call('providers',{flow:e.flow['@id']})).map(p=>({...p,note:near(p)?L('same location','同一地点'):''})).sort((a,b)=>!!near(b)-!!near(a));
      if(!list.length)throw Error(L('Nothing in this database supplies this flow','数据库中没有供应该流的过程'));
      if(e.defaultProvider)list.unshift({id:'',name:L('Automatic','自动'),note:L('chosen when calculating','计算时选择')});
      picker('Process',L('Provider of ','供应过程：')+e.flow.name,r=>{if(r.id)e.defaultProvider=refOf('Process',r);else delete e.defaultProvider;provider.textContent=r.name;provider.classList.toggle('faded',!r.id);mark();},{rows:list});
    }),'pickfield'+(e.defaultProvider?'':' faded')):E('span','faded',supply(e)?'':'—');
    const more=E('small','facts',facts(e)),canRef=supply(e),place=places[e.flow['@id']];
    // "Product" is the usual case and shows on demand. Waste, credits and the place of an elementary flow say something about the row and stay.
    const usual=type(e)==='PRODUCT_FLOW'&&!isCredit(e),kind=E('small',usual?'quiet':'',type(e)==='ELEMENTARY_FLOW'&&place?place.split('/').slice(-2).join(' / '):[two(flowTypes[type(e)]),isCredit(e)&&L('credit','抵扣')].filter(Boolean).join(' · '));
    return E('tr',{class:e.isQuantitativeReference?'ref':''},
      E('td',{},canRef?E('button',{type:'button',class:'star','aria-pressed':String(!!e.isQuantitativeReference),title:L('Quantitative reference','定量参考流'),onclick:()=>{for(const x of o.exchanges)delete x.isQuantitativeReference;e.isQuantitativeReference=true;mark();paint();}},e.isQuantitativeReference?'★':'☆'):null),
      E('td','flow-cell',E('div',{},E('span',{},button(e.flow.name,()=>open('Flow',e.flow['@id'],e.flow.name),'link'),' ',more),kind)),
      E('td','amount',amount,shown),E('td',{},unit),E('td',{},provider),
      E('td',{},E('input',{'data-col':'note',value:e.description||'','aria-label':L('Note on ','备注：')+e.flow.name,placeholder:L('Source or note','来源或备注'),oninput:ev=>{e.description=ev.target.value;touch();}})),
      E('td',{},button('⋯',()=>detail(e,()=>{more.textContent=facts(e);mark();}),'icon',{'aria-label':L('Details of ','详细信息：')+e.flow.name}),removeButton(e.flow.name,()=>{o.exchanges.splice(o.exchanges.indexOf(e),1);mark();paint();})));
  }
  // Everything about one input or output that does not fit into the table.
  const detail=attempt(async(e,done)=>{
    const keys=['uncertainty','baseUncertainty','costValue','costFormula','currency','dqEntry','location','evidence'],draft=structuredClone(Object.fromEntries(keys.map(k=>[k,e[k]]).filter(x=>x[1]!==undefined&&x[1]!==null)));
    const system=await dqSystem(o.exchangeDqSystem).catch(()=>null),currencies=await call('list',{type:'Currency'}),proof=draft.evidence||{},nothing=()=>{};
    if(!draft.currency&&currencies.length)draft.currency=refOf('Currency',currencies[0]);
    const unsure=uncertaintyFields(draft,e.amount,e.unit?.name),each=E('small',{}),price=formulaInput(draft,'costValue','costFormula',()=>shownPrice()),shownPrice=()=>{each.textContent=Number.isFinite(draft.costValue)&&!draft.costFormula&&e.amount?number(draft.costValue/e.amount)+' '+(draft.currency?.name||'')+' / '+(e.unit?.name||''):'';};shownPrice();
    const spread=E('p','note'),showSpread=()=>{spread.textContent=system?.hasUncertainties&&draft.dqEntry?L('Geometric standard deviation from these scores: ','由评分得到的几何标准差：')+number(dqSpread(system,draft.dqEntry,draft.baseUncertainty)):'';};showSpread();
    const d=dialog(e.flow.name,[
      E('h3',{},L('Uncertainty','不确定性')),unsure,
      E('h3',{},L('Price of the whole amount','全部数量的价格')),currencies.length?E('div','grid2',field(L('Cost or revenue, number or formula','成本或收入，数值或公式'),E('span',{},price,each)),refField(L('Currency','货币'),draft,'currency','Currency',shownPrice,{clear:false})):E('p','note',L('Create a currency first, under "Other data".','请先在「其他数据」中新建货币。')),
      E('h3',{},L('Data quality','数据质量')),system?[dqFields(system,draft,'dqEntry',showSpread),system.hasUncertainties&&E('div','row',field(L('Base uncertainty','基础不确定性'),numeric(draft,'baseUncertainty',showSpread,{placeholder:'1'})),button(L('Use as uncertainty','用作不确定性'),()=>{
        draft.uncertainty={'@type':'Uncertainty',distributionType:'LOG_NORMAL_DISTRIBUTION',geomMean:e.amount,geomSd:+dqSpread(system,draft.dqEntry,draft.baseUncertainty).toPrecision(8)};unsure.repaint();})),spread]:E('p','note',L('Choose a system for inputs and outputs under "Data quality" on the process page.','请在过程页面的「数据质量」中为输入输出选择体系。')),
      E('h3',{},L('Evidence','出处')),E('div','grid3',refField(L('Source','来源'),proof,'source','Source',nothing),text(L('Page','页码'),proof,'page',nothing),text(L('Table or figure','表或图'),proof,'table',nothing)),long(L('Quoted text','原文'),proof,'quote',nothing),
      proof.original&&E('p','note',L('Original value: ','原始数值：')+proof.original.amount+' '+proof.original.unit+(proof.original.factor!==1?' × '+number(proof.original.factor,8):'')+(proof.original.note?' ('+proof.original.note+')':'')),
      e.evidence?.source?.['@id']&&e.evidence.quote&&button(L('Show in the paper','在文献中查看'),()=>{d.close();showEvidence(e.evidence);},'small'),
      check(L('Checked against the source','已与来源核对'),proof,'checked',nothing),
      refField(L('Location of this input or output','此输入或输出的地点'),draft,'location','Location',nothing)
    ].flat(),[button(L('Cancel','取消'),()=>d.close()),button(L('Apply','应用'),()=>{
      if(!proof.checked)delete proof.checked;if(Object.keys(proof).length)draft.evidence=proof;else delete draft.evidence;
      if(draft.costValue===undefined&&!draft.costFormula)delete draft.currency;
      for(const k of keys)if(draft[k]===undefined)delete e[k];else e[k]=draft[k];
      done();d.close();},'primary')]);
    d.classList.add('wide');
  });
  const add=side=>picker('Flow',side==='in'?L('Add an input','添加输入'):side==='out'?L('Add an output','添加输出'):L('Add a credit for a substituted product','添加替代产品抵扣'),r=>{
    const e={internalId:nextId(),isInput:side==='in',amount:1,flow:{...refOf('Flow',r),flowType:r.flowType}};places[r.id]=r.category;
    if(side==='credit'){e.isAvoidedProduct=true;e.isInput=r.flowType==='PRODUCT_FLOW';}
    if(!o.exchanges.some(x=>x.isQuantitativeReference)&&supply(e))e.isQuantitativeReference=true;
    o.exchanges.push(e);mark();paint();const added=box.querySelector('[data-value="'+e.internalId+'"]')?.closest('tr');if(added){added.scrollIntoView({block:'nearest'});added.querySelector('.amount input').select();flash(added);}
  },{filter:r=>side!=='credit'||r.flowType!=='ELEMENTARY_FLOW'});
  // A pasted table or a file becomes rows of this process. They can be removed again in one step until the process is saved.
  const table=data=>inventoryWizard({data,process:o,unitsOf,add(rows){
    const before=o.exchanges.slice(),last=o.lastInternalId;
    for(const {place,...e} of rows){places[e.flow['@id']]=place;const x={internalId:nextId(),...e};if(!o.exchanges.some(y=>y.isQuantitativeReference)&&supply(x))x.isQuantitativeReference=true;o.exchanges.push(x);}
    mark();paint();toast(L(rows.length+' rows added. Save the process to keep them.','已添加 '+rows.length+' 行，保存过程后生效。'),{label:L('Undo','撤销'),run:()=>{o.exchanges=before;if(last===undefined)delete o.lastInternalId;else o.lastInternalId=last;mark();paint();}});
  }});
  function group(title,list,buttons){
    return E('section',{},E('div','group-head',E('h3',{},title,E('small',{},list.length)),buttons),list.length?E('table','grid',E('thead',{},E('tr',{},['',L('Flow','流'),L('Amount','数量'),L('Unit','单位'),L('Provider','供应过程'),L('Source or note','来源或备注'),''].map(t=>E('th',{},t)))),E('tbody',{},list.map(row))):null);
  }
  const sorted=list=>list.slice().sort((a,b)=>!!b.isQuantitativeReference-!!a.isQuantitativeReference);
  function paint(){
    box.replaceChildren(group(L('Inputs','输入'),sorted(o.exchanges.filter(e=>e.isInput&&!isCredit(e))),E('span','row',button(labelled('transfer',L('From a table','从表格导入')),()=>table(''),'small'),button(labelled('plus',L('Input','输入')),()=>add('in'),'small'))),
      group(L('Outputs and credits','输出与抵扣'),sorted(o.exchanges.filter(e=>!e.isInput||isCredit(e))),E('span','row',button(labelled('plus',L('Output','输出')),()=>add('out'),'small'),button(labelled('plus',L('Credit','抵扣')),()=>add('credit'),'small'))));
    paintAllocation();
  }
  const allocation=E('div',{});let sums=()=>{};
  function paintAllocation(){
    const made=new Map(o.exchanges.filter(supply).map(e=>[e.flow['@id'],e.flow.name]));
    if(made.size<2){allocation.replaceChildren();sums=()=>{};return;}
    const kind=o.defaultAllocationMethod||'NO_ALLOCATION',all=o.allocationFactors??=[];
    const factor=(method,id,exchange)=>all.find(f=>f.allocationType===method&&f.product?.['@id']===id&&(exchange===undefined||f.exchange?.internalId===exchange))||{allocationType:method,product:{'@type':'Flow','@id':id,name:made.get(id)},...(exchange!==undefined&&{exchange:{'@type':'Exchange',internalId:exchange}})};
    const share=(method,id,label,exchange)=>{const f=factor(method,id,exchange);return E('td',{},formulaInput(f,'value','formula',()=>{
      const empty=f.value===undefined&&!f.formula,at=all.indexOf(f);if(empty&&at>=0)all.splice(at,1);else if(!empty&&at<0)all.push(f);sums();mark();},{'data-col':method+(exchange===undefined?'':id),'aria-label':label,placeholder:'—'}));};
    const foot=E('tr','strong'),causal=o.exchanges.filter(e=>!supply(e)),side=['PHYSICAL_ALLOCATION','ECONOMIC_ALLOCATION'],lines=causal.map(e=>[e,E('td','num')]);
    sums=()=>{
      const sum=(method,exchange)=>{const v=[...made.keys()].map(id=>factor(method,id,exchange)).filter(f=>f.value!==undefined);return v.length?number(v.reduce((a,f)=>a+(+f.value||0),0)):'';};
      foot.replaceChildren(E('td',{},L('Sum','合计')),...side.map(m=>E('td','sum',sum(m))));for(const [e,cell] of lines)cell.textContent=sum('CAUSAL_ALLOCATION',e.internalId);
    };sums();
    const table=grid([L('Product','产品'),...side.map(m=>two(methods[m]))],[...made].map(([id,n])=>E('tr',{},E('td',{},n),...side.map(m=>share(m,id,n+' '+two(methods[m]))))),'plain');table.append(E('tfoot',{},foot));
    allocation.replaceChildren(head(L('Allocation','分配'),undefined,button(L('Calculate factors…','计算因子…'),calculateFactors,'small')),
      E('div','grid2',field(L('Method used by default','默认方法'),select([['NO_ALLOCATION',L('None','不分配')],...Object.entries(methods).map(([k,t])=>[k,two(t)])],kind,e=>{o.defaultAllocationMethod=e.target.value;touch();}))),
      E('p','note',L('Shares between 0 and 1, as a number or a formula. A missing share counts as 1.','0 到 1 之间的份额，可为数值或公式。缺少的份额按 1 计。')),table,
      ...(causal.length?[section(tab,'causal',L('Causal factors','因果因子'),L(causal.length+' inputs and outputs','共 '+causal.length+' 个输入输出'),()=>E('div','matrix',grid([L('Input or output','输入或输出'),...made.values(),L('Sum','合计')],lines.map(([e,cell])=>E('tr',{},E('td',{},e.flow.name),...[...made].map(([id,n])=>share('CAUSAL_ALLOCATION',id,e.flow.name+' → '+n,e.internalId)),cell)),'plain'))) ]:[]));
  }
  const calculateFactors=attempt(async()=>{
    const list=await call('allocation.options',{object:o}),kind=select(Object.entries(methods).map(([k,t])=>[k,two(t)]),methods[o.defaultAllocationMethod]?o.defaultAllocationMethod:'PHYSICAL_ALLOCATION'),by=select([...list.map(p=>[p.id,p.name]),['#costs',L('Costs and revenues','成本与收入')]]);
    const d=dialog(L('Calculate allocation factors','计算分配因子'),[field(L('Factors to replace','要替换的因子'),kind),field(L('In proportion to','按比例依据'),by),!list.length&&E('p','note',L('The products have no quantity in common.','各产品没有共同的量。'))],[button(L('Calculate','计算'),attempt(async()=>{
      const made=await call('allocation.calculate',{object:o,method:kind.value,...(by.value==='#costs'?{costs:true}:{property:by.value})});
      o.allocationFactors=[...(o.allocationFactors||[]).filter(f=>f.allocationType!==kind.value),...made];if((o.defaultAllocationMethod||'NO_ALLOCATION')==='NO_ALLOCATION')o.defaultAllocationMethod=kind.value;
      d.close();mark();paintAllocation();}),'primary')]);
  });
  paint();sheetKeys(box,{table});sheetKeys(allocation);
  if(review.length)checks.append(...review.map(f=>E('p','finding '+f.level,say(f.text))));
  page.append(E('div','grid2',field(L('Kind of process','过程类别'),select([['UNIT_PROCESS',L('Unit process','单元过程')],['LCI_RESULT',L('System process (LCI result)','系统过程（LCI 结果）')]],o.processType||'UNIT_PROCESS',e=>{o.processType=e.target.value;touch();})),check(L('Infrastructure','基础设施'),o,'isInfrastructureProcess',touch)),
    box,parameterTable(o,'PROCESS_SCOPE',mark,touch),allocation,...detailSections(o,touch,tab));
  if(o['@id'])page.append(E('div','group-head',E('h3',{},L('Checks','检查')),E('span','row',button(L('Export table','导出表格'),()=>save(o.name+'.csv',csv([['Side','Flow','Category','Amount','Unit','Provider','Note'],...o.exchanges.map(e=>[isCredit(e)?'credit':e.isInput?'input':'output',e.flow.name,places[e.flow['@id']],e.amount,e.unit?.name,e.defaultProvider?.name,e.description])])),'small'),button(L('One Click LCA','One Click LCA 表格'),()=>oneClick(o,tab.dirty),'small',{title:L('Table for the import of One Click LCA','用于导入 One Click LCA 的表格')}),
    button(L('Review with the assistant','让助手审查'),()=>askAssistant(L('Review the process "','审查过程「')+o.name+L('". Check completeness, units, providers and plausibility of the amounts, and list what I should verify first.','」：检查完整性、单位、供应过程和数值合理性，并列出应优先核实的项目。')),'small'))),review.length?checks:E('div',{},checks,E('p','note',L('No problems found by the rule-based check.','规则检查未发现问题。'))));
  else page.append(checks);
  tab.describe=()=>({unsaved_edits:tab.dirty});
}

// Words that openLCA offers. They are stored in English, so files stay readable for other programs.
const said=list=>list.map(([en,zh])=>[en,L(en,zh)]);
const reviewTypes=[['Dependent internal review','非独立内部评审'],['Independent internal review','独立内部评审'],['Independent external review','独立外部评审'],['Accredited third party review','认可的第三方评审'],['Independent review panel','独立评审小组'],['Not reviewed','未评审']];
const scopes=[['Raw data','原始数据'],['Unit process(es), single operation','单元过程，单一操作'],['Unit process(es), black box','单元过程，黑箱'],['LCI results or Partly terminated system','LCI 结果或部分终止系统'],['LCIA results','LCIA 结果'],['Documentation','文档'],['Life cycle inventory methods','清单方法'],['LCIA results calculation','LCIA 结果计算'],['Goal and scope definition','目的与范围定义']];
const ways=[['Validation of data sources','核实数据来源'],['Sample tests on calculations','抽查计算'],['Energy balance','能量平衡'],['Element balance','元素平衡'],['Cross-check with other source','与其他来源对照'],['Cross-check with other data set','与其他数据集对照'],['Expert judgement','专家判断'],['Mass balance','质量平衡'],['Compliance with legal limits','符合法定限值'],['Compliance with ISO 14040 to 14044','符合 ISO 14040 至 14044'],['Documentation','文档'],['Evidence collection by means of plant visits and/or interviews','现场考察或访谈取证']];
const qualities=[['Technological representativeness','技术代表性'],['Time representativeness','时间代表性'],['Geographical representativeness','地理代表性'],['Completeness','完整性'],['Precision','精度'],['Methodological appropriateness and consistency','方法适当性与一致性'],['Overall quality','总体质量']];
const grades=[['Very good','很好'],['Good','好'],['Fair','一般'],['Poor','差'],['Very poor','很差'],['Not evaluated / unknown','未评价或未知'],['Not applicable','不适用']];
const agreements=[['Overall compliance','总体符合'],['Nomenclature compliance','命名符合'],['Methodological compliance','方法符合'],['Review compliance','评审符合'],['Documentation compliance','文档符合'],['Quality compliance','质量符合']],states=[['Fully compliant','完全符合'],['Not compliant','不符合'],['Not defined','未定义']];
const topics=[['Product model','产品模型'],['Climate change','气候变化'],['Ozone depletion','臭氧层消耗'],['Summer smog','光化学烟雾'],['Eutrophication','富营养化'],['Acidification','酸化'],['Human toxicity','人体毒性'],['Freshwater ecotoxicity','淡水生态毒性'],['Seawater eco-toxicity','海水生态毒性'],['Terrestric eco-toxicity','陆地生态毒性'],['Radioactivity','放射性'],['Land use','土地利用'],['Non-renewable material resource depletion','不可再生物质资源消耗'],['Renewable material resource consumption','可再生物质资源消耗'],['Non-renewable primary energy depletion','不可再生一次能源消耗'],['Renewable primary energy consumption','可再生一次能源消耗'],['Particulate matter/respiratory inorganics','颗粒物或无机可吸入物'],['Species depletion','物种减少'],['Noise','噪声']];
const covered=[['All relevant flows quantified','相关流均已量化'],['Relevant flows missing','缺少相关流'],['Topic not relevant','不相关'],['No statement','未说明']];
const risks=[['VERY_LOW_RISK','Very low risk','很低风险'],['LOW_RISK','Low risk','低风险'],['MEDIUM_RISK','Medium risk','中等风险'],['HIGH_RISK','High risk','高风险'],['VERY_HIGH_RISK','Very high risk','很高风险'],['NO_RISK','No risk','无风险'],['NO_DATA','No data','无数据'],['NOT_APPLICABLE','Not applicable','不适用'],['LOW_OPPORTUNITY','Low opportunity','低机会'],['MEDIUM_OPPORTUNITY','Medium opportunity','中等机会'],['HIGH_OPPORTUNITY','High opportunity','高机会'],['NO_OPPORTUNITY','No opportunity','无机会']];

// A list of {aspect,value} pairs with one choice per aspect.
function aspects(o,key,names,values,touch){
  const known=new Set(names.map(n=>n[0])),extra=(o[key]||[]).filter(a=>!known.has(a.aspect)).map(a=>[a.aspect,a.aspect]);
  return E('div','grid3',[...names,...extra].map(([en,zh])=>{const now={v:o[key]?.find(a=>a.aspect===en)?.value};return field(L(en,zh),word(now,'v',said(values),()=>{
    o[key]=(o[key]||[]).filter(a=>a.aspect!==en);if(now.v)o[key].push({aspect:en,value:now.v});if(!o[key].length)delete o[key];touch();}));}));
}
function detailSections(o,touch,tab){
  // The empty record is only added to the process once something is written into it.
  const d=o.processDocumentation||{},doc=()=>{if(Object.keys(d).length)o.processDocumentation=d;else delete o.processDocumentation;touch();};
  const cards=(key,title,name,build)=>{
    const box=E('div',{}),paint=()=>box.replaceChildren(head(title,(d[key]||[]).length,button(labelled('plus',name),()=>{(d[key]??=[]).push({});doc();paint();},'small')),...(d[key]||[]).map((x,i)=>E('div','card',head(name+' '+(i+1),undefined,removeButton(name+' '+(i+1),()=>{d[key].splice(i,1);if(!d[key].length)delete d[key];doc();paint();})),build(x))));
    paint();return box;
  };
  const review=r=>{
    const box=E('div',{}),paint=()=>box.replaceChildren(head(L('Methods of the review','评审方法'),undefined,button(labelled('plus',L('Scope','范围')),()=>{(r.scopes??=[]).push({name:scopes[0][0],methods:[]});doc();paint();},'small')),...(r.scopes||[]).map(s=>E('div','scope',word(s,'name',said(scopes),doc,{'aria-label':L('Scope','范围')}),
      E('div','checks-row',ways.map(([en,zh])=>E('label','check',E('input',{type:'checkbox',checked:s.methods?.includes(en),onchange:e=>{s.methods=(s.methods||[]).filter(m=>m!==en);if(e.target.checked)s.methods.push(en);doc();}}),E('span',{},L(en,zh))))),removeButton(L('scope','范围'),()=>{r.scopes.splice(r.scopes.indexOf(s),1);doc();paint();}))));paint();
    return [E('div','grid3',field(L('Kind of review','评审类型'),word(r,'reviewType',said(reviewTypes),doc)),refField(L('Report','评审报告'),r,'report','Source',doc),refList(L('Reviewers','评审人'),r,'reviewers','Actor',doc)),long(L('Details','详情'),r,'details',doc),box,E('h4',{},L('Quality','质量')),aspects(r,'assessment',qualities,grades,doc)];
  };
  const quality=E('div',{});
  const paintQuality=attempt(async()=>{
    const own=await dqSystem(o.dqSystem);
    quality.replaceChildren(E('div','grid3',refField(L('System for the process','过程所用体系'),o,'dqSystem','DQSystem',touch,{after:()=>{delete o.dqEntry;paintQuality();}}),refField(L('System for inputs and outputs','输入输出所用体系'),o,'exchangeDqSystem','DQSystem',()=>{touch();}),refField(L('System for social aspects','社会指标所用体系'),o,'socialDqSystem','DQSystem',()=>{touch();})),...(own?[E('h4',{},L('Scores of the process','过程评分')),dqFields(own,o,'dqEntry',touch)]:[]));
  });
  const social=E('div',{});let socialSystem=null;
  const paintSocial=()=>{
    const list=o.socialAspects||[];
    social.replaceChildren(head(L('Indicators','指标'),list.length,button(labelled('plus',L('Indicator','指标')),()=>picker('SocialIndicator',L('Social indicator','社会指标'),r=>{if(!list.some(a=>a.socialIndicator?.['@id']===r.id))(o.socialAspects??=[]).push({socialIndicator:refOf('SocialIndicator',r)});touch();paintSocial();}),'small')),
      ...list.map(a=>E('div','card',head(button(a.socialIndicator?.name,()=>open('SocialIndicator',a.socialIndicator['@id'],a.socialIndicator.name),'link'),undefined,removeButton(a.socialIndicator?.name,()=>{list.splice(list.indexOf(a),1);touch();paintSocial();})),
        E('div','grid3',text(L('Raw value','原始值'),a,'rawAmount',touch),field(L('Risk level','风险等级'),word(a,'riskLevel',risks.map(([k,en,zh])=>[k,L(en,zh)]),touch)),field(L('Activity value','活动值'),numeric(a,'activityValue',touch)),refField(L('Source','来源'),a,'source','Source',touch),socialSystem?null:text(L('Data quality','数据质量'),a,'quality',touch),text(L('Comment','备注'),a,'comment',touch)),socialSystem&&dqFields(socialSystem,a,'quality',touch))));
  };
  const filled=Object.keys(d).length;
  return [section(tab,'doc',L('Documentation','文档'),filled?'':L('empty','空'),()=>[
      E('h4',{},L('Time, place and technology','时间、地理与技术')),E('div','grid2',field(L('Valid from','有效期起'),date(d,'validFrom',doc)),field(L('Valid until','有效期止'),date(d,'validUntil',doc))),E('div','grid2 tight',long(L('Time','时间'),d,'timeDescription',doc),long(L('Geography','地理'),d,'geographyDescription',doc)),long(L('Technology','技术'),d,'technologyDescription',doc),
      E('h4',{},L('Modelling','建模')),E('div','grid2 tight',long(L('Inventory method','清单方法'),d,'inventoryMethodDescription',doc),long(L('Modelling constants','建模常数'),d,'modelingConstantsDescription',doc),long(L('Completeness of the data','数据完整性'),d,'completenessDescription',doc),long(L('Selection of the data','数据选择'),d,'dataSelectionDescription',doc),long(L('Treatment of the data','数据处理'),d,'dataTreatmentDescription',doc),long(L('Sampling','抽样'),d,'samplingDescription',doc),long(L('Period of data collection','数据收集时期'),d,'dataCollectionDescription',doc),long(L('Advice for use','使用建议'),d,'useAdvice',doc)),refList(L('Sources','来源'),d,'sources','Source',doc),
      E('h4',{},L('Administration','管理信息')),E('div','grid2 tight',long(L('Project','项目'),d,'projectDescription',doc),long(L('Intended use','预期用途'),d,'intendedApplication',doc)),E('div','grid2',refField(L('Owner of the data set','数据集所有者'),d,'dataSetOwner','Actor',doc),refField(L('Generated by','数据生成者'),d,'dataGenerator','Actor',doc),refField(L('Documented by','文档编制者'),d,'dataDocumentor','Actor',doc),refField(L('Publication','出版物'),d,'publication','Source',doc),field(L('Created on','创建日期'),date(d,'creationDate',doc)),check(L('Copyright protected','受版权保护'),d,'isCopyrightProtected',doc)),long(L('Restrictions of access and use','访问与使用限制'),d,'restrictionsDescription',doc)]),
    section(tab,'review',L('Reviews and compliance','评审与符合性'),(d.reviews?.length||0)+(d.complianceDeclarations?.length||0)||'',()=>[cards('reviews',L('Reviews','评审'),L('Review','评审'),review),
      cards('complianceDeclarations',L('Compliance declarations','符合性声明'),L('Declaration','声明'),c=>[E('div','grid2',refField(L('Compliance system','符合性体系'),c,'system','Source',doc),text(L('Comment','备注'),c,'comment',doc)),aspects(c,'aspects',agreements,states,doc)]),E('h3',{},L('Completeness by topic','各主题完整性')),aspects(d,'flowCompleteness',topics,covered,doc)]),
    section(tab,'quality',L('Data quality','数据质量'),o.dqEntry||'',()=>{paintQuality();return quality;}),
    section(tab,'social',L('Social aspects','社会方面'),o.socialAspects?.length||'',()=>{dqSystem(o.socialDqSystem).catch(()=>null).then(s=>{socialSystem=s;paintSocial();});return social;})];
}
