import {enter,leave,still} from './motion.js';
const key=document.querySelector('meta[name=key]').content;
history.replaceState(null,'','/?key='+key);
export const ui={language:(navigator.language||'').startsWith('zh')?'zh':'en'};
export const L=(en,zh)=>ui.language==='zh'?zh:en;

// Messages from the service are English. These patterns give the common ones in Chinese.
const zh=[
  [/^A name is required$/,'请填写名称'],[/^The amount must be a positive number$|^The amount must be positive$/,'需求量必须为正数'],
  [/^"(.+)" has no quantitative reference$/,'「$1」没有定量参考流'],[/^No quantitative reference$/,'没有定量参考流'],
  [/^Nothing supplies "(.+)"$/,'「$1」没有供应过程'],[/^"(.+)" has (\d+) possible providers and none is chosen$/,'「$1」有 $2 个可选供应过程，尚未指定'],
  [/^No provider for "(.+)"\. Its upstream burden is missing$/,'「$1」没有供应过程，结果缺少其上游负荷'],
  [/^"(.+)" has (\d+) possible providers\. "(.+)" was used because none is set$/,'「$1」有 $2 个可选供应过程，未指定，已采用「$3」'],
  [/^(\d+) of (\d+) elementary flows have no factor in this method$/,'$2 个基本流中有 $1 个在此方法中没有特征化因子'],
  [/^This method covers none.*$/,'此方法不含该系统的任何基本流，下面的零不是有效结果'],
  [/^Several products and no allocation\. .*$/,'多产品过程未设分配，每个产品都计入全部负荷，联产品相加会重复计算'],[/^Several products and no allocation method$/,'有多个产品但未设分配方法'],
  [/^Physical allocation factors were missing.*$/,'缺少物理分配因子，已按产品量推算'],[/^Allocation factors add up to (.+) instead of 1$/,'分配因子之和为 $1，应为 1'],
  [/^No description of scope, year or data source$/,'未说明范围、年份或数据来源'],[/^No location$/,'未填写地点'],[/^Only the reference flow is listed$/,'仅列出参考流'],
  [/^"(.+)" is an estimate that still needs a source$/,'「$1」为估计值，仍需补充来源'],[/^"(.+)" is listed twice on the same side$/,'「$1」在同一侧重复列出'],
  [/^"(.+)" has the amount 0$/,'「$1」的数量为 0'],[/^"(.+)" has a negative amount$/,'「$1」的数量为负'],
  [/^Mass in (.+) kg, mass out ([\d.e+-]+) kg(.*)$/,'输入质量 $1 kg，输出质量 $2 kg'],
  [/^Still used by (.+)$/,'仍被引用：$1'],[/^This object was changed elsewhere.*$/,'该对象已在别处修改，请重新打开后再保存'],
  [/^The model changed after this proposal.*$/,'提案生成后模型已变化，请让助手更新提案'],[/^Cannot reach openLCA\..*$/,'无法连接 openLCA。请打开数据库、启动 IPC 服务并核对端口'],
  [/^The process network has no stable solution\..*$/,'过程网络没有稳定解。请检查是否有过程耗尽自身产出'],[/^A database with this name already exists$/,'已有同名数据库'],
  [/^No exchange or parameter in this system has an uncertainty distribution$/,'该系统的交换和参数均未设置不确定性分布'],
  [/^(.+) was not found\. Install it, sign in, and check the path in Settings\.$/,'未找到 $1。请安装并登录，再到设置核对路径'],
  [/^The type of a flow in use cannot change$/,'使用中的流不能更改类型'],[/^An import cannot be undone.*$/,'导入无法撤销，请先用单独的数据库试导入'],
  [/^This object was changed again later\. .*$/,'该对象之后又有修改，请先撤销较晚的修改'],[/^Unknown parameter "(.+)"$/,'未知参数「$1」'],
  [/^Choose a unit that fits "(.+)"$/,'请为「$1」选择匹配的单位'],[/^This package uses the openLCA 1 format\..*$/,'该文件为 openLCA 1 格式，请用 openLCA 2 打开后重新导出 JSON-LD'],
  [/^No openLCA JSON-LD data was found.*$/,'文件中没有 openLCA JSON-LD 数据。ecoSpold 或 ILCD 请先导入 openLCA 2 再导出 JSON-LD']
];
export function say(message){
  if(ui.language!=='zh')return message;
  for(const [pattern,text] of zh)if(pattern.test(message))return message.replace(pattern,text);
  return message;
}
async function post(url,body,raw){
  let res;
  try{res=await fetch(url,{method:'POST',headers:{'X-Key':key},body});}catch{throw Error(L('The calculation service does not respond. Restart Cogito LCA.','计算服务没有响应，请重新启动 Cogito LCA。'));}
  if(raw&&res.ok)return res.blob();
  const data=await res.json();
  if(!res.ok)throw Error(say(data.error));
  return data;
}
export const call=(method,args={})=>post('/api/'+method,JSON.stringify(args));
export const upload=(file,mode)=>post('/import?mode='+mode,file);
export const exportAll=()=>post('/export','{}',true);

