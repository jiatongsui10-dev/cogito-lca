import {L,E,call,button,field,select,number,percent,toast,attempt,picker,dialog,save,csv,fill,say,two,mark as labelled} from './ui.js';
import {open,refresh,app} from './app.js';
import {refOf,text,long,numeric,check,refField,grid,head,removeButton,section,sheetKeys} from './forms.js';

// Element balances: does everything that goes in come out again, and which process loses it?
const contentUnits=['%','g/kg','mg/kg','g/L','mg/L'];
const states={closed:['Closed','闭合'],open:['Not closed','未闭合'],unknown:['Cannot be checked','无法核实'],absent:['None present','不含']};
const origins={composition:['','' ],formula:['from the formula','按化学式'],none:['no matter','非物质'],unknown:['unknown','未知']};
const signed=v=>v===null?'—':number(Math.abs(v)<1e-15?0:v,4);

// The composition of a flow. It is edited in a copy or directly in the flow.
export function compositionFields(c,touch){
  const table=E('div',{}),proof=c.evidence||{},prove=()=>{if(Object.values(proof).some(Boolean))c.evidence=proof;else delete c.evidence;touch();};
  const paint=()=>{const list=c.contents||[];fill(table,head(L('Measured contents','实测含量'),list.length,button(labelled('plus',L('Element','元素')),()=>{(c.contents??=[]).push({element:['Li','Ni','Co','Mn'].find(e=>!list.some(x=>x.element===e))||'',value:0,unit:'%'});touch();paint();},'small')),
    grid([L('Element','元素'),L('Content','含量'),L('Unit','单位'),''],list.map((x,i)=>E('tr',{},E('td',{},E('input',{value:x.element,'data-col':'element','aria-label':L('Element','元素'),maxLength:3,oninput:e=>{x.element=e.target.value.trim();touch();}})),
      E('td',{},numeric(x,'value',touch,{'data-col':'value','aria-label':L('Content','含量')})),E('td',{},select(contentUnits.map(u=>[u,u]),x.unit,e=>{x.unit=e.target.value;touch();},{'aria-label':L('Unit','单位')})),E('td',{},removeButton(x.element,()=>{list.splice(i,1);if(!list.length)delete c.contents;touch();paint();})))),'contents'));};
  paint();sheetKeys(table);
  const word=(key,options,label,hint)=>field(label,select(options,c[key]||options[0][0],e=>{if(e.target.value===options[0][0])delete c[key];else c[key]=e.target.value;touch();}),hint);
  return [E('div','grid3',text(L('Chemical formula','化学式'),c,'formula',touch,{placeholder:'NiSO4·6H2O'}),field(L('Purity, %','纯度，%'),numeric(c,'purity',touch,{placeholder:'100'})),field(L('Moisture, % of the wet mass','含水率，占湿重 %'),numeric(c,'moisture',touch,{placeholder:'0'}))),
    E('div','grid3',word('basis',[['dry',L('Dry matter','干基')],['wet',L('Mass as it is','湿基')]],L('Contents refer to','含量基准')),word('amounts',[['wet',L('With moisture','含水分')],['dry',L('Dry matter only','仅干物质')]],L('Amounts in the model are','模型中的数量')),field(L('Density, kg/m³','密度，kg/m³'),numeric(c,'density',touch))),
    table,E('label','check',E('input',{type:'checkbox',checked:c.others==='none',onchange:e=>{if(e.target.checked)c.others='none';else delete c.others;touch();}}),E('span',{},L('Elements that are not listed are not contained','未列出的元素均不含'))),
    E('div','grid3',refField(L('Source','来源'),proof,'source','Source',prove),text(L('Page, table or figure','页码、表或图'),proof,'page',prove),text(L('Note','备注'),proof,'note',prove))];
}
export const compositionText=c=>!c?'':[c.formula&&c.formula+(c.purity!==undefined?' '+c.purity+'%':''),...(c.contents||[]).map(x=>x.element+' '+number(x.value,4)+' '+x.unit),c.moisture!==undefined&&L('moisture ','含水 ')+c.moisture+'%',!c.formula&&!c.contents?.length&&c.others==='none'&&L('none of the elements','不含所列元素')].filter(Boolean).join(' · ');
export function compositionSection(o,touch,tab){
  return section(tab,'composition',L('Composition','组成'),compositionText(o.composition),show=>{
    const c=o.composition||{};return compositionFields(c,()=>{for(const k of ['formula'])if(!c[k])delete c[k];if(Object.keys(c).length)o.composition=c;else delete o.composition;show(compositionText(o.composition));touch();});});
}
const composition=attempt(async(row,done)=>{
  const {object}=await call('get',{type:'Flow',id:row.flow}),c=structuredClone(object.composition||row.suggested||{}),d=dialog(L('Composition of ','组成：')+row.name,[!object.composition&&object.formula&&E('p','note',L('The flow has the formula '+object.formula+'. It is used as a pure substance until you enter something here.','该流的化学式为 '+object.formula+'，在此填写之前按纯物质计算。')),...compositionFields(c,()=>{})].filter(Boolean),
    [object.composition&&button(L('Remove','移除'),attempt(async()=>{await call('balance.flows',{items:[{id:row.flow}]});d.close();done();})),button(L('Cancel','取消'),()=>d.close()),button(L('Save','保存'),attempt(async()=>{await call('balance.flows',{items:[{id:row.flow,composition:c}]});d.close();done();}),'primary')].filter(Boolean));
  d.classList.add('wide');
});

