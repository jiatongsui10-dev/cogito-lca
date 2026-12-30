import {L,E,call,button,field,select,number,percent,toast,attempt,picker,say,csv,save,kinds,two,dialog,fill,icon,mark,svg as S} from './ui.js';
import {enter,motion,glide,morph} from './motion.js';
import {app,open,askAssistant} from './app.js';
import {comparison} from './compare.js';

const signed=v=>(v>0?'+':'')+percent(v);
// A supplier can be a process, another product system or a stored result. Results have no page of their own yet.
const visit=(type,id,name)=>type==='Result'?null:()=>open(type||'Process',id,name);
const reach=(type,id,name)=>{const run=visit(type,id,name);return run?button(name,run,'link'):name;};
const allocations=[['DEFAULT',['As set in each process','按各过程设置']],['NONE',['None','不分配']],['PHYSICAL',['Physical','物理']],['ECONOMIC',['Economic','经济']],['CAUSAL',['Causal','因果']]];
const states={valid:['Complete','完整'],partial:['Incomplete','不完整'],unavailable:['Not available','无结果'],failed:['Failed','计算失败']};
const chip=s=>s&&s!=='valid'?E('span','state '+s,two(states[s])):'';
const causes={
  'place-missing':['Has factors only for other places. It counts as 0 here','只有其他地点的因子，此处按 0 计入'],
  'place-only':['Has factors only for single places. They count only in a regionalised calculation','只有特定地点的因子，仅在区域化计算中采用'],
  'factor-invalid':['The factor cannot be used','因子无法使用'],'factor-formula':['The formula of the factor cannot be calculated, so the stored value is used','因子公式无法计算，已采用存储的数值'],
  'stored-gap':['A stored result has no value for this category','已存储的结果不含此类别的数值'],'category-missing':['The method lists this category, but it is not in the database','评价方法列出了此类别，但数据库中没有']};
