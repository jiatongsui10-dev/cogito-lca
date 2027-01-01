import {L,E,call,button,field,select,number,percent,toast,attempt,dialog,picker,say,mark as labelled,two,fill,save,downloadJob} from './ui.js';
import {open} from './app.js';
import {refOf,line,area,head,grid,removeButton,numeric,refField,check,section} from './forms.js';
import {redef,redefKey,pickParameter} from './model.js';
import {allocationNames,resultTable,relativeChart,contributionChart,components,reportEditor,chartCss} from './report.js';
import {withLegend} from './charts.js';
import {saveFigure} from './figure.js';

document.head.append(E('style',{textContent:chartCss}));
const codes={gone:['This variant no longer exists','该方案已不存在'],new:['New variant','新增方案'],settings:['Other settings than recorded','设置与记录不同'],'no-category':['Category missing','类别缺失'],'new-category':['New category, not in the record','新增类别，记录中没有'],differs:['Other value','数值不同'],score:['Other score','得分不同'],status:['Other status','状态不同'],unit:['Other unit','单位不同'],currency:['Other currency','货币不同']};
const states={valid:['complete','完整'],partial:['incomplete','不完整'],unavailable:['not available','无结果'],failed:['failed','失败']};
const settingNames={method:['Impact method','评价方法'],'method-version':['Version of the impact method','评价方法版本'],regionalized:['Regionalised','区域化'],set:['Normalisation and weighting set','归一化与加权方案'],'score-unit':['Unit of the score','得分单位'],normalisation:['Normalisation','归一化因子'],weights:['Weight','权重']};
const unknownNames={weights:['normalisation and weighting factors','归一化与加权因子'],status:['status of the results','结果状态'],unit:['units','单位']};
const rowName=r=>r.kind==='score'?L('Single score','单一得分'):r.kind==='costs'?L('Life cycle costs','生命周期成本'):r.category;
// Variants stand side by side, one column each, with the settings and parameters in rows.
export function projectPage(page,o,touch,{},tab){
  o.variants??=[];const facts=new Map(),box=E('div',{}),method=E('div',{}),out=E('div',{}),keep=tab.project??={view:'results'};
  const changed=()=>{keep.old=!!keep.result;touch();};
  const know=async id=>{if(!facts.has(id))facts.set(id,await call('project.system',{id}));return facts.get(id);};
  const units=new Map(),unitsOf=async flow=>{if(!units.has(flow))units.set(flow,await call('units',{flow}));return units.get(flow);};
  const paintMethod=attempt(async()=>{
    const id=o.impactMethod?.['@id'],sets=id?(await call('get',{type:'ImpactMethod',id})).object.nwSets||[]:[];
    fill(method,E('div','grid2',refField(L('Impact method','评价方法'),o,'impactMethod','ImpactMethod',()=>{delete o.nwSet;changed();paintMethod();}),
      field(L('Normalisation and weighting','归一化与加权'),select([['',L('None','无')],...sets.map(s=>[s['@id'],s.name])],o.nwSet?.['@id']||'',e=>{const s=sets.find(s=>s['@id']===e.target.value);if(s)o.nwSet={'@type':'NwSet','@id':s['@id'],name:s.name};else delete o.nwSet;changed();},{disabled:!sets.length}))),
      E('div','row',check(L('Regionalised','区域化'),o,'isWithRegionalization',changed),check(L('Life cycle costs','生命周期成本'),o,'isWithCosts',changed)));
  });
  const setSystem=async(v,r)=>{const f=await know(r.id);Object.assign(v,{productSystem:refOf('ProductSystem',r),amount:f.amount,unit:f.unit,flowProperty:f.flowProperty,parameterRedefs:structuredClone(f.redefs)});};
  const add=()=>picker('ProductSystem',L('Product system','产品系统'),attempt(async r=>{
    const v={'@type':'ProjectVariant',allocationMethod:'USE_DEFAULT_ALLOCATION'};await setSystem(v,r);let name=r.name,i=2;while(o.variants.some(x=>x.name===name))name=r.name+' '+i++;v.name=name;o.variants.push(v);changed();await paint();}));
  async function paint(){
    const list=o.variants;for(const v of list){const f=await know(v.productSystem['@id']);await unitsOf(f.flow);}
    const keys=new Map();for(const v of list)for(const p of v.parameterRedefs||[])if(!keys.has(redefKey(p)))keys.set(redefKey(p),p);
    const row=(label,cell,cls)=>E('tr',cls||'',E('th',{scope:'row'},label),list.map(v=>E('td',{},cell(v)))),name=v=>L(' of ','：')+v.name;
    fill(box,head(L('Variants','方案'),list.length,button(labelled('plus',L('Variant','方案')),add,'small'),list.length&&button(labelled('plus',L('Parameter','参数')),attempt(async()=>{
      const all=new Map();for(const v of list)for(const p of (await know(v.productSystem['@id'])).parameters)all.set(p.key.toLowerCase(),p);
      pickParameter([...all].filter(([k])=>!keys.has(k)).map(([,p])=>p),p=>{for(const v of list)if(facts.get(v.productSystem['@id']).parameters.some(x=>x.key.toLowerCase()===p.key.toLowerCase()))(v.parameterRedefs??=[]).push(redef(p));changed();paint();});}),'small')),
      list.length?E('div','scroll',E('table','variants',E('tbody',{},row(L('Name','名称'),v=>line(v,'name',changed,{'aria-label':L('Name of the variant','方案名称')}),'names'),
        row(L('Product system','产品系统'),v=>button(v.productSystem.name,()=>picker('ProductSystem',L('Product system','产品系统'),attempt(async r=>{await setSystem(v,r);changed();paint();})),'pickfield',{'aria-label':L('Product system','产品系统')+name(v),title:v.productSystem.name})),
        row(L('Amount','数量'),v=>{const all=units.get(facts.get(v.productSystem['@id']).flow),at=all.findIndex(u=>u.unit['@id']===v.unit?.['@id']&&u.flowProperty['@id']===(v.flowProperty?.['@id']??u.flowProperty['@id']));return E('span','amount-pair',numeric(v,'amount',changed,{'aria-label':L('Amount','数量')+name(v)}),select(all.map((u,i)=>[i,u.unit.name]),at,e=>{v.unit=all[+e.target.value].unit;v.flowProperty=all[+e.target.value].flowProperty;changed();},{'aria-label':L('Unit','单位')+name(v)}));}),
        row(L('Allocation','分配'),v=>select(Object.entries(allocationNames).map(([k,t])=>[k,two(t)]),v.allocationMethod||'NO_ALLOCATION',e=>{v.allocationMethod=e.target.value;changed();},{'aria-label':L('Allocation','分配')+name(v)})),
        row(L('Description','说明'),v=>area(v,'description',touch,{'aria-label':L('Description','说明')+name(v)})),
        [...keys].map(([k,p])=>E('tr','parameter',E('th',{scope:'row'},p.name,E('small',{},p.context?.name||L('global','全局')),removeButton(p.name,()=>{for(const v of list)v.parameterRedefs=(v.parameterRedefs||[]).filter(x=>redefKey(x)!==k);changed();paint();})),list.map(v=>{
          const x=(v.parameterRedefs||[]).find(x=>redefKey(x)===k),own=facts.get(v.productSystem['@id']).parameters.find(x=>x.key.toLowerCase()===k);
          return E('td',{},x?numeric(x,'value',changed,{'aria-label':p.name+name(v)}):own?button(number(own.value),()=>{(v.parameterRedefs??=[]).push(redef(own));changed();paint();},'pickfield faded',{title:L('Value of the database. Click to change it in this variant.','数据库中的值，点击可为该方案修改。')}):E('span','faded','—'));}))),
        row(L('Included','参与计算'),v=>E('span','row',E('input',{type:'checkbox',checked:!v.isDisabled,'aria-label':L('Included','参与计算')+name(v),onchange:e=>{v.isDisabled=!e.target.checked;changed();}}),button(L('Duplicate','复制'),()=>{const c=structuredClone(v);let i=2;while(o.variants.some(x=>x.name===v.name+' '+i))i++;c.name=v.name+' '+i;o.variants.splice(o.variants.indexOf(v)+1,0,c);changed();paint();},'small'),removeButton(v.name,()=>{o.variants.splice(o.variants.indexOf(v),1);changed();paint();})))))):E('p','empty',L('Add a product system for each variant to compare.','为要比较的每个方案添加一个产品系统。')));
  }
  const calculate=async()=>{keep.result=await call('project.run',{object:o});keep.old=false;show();};
  const excel=attempt(async()=>{const {data}=await call('project.excel',{result:keep.result});save(o.name+'.xlsx',new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));});
  const views={results:['Results','结果'],relative:['Relative','相对结果'],contributions:['Contributions','贡献'],normalised:['Normalised','归一化'],weighted:['Weighted','加权'],score:['Single score','单一得分'],costs:['Costs','成本']};
  function show(){
    const r=keep.result;if(!r){fill(out);return;}
    const can={normalised:r.variants[0].weighed?.normalisation,weighted:r.variants[0].weighed?.weighting,score:r.variants[0].weighed?.weighting,costs:!!r.costs},list=Object.entries(views).filter(([k])=>can[k]!==false&&(can[k]||!(k in can)));if(!list.some(([k])=>k===keep.view))keep.view='results';
    const body=E('div',{}),c=r.categories.find(c=>c.id===keep.category)||r.categories[0],one=new Set(r.variants.map(v=>v.reference.flow+'|'+v.reference.amount)).size>1;
    fill(body,...[keep.view==='contributions'?[E('div','narrow',field(L('Impact category','影响类别'),select(r.categories.map(c=>[c.id,c.name]),c.id,e=>{keep.category=e.target.value;show();}))),contributionChart(r,c)]:keep.view==='results'?[resultTable(r),change(r)]:components[keep.view][1](r,o)].flat(9));
    fill(out,keep.old&&E('p','finding warning',L('The project has changed since this calculation.','该计算之后项目已有修改。')),one&&E('p','finding warning',L('The variants have different products or amounts. Compare them only if they fulfil the same function.','各方案的产品或数量不同，只有功能相同时才能比较。')),
      ...r.variants.filter(v=>v.status!=='valid').map(v=>E('p','finding warning',L('"'+v.name+'" is not complete. See the warnings of its product system.','「'+v.name+'」的结果不完整，请查看其产品系统的提示。'))),
      E('div','model-bar',E('div','segments',list.map(([k,t])=>E('button',{type:'button','aria-pressed':String(k===keep.view),onclick:()=>{keep.view=k;show();}},two(t)))),E('div','actions',body.querySelector('svg.chart')&&['svg','png'].map(t=>button(L('Figure ','图 ')+t.toUpperCase(),attempt(()=>figure(body,t)),'small')),button(L('Excel','Excel'),excel,'small'))),body);
  }
  const change=r=>{
    if(r.variants.length<2)return null;const [a,...rest]=r.variants;
    return [E('h4',{},L('Change against "'+a.name+'"','相对于「'+a.name+'」的变化')),E('div','scroll',E('table','report-table',E('tbody',{},[E('tr',{},E('th',{},L('Impact category','影响类别')),rest.map(v=>E('th','num',v.name))),...r.categories.map((c,k)=>E('tr',{},E('td',{},c.name),rest.map(v=>{const x=a.impacts[k].amount,y=v.impacts[k].amount;return E('td','num',!x||y===null?'—':(y>=x?'+':'')+percent((y-x)/Math.abs(x)));})))])))];
  };
  const figure=(body,type)=>{const svg=body.querySelector('svg.chart');return withLegend(svg,(drawing,area)=>saveFigure(drawing,o.name+' '+two(views[keep.view]),type,area));};
  // The recorded result travels with the project, so anyone can see whether it still comes out.
  const recordResult=attempt(async()=>{if(!keep.result||keep.old)await calculate();o.recorded=await call('project.record',{result:keep.result});touch();toast(L('Recorded. Save the project to keep it.','已记录，保存项目后生效。'));paintStudy();});
  const compareNow=attempt(async()=>{
    await calculate();const d=await call('project.compare',{recorded:o.recorded,result:keep.result}),bad=d.rows.filter(r=>r.code);
    const plain=v=>v===null||v===undefined||v===''?L('none','无'):v===true?L('yes','是'):v===false?L('no','否'):typeof v==='number'?number(v):v,off=bad.filter(r=>r.code!=='settings').length;
    dialog(L('Comparison with the recorded result','与已记录结果的比较'),[E('p',d.values?'finding':'finding warning',d.values?L('Values: all '+d.rows.filter(r=>!r.code).length+' are the same.','数值：全部 '+d.rows.filter(r=>!r.code).length+' 个一致。'):L('Values: '+off+(off===1?' difference.':' differences.'),'数值：有 '+off+' 处差异。')),
      E('p',d.alike&&!d.unknown.length?'finding':'finding warning',d.alike?d.unknown.length?L('Settings: cannot be checked in full. The record comes from an earlier version and does not hold: ','设置：无法完整核对。该记录由旧版本生成，缺少：')+d.unknown.map(k=>two(unknownNames[k])).join(', ')+L('. Record the result again to add them.','。重新记录结果即可补全。'):L('Settings: the same as recorded.','设置：与记录一致。'):d.values&&d.settings.every(s=>s.key==='method-version')&&!bad.length?L('Settings: only the version number of the impact method differs. It rises each time the method is saved.','设置：仅评价方法的版本号不同。每次保存评价方法，版本号都会增加。'):L('Settings: not the recorded ones.','设置：与记录不同。')),
      d.settings.length>0&&grid([L('Setting','设置'),L('Impact category','影响类别'),L('Recorded','记录值'),L('Now','当前值')],d.settings.slice(0,300).map(s=>E('tr',{},E('td',{},two(settingNames[s.key])),E('td',{},s.category||''),E('td','num',plain(s.before)),E('td','num',plain(s.after)))),'plain'),
      grid([L('Variant','方案'),L('Impact category','影响类别'),L('Recorded','记录值'),L('Now','当前值'),L('Difference','差异')],(bad.length?bad:d.rows).slice(0,300).map(r=>E('tr',{},E('td',{},r.variant),E('td',{},rowName(r)||'',r.code&&E('small',{},two(codes[r.code])+(r.statuses?': '+r.statuses.map(s=>two(states[s]||[s,s])).join(' → '):'')+(r.units?': '+r.units.map(u=>u||'—').join(' → '):''))),E('td','num',number(r.before)),E('td','num',number(r.after)),E('td','num',r.difference===undefined||r.difference===null?'—':r.difference?percent(r.difference):'0'))),'plain')||''].filter(Boolean)).classList.add('wide');
  });
  const pack=attempt(async()=>{
    if(tab.dirty||!o['@id'])throw Error(L('Save the changes first','请先保存修改'));
    const c=await call('project.contents',{id:o['@id']}),leave=new Set(),status=E('p','note');
    const go=button(L('Create the package','生成数据包'),async()=>{go.disabled=true;status.textContent=L('Writing…','写入中…');try{const {id}=await call('project.package',{id:o['@id'],leave:[...leave]});for(;;){const j=await call('file.view',{id});if(j.state==='failed')throw Error(say(j.error));if(j.state==='done'){downloadJob(id);d.close();toast(j.result.left?L(j.result.left+' data sets were left out. study.json lists them.','有 '+j.result.left+' 个数据集未包含，见 study.json。'):L('Package saved','数据包已保存'));break;}await new Promise(f=>setTimeout(f,300));}}catch(e){status.textContent=e.message;go.disabled=false;}},'primary');
    const d=dialog(L('Package for others','供他人重算的数据包'),[E('p',{},L('The package holds the project, its product systems, the impact method and the processes chosen here: '+c.objects+' data sets.','数据包含项目、产品系统、评价方法及此处选择的过程，共 '+c.objects+' 个数据集。')),!o.recorded&&E('p','finding warning',L('No result is recorded. Without one, others cannot compare theirs.','尚未记录结果，他人将无法对照。')),
      E('p','finding warning',L('Leave out background data that you may not pass on, such as ecoinvent. Others then need the same database.','请勿包含无权转发的背景数据，例如 ecoinvent。对方需要拥有相同的数据库。')),E('h4',{},L('Processes by folder','各文件夹中的过程')),
      c.folders.map(f=>E('label','check',E('input',{type:'checkbox',checked:true,onchange:e=>{e.target.checked?leave.delete(f.name):leave.add(f.name);}}),E('span',{},f.name||L('Without folder','无文件夹')),E('small',{},f.count))),status].flat().filter(Boolean),[go]);
  });
  const study=E('div','row study'),paintStudy=()=>fill(study,button(L('Record this result','记录当前结果'),recordResult),o.recorded&&button(L('Compare with the recorded result','与已记录结果比较'),compareNow),button(L('Package for others…','供他人重算的数据包…'),pack),o.recorded&&E('small',{},L('Recorded ','记录于 ')+new Date(o.recorded.at).toLocaleString()+' · '+o.recorded.software));
  paintMethod();attempt(paint)();paintStudy();show();
  page.append(method,box,head(L('Results','结果'),undefined,button(labelled('calculate',L('Calculate variants','计算各方案')),attempt(calculate),'primary')),out,study,section(tab,'report',L('Report','报告'),'',()=>reportEditor(o,touch,()=>keep.old?null:keep.result,calculate)));
}
