import {L,E,faultText,call,button,field,select,number,percent,toast,attempt,picker,say,csv,save,kinds,two,dialog,fill,icon,mark,svg as S} from './ui.js';
import {draw as drawLine,enter,motion,glide,morph} from './motion.js';
import {app,open,refresh,askAssistant} from './app.js';
import {comparison} from './compare.js';
import {coverage} from './coverage.js';
import {pictures,everyProcess,places,byGroup,weighted,people,dataQuality,distribution,follow,lineChart} from './analysis.js';

const signed=v=>(v>0?'+':'')+percent(v);
// A supplier can be a process, another product system or a stored result. Results have no page of their own yet.
const visit=(type,id,name)=>()=>open(type||'Process',id,name);
const reach=(type,id,name)=>{const run=visit(type,id,name);return run?button(name,run,'link'):name;};
export const allocations=[['DEFAULT',['As set in each process','按各过程设置']],['NONE',['None','不分配']],['PHYSICAL',['Physical','物理']],['ECONOMIC',['Economic','经济']],['CAUSAL',['Causal','因果']]];
const states={valid:['Complete','完整'],partial:['Incomplete','不完整'],unavailable:['Not available','无结果'],failed:['Failed','计算失败']};
const chip=s=>s&&s!=='valid'?E('span','state '+s,two(states[s])):'';
const causes={
  'place-missing':['Has factors only for other places. It counts as 0 here','只有其他地点的因子，此处按 0 计入'],
  'place-only':['Has factors only for single places. They count only in a regionalised calculation','只有特定地点的因子，仅在区域化计算中采用'],
  'factor-invalid':['The factor cannot be used','因子无法使用'],'factor-formula':['The formula of the factor cannot be calculated, so the stored value is used','因子公式无法计算，已采用存储的数值'],
  'stored-gap':['A stored result has no value for this category','已存储的结果不含此类别的数值'],'category-missing':['The method lists this category, but it is not in the database','评价方法列出了此类别，但数据库中没有']};
