import {L,E,number,percent,say,two,button,field,select,attempt,save,mark as labelled} from './ui.js';
import {line,area,removeButton} from './forms.js';
import {barChart,radarChart,legend} from './charts.js';

export const allocationNames={USE_DEFAULT_ALLOCATION:['As set in each process','按各过程设置'],NO_ALLOCATION:['None','不分配'],PHYSICAL_ALLOCATION:['Physical','物理'],ECONOMIC_ALLOCATION:['Economic','经济'],CAUSAL_ALLOCATION:['Causal','因果']};
const states={partial:['incomplete','不完整'],unavailable:['not available','无结果'],failed:['failed','失败']};
const table=(heads,rows,first=1)=>E('div','scroll',E('table','report-table',E('thead',{},E('tr',{},heads.map((h,i)=>E('th',i<first?'':'num',h)))),E('tbody',{},rows.map(r=>E('tr',{},r.map((c,i)=>E('td',i<first?'':'num',c)))))));
const names=r=>r.variants.map(v=>v.name),missing=i=>!i||i.amount===null;
const value=i=>missing(i)?'—':number(i.amount)+(i.status!=='valid'?' *':'');
const paid=v=>!v.costs?'—':value({amount:v.costs.net,status:v.costs.status||'valid'});
const top=(r,k)=>Math.max(...r.variants.map(v=>Math.abs(v.impacts[k].amount||0)))||1;
export const resultTable=r=>[table([L('Impact category','影响类别'),L('Unit','单位'),...names(r)],[...r.categories.map((c,k)=>[c.name,c.unit,...r.variants.map(v=>value(v.impacts[k]))]),...(r.costs?[[L('Life cycle costs','生命周期成本'),r.costs.currency,...r.variants.map(v=>paid(v))]]:[])],2),r.variants.some(v=>v.costs?.status==='partial'||v.impacts.some(i=>i.status!=='valid'))&&E('p','note',L('* This value misses something. The section on completeness says what.','* 该数值有缺失，详见完整性部分。'))];
export const relativeChart=r=>[legend(names(r)),barChart(r.categories.map((c,k)=>({name:c.name,bars:r.variants.map((v,i)=>({name:v.name,missing:missing(v.impacts[k])&&'—',parts:[{series:i+1,value:(v.impacts[k].amount||0)/top(r,k)}]}))})),{format:percent,label:L('Results relative to the largest variant','相对于最大值的结果')}),E('p','note',L('Each category is scaled to the variant with the largest absolute result.','每个类别以绝对值最大的方案为 100%。'))];
export const contributionChart=(r,c)=>{
  const x=r.contributions[c.id];if(!x?.processes.length)return E('p','note',L('Nothing contributes to this category','没有任何贡献'));
  return [legend([...x.processes.slice(0,8).map(p=>p.name+(p.location?' · '+p.location:'')),...(x.hidden?[null]:[])]),barChart(r.variants.map((v,i)=>({name:v.name,bars:[{name:v.name,parts:[...x.processes.map((p,k)=>({series:k+1,value:p.values[i],name:p.name})),{series:0,value:x.rest[i],name:L('Others','其他')}]}]})),{unit:c.unit,named:true,label:c.name})];
};
// Which categories a score holds, and which it does not. The same rule as on the result page and in the Excel file.
const coverage=r=>{
  const list=(cover,v)=>r.categories.filter((_,k)=>v.weighed.rows[k].cover===cover).map(c=>c.name),a=r.variants[0],none=list('no-factor',a),zero=list('zero-weight',a);
  return [none.length>0&&E('p','note warn',L('Incomplete. This set has no factor for: ','不完整。该方案缺少以下类别的因子：')+none.join(', ')+L('. They are left out, which does not mean that their impact is 0.','。这些类别未计入，不代表其影响为 0。')),
    zero.length>0&&E('p','note',L('Left out on purpose with a weight of 0: ','权重设为 0 而不计入：')+zero.join(', ')),
    ...r.variants.map(v=>{const gaps=[...list('incomplete',v),...list('no-result',v)];return gaps.length>0&&E('p','note warn',L('Incomplete results in "'+v.name+'": ','「'+v.name+'」中不完整的结果：')+gaps.join(', '));})].filter(Boolean);
};
const cell=(v,k,key)=>{const x=v.weighed.rows[k];return x.cover==='no-factor'&&!x[key]?'—':number(x[key])+(x.cover==='incomplete'||x.cover==='no-result'?' *':'');};
const weighted=(key,on)=>r=>{
  const w=r.variants[0].weighed;if(!w?.[on])return E('p','note',L('The project has no set with these factors.','项目未选择含此类因子的方案。'));
  const unit=key==='weighted'?w.unit:'';return [table([L('Impact category','影响类别'),...names(r)],r.categories.map((c,k)=>[c.name,...r.variants.map(v=>cell(v,k,key))])),...coverage(r),legend(names(r)),barChart(r.categories.map((c,k)=>({name:c.name,bars:r.variants.map((v,i)=>({name:v.name,missing:v.weighed.rows[k].cover==='no-factor'&&!v.weighed.rows[k][key]&&'—',parts:[{series:i+1,value:v.weighed.rows[k][key]||0}]}))})),{unit,label:r.nwSet.name}),E('p','note',(key==='weighted'?L('Weighting set: ','加权方案：'):L('Normalisation set: ','归一化方案：'))+r.nwSet.name)];
};
const score=r=>{
  if(!r.variants[0].weighed?.weighting)return E('p','note',L('The project has no set with weighting factors.','项目未选择含加权因子的方案。'));
  const size=k=>Math.max(...r.variants.map(v=>Math.abs(v.weighed.rows[k].weighted||0))),order=r.categories.map((_,k)=>k).sort((a,b)=>size(b)-size(a)),shown=order.filter(k=>r.variants.some(v=>v.weighed.rows[k].weighted)).slice(0,8),rest=order.filter(k=>r.variants.some(v=>v.weighed.rows[k].weighted)).slice(8);
  return [legend([...shown.map(k=>r.categories[k].name),...(rest.length?[null]:[])]),barChart(r.variants.map(v=>({name:v.name,bars:[{name:v.name,parts:[...shown.map((k,i)=>({series:i+1,value:v.weighed.rows[k].weighted||0,name:r.categories[k].name})),{series:0,value:rest.reduce((a,k)=>a+(v.weighed.rows[k].weighted||0),0),name:L('Others','其他')}]}]})),{named:true,unit:r.variants[0].weighed.unit,label:L('Single score','单一得分')}),
    ...coverage(r),E('p','note',L('Weighting is a value choice. ISO 14044 does not allow it for comparative assertions disclosed to the public.','加权属于价值选择。ISO 14044 不允许将其用于向公众公布的比较性论断。'))];
};
const shares=(r,p)=>r.categories.map((c,k)=>p.impacts[k].amount===null?0:p.impacts[k].amount/top(r,k));
const costs=r=>!r.costs?E('p','note',L('Costs are not switched on in this project.','该项目未启用成本计算。')):!r.variants.some(v=>v.costs)?E('p','note',L('No process of the variants has a price.','各方案的过程均无价格。')):[table([L('Variant','方案'),L('Life cycle costs','生命周期成本')+' ('+r.costs.currency+')',L('Added value','增加值')+' ('+r.costs.currency+')'],r.variants.map(v=>[v.name,paid(v),number(v.costs?-v.costs.net:null)])),contributionChart(r,{id:'cost:net',name:L('Life cycle costs','生命周期成本'),unit:r.costs.currency}),E('p','note',L('What a variant sells counts as negative costs.','方案的销售收入计为负成本。'))];
export const components={
  '':[['Text only','仅文字'],()=>''],
  variants:[['Variants','方案'],r=>table([L('Variant','方案'),L('Product system','产品系统'),L('Product and amount','产品与数量'),L('Allocation','分配'),L('Description','说明')],r.variants.map(v=>[v.name,v.system.name,number(v.amount)+' '+v.unit+' '+v.product,two(allocationNames[v.allocation]),v.description]),5)],
  categories:[['Impact categories','影响类别'],r=>[E('p',{},L('Impact method: ','评价方法：')+r.method.name+(r.method.version?' ('+r.method.version+')':'')+(r.regionalized?L(', regionalised','，区域化'):'')),table([L('Impact category','影响类别'),L('Unit','单位'),L('Description','说明')],r.categories.map(c=>[c.name,c.unit,c.description]),3)]],
  parameters:[['Parameters','参数'],r=>{const all=[...new Map(r.variants.flatMap(v=>v.parameters).map(p=>[p.key,p])).values()];return all.length?table([L('Parameter','参数'),L('Process','过程'),...names(r)],all.map(p=>[p.name,p.context||L('global','全局'),...r.variants.map(v=>{const x=v.parameters.find(x=>x.key===p.key);return x?number(x.value):L('as in the database','同数据库');})]),2):E('p','note',L('The variants change no parameters.','各方案未修改参数。'));}],
  results:[['Results','结果'],resultTable],relative:[['Relative results','相对结果'],relativeChart],
  radar:[['Radar chart','雷达图'],r=>r.categories.length<3||r.variants.some(v=>v.impacts.some(i=>i.amount<0))?E('p','note',L('A radar chart needs three categories or more and no negative results.','雷达图需要至少三个类别，且结果不能为负。')):[legend(names(r)),radarChart(r.categories.map(c=>c.name),r.variants.map(v=>({name:v.name,values:shares(r,v)})),L('Results relative to the largest variant','相对于最大值的结果'))]],
  contributions:[['Contributions by process','过程贡献'],r=>r.categories.slice(0,12).map(c=>[E('h4',{},c.name),contributionChart(r,c)])],
  normalised:[['Normalised results','归一化结果'],weighted('normalised','normalisation')],weighted:[['Weighted results','加权结果'],weighted('weighted','weighting')],score:[['Single score','单一得分'],score],
  costs:[['Costs','成本'],costs],
  completeness:[['Completeness','完整性'],r=>[...r.variants.map(v=>{const gaps=v.impacts.filter(i=>i.status!=='valid');return [E('h4',{},v.name),gaps.length?E('p',{},L('Incomplete: ','不完整：')+gaps.map(i=>i.name+' ('+two(states[i.status])+')').join(', ')):E('p',{},L('All results are complete.','所有结果均完整。')),v.warnings.length?E('ul',{},v.warnings.map(w=>E('li',{},say(w.text)+(w.count>1?' ('+w.count+'×)':'')+(w.where.length?' – '+w.where.map(x=>x.name).join(', '):'')))):''];}),...(r.variants[0].weighed?[E('h4',{},L('Normalisation and weighting','归一化与加权')),...(coverage(r).length?coverage(r):[E('p',{},L('Every category is counted.','所有类别均已计入。'))])]:[])]],
  provenance:[['Reproducibility','可重复性'],(r,o)=>table([L('Item','项目'),L('Value','内容')],[[L('Calculated','计算时间'),new Date(r.at).toLocaleString()],[L('Project','项目'),r.project.name+(r.project.version?' '+r.project.version:'')],[L('Impact method','评价方法'),r.method.name+' '+r.method.version],...r.variants.map(v=>[v.name,v.system.name+' '+v.system.version+L(', '+v.processes+' processes','，'+v.processes+' 个过程')]),[L('Recorded result','已记录结果'),o.recorded?o.recorded.software+', '+new Date(o.recorded.at).toLocaleString():L('none','无')]],2)]
};
export const template=()=>[[['Goal and scope','目标与范围'],'variants'],[['Impact assessment','影响评价'],'categories'],[['Parameters','参数'],'parameters'],[['Results','结果'],'results'],[['Comparison','比较'],'relative'],[['Contributions','贡献分析'],'contributions'],[['Interpretation','解释'],''],[['Completeness and limits','完整性与局限'],'completeness'],[['Reproducibility','可重复性'],'provenance']].map(([t,component])=>({title:two(t),text:'',component}));