const cause=i=>two(causes[i.code]||[i.code,i.code])+(i.text?': '+say(i.text):'');
const issueLine=i=>E('div','finding warning',E('span',{},i.flow&&reach('Flow',i.flow.id,i.flow.name),i.flow&&' · ',cause(i)+(i.count>1?' ('+i.count+'×)':'')+(i.places.length?' · '+i.places.join(', '):'')),i.processes.length?E('span','where',i.processes.map(p=>reach(p.type,p.id,p.name))):null);
const issueNote=i=>(i.issues||[]).map(x=>[x.code,x.flow?.name,x.places.join('/'),x.processes.map(p=>p.name).join('/')].filter(Boolean).join(' | ')).join('; ')+(i.more?'; +'+i.more:'');
export async function calculation(tab,{target}={}){
  const setup=tab.setup??={target,amount:'',allocation:'DEFAULT',regionalized:false,parameters:{}};
  const methods=await call('list',{type:'ImpactMethod'});
  setup.method??=methods.find(m=>m.id===localStorage.method)?.id||methods[0]?.id;
  const page=tab.node,out=E('div','result'),line=E('div','busy-line'),params=E('div','parameters');
  const chosen=button(setup.target?.name||L('Choose…','选择…'),()=>{
    const d=dialog(L('What to calculate','计算对象'),E('div','row',['ProductSystem','Process'].map(type=>button(two(kinds[type]),()=>{d.close();picker(type,two(kinds[type]),r=>{setup.target={type,id:r.id,name:r.name};setup.parameters={};setup.amount='';amount.value='';chosen.textContent=r.name;paintParams();});}))));
  },'pickfield');
  const amount=E('input',{type:'number',step:'any',min:0,value:setup.amount,placeholder:L('Stored amount','已设定的量'),oninput:e=>{setup.amount=e.target.value;}});
  const run=button(mark('calculate',L('Calculate','计算')),()=>go(),'primary');
  const args=()=>{
    if(!setup.target)throw Error(L('Choose what to calculate','请选择计算对象'));
    if(!setup.method)throw Error(L('This database has no impact method. Import one first.','数据库中没有评价方法，请先导入。'));
    return {target:{type:setup.target.type,id:setup.target.id,...(setup.target.set&&{set:setup.target.set})},method:setup.method,amount:setup.amount===''?undefined:+setup.amount,allocation:setup.allocation,regionalized:!!setup.regionalized,parameters:setup.parameters};
  };
  page.replaceChildren(E('h1',{},L('Calculation','计算')),E('div','setup',field(L('Product system or process','产品系统或过程'),chosen),field(L('Impact method','评价方法'),select(methods.map(m=>[m.id,m.name]),setup.method,e=>{setup.method=e.target.value;localStorage.method=setup.method;})),
    field(L('Amount (reference unit)','需求量（参考单位）'),amount),field(L('Allocation','分配'),select(allocations.map(([k,t])=>[k,two(t)]),setup.allocation,e=>{setup.allocation=e.target.value;})),
    E('label',{class:'check',title:L('Uses impact factors for single places where the method has them. Off, only the general factors count, as in openLCA.','方法含有特定地点的因子时采用这些因子。关闭时只用通用因子，与 openLCA 相同。')},E('input',{type:'checkbox',checked:setup.regionalized,onchange:e=>{setup.regionalized=e.target.checked;}}),E('span',{},L('Regionalised','区域化'))),run),params,line,out);
  const paintParams=attempt(async()=>{
    if(!setup.target){params.replaceChildren();return;}
    const sets=setup.target.type==='ProductSystem'?await call('sets',{id:setup.target.id}):[];if(!sets.some(s=>s.name===setup.target.set))delete setup.target.set;
    const list=await call('parameters',{target:setup.target}),changed=Object.keys(setup.parameters).length;
    params.replaceChildren(sets.length>1?E('div','narrow',field(L('Parameter set','参数集'),select(sets.map(s=>[s.baseline?'':s.name,s.name+(s.baseline?L(' (baseline)','（基准）'):'')]),setup.target.set||'',e=>{if(e.target.value)setup.target.set=e.target.value;else delete setup.target.set;setup.parameters={};paintParams();}))):'',list.length?E('details',{open:!!changed},E('summary',{},L('Parameters for this run','本次计算的参数')+' '+list.length),E('div','param-grid',list.slice(0,200).map(p=>field(p.name,E('input',{type:'number',step:'any',value:setup.parameters[p.key]??p.value,oninput:e=>{const v=+e.target.value;if(e.target.value===''||v===p.value)delete setup.parameters[p.key];else setup.parameters[p.key]=v;}}),[p.process,p.description].filter(Boolean).join(' · '))))):'');
  });
  await paintParams();
  let busy=false;
  const go=attempt(async()=>{
    if(busy)return;const a=args();busy=run.disabled=true;
    // The previous result stays, dimmed and out of reach, until the new one is there.
    out.inert=true;out.classList.toggle('had',!!out.querySelector('.impacts'));out.classList.add('busy');line.classList.add('on');line.setAttribute('role','progressbar');line.setAttribute('aria-label',L('Calculating…','计算中…'));
    try{
      const r=await call('calculate',a);
      tab.kept={r,a};tab.rename(()=>L('Result: ','结果：')+r.target.name);await tab.present();
    }catch(e){tab.kept=null;out.replaceChildren(E('p','finding error',e.message));}finally{busy=run.disabled=out.inert=false;out.classList.remove('busy');line.classList.remove('on');line.removeAttribute('role');}
  });
  // The page may be drawn again in another language while a calculation runs, so the newest page shows the result.
  tab.present=()=>{
    const {r,a}=tab.kept;let category=r.impacts.some(i=>i.id===setup.category)?setup.category:(r.impacts.find(i=>i.amount!==null)||r.impacts[0]).id;
    tab.describe=()=>({result_id:r.id,target:r.target,method:r.method,category_id:category,impacts:r.impacts.slice(0,30).map(({id,name,unit,amount,status})=>({id,name,unit,amount,status}))});
    return show(r,a,()=>category,c=>{category=setup.category=c;});
  };
  if(tab.relabel&&tab.kept)await tab.present();else if(setup.target)go();
  function show(r,a,category,choose){
    const again=!!out.querySelector('.impacts'),impacts=E('div',{}),detail=out.querySelector('.detail-view')||E('div','detail-view');let view=setup.view==='groups'&&!r.groups?'processes':setup.view||'processes';
    const name=()=>r.impacts.find(i=>i.id===category());
    const keep=()=>{
      const n=E('input',{value:r.target.name,maxLength:200}),d=dialog(L('Save as scenario','保存为情景'),field(L('Name','名称'),n),[button(L('Save','保存'),attempt(async()=>{await call('scenario.save',{name:n.value,setup:a});d.close();toast(L('Scenario saved','情景已保存'),{label:L('Compare','比较'),run:()=>open('scenarios','',()=>L('Scenarios','情景')).load()});}),'primary')]);n.select();
    };
    const compare=()=>openlcaCheck(r,a);
    out.replaceChildren(
      E('div','result-head',E('p',{},E('strong',{},number(r.amount)+' '+r.unit+' '+r.product),E('br'),E('small',{},[r.method.name,L(r.check.processes+' processes',r.check.processes+' 个过程'),r.regionalized&&L('regionalised','区域化'),r.check.ms+' ms'].filter(Boolean).join(' · '))),E('div','actions',
        button(mark('save',L('Save as scenario','保存为情景')),keep),button(mark('Parameter',L('Sensitivity and uncertainty','敏感性与不确定性')),()=>{const t=open('sensitivity','',()=>L('Sensitivity: ','敏感性：')+r.target.name,{key:JSON.stringify(a),setup:a,name:r.target.name,category:category(),impacts:r.impacts.filter(i=>i.amount!==null)});return t;}),
        a.target.type==='ProductSystem'&&button(mark('compare',L('Compare with openLCA','与 openLCA 核对')),compare),
        button(mark('download',L('Export CSV','导出 CSV')),()=>save(r.target.name+'.csv',csv([[r.target.name,r.amount,r.unit,r.method.name,r.allocation,r.regionalized?'regionalised':'',r.at],[],['Impact category','Amount','Unit','Status','Missing in this total','ID'],...r.impacts.map(i=>[i.name,i.amount,i.unit,i.status,issueNote(i),i.id]),...(r.warnings.length?[[],['Warning','Code','Times','Where'],...r.warnings.map(w=>[w.text,w.code,w.count,w.where.map(x=>x.name).join('; ')])]:[]),[],['Direction','Flow','Type','Category','Amount','Unit','Has factor'],...r.inventory.map(f=>[f.input?'input':'output',f.name,f.type,f.category,f.amount,f.unit,f.characterized?'yes':'no'])]))),
        button(mark('assistant',L('Explain','解释结果')),()=>askAssistant(L('Explain this result. What drives ','解释这个结果：')+name().name+L(', which assumptions matter most, and what should I check before I use it?',' 主要由什么决定，哪些假设影响最大，使用前应核实什么？'))))),
      ...r.warnings.map(w=>E('div','finding warning',E('span',{},say(w.text)+(w.count>1?' ('+w.count+'×)':'')),w.where.length?E('span','where',w.where.map(x=>reach(x.type,x.id,x.name))):null)),
      impacts,detail);
    if(!again)enter(out,{y:8,duration:240});
    const paintImpacts=()=>impacts.replaceChildren(E('table','impacts',E('thead',{},E('tr',{},E('th',{},L('Impact category','影响类别')),E('th','num',L('Result','结果')),E('th',{},L('Unit','单位')))),E('tbody',{},r.impacts.map(i=>E('tr',{'data-id':i.id,'aria-selected':String(i.id===category()),onclick:()=>{choose(i.id);for(const x of impacts.querySelectorAll('tbody tr'))x.setAttribute('aria-selected',String(x.dataset.id===i.id));paintDetail();}},E('td',{},E('button',{type:'button',class:'btn link'},i.name),chip(i.status)),E('td','num strong',number(i.amount)),E('td',{},i.unit))))));
    let seq=0;
    const paintDetail=attempt(async()=>{
      const n=++seq,tabs=E('div','segments',[['processes',L('By process','按过程')],['tree',L('Supply chain','供应链')],['graph',L('Network','网络图')],...(r.groups?[['groups',L('By group','按分组')]]:[]),['flows',L('By flow','按基本流')],['inventory',L('Inventory','清单')]].map(([k,t])=>E('button',{type:'button','aria-pressed':String(k===view),onclick:()=>{view=setup.view=k;paintDetail();}},t)));
      let body;const args={result:r.id,category:category()};
      try{
        if(view==='processes'||view==='flows'){
          const c=await call('contributions',{...args,limit:20});
          body=view==='processes'?bars(c.processes.map(p=>({label:p.name,note:p.location,amount:p.amount,run:visit(p.type,p.process,p.name)})).filter(p=>p.amount),c.total,c.category.unit,c.rest):bars(c.flows.map(f=>({label:f.name,note:f.category,amount:f.amount,run:visit(f.type,f.id,f.name)})),c.total,c.category.unit);
        }else if(view==='tree')body=await tree(args);
        else if(view==='groups'){const g=await call('groups',args);body=bars(g.rows.map(x=>({label:x.name,amount:x.amount})),g.total,g.unit);}
        else if(view==='graph')body=network(await call('graph',{...args,limit:24}));
        else body=E('table',{},E('thead',{},E('tr',{},[L('Direction','方向'),L('Flow','流'),L('Category','分类'),L('Amount','数量'),L('Unit','单位'),''].map(t=>E('th',{},t)))),E('tbody',{},r.inventory.slice(0,1000).map(f=>E('tr',{},E('td',{},f.input?L('Input','输入'):L('Output','输出')),E('td',{},button(f.name,()=>open('Flow',f.id,f.name),'link')),E('td',{},f.category),E('td','num',number(f.amount)),E('td',{},f.unit),E('td',{},E('small','faded',f.type!=='ELEMENTARY_FLOW'?L('product or waste without a link','未链接的产品或废物'):f.characterized?'':L('no factor in this method','此方法无因子')))))));
      }catch(e){body=E('p','finding error',e.message);}
      if(n!==seq)return;
      const same=detail.dataset.view===view;detail.dataset.view=view;
      morph(detail,()=>detail.replaceChildren(E('div','detail-head',E('h2',{},view==='inventory'?L('Inventory','清单'):name().name),view!=='inventory'&&E('span','headline',number(name().amount),E('small',{},name().unit),chip(name().status))||''),
        ...(view==='inventory'?[]:[...name().issues.slice(0,8).map(issueLine),name().issues.length>8?E('p','note',L((name().issues.length+(name().more||0)-8)+' more flows are affected. The CSV export lists them.','另有 '+(name().issues.length+(name().more||0)-8)+' 个流受影响，详见导出的 CSV。')):'']),tabs,body));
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
// Layers follow the longest shortest path from the product, so supply runs from left to right.
function network(g){
  const depth=new Map([[0,0]]),queue=[0];
  while(queue.length){const j=queue.shift();for(const l of g.links)if(l.to===j&&!depth.has(l.from)){depth.set(l.from,depth.get(j)+1);queue.push(l.from);}}
  const nodes=g.nodes.filter(n=>depth.has(n.node)),max=Math.max(...depth.values()),layers=Array.from({length:max+1},()=>[]);
  for(const n of nodes)layers[depth.get(n.node)].push(n);
  const W=190,H=58,GX=100,GY=20,rows=Math.max(...layers.map(l=>l.length)),height=rows*(H+GY)+20,width=(max+1)*(W+GX)-GX+20,pos=new Map();
  layers.forEach((layer,d)=>{layer.sort((a,b)=>Math.abs(b.total)-Math.abs(a.total));layer.forEach((n,i)=>pos.set(n.node,{x:10+(max-d)*(W+GX),y:10+(height-20-layer.length*(H+GY)+GY)/2+i*(H+GY)}));});
  // Links leave and arrive in the order of the boxes they lead to, so they cross less and stay apart.
  const links=g.links.filter(l=>pos.has(l.from)&&pos.has(l.to)&&l.from!==l.to),port=new Map();
  for(const [side,other] of [['from','to'],['to','from']])for(const n of nodes){
    const at=links.filter(l=>l[side]===n.node).sort((a,b)=>pos.get(a[other]).y-pos.get(b[other]).y),gap=Math.min(9,(H-16)/Math.max(1,at.length-1));
    at.forEach((l,i)=>port.set(side+links.indexOf(l),(i-(at.length-1)/2)*gap));
  }
  const near=new Map(nodes.map(n=>[n.node,new Set([n.node])])),boxes=new Map(),edges=[];
  const trace=node=>{svg.classList.toggle('tracing',node!==null);if(node===null)return;for(const [k,b] of boxes)b.classList.toggle('on',near.get(node).has(k));for(const e of edges)e.path.classList.toggle('on',e.from===node||e.to===node);};
  const svg=S('svg',{viewBox:'0 0 '+width+' '+height,width,height,role:'img','aria-label':L('Supply network','供应网络')});
  links.forEach((l,i)=>{
    const a=pos.get(l.from),b=pos.get(l.to);
    const back=b.x<=a.x,x1=a.x+(back?0:W),y1=a.y+H/2+port.get('from'+i),x2=b.x+(back?W:0),y2=b.y+H/2+port.get('to'+i),m=back?-60:GX/2;
    const d=b.x===a.x?`M${a.x+W} ${y1} C${a.x+W+45} ${y1} ${a.x+W+45} ${y2} ${a.x+W} ${y2}`:`M${x1} ${y1} C${x1+m} ${y1} ${x2-m} ${y2} ${x2} ${y2}`;
    const path=S('path',{d,class:'edge'+(l.share<0?' negative':''),'stroke-width':Math.min(5,1+Math.abs(l.share)*3)},S('title',{},percent(l.share)));
    near.get(l.from).add(l.to);near.get(l.to).add(l.from);edges.push({path,from:l.from,to:l.to});svg.append(path);
    motion(path,[{opacity:0},{}],260,{delay:Math.min(depth.get(l.from),6)*70+60});
  });
  for(const n of nodes){
    const p=pos.get(n.node),cut=n.name.length>25?n.name.slice(0,24)+'…':n.name;
    const box=S('g',{class:'node'+(n.node===0?' root':''),transform:`translate(${p.x} ${p.y})`,tabindex:0,role:'button'},S('rect',{width:W,height:H,rx:8}),S('text',{x:10,y:23},cut),S('text',{x:10,y:43,class:'sub'},number(n.total,4)+' '+g.unit+(g.total?' · '+signed(n.total/Math.abs(g.total)):'')),S('title',{},n.name));
    box.onclick=visit(n.type,n.process,n.name)||(()=>{});box.onkeydown=e=>{if(e.key==='Enter')box.onclick();};
    box.onmouseenter=box.onfocus=()=>trace(n.node);box.onmouseleave=box.onblur=()=>trace(null);boxes.set(n.node,box);svg.append(box);
    motion(box,[{opacity:0},{}],240,{delay:Math.min(depth.get(n.node),6)*70});
  }
  return E('div',{},E('p','note',L('Each box shows the impact of the process including its supply chain. Shares are relative to the size of the total and overlap. Dashed lines are credits.','方框为该过程及其上游的影响，份额相对于总量的绝对值，且相互重叠。虚线为抵扣。')+(g.hidden?' '+L(g.hidden+' smaller processes are hidden.','隐藏了 '+g.hidden+' 个较小的过程。'):'')),E('div','network',svg));
}
export async function scenarios(tab){
  const all=await call('scenario.list'),page=tab.node;
  page.replaceChildren(E('h1',{},L('Scenarios','情景')));
  if(!all.length){page.append(E('p','empty',L('Save a calculation as a scenario to compare it here.','将计算保存为情景后可在此比较。')));return;}
  const methods=new Map(all.map(s=>[s.method.id,s.method.name]));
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
        E('td','num',Number.isFinite(v)?number(v)+' '+unit:'—',chip(state(s))),E('td','num',s===base||!b||!Number.isFinite(v)?'—':signed((v-b)/Math.abs(b))),E('td',{},E('small',{},[number(s.amount)+' '+s.unit,two(allocations.find(a=>a[0]===s.allocation)?.[1]),...(s.regionalized?[L('regionalised','区域化')]:[]),...Object.entries(s.parameters).map(([k,v])=>k.split('::').at(-1)+' = '+v)].join(' · '))),
        E('td',{},button('×',attempt(async()=>{await call('scenario.remove',{id:s.id});tab.load();}),'icon',{'aria-label':L('Remove ','移除 ')+s.name})));})));
    }
    fill(page,E('div','result-head',E('h1',{},L('Scenarios','情景')),button(L('Export CSV','导出 CSV'),()=>save('scenarios.csv',csv([['Scenario','Date','Product','Amount','Unit','Allocation','Regionalised','Parameters',...cats.flatMap(c=>[c.name+' ('+c.unit+')',c.name+': status'])],...list.map(s=>[s.name,s.at,s.product,s.amount,s.unit,s.allocation,s.regionalized?'yes':'no',Object.entries(s.parameters).map(([k,v])=>k.split('::').at(-1)+'='+v).join('; '),...cats.flatMap(c=>{const i=s.impacts.find(i=>i.id===c.id);return [i?.amount??'',i?i.status||'not checked':'unavailable'];})])])))),
      methods.size>1&&field(L('Impact method','评价方法'),select([...methods],method,e=>paint(e.target.value))),box);
    draw(cats.some(c=>c.id===shown)?shown:cats[0].id);
  };
  paint(kept.method||all.at(-1).method.id,kept.category);
}
export async function sensitivityView(tab,{setup,name,category,impacts}){
  const page=tab.node,out=E('div',{}),mc=E('div',{}),kept=tab.kept=tab.relabel&&tab.kept||{step:.1,runs:500,category};let chosen=kept.category;
  const step=select([[.05,'±5%'],[.1,'±10%'],[.2,'±20%'],[.5,'±50%']],kept.step,e=>{kept.step=+e.target.value;}),runs=select([[200,'200'],[500,'500'],[1000,'1,000']],kept.runs,e=>{kept.runs=+e.target.value;});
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
          E('td','num',number(x.low)),E('td','num',number(x.high)),E('td','num',x.elasticity===null?'—':number(x.elasticity,3)))))),
        ...(r.left?.length?[E('p','finding warning',L('Only the first '+r.rows.length+' parameters were varied. Left out: ','只改变了前 '+r.rows.length+' 个参数，未包含：')+r.left.slice(0,40).map(p=>p.name+(p.process?' ('+p.process+')':'')).join(', ')+(r.left.length>40?L(' and '+(r.left.length-40)+' more',' 等，另有 '+(r.left.length-40)+' 个'):''))]:[]),
        E('p','legend',E('i','key muted'),L('parameter lower','参数减小'),E('i','key'),L('parameter higher','参数增大'))));
  }
  const simulate=button(L('Run Monte Carlo','运行蒙特卡洛'),attempt(async()=>{
    simulate.disabled=true;mc.replaceChildren(E('p','thinking',L('Simulating…','模拟中…')));
    try{
      showRuns(kept.uncertainty=await call('uncertainty',{...setup,runs:+runs.value}));
    }catch(e){mc.replaceChildren(E('p','finding error',e.message));}finally{simulate.disabled=false;}
  }),'primary');
  function showRuns(r){
      mc.replaceChildren(E('p','note',L(r.runs+' runs over '+r.uncertain+' uncertain values, seed '+r.seed+(r.failed?', '+r.failed+' failed':'')+(r.runs<r.requested?'. Stopped after one minute':''),r.runs+' 次模拟，'+r.uncertain+' 个不确定值，随机种子 '+r.seed+(r.failed?'，失败 '+r.failed+' 次':'')+(r.runs<r.requested?'，一分钟后停止':''))),
        E('table','mc',E('thead',{},E('tr',{},[L('Impact category','影响类别'),'5%',L('Median','中位数'),'95%',L('Mean','均值'),L('Std. dev.','标准差'),L('Unit','单位')].map(t=>E('th',{},t)))),E('tbody',{},r.rows.map(x=>E('tr',{},E('td',{},x.name,chip(x.status)),...[x.p5,x.median,x.p95,x.mean,x.sd].map(v=>E('td','num',number(v))),E('td',{},x.unit))))));
  }
  page.replaceChildren(E('h1',{},name),E('h2',{},L('Sensitivity','敏感性')),E('div','setup few',field(L('Impact category','影响类别'),select(impacts.map(i=>[i.id,i.name]),chosen,e=>{chosen=kept.category=e.target.value;go.click();})),field(L('Step','变化幅度'),step),go),out,
    E('h2',{},L('Uncertainty','不确定性')),E('div','setup few',field(L('Runs','次数'),runs),simulate),mc);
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
