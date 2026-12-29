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
  (document.querySelector('dialog[open]')||document.body).append(t);setTimeout(()=>t.remove(),action?9000:4500);
}
export const attempt=fn=>async(...a)=>{try{return await fn(...a);}catch(e){toast(e.message);}};
export function dialog(title,content,actions=[]){
  const d=E('dialog',{},E('header',{},E('h2',{},title),button('×',()=>d.close(),'icon',{'aria-label':L('Close','关闭')})),E('div','body',content),actions.length&&E('footer',{},actions));
  d.onclose=()=>d.remove();document.body.append(d);d.showModal();return d;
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