const paragraphs=t=>(t||'').split(/\n{2,}/).filter(x=>x.trim()).map(x=>E('p','prose',x));
export function reportNode(o,r){
  return E('article','report',E('h1',{},o.name),E('p','report-meta',[r.method.name,L(r.variants.length+' variants',r.variants.length+' 个方案'),new Date(r.at).toLocaleDateString()].join(' · ')),paragraphs(o.description),
    (o.report?.sections||[]).map(s=>{const part=components[s.component]||components[''];return E('section',{},s.title&&E('h2',{},s.title),paragraphs(s.text),...[part[1](r,o)].flat(9).filter(x=>x));}));
}
const css=`:root{--ink:#191919;--ink2:#555;--line:#e2e2e2;--canvas:#fff;--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--s5:#ee7fac;--s6:#008a17;--s7:#6a4ce2;--s8:#ec4647;--s0:#a9adb5}
body{margin:0;background:#fff;color:var(--ink);font:15px/1.6 "Segoe UI","Microsoft YaHei UI","Noto Sans SC","PingFang SC",system-ui,sans-serif}
.report{max-width:820px;margin:0 auto;padding:48px 28px}h1{font-size:28px;line-height:1.25;margin:0 0 6px}h2{font-size:20px;margin:38px 0 10px}h4{margin:22px 0 6px}.report-meta,.note{color:var(--ink2);font-size:13px}.note.warn{color:#8a4b00}.prose{white-space:pre-wrap}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{padding:6px 10px 6px 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{color:var(--ink2);font-weight:500}.num{text-align:right;font-variant-numeric:tabular-nums}.scroll{overflow-x:auto;margin:10px 0}
.chart{display:block;width:100%;height:auto;margin:8px 0}@media print{.report{padding:0}section{break-inside:auto}.chart,tr{break-inside:avoid}h2,h4{break-after:avoid}}
`;
export const chartCss='.chart text{fill:var(--ink);font-size:12px}.chart .tick{fill:var(--ink2);font-size:11px}.chart .value{font-variant-numeric:tabular-nums}.chart .gridline{stroke:var(--line);fill:none}.chart .axis{stroke:var(--ink2);fill:none}.chart .net{stroke:var(--ink);stroke-width:2;fill:none}'
  +[0,1,2,3,4,5,6,7,8].map(i=>`.chart .s${i}{fill:var(--s${i})}.chart-legend .s${i}{background:var(--s${i})}.chart .l${i}{stroke:var(--s${i});fill:var(--s${i});fill-opacity:.1;stroke-width:2}`).join('')+'.chart-legend{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12px;color:var(--ink2);margin:8px 0}.chart-legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px}';
