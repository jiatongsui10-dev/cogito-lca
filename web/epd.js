import {L,E,call,button,field,select,toast,attempt,picker,save,number,fill,say,mark as labelled} from './ui.js';
import {writeOpenEpd} from './openepd.js';
import {open} from './app.js';
import {refOf,text,long,numeric,date,refField,grid,head,removeButton,section,sheetKeys} from './forms.js';

// Stored results, and environmental product declarations (EPDs) that are made of them.
const cell=(...c)=>E('td',{},...c);
const bytes=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));
export const moduleNames=['A1A2A3','A1','A2','A3','A4','A5','B1','B2toB7','B2','B3','B4','B5','B6','B7','C1','C2','C3','C4','D'];
const types=()=>[['',''],['GENERIC_DATASET',L('Generic','通用数据')],['REPRESENTATIVE_DATASET',L('Representative','代表性数据')],['AVERAGE_DATASET',L('Average','平均数据')],['SPECIFIC_DATASET',L('Specific','特定数据')],['TEMPLATE_DATASET',L('Template','模板')]];

// The units that fit the flow of a row. They are fetched once per flow.
const units=new Map();
function unitSelect(x,touch){
  const s=E('select',{'aria-label':L('Unit','单位')},E('option',{},x.unit?.name||'—')),load=attempt(async()=>{
    const id=x.flow?.['@id'];if(!id||s.dataset.ready)return;s.dataset.ready='1';if(!units.has(id)){units.set(id,call('units',{flow:id}));setTimeout(()=>units.delete(id),5000);}const all=await units.get(id);
    let i=all.findIndex(u=>u.unit['@id']===x.unit?.['@id']&&u.flowProperty['@id']===(x.flowProperty?.['@id']??u.flowProperty['@id']));if(i<0)i=all.findIndex(u=>u.reference);
    const set=()=>{x.unit=all[i].unit;x.flowProperty=all[i].flowProperty;};if(!x.unit&&all[i])set();
    s.replaceChildren(...all.map((u,k)=>E('option',{value:k},u.unit.name)));s.value=i;s.onchange=()=>{i=+s.value;set();touch();};
  });
  s.onpointerenter=load;s.onfocus=load;if(!x.unit)load();return s;
}
const productRow=(o,p,label,touch,after)=>{
  const row=E('div',{}),paint=()=>fill(row,E('div','grid3',refField(label,p,'flow','Flow',touch,{clear:false,after:x=>{delete p.unit;delete p.flowProperty;p.flow.flowType=x.flowType;if('isInput' in p)p.isInput=x.flowType==='WASTE_FLOW';paint();after?.();}}),
    field(L('Amount','数量'),numeric(p,'amount',()=>{touch();after?.();})),p.flow?field(L('Unit','单位'),unitSelect(p,()=>{touch();after?.();})):null));paint();return row;
};