export async function balancePage(tab,{type}){
  const id=tab.id;if(!tab.settings){const {object}=await call('get',{type,id});tab.settings={elements:['Li','Ni','Co','Mn'],relative:1,absolute:0,...object.balance};}
  const s=tab.settings,out=E('div',{});let seq=0,timer,last=null;
  const keep=button(L('Save','保存'),attempt(async()=>{
    const {object}=await call('get',{type,id});await call('save',{object:{...object,balance:s},lastChange:object.lastChange||''});tab.changed(false);keep.disabled=true;toast(L('Saved','已保存'));await refresh();for(const t of app.tabs)if(t.id===id&&t.kind===type&&!t.dirty)t.load();}),'primary',{disabled:!tab.dirty});
  tab.save=()=>keep.click();
  const touch=()=>{tab.changed();keep.disabled=false;clearTimeout(timer);timer=setTimeout(run,350);};
  const after=async()=>{await refresh();await run();};
  const elements=E('input',{value:s.elements.join(', '),oninput:e=>{const l=[...new Set(e.target.value.split(/[\s,;，；、]+/).filter(Boolean))];s.elements=l;touch();}});
  const place=E('div','chips'),boundary=()=>{
    if(type!=='ProductSystem')return;const list=s.processes?.length?s.processes:null,chain=last?.chain||[],name=x=>chain.find(c=>c.id===x)?.name||(s.processes||[]).find(p=>p['@id']===x)?.name||'';
    fill(place,(list||[{'@id':chain[0]?.id,name:chain[0]?.name}]).filter(p=>p['@id']).map(p=>E('span','chip',name(p['@id']),list?.length>1&&button('×',()=>{s.processes=list.filter(x=>x!==p);touch();boundary();},'icon',{'aria-label':L('Remove ','移除 ')+name(p['@id'])}))),
      button(labelled('plus',L('Process','过程')),()=>picker('Process',L('Processes inside the boundary','边界内的过程'),r=>{s.processes=[...(list||(chain[0]?[{'@type':'Process','@id':chain[0].id,name:chain[0].name}]:[])),refOf('Process',r)];touch();boundary();},{rows:chain.filter(c=>!(list||[{'@id':chain[0]?.id}]).some(p=>p['@id']===c.id))}),'small'));};
  const stock=E('div',{}),drawStock=()=>{const list=s.stock||[];fill(stock,head(L('Change of stock','库存变化'),list.length,button(labelled('plus',L('Flow','流')),()=>picker('Flow',L('What is kept in stock','存留的流'),attempt(async r=>{const u=(await call('units',{flow:r.id})).find(u=>u.reference);(s.stock??=[]).push({flow:refOf('Flow',r),amount:0,unit:u.unit,flowProperty:u.flowProperty});touch();drawStock();})),'small')),
    grid([L('Flow','流'),L('Increase','增加量'),L('Unit','单位'),''],list.map((x,i)=>E('tr',{},E('td',{},x.flow.name),E('td',{},numeric(x,'amount',touch,{'aria-label':L('Increase of ','增加量：')+x.flow.name})),E('td',{},x.unit?.name),E('td',{},removeButton(x.flow.name,()=>{list.splice(i,1);touch();drawStock();}))))));};
  const status=(k,extra)=>E('span',{class:'verdict '+k},two(states[k]),extra);
  const run=attempt(async()=>{
    const n=++seq;let r;try{r=await call('balance.run',{type,id,settings:{...s,elements:s.elements}});}catch(e){if(n===seq)fill(out,E('p','finding error',e.message));return;}
    if(n!==seq)return;last=r;boundary();const el=r.elements,bad=el.filter(e=>e.status==='open'),blind=el.filter(e=>e.status==='unknown'),suggested=r.flows.filter(f=>f.suggested),unknown=r.flows.filter(f=>f.of==='unknown'&&!f.suggested);
    const cell=v=>E('td','num',v===null?E('span',{class:'faded',title:L('Not known','未知')},'?'):signed(v)),set=(f,on)=>{
      const side=f.input?'from':'to',now=new Set(r.flows.filter(x=>x.input===f.input&&x.recovery).map(x=>x.flow));now[on?'add':'delete'](f.flow);s.recovery={...s.recovery,[side]:[...now]};touch();};
    const stream=f=>E('tr',{},E('td',{},button(f.name,()=>open('Flow',f.flow,f.name),'link'),E('small',{},f.processes.length>1||type==='ProductSystem'?f.processes.map(p=>p.name).slice(0,3).join(', '):f.category)),E('td','num',number(f.amount)+' '+f.unit),E('td','num',f.mass===null?'—':number(f.mass,4)),...f.values.map((v,k)=>E('td','num',v===null?E('span',{class:'faded',title:L('Not known','未知')},'?'):[signed(v),f.shares[k]?E('small',{},percent(f.shares[k])):null])),
      E('td',{},E('input',{type:'checkbox',checked:f.recovery,'aria-label':L('Counts for the recovery: ','计入回收率：')+f.name,onchange:e=>set(f,e.target.checked)})),E('td',{},button(f.of==='composition'?L('Edit','编辑'):f.of==='unknown'?L('Enter…','填写…'):two(origins[f.of]),()=>composition(f,after),'small'+(f.of==='unknown'?'':' quiet'),{'aria-label':L('Composition of ','组成：')+f.name})));
    const heads=[L('Flow','流'),L('Amount','数量'),L('Mass, kg','质量，kg'),...el.map(e=>e.element+', kg'),L('Recovery','回收率'),L('Composition','组成')],side=(title,list)=>E('section',{},head(title,list.length),list.length?E('div','scroll',E('table','plain streams',E('thead',{},E('tr',{},heads.map((h,i)=>E('th',i>0&&i<=el.length+2?'num':'',h)))),E('tbody',{},list.map(stream)))):E('p','empty',L('None','无')));
    const accept=(items,label)=>attempt(async()=>{const b=await call('balance.flows',{items});await after();toast(label,{label:L('Undo','撤销'),run:attempt(async()=>{await call('undo',{batch:b.batch});await after();})});});
    fill(out,
      E('p','note',L('For ','针对 ')+number(r.demand)+' '+r.unit+' '+r.product+L('. Every process counts as it runs in reality: without allocation, and without credits for substituted products.','。各过程按实际运行计算：不作分配，也不计替代产品的抵扣。')),
      r.missing.length?E('p','finding warning',L('Not part of this product system: ','不在此产品系统中：')+r.missing.map(p=>p.name).join(', ')):null,...r.warnings.map(w=>E('p','finding warning',(w.where?.length?w.where.map(x=>x.name).join(', ')+': ':'')+say(w.text))),
      E('div','scroll',E('table','plain elements',E('thead',{},E('tr',{},[L('Element','元素'),L('In, kg','输入，kg'),L('Out, kg','输出，kg'),L('Into stock, kg','入库，kg'),L('Unexplained, kg','残差，kg'),L('of the input','占输入'),L('Result','结论'),L('Recovery','回收率')].map((h,i)=>E('th',i&&i!==6?'num':'',h)))),
        E('tbody',{},el.map(e=>E('tr',{'data-element':e.element},E('td',{},E('strong',{},e.element)),cell(e.input),cell(e.output),cell(e.stock),cell(e.residual),E('td','num',e.relative===null?'—':percent(e.relative)),E('td',{},status(e.status)),E('td','num',e.recovery===null?'—':percent(e.recovery))))))),
      ...bad.map(e=>{const p=r.processes.filter(p=>p.status[el.indexOf(e)]==='open').sort((a,b)=>Math.abs(b.residual[el.indexOf(e)])-Math.abs(a.residual[el.indexOf(e)]))[0];return E('p','finding warning',L(number(Math.abs(e.residual),4)+' kg '+e.element+(e.residual>0?' goes in and does not come out.':' comes out without going in.'),number(Math.abs(e.residual),4)+' kg '+e.element+(e.residual>0?' 进入后没有去向。':' 流出但没有来源。')),p&&type==='ProductSystem'&&E('span',{},L('Largest gap in ','偏差最大的过程：'),button(p.name,()=>open('Process',p.id,p.name),'link')));}),
      blind.length?E('p','finding',L(blind.map(e=>e.element).join(', ')+' cannot be checked until the composition of these flows is known: ',blind.map(e=>e.element).join('、')+' 需先填写以下流的组成才能核实：')+[...new Set(blind.flatMap(e=>e.unknown))].slice(0,12).join(', ')):null,
      suggested.length||unknown.length?E('div','row',suggested.length?button(L('Use '+suggested.length+' suggestions from names','采用 '+suggested.length+' 条按名称的建议'),()=>{
          const on=new Set(suggested),d=dialog(L('Suggested compositions','建议的组成'),[E('p','note',L('Pure substances, recognised by their names. Check them before you accept.','按名称识别的纯物质，采用前请核对。')),...suggested.map(f=>E('label','check',E('input',{type:'checkbox',checked:true,onchange:e=>on[e.target.checked?'add':'delete'](f)}),E('span',{},f.name+' → '+f.suggested.formula)))],[button(L('Cancel','取消'),()=>d.close()),button(L('Accept','采用'),()=>{d.close();accept([...on].map(f=>({id:f.flow,suggested:true})),L(on.size+' compositions added','已添加 '+on.size+' 个组成'))();},'primary')]);},'small'):null,
        unknown.length?button(L('Mark flows without these elements…','标记不含这些元素的流…'),()=>{
          const on=new Set(),d=dialog(L('Flows without '+el.map(e=>e.element).join(', '),'不含 '+el.map(e=>e.element).join('、')+' 的流'),unknown.map(f=>E('label','check',E('input',{type:'checkbox',onchange:e=>on[e.target.checked?'add':'delete'](f)}),E('span',{},f.name))),[button(L('Cancel','取消'),()=>d.close()),button(L('Mark','标记'),attempt(async()=>{if(!on.size)throw Error(L('Choose at least one flow','请至少选择一个流'));d.close();await accept([...on].map(f=>({id:f.flow,composition:{others:'none'}})),L(on.size+' flows marked','已标记 '+on.size+' 个流'))();}),'primary')]);},'small'):null):null,
      side(L('In','输入'),r.flows.filter(f=>f.input)),side(L('Out','输出'),r.flows.filter(f=>!f.input)),
      type==='ProductSystem'&&r.processes.length>1?E('section',{},head(L('Unexplained by process, kg','各过程残差，kg'),r.processes.length),r.between.length?E('div','row',E('span','note',L('To see which process loses something, enter the composition of the streams between them:','要确定是哪个过程有偏差，请填写过程之间各流的组成：')),r.between.slice(0,12).map(f=>button(f.name,()=>composition(f,after),'small',{'aria-label':L('Composition of ','组成：')+f.name}))):null,E('div','scroll',E('table','grid',E('thead',{},E('tr',{},[L('Process','过程'),...el.map(e=>e.element)].map((h,i)=>E('th',i?'num':'',h)))),E('tbody',{},r.processes.slice(0,200).map(p=>E('tr',{},E('td',{},button(p.name,()=>open('Process',p.id,p.name),'link')),...p.residual.map((v,k)=>E('td',{class:'num '+p.status[k],title:p.status[k]==='unknown'?L('Unknown: ','未知：')+p.unknown[k].join(', '):two(states[p.status[k]])},p.status[k]==='unknown'?'?':signed(v))))))))):null);
  });
  const table=()=>{const r=last,el=r.elements;return csv([[L('Balance of ','平衡：')+tab.title],[],['Element','In kg','Out kg','Into stock kg','Unexplained kg','Share of input','Result','Recovery'],...el.map(e=>[e.element,e.input,e.output,e.stock,e.residual,e.relative??'',states[e.status][0],e.recovery??'']),[],['Side','Flow','Amount','Unit','Mass kg',...el.map(e=>e.element+' kg'),'Counts for recovery'],...r.flows.map(f=>[f.input?'in':'out',f.name,f.amount,f.unit,f.mass??'',...f.values.map(v=>v??'unknown'),f.recovery?'yes':'']),...r.stock.map(f=>['stock',f.name,f.amount,f.unit,'',...f.values.map(v=>v??'unknown'),'']),[],['Tolerance',s.relative+'% of the input',s.absolute+' kg'],...(r.processes.length>1?[[],['Process',...el.map(e=>e.element+' unexplained kg')],...r.processes.map(p=>[p.name,...p.residual.map((v,k)=>p.status[k]==='unknown'?'unknown':v)])]:[])]);};
  tab.describe=()=>({balance_of:{type,id},result:last?.elements.map(({element,input,output,residual,status,recovery})=>({element,input,output,residual,status,recovery}))});
  fill(tab.node,E('div','page-head',E('h1',{},tab.title),E('div','actions',button(labelled('download',L('Table','表格')),()=>{if(last)save(tab.title+'.csv',table());}),keep)),
    E('div','grid3',field(L('Elements','元素'),elements,L('H2O stands for water','H2O 表示水')),field(L('Tolerance, % of the input','容差，占输入 %'),numeric(s,'relative',touch)),field(L('Tolerance, kg','容差，kg'),numeric(s,'absolute',touch))),
    type==='ProductSystem'?E('div','field',E('span',{},L('Processes inside the boundary','边界内的过程')),place):null,out,stock);
  drawStock();await run();
}