export function saveReport(o,r){
  const page=document.implementation.createHTMLDocument(o.name),node=reportNode(o,r);
  page.documentElement.lang=L('en','zh-CN');page.head.append(Object.assign(page.createElement('meta'),{name:'viewport',content:'width=device-width'}),Object.assign(page.createElement('style'),{textContent:css+chartCss}));page.head.firstChild.before(Object.assign(page.createElement('meta'),{charset:'utf-8'}));page.body.append(node);
  page.head.querySelector('meta').setAttribute('charset','utf-8');save(o.name+'.html',new Blob(['<!doctype html>\n'+page.documentElement.outerHTML],{type:'text/html;charset=utf-8'}));
}
export function reportEditor(o,touch,result,calculate){
  o.report??={sections:template()};const box=E('div',{});
  const paint=()=>{
    const list=o.report.sections,move=(i,d)=>{const [s]=list.splice(i,1);list.splice(i+d,0,s);touch();paint();},r=result();
    box.replaceChildren(E('div','row',button(labelled('plus',L('Section','章节')),()=>{list.push({title:L('New section','新章节'),text:'',component:''});touch();paint();},'small'),button(L('Preview','预览'),attempt(async()=>{if(!result())await calculate();paint();}),'small'),button(L('Save as HTML','保存为 HTML'),attempt(async()=>{if(!result())await calculate();saveReport(o,result());paint();}),'small')),
      E('p','note',L('The report starts with the description of the project. The HTML file needs no other files and can be printed to PDF.','报告以项目说明开头。HTML 文件无需其他文件，可打印为 PDF。')),
      ...list.map((s,i)=>E('div','card',E('div','section-row',field(L('Heading','标题'),line(s,'title',touch)),field(L('Content','内容'),select(Object.entries(components).map(([k,[t]])=>[k,two(t)]),s.component||'',e=>{s.component=e.target.value;touch();})),
        E('span','row',button('↑',()=>move(i,-1),'icon',{disabled:!i,'aria-label':L('Move up ','上移 ')+s.title}),button('↓',()=>move(i,1),'icon',{disabled:i===list.length-1,'aria-label':L('Move down ','下移 ')+s.title}),removeButton(s.title,()=>{list.splice(i,1);touch();paint();}))),area(s,'text',touch,{placeholder:L('Text above the content','内容上方的文字'),'aria-label':L('Text of ','文字：')+s.title}))),
      r?E('div','report-frame',reportNode(o,r)):'');
  };paint();return box;
}