export function resultPage(page,o,touch,tab){
  o.flowResults??=[];o.impactResults??=[];let main=o.flowResults.find(f=>f.isRefFlow);if(!main){main={isRefFlow:true,isInput:false,amount:1};o.flowResults.unshift(main);}
  const box=E('div',{}),codes=new Map();sheetKeys(box);
  const paint=()=>fill(box,head(L('Impacts','影响值'),o.impactResults.length,o.impactMethod&&button(L('All categories of the method','此方法的所有类别'),attempt(async()=>{
      const m=(await call('get',{type:'ImpactMethod',id:o.impactMethod['@id']})).object;for(const c of m.impactCategories||[])if(!o.impactResults.some(r=>r.indicator?.['@id']===c['@id']))o.impactResults.push({indicator:{'@type':'ImpactCategory','@id':c['@id'],name:c.name},amount:0});touch();paint();}),'small'),
      button(labelled('plus',L('Impact category','影响类别')),()=>picker('ImpactCategory',L('Impact category','影响类别'),r=>{if(o.impactResults.some(x=>x.indicator?.['@id']===r.id))return;o.impactResults.push({indicator:refOf('ImpactCategory',r),amount:0});touch();paint();}),'small')),
    grid([L('Name','名称'),L('Value','数值'),L('Unit','单位'),''],o.impactResults.map(r=>E('tr',{},cell(r.indicator?.name),cell(numeric(r,'amount',touch,{'data-col':'value','aria-label':L('Value of ','数值：')+r.indicator?.name})),cell(codes.get(r.indicator?.['@id'])||''),cell(removeButton(r.indicator?.name,()=>{o.impactResults.splice(o.impactResults.indexOf(r),1);touch();paint();})))),'plain'));
  const flows=()=>{
    const at=E('div',{});let shown=100;const list=()=>o.flowResults.filter(f=>!f.isRefFlow),draw=()=>fill(at,head(L('Inputs and outputs','输入与输出'),list().length,button(labelled('plus',L('Flow','流')),()=>picker('Flow',L('Flow','流'),r=>{o.flowResults.push({flow:{...refOf('Flow',r),flowType:r.flowType},amount:0,isInput:false});shown=1e5;touch();draw();}),'small')),
      grid([L('Flow','流'),L('Direction','方向'),L('Amount','数量'),L('Unit','单位'),''],list().slice(0,shown).map(f=>E('tr',{},cell(f.flow?.name,f.location&&E('small',{},f.location.name)),cell(select([['0',L('Output','输出')],['1',L('Input','输入')]],f.isInput?'1':'0',e=>{f.isInput=e.target.value==='1';touch();},{'aria-label':L('Direction','方向')})),
        cell(numeric(f,'amount',touch,{'aria-label':L('Amount of ','数量：')+f.flow?.name})),cell(unitSelect(f,touch)),cell(removeButton(f.flow?.name,()=>{o.flowResults.splice(o.flowResults.indexOf(f),1);touch();draw();})))),'plain'),list().length>shown&&button(L('Show more','显示更多'),()=>{shown+=300;draw();},'small'));
    draw();return at;
  };
  page.append(E('p','note',L('Other models can use this result as a supplier, and EPDs as a module.','其他模型可将此结果用作供应商，EPD 可将其用作模块。')),productRow(o,main,L('Product','产品'),touch),
    E('div','grid2',refField(L('Impact method','评价方法'),o,'impactMethod','ImpactMethod',touch,{after:()=>paint()}),refField(L('Product system','产品系统'),o,'productSystem','ProductSystem',touch)),box,section(tab,'flows',L('Inputs and outputs','输入与输出'),String(o.flowResults.length-1),flows));
  paint();attempt(async()=>{for(const r of await call('list',{type:'ImpactCategory',limit:100000}))codes.set(r.id,r.unit);paint();})();
}

const remarks={partial:m=>L('The result of module '+m+' is incomplete. Its description says what is missing.','模块 '+m+' 的结果不完整，缺失内容见该结果的说明。'),none:()=>L('The EPD has no modules yet.','此 EPD 尚无模块。'),missing:m=>L('The result of module '+m+' is gone.','模块 '+m+' 的结果已不存在。'),flow:(m,f)=>L('The result of module '+m+' belongs to another product: '+f+'.','模块 '+m+' 的结果属于其他产品：'+f+'。'),
  gap:(r,m)=>L(r+' has no value in: '+m+'.',r+' 在以下模块中没有数值：'+m+'。'),methods:()=>L('The modules use results of different impact methods.','各模块的结果使用了不同的评价方法。'),expired:d=>L('This EPD has expired on '+d+'.','此 EPD 已于 '+d+' 到期。')};