const cause=i=>two(causes[i.code]||[i.code,i.code])+(i.text?': '+say(i.text):'');
const issueLine=i=>E('div','finding warning',E('span',{},i.flow&&reach('Flow',i.flow.id,i.flow.name),i.flow&&' · ',cause(i)+(i.count>1?' ('+i.count+'×)':'')+(i.places.length?' · '+i.places.join(', '):'')),i.processes.length?E('span','where',i.processes.map(p=>reach(p.type,p.id,p.name))):null);
// The same reasons for many runs or steps: what failed, how often, and in which process.
const problemText=p=>[p.category,p.flow,p.code==='failed'?L('No result','无结果')+': '+say(p.text):causes[p.code]?cause(p):say(p.text||p.code)].filter(Boolean).join(' · ');
const problemLine=(p,times)=>E('div','finding warning',E('span',{},problemText(p)+(times?' ('+times+')':'')),p.where.length?E('span','where',p.where.map(x=>reach(x.type,x.id,x.name))):null);
const changedNote=r=>r.revision!==undefined&&r.revision!==app.state.revision&&E('p','finding note',L('The database has changed since this was calculated. All values here belong to the version at the start of the calculation.','计算开始后数据库已有修改。此处所有数值均属于计算开始时的版本。'));
const issueNote=i=>(i.issues||[]).map(x=>[x.code,x.flow?.name,x.places.join('/'),x.processes.map(p=>p.name).join('/')].filter(Boolean).join(' | ')).join('; ')+(i.more?'; +'+i.more:'');
export async function calculation(tab,{target}={}){
  const setup=tab.setup??={target,amount:'',allocation:'DEFAULT',regionalized:false,parameters:{}};
  const methods=await call('list',{type:'ImpactMethod'});
  // An empty method stands for the inventory only.
  setup.method??=localStorage.method===''?'':methods.find(m=>m.id===localStorage.method)?.id||methods[0]?.id||'';
  const page=tab.node,out=E('div','result'),form=E('div','setup-form'),start=E('div','starts'),line=E('div','busy-line'),params=E('div','parameters');
  const chosen=button(setup.target?.name||L('Choose…','选择…'),()=>{
    const d=dialog(L('What to calculate','计算对象'),E('div','row',['ProductSystem','Process'].map(type=>button(two(kinds[type]),()=>{d.close();picker(type,two(kinds[type]),r=>aim({type,id:r.id,name:r.name}));}))));
  },'pickfield');
  const aim=target=>{setup.target=target;setup.parameters={};setup.amount='';amount.value='';chosen.textContent=target.name;start.remove();return Promise.all([paintOptions(),paintParams()]);};
  const amount=E('input',{type:'number',step:'any',min:0,value:setup.amount,placeholder:L('Stored amount','已设定的量'),oninput:e=>{setup.amount=e.target.value;}});
  const run=button(mark('calculate',L('Calculate','计算')),()=>go(),'primary');
  const args=()=>{
    if(!setup.target)throw Error(L('Choose what to calculate','请选择计算对象'));
    return {target:{type:setup.target.type,id:setup.target.id,...(setup.target.set&&{set:setup.target.set})},method:setup.method||null,...(setup.nwSet&&{nwSet:setup.nwSet}),amount:setup.amount===''?undefined:+setup.amount,allocation:setup.allocation,regionalized:!!setup.regionalized,parameters:{...setup.parameters}};
  };
  let nwName='';
  const extra=E('div','setup few'),paintOptions=attempt(async()=>{
    const o=await call('calculate.options',{target:setup.target,method:setup.method||null});
    if(!o.nw.some(x=>x.id===setup.nwSet))setup.nwSet='';if(!o.sets.some(x=>x.name===setup.target?.set))delete setup.target?.set;
    const named=()=>{nwName=o.nw.find(x=>x.id===setup.nwSet)?.name||'';};named();
    fill(extra,o.nw.length>0&&field(L('Normalisation and weighting','归一化与加权'),select([['',L('None','无')],...o.nw.map(x=>[x.id,x.name])],setup.nwSet,e=>{setup.nwSet=e.target.value;named();})),
      o.sets.length>1&&field(L('Parameter set','参数集'),select(o.sets.map(x=>[x.baseline?'':x.name,x.name+(x.baseline?L(' (baseline)','（基准）'):'')]),setup.target.set||'',e=>{if(e.target.value)setup.target.set=e.target.value;else delete setup.target.set;setup.parameters={};paintParams();})));
  });
  // After a calculation the settings fold into one line that names everything that is not as usual. The button to calculate moves along, so there is always exactly one.
  const words=E('span','setup-words'),foldLine=E('button',{type:'button',class:'setup-line','aria-expanded':'false',onclick:()=>{fold(!setup.folded);if(!setup.folded)enter(form,{y:-6,duration:200});}},icon('chevron'),words,E('span','setup-change')),top=E('div',{class:'setup-top',hidden:true},foldLine);
  const summary=()=>{
    const method=methods.find(m=>m.id===setup.method),changed=Object.keys(setup.parameters).length;let stale=false;try{stale=!!tab.kept&&JSON.stringify(args())!==JSON.stringify(tab.kept.a);}catch{}
    const r=tab.kept?.a.target.id===setup.target?.id?tab.kept?.r:null;
    fill(words,E('strong',{},setup.target?.name||''),' '+[setup.amount!==''?setup.amount+(r?' '+r.unit:''):r&&!stale?number(r.amount)+' '+r.unit:L('stored amount','已设定的量'),method?.name||L('No method','无评价方法'),two(allocations.find(([k])=>k===setup.allocation)[1]),setup.nwSet&&nwName,setup.target?.set,setup.regionalized&&L('regionalised','区域化'),changed&&L(changed+(changed===1?' parameter changed':' parameters changed'),'已改 '+changed+' 个参数')].filter(Boolean).join(' · '),stale&&E('span','state',L('Changed, not calculated yet','已修改，尚未计算')));
  };
  const fold=on=>{
    setup.folded=on;form.hidden=on;top.hidden=!tab.kept;foldLine.setAttribute('aria-expanded',String(!on));summary();foldLine.lastChild.textContent=on?L('Change','修改'):L('Hide the settings','收起设置');
    (on?top:form.querySelector('.setup')).append(run);
  };
  form.addEventListener('input',()=>{if(tab.kept)summary();});form.addEventListener('change',()=>{if(tab.kept)summary();});
  form.append(E('div','setup',field(L('Product system or process','产品系统或过程'),chosen),field(L('Impact method','评价方法'),select([...methods.map(m=>[m.id,m.name]),['',L('No method (inventory only)','不使用方法（仅清单）')]],setup.method,e=>{setup.method=e.target.value;localStorage.method=setup.method;paintOptions();})),
    field(L('Amount (reference unit)','需求量（参考单位）'),amount),field(L('Allocation','分配'),select(allocations.map(([k,t])=>[k,two(t)]),setup.allocation,e=>{setup.allocation=e.target.value;})),
    E('label',{class:'check',title:L('Uses impact factors for single places where the method has them. Off, only the general factors count, as in openLCA.','方法含有特定地点的因子时采用这些因子。关闭时只用通用因子，与 openLCA 相同。')},E('input',{type:'checkbox',checked:setup.regionalized,onchange:e=>{setup.regionalized=e.target.checked;}}),E('span',{},L('Regionalised','区域化'))),run),extra,params);
  page.replaceChildren(E('h1',{},L('Calculation','计算')),top,form,line,start,out);
  const paintParams=attempt(async()=>{
    if(!setup.target){params.replaceChildren();return;}
    const list=await call('parameters',{target:setup.target}),changed=Object.keys(setup.parameters).length;
    params.replaceChildren(list.length?E('details',{open:!!changed},E('summary',{},L('Parameters for this run','本次计算的参数')+' '+list.length),E('div','param-grid',list.slice(0,200).map(p=>field(p.name,E('input',{type:'number',step:'any',value:setup.parameters[p.key]??p.value,oninput:e=>{const v=+e.target.value;if(e.target.value===''||v===p.value)delete setup.parameters[p.key];else setup.parameters[p.key]=v;}}),[p.process,p.description].filter(Boolean).join(' · '))))):'');
  });
  await paintOptions();await paintParams();
  let busy=false;
  const go=attempt(async()=>{
    if(busy)return;const a=args(),focused=document.activeElement===run;busy=run.disabled=true;
    // The previous result stays, dimmed and out of reach, until the new one is there.
    out.inert=true;out.classList.toggle('had',!!out.querySelector('.detail-view'));out.classList.add('busy');line.classList.add('on');line.setAttribute('role','progressbar');line.setAttribute('aria-label',L('Calculating…','计算中…'));
    try{
      const r=await call('calculate',a);
      tab.kept={r,a};tab.rename(()=>L('Result: ','结果：')+r.target.name);if(!r.method&&!r.costs)setup.view='inventory';await tab.present();fold(true);
      call('settings',{recent:{type:a.target.type,id:a.target.id}}).then(s=>{app.state.recent=s.recent;},()=>{});
    }catch(e){tab.kept=null;tab.commands=null;fold(false);out.replaceChildren(E('p','finding error',e.message));}finally{busy=run.disabled=out.inert=false;out.classList.remove('busy');line.classList.remove('on');line.removeAttribute('role');if(focused)run.focus({preventScroll:true});}
  });
  // The page may be drawn again in another language while a calculation runs, so the newest page shows the result.
  tab.present=()=>{
    const {r,a}=tab.kept,subjects=[...r.impacts,...(r.costs?[{id:'cost:net',unit:r.costs.currency,amount:r.costs.net,status:'valid',issues:[],get name(){return L('Life cycle costs','生命周期成本');}},{id:'cost:added',unit:r.costs.currency,amount:-r.costs.net,status:'valid',issues:[],get name(){return L('Added value','增加值');}}]:[])];r.subjects=subjects;
    const flow=id=>{const f=r.inventory.find(f=>'flow:'+f.id===id);return f&&{id,name:f.name,unit:f.unit,amount:f.amount,status:'valid',issues:[]};};r.find=id=>subjects.find(i=>i.id===id)||flow(id);
    let category=r.find(setup.category)?setup.category:(subjects.find(i=>i.amount!==null)||subjects[0])?.id||(r.inventory[0]?'flow:'+r.inventory[0].id:'');
    tab.describe=()=>({result_id:r.id,target:r.target,method:r.method,category_id:category,costs:r.costs,...(r.nw&&{single_score:{set:r.nw.name,score:r.nw.score,unit:r.nw.unit,complete:r.nw.complete}}),impacts:r.impacts.slice(0,30).map(({id,name,unit,amount,status})=>({id,name,unit,amount,status}))});
    return show(r,a,()=>category,c=>{category=setup.category=c;});
  };
  if(tab.relabel&&tab.kept){await tab.present();fold(!!setup.folded);}else if(setup.target)go();else{
    // An empty page offers what was calculated last, or the product systems if there is nothing yet.
    const last=(app.state.recent||[]).length?(await call('model.nodes',{ids:app.state.recent.map(r=>r.id)})).filter(n=>!n.missing&&n.type!=='Result').slice(0,6):[];
    const rows=last.length?last:(await call('list',{type:'ProductSystem',limit:6})).map(r=>({type:'ProductSystem',id:r.id,name:r.name}));
    if(rows.length&&!setup.target)fill(start,E('h3',{},last.length?L('Calculated last','最近算过'):two(kinds.ProductSystem)),E('div','recent',rows.map(n=>E('button',{type:'button',class:'start',onclick:attempt(async()=>{await aim({type:n.type,id:n.id,name:n.name});await go();})},icon(n.type),E('span',{},n.name),E('small',{},[last.length>0&&two(kinds[n.type]),n.location].filter(Boolean).join(' · ')),icon('calculate')))));
  }
  function show(r,a,category,choose){
    const again=!!out.querySelector('.detail-view'),impacts=E('div',{}),detail=out.querySelector('.detail-view')||E('div','detail-view');let view=setup.view||'processes';
    const name=()=>r.find(category())||{id:'',name:'',unit:'',amount:null,status:'valid',issues:[]};
    const keep=()=>{
      const n=E('input',{value:r.target.name,maxLength:200}),d=dialog(L('Save as scenario','保存为情景'),field(L('Name','名称'),n),[button(L('Save','保存'),attempt(async()=>{await call('scenario.save',{name:n.value,setup:a});d.close();toast(L('Scenario saved','情景已保存'),{label:L('Compare','比较'),run:()=>open('scenarios','',()=>L('Scenarios','情景')).load()});}),'primary')]);n.select();
    };
    const compare=()=>openlcaCheck(r,a),any=r.subjects.some(i=>i.amount!==null),check=a.target.type==='ProductSystem'&&r.method;
    const vary=()=>open('sensitivity','',()=>L('Sensitivity: ','敏感性：')+r.target.name,{key:JSON.stringify(a),setup:a,name:r.target.name,category:category(),impacts:r.impacts.filter(i=>i.amount!==null),costs:r.costs});
    const explain=()=>askAssistant(L('Explain this result. What drives ','解释这个结果：')+name().name+L(', which assumptions matter most, and what should I check before I use it?',' 主要由什么决定，哪些假设影响最大，使用前应核实什么？'));
    tab.commands=()=>[{label:L('Export CSV','导出 CSV'),icon:'download',run:table},{label:L('More exports','更多导出'),icon:'download',run:()=>exporting(r)},{label:L('Save as scenario','保存为情景'),icon:'save',run:keep},...(any?[{label:L('Sensitivity and uncertainty','敏感性与不确定性'),icon:'Parameter',run:vary}]:[]),...(check?[{label:L('Compare with openLCA','与 openLCA 核对'),icon:'compare',run:compare}]:[]),{label:L('Explain','解释结果'),icon:'assistant',run:explain}];
    const table=()=>save(r.target.name+'.csv',csv([[r.target.name,r.amount,r.unit,r.method?.name||'no method',r.allocation,r.regionalized?'regionalised':'',r.at,r.target.set||''],[],['Impact category','Amount','Unit','Status','Missing in this total','ID'],...r.impacts.map(i=>[i.name,i.amount,i.unit,i.status,issueNote(i),i.id]),...(r.costs?[['Life cycle costs',r.costs.net,r.costs.currency]]:[]),...(r.nw?[[],['Normalisation and weighting',r.nw.name],['Impact category','Normalised','Weighted','Unit','In the score'],...r.nw.rows.map(x=>[x.name,x.normalised,x.weighted,r.nw.unit,x.cover]),...(r.nw.score===null?[]:[['Single score','',r.nw.score,r.nw.unit,r.nw.complete?'complete':'incomplete']])]:[]),...(r.warnings.length?[[],['Warning','Code','Times','Where'],...r.warnings.map(w=>[w.text,w.code,w.count,w.where.map(x=>x.name).join('; ')])]:[]),[],['Direction','Flow','Type','Category','Amount','Unit','Has factor'],...r.inventory.map(f=>[f.input?'input':'output',f.name,f.type,f.category,f.amount,f.unit,f.characterized?'yes':'no'])]));
    out.replaceChildren(
      E('div','result-head',E('p',{},E('strong',{},number(r.amount)+' '+r.unit+' '+r.product),E('br'),E('small',{},[r.method?.name||L('No method','无评价方法'),r.nw?.name,r.target.set,L(r.check.processes+' processes',r.check.processes+' 个过程'),r.regionalized&&L('regionalised','区域化'),r.check.ms+' ms'].filter(Boolean).join(' · '))),E('div','actions',
        button(mark('save',L('Save as scenario','保存为情景')),keep),any&&button(mark('Parameter',L('Sensitivity and uncertainty','敏感性与不确定性')),vary),
        check&&button(mark('compare',L('Compare with openLCA','与 openLCA 核对')),compare),
        button(mark('download',L('Export CSV','导出 CSV')),table),
        button(mark('download',L('More exports','更多导出')),()=>exporting(r)),
        button(mark('assistant',L('Explain','解释结果')),explain))),
      ...r.warnings.map(w=>E('div','finding warning',E('span',{},say(w.text)+(w.count>1?' ('+w.count+'×)':'')),w.where.length?E('span','where',w.where.map(x=>reach(x.type,x.id,x.name))):null)),
      impacts,detail);
    if(!again)enter(out,{y:8,duration:240});
    const paintImpacts=()=>impacts.replaceChildren(!r.subjects.length?'':E('table','impacts',E('thead',{},E('tr',{},E('th',{},r.impacts.length?L('Impact category','影响类别'):L('Costs','成本')),E('th','num',L('Result','结果')),E('th',{},L('Unit','单位')))),E('tbody',{},r.subjects.map(i=>E('tr',{'data-id':i.id,'aria-selected':String(i.id===category()),onclick:()=>{choose(i.id);for(const x of impacts.querySelectorAll('tbody tr'))x.setAttribute('aria-selected',String(x.dataset.id===i.id));paintDetail();}},E('td',{},E('button',{type:'button',class:'btn link'},i.name),chip(i.status)),E('td','num strong',number(i.amount)),E('td',{},i.unit))))));
    let seq=0;
    const paintDetail=attempt(async()=>{
      const id=category(),impact=!/^(flow|cost):/.test(id),whole=[['inventory',L('Inventory','清单')],...(r.nw?[['weighted',L('Normalised and weighted','归一化与加权')]]:[]),...(r.has.quality?[['quality',L('Data quality','数据质量')]]:[]),...(r.has.social?[['social',L('Social','社会')]]:[])];
      const single=id?[['processes',L('By process','按过程')],['all',L('All processes','全部过程')],['tree',L('Supply chain','供应链')],['sankey',L('Sankey diagram','桑基图')],...(impact?[['flows',L('By flow','按基本流')],['coverage',L('Coverage','因子覆盖')]]:[]),['places',L('By place','按地点')],['groups',L('By group','按分组')]]:[];
      if(![...single,...whole].some(([k])=>k===view))view=single.length?'processes':'inventory';
      const n=++seq,entire=whole.some(([k])=>k===view),strip=(list,label)=>list.length>0&&E('div',{class:'segments',role:'group','aria-label':label},list.map(([k,t])=>E('button',{type:'button','aria-pressed':String(k===view),onclick:()=>{view=setup.view=k;paintDetail();}},t)));
      const tabs=E('div','views',strip(single,L('Views of the selected row','所选行的视图')),strip(whole,L('Views of the whole result','整个结果的视图')));
      let body;const args={result:r.id,category:id},title=r.target.name+' '+name().name;
      try{
        if(view==='processes'||view==='flows'){
          const c=await call('contributions',{...args,limit:20});
          body=view==='processes'?bars(c.processes.map(p=>({label:p.name,note:p.location,amount:p.amount,run:visit(p.type,p.process,p.name)})).filter(p=>p.amount),c.total,c.category.unit,c.rest):bars(c.flows.map(f=>({label:f.name,note:f.category,amount:f.amount,run:visit(f.type,f.id,f.name)})),c.total,c.category.unit);
        }else if(view==='coverage')body=await coverage(args,{reach,name:title,setup});
        else if(view==='tree')body=await tree(args);
        else if(view==='sankey')body=await sankey(args,setup,title);
        else if(view==='all')body=await everyProcess(args,{reach,name:title});
        else if(view==='places')body=await places(args,{bars,name:title});
        else if(view==='groups')body=await byGroup(args,{bars,name:title,groups:r.has.groups,setup});
        else if(view==='weighted')body=weighted(r.nw,r.impacts);
        else if(view==='quality')body=await dataQuality(args,{setup,reach});
        else if(view==='social')body=await people(args,{reach,name:r.target.name});
        else body=inventory(r,setup,id=>{choose(id);view=setup.view='processes';for(const x of impacts.querySelectorAll('tbody tr'))x.setAttribute('aria-selected','false');paintDetail();});
      }catch(e){body=E('p','finding error',e.message);}
      if(n!==seq)return;
      const same=detail.dataset.view===view;detail.dataset.view=view;
      morph(detail,()=>detail.replaceChildren(E('div','detail-head',E('h2',{},entire?whole.find(([k])=>k===view)[1]:name().name),!entire&&E('span','headline',number(name().amount),E('small',{},name().unit),chip(name().status))||''),
        ...(entire?[]:[...name().issues.slice(0,8).map(issueLine),name().issues.length>8?E('p','note',L((name().issues.length+(name().more||0)-8)+' more flows are affected. The CSV export lists them.','另有 '+(name().issues.length+(name().more||0)-8)+' 个流受影响，详见导出的 CSV。')):'']),tabs,body));
      glide(detail,tabs.querySelector('[aria-pressed=true]'));if(!same)enter(body,{y:6,duration:200});
    });
    paintImpacts();return paintDetail();
  }
}
function bars(rows,total,unit,rest=0){
  if(Math.abs(rest)>Math.abs(total)*1e-9)rows=[...rows,{label:L('All others','其余合计'),amount:rest,muted:true}];
  if(!rows.length)return E('p','empty',L('Nothing contributes to this category','没有任何贡献'));
  const low=Math.min(0,...rows.map(r=>r.amount)),high=Math.max(0,...rows.map(r=>r.amount)),span=high-low||1,at=v=>(v-low)/span*100;
  return E('div','bars',rows.map(r=>E('div',{class:'bar-row','data-row':r.label+'|'+(r.note||'')},E('span','bar-label',r.run?button(r.label,r.run,'link'):r.label,r.note&&E('small',{},r.note)),
    E('span','bar',E('i',{style:'left:'+at(0)+'%',class:'zero'}),E('i',{class:'fill '+(r.muted?'muted':r.amount<0?'negative':''),style:'left:'+at(Math.min(0,r.amount))+'%;width:'+Math.max(.3,Math.abs(r.amount)/span*100)+'%'})),
    E('span','num',number(r.amount)+' '+unit),E('span','num share',total?signed(r.amount/Math.abs(total)):''))),
    E('div','bar-row total',E('span','bar-label',L('Total','合计')),E('span',{}),E('span','num',number(total)+' '+unit),E('span','num share','')));
}
async function tree(args){
  const box=E('div','supply');
  const line=(n,path,data,depth)=>{
    const wrap=E('div',{}),kids=E('div',{hidden:true});let loaded=false;
    const toggle=E('button',{type:'button',class:'twist',disabled:n.leaf,'aria-expanded':'false','aria-label':L('Suppliers of ','上游：')+n.name,onclick:attempt(async()=>{
      if(!loaded){const t=await call('tree',{...args,path});loaded=true;kids.append(...t.children.slice(0,40).map(c=>line(c,[...path,c.node],data,depth+1)));if(Math.abs(t.self.direct)>1e-12*Math.abs(data.total))kids.append(own(t.self,data,depth+1));}
      kids.hidden=!kids.hidden;toggle.setAttribute('aria-expanded',String(!kids.hidden));if(!kids.hidden)[...kids.children].slice(0,14).forEach((k,i)=>enter(k,{y:-6,duration:180,delay:i*14}));})},icon('chevron'));
    wrap.append(E('div',{class:'supply-row',style:'--depth:'+depth},toggle,E('span','supply-name',reach(n.type,n.process,n.name),E('small',{},number(n.need)+' '+n.unit+' '+(n.product||''))),E('span','num',number(n.amount)+' '+data.unit),E('span','num share',data.total?signed(n.amount/Math.abs(data.total)):'')),kids);
    if(!depth&&!n.leaf)toggle.click();
    return wrap;
  };
  const own=(n,data,depth)=>E('div',{class:'supply-row faded',style:'--depth:'+depth},E('span','twist',''),E('span','supply-name',L('Direct emissions and resources','直接排放与资源')),E('span','num',number(n.direct)+' '+data.unit),E('span','num share',data.total?signed(n.direct/Math.abs(data.total)):''));
  const data=await call('tree',{...args,path:[0]});box.append(line(data.self,[0],data,0));return box;
}
function inventory(r,setup,trace){
  const state=setup.inventory??={query:'',only:'',limit:300},box=E('div',{}),list=E('div',{}),open1=f=>f.type!=='ELEMENTARY_FLOW',bare=f=>!open1(f)&&!f.characterized;
  const find=E('input',{type:'search',placeholder:L('Search flows','搜索流'),value:state.query,oninput:()=>{state.query=find.value;state.limit=300;paint();}});
  const paint=()=>{
    const words=state.query.toLowerCase().split(/\s+/).filter(Boolean),rows=r.inventory.filter(f=>(state.only==='bare'?bare(f):state.only==='open'?open1(f):true)&&words.every(w=>(f.name+' '+f.category).toLowerCase().includes(w)));
    fill(list,E('div','scroll',E('table',{},E('thead',{},E('tr',{},[L('Direction','方向'),L('Flow','流'),L('Category','分类'),L('Amount','数量'),L('Unit','单位'),'',''].map(t=>E('th',{},t)))),E('tbody',{},rows.slice(0,state.limit).map(f=>E('tr',{},E('td',{},f.input?L('Input','输入'):L('Output','输出')),E('td',{},reach('Flow',f.id,f.name)),E('td',{},f.category),E('td','num',number(f.amount)),E('td',{},f.unit),
      E('td',{},E('small','faded',open1(f)?L('product or waste without a link','未链接的产品或废物'):!r.method||f.characterized?'':L('no factor in this method','此方法无因子'))),E('td',{},button(L('Trace','追踪来源'),()=>trace('flow:'+f.id),'small',{title:L('Show which processes cause this flow','查看由哪些过程产生')}))))))),
      !rows.length&&E('p','empty',L('Nothing found','没有找到')),rows.length>state.limit&&button(L('Show more ('+(rows.length-state.limit)+')','显示更多（'+(rows.length-state.limit)+'）'),()=>{state.limit+=1000;paint();},'small'));
  };
  const some=r.method?r.inventory.filter(bare).length:0,loose=r.inventory.filter(open1).length,options=[['',L('All flows','全部流')+' ('+r.inventory.length+')'],...(some?[['bare',L('Not covered by the method','方法未覆盖')+' ('+some+')']]:[]),...(loose?[['open',L('Products and waste without a link','未链接的产品和废物')+' ('+loose+')']]:[])];
  if(!options.some(o=>o[0]===state.only))state.only='';
  box.append(E('div','row filters',find,select(options,state.only,e=>{state.only=e.target.value;state.limit=300;paint();})),list);paint();return box;
}
const bytes=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
function exporting(r){
  const note=E('p','note',''),get=format=>attempt(async()=>{
    note.textContent=L('Preparing the file…','正在生成文件…');
    try{const f=await call('result.export',{result:r.id,format});save(f.name,new Blob([bytes(f.data)]));note.textContent=L('Saved: ','已保存：')+f.name;}catch(e){note.textContent=e.message;}
  }),n=E('input',{value:r.target.name+' '+L('result','结果'),maxLength:200});
  let kind='Process';
  const d=dialog(L('Export this result','导出此结果'),[E('h3',{},L('As a file','导出为文件')),E('div','row',button(L('Excel workbook','Excel 工作簿'),get('xlsx')),button(L('Matrices (CSV, Excel, NumPy, MatLab)','矩阵（CSV、Excel、NumPy、MatLab）'),get('matrices'))),note,
    E('h3',{},L('As a data set in this database','保存为本数据库中的数据')),E('p','note',L('Other models can use it as a supplier. A process holds the inventory and works with every method. A result also holds the impacts of this method.','其他模型可将其用作供应商。过程只含清单，适用于所有方法；结果还包含该方法的影响值。')),
    field(L('Name','名称'),n),field(L('Type','类型'),select([['Process',L('Process (inventory)','过程（清单）')],['Result',L('Result (inventory and impacts)','结果（清单与影响）')],...(r.has.groups&&r.impacts.length?[['Epd',L('EPD (one module per analysis group)','EPD（每个分析组为一个模块）')]]:[])],kind,e=>{kind=e.target.value;})),
    button(L('Save data set','保存数据'),attempt(async()=>{const o=kind==='Epd'?{type:'Epd',...await call('epd.create',{result:r.id,name:n.value})}:await call('result.save',{result:r.id,name:n.value,kind});await refresh();d.close();toast(L('Saved: ','已保存：')+o.name,{label:L('Open','打开'),run:()=>open(o.type,o.id,o.name)});}),'primary')]);
}
async function sankey(args,setup,title){
  const o=setup.sankey??={cutoff:1,limit:25},box=E('div',{}),list=E('div',{});
  const load=attempt(async()=>{const g=network(await call('sankey',{...args,cutoff:o.cutoff/100,limit:o.limit}));fill(list,g,pictures(g.querySelector('svg'),title));});
  const entry=(key,min,max)=>E('input',{type:'number',min,max,step:'any',value:o[key],onchange:e=>{const v=+e.target.value;if(e.target.value!==''&&v>=min&&v<=max){o[key]=key==='limit'?Math.round(v):v;load();}else e.target.value=o[key];}});
  box.append(E('div','row filters',field(L('Cut-off, % of the total','截断值（占总量 %）'),entry('cutoff',0,100)),field(L('Most processes','最多过程数'),entry('limit',1,200))),list);await load();return box;
}
// Layers follow the longest shortest path from the product, so supply runs from left to right. The width of a line is its share.
function network(g){
  const depth=new Map([[0,0]]),queue=[0];
  while(queue.length){const j=queue.shift();for(const l of g.links)if(l.to===j&&!depth.has(l.from)){depth.set(l.from,depth.get(j)+1);queue.push(l.from);}}
  const nodes=g.nodes.filter(n=>depth.has(n.node)),max=Math.max(...depth.values()),layers=Array.from({length:max+1},()=>[]);
  for(const n of nodes)layers[depth.get(n.node)].push(n);
  const W=190,H=58,GX=100,GY=20,rows=Math.max(...layers.map(l=>l.length)),height=rows*(H+GY)+20,width=(max+1)*(W+GX)-GX+20,pos=new Map();
  layers.forEach((layer,d)=>{layer.sort((a,b)=>Math.abs(b.total)-Math.abs(a.total));layer.forEach((n,i)=>pos.set(n.node,{x:10+(max-d)*(W+GX),y:10+(height-20-layer.length*(H+GY)+GY)/2+i*(H+GY)}));});
  // Links leave and arrive in the order of the boxes they lead to, so they cross less and stay apart.
  const links=g.links.filter(l=>pos.has(l.from)&&pos.has(l.to)&&l.from!==l.to),port=new Map(),load=new Map();
  for(const l of links)for(const k of ['f'+l.from,'t'+l.to])load.set(k,(load.get(k)||0)+Math.abs(l.share));
  const scale=(H-8)/Math.max(1,...load.values()),wide=l=>Math.max(1,Math.abs(l.share)*scale);
  for(const [side,other] of [['from','to'],['to','from']])for(const n of nodes){
    const at=links.filter(l=>l[side]===n.node).sort((a,b)=>pos.get(a[other]).y-pos.get(b[other]).y),all=at.reduce((s,l)=>s+wide(l),0),gap=at.length>1?Math.max(0,Math.min(6,(H-8-all)/(at.length-1))):0;let y=-(all+gap*(at.length-1))/2;
    for(const l of at){port.set(side+links.indexOf(l),y+wide(l)/2);y+=wide(l)+gap;}
  }
  const near=new Map(nodes.map(n=>[n.node,new Set([n.node])])),boxes=new Map(),edges=[];
  const trace=node=>{svg.classList.toggle('tracing',node!==null);if(node===null)return;for(const [k,b] of boxes)b.classList.toggle('on',near.get(node).has(k));for(const e of edges)e.path.classList.toggle('on',e.from===node||e.to===node);};
  const svg=S('svg',{viewBox:'0 0 '+width+' '+height,width,height,role:'img','aria-label':L('Supply network','供应网络')});
  // Broad credits are hatched, since dashes of a broad line look like the rungs of a ladder. Thin ones stay dashed. The pattern is part of the drawing, so exported pictures have it too.
  const hatch='credit-'+crypto.randomUUID().slice(0,8),broad=l=>l.share<0&&wide(l)>=5;
  if(links.some(broad))svg.append(S('defs',{},S('pattern',{id:hatch,width:7,height:7,patternUnits:'userSpaceOnUse',patternTransform:'rotate(45)'},S('rect',{width:7,height:7,class:'hatch-ground'}),S('rect',{width:2.6,height:7,class:'hatch-line'}))));
  links.forEach((l,i)=>{
    const a=pos.get(l.from),b=pos.get(l.to);
    const back=b.x<=a.x,x1=a.x+(back?0:W),y1=a.y+H/2+port.get('from'+i),x2=b.x+(back?W:0),y2=b.y+H/2+port.get('to'+i),m=back?-60:GX/2;
    const d=b.x===a.x?`M${a.x+W} ${y1} C${a.x+W+45} ${y1} ${a.x+W+45} ${y2} ${a.x+W} ${y2}`:`M${x1} ${y1} C${x1+m} ${y1} ${x2-m} ${y2} ${x2} ${y2}`;
    const path=S('path',{d,class:'edge'+(broad(l)?' credit':l.share<0?' negative':''),'stroke-width':wide(l),...(broad(l)&&{style:`stroke:url(#${hatch})`})},S('title',{},number(l.amount)+' '+g.unit+' · '+percent(l.share)));
    near.get(l.from).add(l.to);near.get(l.to).add(l.from);edges.push({path,from:l.from,to:l.to});svg.append(path);
    const wait=Math.min(depth.get(l.from),6)*90+60;
    if(l.share<0)motion(path,[{opacity:0},{}],320,{delay:wait});else drawLine(path,460,wait);
  });
  for(const n of nodes){
    const p=pos.get(n.node),cut=n.name.length>25?n.name.slice(0,24)+'…':n.name;
    const box=S('g',{class:'node'+(n.node===0?' root':''),transform:`translate(${p.x} ${p.y})`,tabindex:0,role:'button'},S('rect',{width:W,height:H,rx:8}),S('text',{x:10,y:23},cut),S('text',{x:10,y:43,class:'sub'},number(n.total,4)+' '+g.unit+(g.total?' · '+signed(n.total/Math.abs(g.total)):'')),S('title',{},n.name));
    box.onclick=visit(n.type,n.process,n.name)||(()=>{});box.onkeydown=e=>{if(e.key==='Enter')box.onclick();};
    box.onmouseenter=box.onfocus=()=>trace(n.node);box.onmouseleave=box.onblur=()=>trace(null);boxes.set(n.node,box);svg.append(box);
    motion(box,[{opacity:0},{}],240,{delay:Math.min(depth.get(n.node),6)*70});
  }
  return E('div',{},E('p','note',L('Each box shows the value of the process with its supply chain, and each line the part that goes to the next process. Shares are relative to the size of the total and overlap. Hatched bands and dashed lines are credits.','方框为该过程含上游的数值，连线为传递给下一过程的部分。份额相对于总量的绝对值，且相互重叠。斜纹带和虚线为抵扣。')+(g.hidden?' '+L(g.hidden+' smaller processes are hidden.','隐藏了 '+g.hidden+' 个较小的过程。'):'')),E('div','network',svg));
}
export async function scenarios(tab){
  const all=await call('scenario.list'),page=tab.node;
  page.replaceChildren(E('h1',{},L('Scenarios','情景')));
  if(!all.length){page.append(E('p','empty',L('Save a calculation as a scenario to compare it here.','将计算保存为情景后可在此比较。')));return;}
  const methods=new Map(all.map(s=>[s.method.id,s.method.name||L('No method','无评价方法')]));
  const kept=tab.kept=tab.relabel&&tab.kept||{};
  const paint=(method,shown)=>{
    kept.method=method;
    const list=all.filter(s=>s.method.id===method),cats=[...new Map(list.flatMap(s=>s.impacts).map(i=>[i.id,i])).values()];let base=list.find(s=>s.id===kept.base)||list[0];
    const box=E('div',{}),draw=category=>{
      kept.category=category;
      const amount=s=>s.impacts.find(i=>i.id===category)?.amount,state=s=>s.impacts.find(i=>i.id===category)?.status||'',b=amount(base),mixed=new Set(list.map(s=>s.amount+'|'+s.unit+'|'+s.product)).size>1,mixedAllocation=new Set(list.map(s=>s.allocation)).size>1;
      morph(box,()=>fill(box,field(L('Impact category','影响类别'),select(cats.map(c=>[c.id,c.name]),category,e=>draw(e.target.value))),
        mixed&&E('p','finding warning',L('These scenarios have different products or amounts. Compare them only if the functional unit is the same.','这些情景的产品或数量不同，只有功能单位一致时才能比较。')),
        new Set(list.map(s=>!!s.regionalized)).size>1&&E('p','finding warning',L('Some of these scenarios use regionalised factors and some do not.','部分情景采用区域化因子，部分没有。')),
        mixedAllocation&&E('p','finding warning',L('These scenarios use different allocation methods.','这些情景采用了不同的分配方法。')),
        list.some(s=>state(s)&&state(s)!=='valid')&&E('p','finding warning',L('Results marked here miss something, so their change against the baseline may not be real. Open the calculation to see what.','带标记的结果有缺失，与基准的差异不一定真实。请打开计算查看缺失内容。')),
        list.some(s=>!state(s))&&E('p','finding note',L('Some scenarios were saved by an earlier version, which did not check whether a result is complete.','部分情景由旧版本保存，当时未检查结果是否完整。')),
        list.some(s=>s.revision!==app.state.revision)&&E('p','finding note',L('The database has changed since some of these were calculated. Saved values stay as they were.','部分情景计算后数据库已有修改，保存的数值保持当时结果。')),
        bars2(list,amount,cats.find(c=>c.id===category).unit,b,state)));
      box.firstChild.classList.add('narrow');
    };
    function bars2(list,amount,unit,b,state){
      const top=Math.max(...list.map(s=>Math.abs(amount(s)||0)))||1,low=Math.min(0,...list.map(s=>amount(s)||0)),high=Math.max(0,...list.map(s=>amount(s)||0)),span=high-low||top;
      return E('table','scenario-table',E('thead',{},E('tr',{},[L('Baseline','基准'),L('Scenario','情景'),'',L('Result','结果'),L('Change','变化'),L('Settings','设置'),''].map(t=>E('th',{},t)))),E('tbody',{},list.map(s=>{const v=amount(s);return E('tr',{'data-row':s.id},
        E('td',{},E('input',{type:'radio',name:'base',checked:s===base,'aria-label':L('Baseline','基准')+' '+s.name,onchange:()=>{base=s;kept.base=s.id;draw(cats.find(c=>c.name===box.querySelector('select').selectedOptions[0].text).id);}})),
        E('td',{},E('strong',{},s.name),E('small',{},new Date(s.at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}))),E('td','bar-cell',E('span','bar',E('i',{class:'zero',style:'left:'+(-low/span*100)+'%'}),Number.isFinite(v)&&E('i',{class:'fill'+(v<0?' negative':''),style:'left:'+((Math.min(0,v)-low)/span*100)+'%;width:'+Math.max(.3,Math.abs(v)/span*100)+'%'}))),
        E('td','num',Number.isFinite(v)?number(v)+' '+unit:'—',chip(state(s))),E('td','num',s===base||!b||!Number.isFinite(v)?'—':signed((v-b)/Math.abs(b))),E('td',{},E('small',{},[number(s.amount)+' '+s.unit,two(allocations.find(a=>a[0]===s.allocation)?.[1]),...(s.regionalized?[L('regionalised','区域化')]:[]),...(s.target?.set?[s.target.set]:[]),...Object.entries(s.parameters).map(([k,v])=>k.split('::').at(-1)+' = '+v)].join(' · '))),
        E('td',{},button('×',attempt(async()=>{await call('scenario.remove',{id:s.id});tab.load();}),'icon',{'aria-label':L('Remove ','移除 ')+s.name})));})));
    }
    fill(page,E('div','result-head',E('h1',{},L('Scenarios','情景')),all.length>1&&button(L('Update a paper…','更新论文…'),()=>open('update','',()=>L('Update a paper','更新论文'))),button(L('Export CSV','导出 CSV'),()=>save('scenarios.csv',csv([['Scenario','Date','Product','Amount','Unit','Allocation','Regionalised','Parameters',...cats.flatMap(c=>[c.name+' ('+c.unit+')',c.name+': status'])],...list.map(s=>[s.name,s.at,s.product,s.amount,s.unit,s.allocation,s.regionalized?'yes':'no',Object.entries(s.parameters).map(([k,v])=>k.split('::').at(-1)+'='+v).join('; '),...cats.flatMap(c=>{const i=s.impacts.find(i=>i.id===c.id);return [i?.amount??'',i?i.status||'not checked':'unavailable'];})])])))),
      methods.size>1&&field(L('Impact method','评价方法'),select([...methods],method,e=>paint(e.target.value))),box);
    draw(cats.some(c=>c.id===shown)?shown:cats[0].id);
  };
  paint(kept.method||all.at(-1).method.id,kept.category);
}
export async function sensitivityView(tab,{setup,name,category,impacts:given,costs}){
  const impacts=[...given,...(costs?[{id:'cost:net',name:L('Life cycle costs','生命周期成本'),unit:costs.currency}]:[])];if(!impacts.some(i=>i.id===category))category=impacts[0]?.id;
  const page=tab.node,out=E('div',{}),mc=E('div',{}),span=E('div',{}),kept=tab.kept=tab.relabel&&tab.kept||{step:.1,runs:1000,category,pins:[],range:{key:'',from:'',to:'',steps:11}};let chosen=kept.category;
  const step=select([[.05,'±5%'],[.1,'±10%'],[.2,'±20%'],[.5,'±50%']],kept.step,e=>{kept.step=+e.target.value;}),runs=E('input',{type:'number',min:10,max:100000,value:kept.runs,onchange:e=>{kept.runs=+e.target.value;}}),seed=E('input',{type:'number',min:0,step:1,value:kept.seed??1,onchange:e=>{kept.seed=+e.target.value;}});
  const unit=()=>impacts.find(i=>i.id===chosen).unit;
  const go=button(L('Vary parameters','逐项改变参数'),attempt(async()=>{
    go.disabled=true;try{
      const r=kept.sensitivity=await call('sensitivity',{...setup,category:chosen,step:+step.value});showSensitivity(r);
    }finally{go.disabled=false;}
  }),'primary');
  function showSensitivity(r){
      if(!r.rows.length){out.replaceChildren(E('p','empty',L('This system has no parameters. Replace an amount in a process with a parameter first.','该系统没有参数。请先在过程中用参数代替数量。')));return;}
      const top=Math.max(...r.rows.flatMap(x=>[Math.abs(x.low-r.base),Math.abs(x.high-r.base)]))||1;
      morph(out,()=>out.replaceChildren(E('p','note',L('Baseline ','基准 ')+number(r.base)+' '+unit()+L('. One parameter changes at a time. Elasticity is the relative change of the result per relative change of the parameter.','。每次只改变一个参数。弹性为结果相对变化与参数相对变化之比。')),
        E('table','tornado',E('thead',{},E('tr',{},[L('Parameter','参数'),L('Value','数值'),L('Change of the result','结果变化'),L('Lower value','参数减小'),L('Higher value','参数增大'),L('Elasticity','弹性')].map(t=>E('th',{},t)))),E('tbody',{},r.rows.map(x=>E('tr',{'data-row':x.name+'|'+(x.process||'')},E('td',{},E('strong',{},x.name),E('small',{},x.process||L('global','全局'))),E('td','num',number(x.value)),
          E('td','bar-cell',E('span','bar',E('i',{class:'zero',style:'left:50%'}),...[['low','muted'],['high','']].map(([k,c])=>{const d=(x[k]-r.base)/top*50;return E('i',{class:'fill '+c,title:number(x[k]-r.base),style:'left:'+(50+Math.min(0,d))+'%;width:'+Math.abs(d)+'%'});}))),
          E('td','num',number(x.low),chip(x.lowStatus)),E('td','num',number(x.high),chip(x.highStatus)),E('td','num',x.elasticity===null?'—':number(x.elasticity,3)))))),
        ...(r.rows.some(x=>[x.lowStatus,x.highStatus].some(s=>s&&s!=='valid'))?[E('p','finding warning',L('Values marked here miss something, for example because a formula cannot be calculated there. Their change may not be real.','带标记的数值有缺失，例如公式在该处无法计算，其变化不一定真实。'))]:[]),
        ...(r.left?.length?[E('p','finding warning',L('Only the first '+r.rows.length+' parameters were varied. Left out: ','只改变了前 '+r.rows.length+' 个参数，未包含：')+r.left.slice(0,40).map(p=>p.name+(p.process?' ('+p.process+')':'')).join(', ')+(r.left.length>40?L(' and '+(r.left.length-40)+' more',' 等，另有 '+(r.left.length-40)+' 个'):''))]:[]),
        E('p','legend',E('i','key muted'),L('parameter lower','参数减小'),E('i','key'),L('parameter higher','参数增大'))));
  }
  // Simulations run next to the app, so the rest stays usable. A stopped one keeps the runs it has.
  const running=(box,kind,args,done)=>attempt(async()=>{
    let stop=false;const bar=E('i',{}),text=E('span',{},L('Starting…','正在启动…'));
    box.replaceChildren(E('div','progress',E('div','track',bar),text,button(L('Stop','停止'),()=>{stop=true;text.textContent=L('Stopping…','正在停止…');},'small')));simulate.disabled=vary.disabled=true;
    try{const {id}=await call('runs.start',{kind,args:args()});done(await follow(id,r=>{if(r.total&&!stop){bar.style.width=r.done/r.total*100+'%';text.textContent=number(r.done,6)+' / '+number(r.total,6);}},()=>stop),id);}
    catch(e){box.replaceChildren(E('p','finding error',say(e.message)));}finally{simulate.disabled=vary.disabled=false;}
  });
  const simulate=button(L('Run Monte Carlo','运行蒙特卡洛'),()=>running(mc,'uncertainty',()=>({...setup,runs:+runs.value,seed:+seed.value||0,pins:kept.pins.map(p=>p.id)}),(r,id)=>{kept.uncertainty=r;kept.run=id;showRuns(r);})(),'primary');
  const pins=E('div','row chips'),paintPins=()=>fill(pins,E('span','note',L('Also follow these processes:','同时跟踪这些过程：')),kept.pins.map(p=>button(p.name+' ×',()=>{kept.pins=kept.pins.filter(x=>x!==p);paintPins();},'small',{'aria-label':L('Remove ','移除 ')+p.name})),
    kept.pins.length<10&&button(L('Add process','添加过程'),attempt(async()=>{const r=await call('calculate',setup),all=await call('processes',{result:r.id,category:chosen,limit:5000});
      picker('Process',L('Process to follow','要跟踪的过程'),p=>{if(!kept.pins.some(x=>x.id===p.id))kept.pins.push({id:p.id,name:p.name});paintPins();},{rows:all.rows.map(p=>({id:p.process,name:p.name,location:p.location,category:p.product}))});}),'small'));
  const rowName=x=>x.id==='cost:net'?L('Life cycle costs','生命周期成本'):x.name;
  function showRuns(r){
    let row=r.rows.find(x=>x.id===kept.shown)||r.rows.find(x=>x.id===chosen)||r.rows[0];const chart=E('div',{}),draw=()=>{kept.shown=row.id;const h=distribution(row);fill(chart,E('h3',{},[rowName(row),row.process].filter(Boolean).join(' · ')),h,h&&pictures(h,name+' '+rowName(row)));for(const t of table.querySelectorAll('tbody tr'))t.setAttribute('aria-selected',String(t.dataset.id===row.id));};
    const table=E('table','mc impacts',E('thead',{},E('tr',{},E('th',{},L('Impact category','影响类别')),...[L('Without uncertainty','不计不确定性'),'5%',L('Median','中位数'),'95%',L('Mean','均值'),L('Std. dev.','标准差')].map(t=>E('th','num',t)),E('th',{},L('Unit','单位')))),E('tbody',{},r.rows.map(x=>E('tr',{'data-id':x.id,onclick:()=>{row=x;draw();}},E('td',{},E('button',{type:'button',class:'btn link'},rowName(x)),chip(x.status),x.counts&&x.counts.valid<r.runs&&E('small',{},L(x.counts.valid+' of '+r.runs+' runs complete',r.runs+' 次中 '+x.counts.valid+' 次完整')),x.process&&E('small',{},x.process+' · '+(x.part==='direct'?L('direct','直接'):L('with supply chain','含上游')))),...[x.base,x.p5,x.median,x.p95,x.mean,x.sd].map(v=>E('td','num',number(v))),E('td',{},x.unit)))));
    mc.replaceChildren(E('p','note',L(r.runs+' runs over '+r.uncertain+' uncertain values, seed '+r.seed+(r.partial||r.failed?', '+r.valid+' complete, '+r.partial+' incomplete, '+r.failed+' failed':'')+(r.runs<r.requested?'. Stopped before '+r.requested+' runs':''),r.runs+' 次模拟，'+r.uncertain+' 个不确定值，随机种子 '+r.seed+(r.partial||r.failed?'，完整 '+r.valid+' 次，不完整 '+r.partial+' 次，失败 '+r.failed+' 次':'')+(r.runs<r.requested?'，未达到设定的 '+r.requested+' 次即停止':''))),
      ...[changedNote(r),r.failed===r.runs?E('p','finding error',L('No run has a result, so there are no statistics.','没有任何一次模拟得出结果，因此无法给出统计量。')):r.partial+r.failed>0&&E('p','finding warning',L('The statistics below are not reliable: '+(r.partial?r.partial+' runs are incomplete, for example because a stored value replaced a formula that failed. They are included. ':'')+(r.failed?r.failed+' runs failed and are missing. ':'')+'Check the distributions and formulas.','以下统计量不可靠：'+(r.partial?r.partial+' 次模拟不完整（例如公式失败后采用了存储的数值），仍计入统计。':'')+(r.failed?r.failed+' 次模拟失败，未计入。':'')+'请检查分布和公式。')),...r.problems.slice(0,8).map(p=>problemLine(p,L(p.runs+' runs',p.runs+' 次'))),r.unusable&&E('div','finding warning',E('p',{},L(r.unusable.length+(r.unusable.length===1?' distribution cannot be used, so its':' distributions cannot be used, so their')+' stored value counts in every run:',r.unusable.length+' 个分布无效，每次模拟均采用存储的数值：')),E('ul','problems',r.unusable.slice(0,8).map(f=>E('li',{},[f.owner?.name,f.at].filter(Boolean).join(' · ')+': '+f.field+' = '+f.value+' ('+faultText(f)+')'))))].filter(Boolean),
      E('div','scroll',table),chart,button(L('Export every run as CSV','导出每次模拟为 CSV'),attempt(async()=>save(name+' Monte Carlo.csv',csv((await call('runs.export',{id:kept.run})).rows))),'small'));draw();
  }
  const o=kept.range,params=await call('parameters',{target:setup.target}),limits=[E('input',{type:'number',step:'any',value:o.from,onchange:e=>{o.from=e.target.value;}}),E('input',{type:'number',step:'any',value:o.to,onchange:e=>{o.to=e.target.value;}})];
  const choose=key=>{o.key=key;const v=setup.parameters?.[key]??params.find(p=>p.key===key)?.value??0;limits[0].value=o.from=+(v*.5).toPrecision(6);limits[1].value=o.to=+(v*1.5||1).toPrecision(6);};
  if(!o.key&&params.length)choose(params[0].key);
  const vary=button(L('Calculate the range','计算范围'),()=>{if(o.from===''||o.to===''){span.replaceChildren(E('p','finding error',L('Enter the first and the last value','请输入起始值和结束值')));return;}running(span,'range',()=>({...setup,ranges:[{key:o.key,from:+o.from,to:+o.to}],steps:+o.steps}),r=>{kept.ranged=r;showRange(r);})();},'primary');
  function showRange(r){
    const p=r.parameters[0],shown=E('div',{}),draw=id=>{kept.series=id;const c=lineChart(r,id);fill(shown,c,c.tagName==='svg'&&pictures(c,name+' '+p.name));},bad=r.rows.filter(x=>x.error).length,part=r.rows.filter(x=>x.problems),why=new Map(part.flatMap(x=>x.problems.map(p=>[problemText(p),p]))),id=r.series.some(s=>s.id===kept.series)?kept.series:r.series.some(s=>s.id===chosen)?chosen:r.series[0]?.id;
    fill(span,changedNote(r),r.series.length>0&&field(L('Impact category','影响类别'),select(r.series.map(s=>[s.id,rowName(s)]),id,e=>draw(e.target.value))),bad>0&&E('p','finding warning',L(bad+' steps could not be calculated: ',bad+' 步无法计算：')+say(r.rows.find(x=>x.error).error)),part.length>0&&E('p','finding warning',L(part.length+' of '+r.rows.length+' steps are incomplete. Their points are hollow in the chart, and the CSV file names the reasons.',r.rows.length+' 步中有 '+part.length+' 步不完整，图中以空心点标出，CSV 文件列出原因。')),[...why.values()].slice(0,8).map(p=>problemLine(p)),shown,
      button(L('Export CSV','导出 CSV'),()=>save(name+' '+p.name+'.csv',csv([[p.name+(p.process?' ('+p.process+')':''),...r.series.flatMap(s=>[s.name+' ('+s.unit+')',s.name+': status']),'Problems'],...r.rows.map(x=>[x.parameters[p.key],...r.series.flatMap(s=>[x.values[s.id]??'',x.error?'failed':x.status[s.id]]),x.error||(x.problems||[]).map(p=>[p.category,p.flow,p.text||p.code,p.where.map(w=>w.name).join('/')].filter(Boolean).join(' | ')).join('; ')])])),'small'));if(id)draw(id);span.querySelector('select')?.closest('label,.field')?.classList.add('narrow');
  }
  page.replaceChildren(E('h1',{},name),E('h2',{},L('Sensitivity','敏感性')),E('div','setup few',field(L('Impact category','影响类别'),select(impacts.map(i=>[i.id,i.name]),chosen,e=>{chosen=kept.category=e.target.value;go.click();})),field(L('Step','变化幅度'),step),go),out,
    ...(params.length?[E('h2',{},L('Range of one parameter','单个参数的范围')),E('div','setup few',field(L('Parameter','参数'),select(params.map(p=>[p.key,p.name+(p.process?' · '+p.process:'')]),o.key,e=>choose(e.target.value))),field(L('From','从'),limits[0]),field(L('To','到'),limits[1]),field(L('Steps','步数'),E('input',{type:'number',min:2,max:1000,value:o.steps,onchange:e=>{o.steps=+e.target.value;}})),vary),span]:[]),
    E('h2',{},L('Uncertainty','不确定性')),E('div','setup few',field(L('Runs','次数'),runs),field(L('Seed','随机种子'),seed),simulate),pins,mc);
  paintPins();if(kept.ranged)showRange(kept.ranged);
  if(kept.uncertainty)showRuns(kept.uncertainty);
  if(kept.sensitivity)showSensitivity(kept.sensitivity);else go.click();
}