export function E(tag,props={},...children){
  const el=document.createElement(tag);
  if(typeof props==='string')props={class:props};
  for(const [k,v] of Object.entries(props)){
    if(v===undefined||v===null||v===false)continue;
    if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);
    else if(k in el&&!['list','style','role'].includes(k)&&!k.startsWith('aria'))el[k]=v;else el.setAttribute(k,v===true?'':v);
  }
  el.append(...children.flat().filter(c=>c!==undefined&&c!==null&&c!==false));
  return el;
}
const shapes={
  calculate:'M4 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM5.5 5h5M5.5 8.2h.01M8 8.2h.01M10.5 8.2h.01M5.5 11h.01M8 11h.01M10.5 11h.01',
  scenarios:'M3 13.5V8M8 13.5v-11M13 13.5V6',
  history:'M2.6 6.3A5.6 5.6 0 1 1 2.4 9M2.3 2.8v3.5h3.5M8 5v3.2l2.1 1.3',
  transfer:'M5 13V3.5M2.5 6 5 3.5 7.5 6M11 3v9.5M8.5 10l2.5 2.5 2.5-2.5',
  settings:'M2 5h5.5M11.5 5H14M2 11h2.5M8.5 11H14M11.5 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM8.5 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
  assistant:'M3 3h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H8l-3 2.5V11H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z',
  ProductSystem:'M2 3h4v3H2zM10 3h4v3h-4zM10 10h4v3h-4zM6 4.5h4M12 6v4',
  Process:'M4.5 4h6v8h-6zM1.5 8h3M10.5 8h4M12.7 6.2 14.5 8l-1.8 1.8',
  Flow:'M8 2s4.5 4.6 4.5 7.5a4.5 4.5 0 0 1-9 0C3.5 6.6 8 2 8 2z',
  ImpactMethod:'M2.5 12a5.8 5.8 0 1 1 11 0M8 11l2.3-3.8',
  Parameter:'M1.5 8.5h2.7l2-5 3.3 9 2-4h3',
  search:'M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM10 10l3.5 3.5',
  plus:'M8 3.5v9M3.5 8h9',
  save:'M4 2.5h8v11L8 10.5l-4 3z',
  download:'M8 2.5V10M5 7.2 8 10l3-2.8M3 13.5h10',
  compare:'M3 5h10M10.3 2.5 12.9 5l-2.6 2.5M13 11H3M5.7 8.5 3.1 11l2.6 2.5',
  chevron:'m6.5 4.5 3.5 3.5-3.5 3.5',
  send:'M8 13V3.2M4 7.2l4-4 4 4',
  check:'m3.5 8.5 3 3 6-7',
  text:'M3 4h10M3 8h10M3 12h6'
};
export const svg=(tag,attributes={},...children)=>{const e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attributes))e.setAttribute(k,v);e.append(...children);return e;};
export const icon=name=>svg('svg',{viewBox:'0 0 16 16',class:'glyph','aria-hidden':'true'},svg('path',{d:shapes[name]}));
export const mark=(name,text)=>[icon(name),E('span',{},text)];
export const fill=(el,...c)=>{el.replaceChildren(...c.flat().filter(x=>x!==undefined&&x!==null&&x!==false));return el;};
export const button=(label,onclick,style='',props={})=>E('button',{type:'button',class:'btn '+style,onclick,...props},label);
export const field=(label,control,hint)=>E('label','field',E('span',{},label),control,hint&&E('small',{},hint));
export const select=(options,value,onchange,props={})=>{const s=E('select',{onchange,...props},options.map(([v,t])=>E('option',{value:v},t)));if(value!==undefined)s.value=value;return s;};
export function number(v,digits=5){
  if(v===null||v===undefined||!Number.isFinite(v))return '—';
  if(v===0)return '0';
  const a=Math.abs(v);
  return a>=1e6||a<1e-3?v.toExponential(digits-2).replace('-','−').replace('e+','e').replace('e-','e−'):Number(v.toPrecision(digits)).toLocaleString('en-US',{maximumFractionDigits:10}).replace('-','−');
}
export const percent=v=>Number.isFinite(v)?(v*100).toFixed(Math.abs(v)<.0995?1:0).replace('-','−')+'%':'—';
export function toast(text,action){
  document.querySelector('.toast')?.remove();
  const t=E('div',{class:'toast',role:'status'},E('span',{},text),action&&button(action.label,()=>{t.remove();action.run();},'small'));
  (document.querySelector('dialog[open]')||document.body).append(t);enter(t,{y:14,duration:240});
  let timer;const arm=()=>{timer=setTimeout(()=>leave(t,10),action?9000:4500);};
  t.onmouseenter=()=>clearTimeout(timer);t.onmouseleave=arm;arm();
}
export const attempt=fn=>async(...a)=>{try{return await fn(...a);}catch(e){toast(e.message);}};
export function dialog(title,content,actions=[]){
  const d=E('dialog',{},E('header',{},E('h2',{},title),button('×',()=>d.close(),'icon',{'aria-label':L('Close','关闭')})),E('div','body',content),actions.length&&E('footer',{},actions));
  d.onclose=()=>setTimeout(()=>d.remove(),still()?0:200);document.body.append(d);d.showModal();return d;
}
export const ask=(title,text,yes)=>new Promise(resolve=>{
  const d=dialog(title,E('p',{},text),[button(L('Cancel','取消'),()=>d.close()),button(yes,()=>{resolve(true);d.close();},'primary')]);
  d.addEventListener('close',()=>resolve(false));
});
export function save(name,data,type='text/csv;charset=utf-8'){
  const a=E('a',{href:URL.createObjectURL(data instanceof Blob?data:new Blob(['\ufeff',data],{type})),download:name});
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
// Text that a spreadsheet would run as a formula is kept as text.
export const csv=rows=>rows.map(r=>r.map(v=>{
  if(typeof v==='number')return String(v);
  let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;
  return /[",\n\r]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
}).join(',')).join('\r\n');
export const kinds={ProductSystem:['Product systems','产品系统'],Process:['Processes','过程'],Flow:['Flows','流'],ImpactMethod:['Impact methods','评价方法'],Parameter:['Global parameters','全局参数']};
export const flowTypes={PRODUCT_FLOW:['Product','产品'],WASTE_FLOW:['Waste','废物'],ELEMENTARY_FLOW:['Elementary','基本流']};
export const two=p=>p?L(...p):'';

export function picker(type,title,choose,{filter=()=>true,query=''}={}){
  const list=E('div','pick-list'),input=E('input',{type:'search',placeholder:L('Search name, category or ID','按名称、分类或 ID 搜索'),value:query});
  const d=dialog(title,[input,list]);d.classList.add('picker');let timer,seq=0;
  const load=attempt(async()=>{
    const n=++seq,rows=(await call('list',{type,query:input.value,limit:400})).filter(filter);
    if(n!==seq)return;
    list.replaceChildren(...rows.map(r=>E('button',{type:'button',class:'pick',onclick:()=>{d.close();choose(r);}},E('strong',{},r.name),E('small',{},[two(flowTypes[r.flowType]),r.unit,r.location,r.category].filter(Boolean).join(' · ')))),
      ...(rows.length?[]:[E('p','empty',L('Nothing found','没有找到'))]));
  });
  input.oninput=()=>{clearTimeout(timer);timer=setTimeout(load,150);};
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)list.querySelector('button')?.click();};
  load();input.focus();
}