export function epdPage(page,o,touch,tab){
  o.product??={amount:1};o.modules??=[];
  const box=E('div',{}),values=E('div',{}),mass=E('p','note','');let seq=0,last=null;
  const view=attempt(async()=>{
    const n=++seq,r=await call('epd.view',{object:o});if(n!==seq)return;mass.textContent=r.mass!==null&&o.product.unit?.name!=='kg'?L('Mass: ','质量：')+number(r.mass)+' kg':'';
    fill(values,...r.problems.slice(0,12).map(([k,...a])=>E('p','note warned',remarks[k](...a))),r.rows.length>0&&[E('h3',{},L('Results per module','各模块结果')),E('div','scroll',E('table','epd-values',E('thead',{},E('tr',{},E('th',{},L('Indicator','指标')),E('th',{},L('Unit','单位')),r.modules.map(m=>E('th','num',m.name)))),
      E('tbody',{},r.rows.map(x=>E('tr',{},cell(x.name,x.code&&E('small',{},x.code)),cell(x.unit),x.values.map(v=>E('td','num',v===null?'':number(v))))))))]);
  });
  const changed=()=>{touch();view();};
  // A new declared amount changes all modules by the same factor, as in openLCA.
  const amount=()=>{const now=+o.product.amount;if(last>0&&now>0&&now!==last){for(const m of o.modules)m.multiplier=+((m.multiplier??1)*now/last).toPrecision(12);}if(now>0)last=now;paint();view();};
  const paint=()=>fill(box,head(L('Modules','模块'),o.modules.length,button(labelled('plus',L('Module','模块')),()=>picker('Result',L('Stored result','已保存的结果'),r=>{
      o.modules.push({name:moduleNames.find(n=>!o.modules.some(m=>m.name===n))||'D',multiplier:1,result:refOf('Result',r)});changed();paint();}),'small')),
    E('datalist',{id:'epd-modules'},moduleNames.map(value=>E('option',{value}))),
    grid([L('Module','模块'),L('Result','结果'),L('Multiplier','乘数'),''],o.modules.map(m=>E('tr',{},cell(E('input',{value:m.name,list:'epd-modules','aria-label':L('Name of the module','模块名称'),oninput:e=>{m.name=e.target.value;changed();}})),cell(button(m.result?.name||'—',()=>m.result&&open('Result',m.result['@id'],m.result.name),'link')),
      cell(numeric(m,'multiplier',changed,{'aria-label':L('Multiplier of ','乘数：')+m.name})),cell(removeButton(m.name,()=>{o.modules.splice(o.modules.indexOf(m),1);changed();paint();})))),'plain'),
    !o.modules.length&&E('p','note',L('Each module takes the values of a stored result. Save results from a calculation with Export, or calculate a product system with analysis groups named A1, A2 … and export it as an EPD.','每个模块取自一个已保存的结果。可在计算结果的「导出」中保存结果，或为产品系统设置名为 A1、A2 等的分析组，计算后导出为 EPD。')));
  last=+o.product.amount||null;
  const actor=(label,key)=>refField(label,o,key,'Actor',touch),source=(label,key)=>refField(label,o,key,'Source',touch);
  page.append(productRow(o,o.product,L('Declared product','声明产品'),touch,amount),mass,box,values,
    section(tab,'publish',L('Publication','发布'),'',()=>[E('div','grid2',field(L('Published on','发布日期'),date(o,'validFrom',changed)),field(L('Valid until','有效期至'),date(o,'validUntil',changed)),actor(L('Manufacturer or owner of the declaration','制造商或声明持有者'),'manufacturer'),actor(L('Programme operator','项目运营方'),'programOperator'),
      text(L('Registration number','登记编号'),o,'registrationId',touch),source(L('Original EPD','原始 EPD'),'originalEpd'),refField(L('Location','地点'),o,'location','Location',touch),text('URN',o,'urn',touch))]),
    section(tab,'verify',L('Rules and verification','规则与核查'),'',()=>[E('div','grid2',field(L('Kind of data','数据类型'),select(types(),o.epdType||'',e=>{if(e.target.value)o.epdType=e.target.value;else delete o.epdType;touch();})),source(L('Product category rules (PCR)','产品种类规则（PCR）'),'pcr'),actor(L('Data prepared by','数据编制方'),'dataGenerator'),actor(L('Verified by','核查方'),'verifier')),long(L('Advice for use','使用建议'),o,'useAdvice',touch)]),
    section(tab,'technology',L('Technology','技术'),'',()=>[long(L('Manufacturing','制造'),o,'manufacturing',touch),long(L('Use of the product','产品用途'),o,'productUsage',touch)]));
  if(o['@id'])page.querySelector('.actions')?.prepend(button('openEPD',attempt(async()=>{if(tab.dirty)throw Error(L('Save the changes first','请先保存修改'));await writeOpenEpd(o);}),'',{title:L('File for EC3 and other databases','用于 EC3 等数据库的文件')}),button('Excel',attempt(async()=>{if(tab.dirty)throw Error(L('Save the changes first','请先保存修改'));save(o.name.replace(/[<>:"/\\|?*]/g,' ')+'.xlsx',new Blob([bytes((await call('epd.excel',{id:o['@id']})).data)]));}),'',{title:L('In the layout of openLCA','采用 openLCA 的格式')}));
  paint();view();
}