const unknown=['not verified','未核实'];
const settingNames={'system-version':['Version of the product system','产品系统版本'],process:['Reference process','参考过程'],product:['Reference flow','参考流'],processes:['Processes in the system','系统中的过程数'],links:['Links in the system','系统中的链接数'],
  'method-version':['Version of the impact method','评价方法版本'],categories:['Impact categories','影响类别数'],amount:['Amount','数量'],allocation:['Allocation','分配'],regionalized:['Regionalised','区域化'],parameters:['Parameters changed for this run','本次修改的参数'],database:['Database','数据库']};
const reasons={duplicate:['Listed more than once','重复出现'],'only-ours':['Only in Cogito LCA','仅 Cogito LCA 有'],'only-theirs':['Only in openLCA','仅 openLCA 有'],'no-result':['No result in Cogito LCA','Cogito LCA 无结果'],'no-result-there':['No result in openLCA','openLCA 无结果'],unit:['Different units','单位不同']};
const verdicts={equal:['Every category agrees.','所有类别均一致。'],different:['Some categories differ.','部分类别存在差异。'],incomplete:['Nothing differs in the categories that can be compared, but the check is incomplete.','可比较的类别均无差异，但核对不完整。']};
function openlcaCheck(r,a){
  const port=E('input',{type:'number',value:8080,min:1024,max:65535}),box=E('div',{}),go=button(L('Compare','比较'),attempt(async()=>{
    go.disabled=true;box.textContent=L('openLCA is calculating…','openLCA 计算中…');
    try{
      const {impacts,settings}=await call('olca.compare',{port:+port.value,system:a.target.id,method:a.method,amount:r.amount,allocation:a.allocation,regionalized:a.regionalized,parameters:a.parameters});
      const c=comparison(r.impacts,impacts),why=x=>x.reason?two(reasons[x.reason])+(x.alike?L(' (the same name exists with another ID)','（存在同名但 ID 不同的类别）'):''):x.equal?L('equal','一致'):L('differs','有差异');
      const value=(s,v)=>v===null||v===undefined?two(unknown):v==='auto'?L('chosen automatically','自动选择'):typeof v==='boolean'?(v?L('yes','是'):L('no','否')):s.key==='allocation'?two(allocations.find(x=>x[0]===v)?.[1]||[v,v]):typeof v==='number'?number(v):v;
      const there=s=>s.sent?L('sent with the request, not verified','随请求发送，未核实'):value(s,s.theirs),odd=s=>!s.sent&&s.ours!==null&&s.theirs!==null&&s.ours!=='auto'&&s.ours!==s.theirs,off=settings.filter(odd);
      const raw=v=>v===null||v===undefined?'':v;
      box.replaceChildren(E('p','finding '+(c.verdict==='equal'?'note':'warning'),two(verdicts[c.verdict])+' '+L(c.equal+' of '+c.rows.length+' categories agree, '+c.open+' cannot be compared.',c.rows.length+' 个类别中 '+c.equal+' 个一致，'+c.open+' 个无法比较。')),
        ...(off.length?[E('p','finding warning',L('The two sides differ in: ','两边设置不同：')+off.map(s=>two(settingNames[s.key])).join(', '))]:[]),
        E('div','scroll',E('table','checked',E('thead',{},E('tr',{},[L('Impact category','影响类别'),'Cogito LCA','openLCA',L('Difference','差异'),'%',L('Outcome','结论')].map(t=>E('th',{},t)))),E('tbody',{},c.rows.map(x=>E('tr',{},E('td',{title:x.id},x.name),E('td','num',number(x.ours),E('small',{},' '+x.unit),chip(x.status)),E('td','num',number(x.theirs),E('small',{},' '+x.otherUnit)),E('td','num',x.reason?'—':number(x.difference)),E('td','num',x.reason||x.relative===null?'—':percent(x.relative)),E('td',{},why(x))))))),
        E('details',{open:!!off.length},E('summary',{},L('Settings on both sides','两边的设置')),E('table',{},E('tbody',{},settings.map(s=>E('tr',{class:odd(s)?'odd':''},E('td',{},two(settingNames[s.key])),E('td',{},value(s,s.ours)),E('td',{},there(s))))))),
        button(L('Export CSV','导出 CSV'),()=>save(r.target.name+' openLCA.csv',csv([['Verdict',c.verdict,'',r.at],[],['Setting','Cogito LCA','openLCA'],...settings.map(s=>[s.key,s.ours??'not verified',s.sent?'sent, not verified':s.theirs??'not verified']),[],
          ['ID','Impact category','Cogito LCA','Unit','Status','openLCA','Unit','Difference','Relative difference','Outcome'],...c.rows.map(x=>[x.id,x.name,raw(x.ours),x.unit,x.status,raw(x.theirs),x.otherUnit,raw(x.difference),raw(x.relative),x.reason||(x.equal?'equal':'differs')])])),'small'));
    }catch(e){box.textContent=e.message;}finally{go.disabled=false;}
  }),'primary');
  dialog(L('Compare with openLCA','与 openLCA 核对'),[E('p','note',L('Runs the same product system in the database that is open in openLCA. Categories are matched by their ID.','在 openLCA 当前打开的数据库中计算同一产品系统。影响类别按 ID 对应。')),E('div','row',field(L('Port','端口'),port),go),box]).classList.add('wide');
}
