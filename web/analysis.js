import {L,E,call,button,field,select,number,percent,attempt,csv,save,fill,two,say,svg as S} from './ui.js';
import {saveFigure} from './figure.js';
import {land} from './world.js';

const signed=v=>(v>0?'+':'')+percent(v),part=(v,total)=>total?signed(v/Math.abs(total)):'';
const table=(head,rows,cls='')=>E('div','scroll',E('table',cls,E('thead',{},E('tr',{},head.map(h=>E('th',h[1]||{},h[0]??h)))),E('tbody',{},rows)));
const num=t=>[t,{class:'num'}],plain=t=>[t];

export const pictures=(svg,name)=>E('div','row pictures',['png','svg'].map(t=>button(L('Save as ','保存为 ')+t.toUpperCase(),attempt(()=>saveFigure(svg,name,t)),'small')));

// Every process with its requirement, direct value and value with supply chain.
export async function everyProcess(args,{reach,name}){
  const box=E('div',{}),state={query:'',sort:'direct',limit:50},list=E('div',{}),find=E('input',{type:'search',placeholder:L('Search processes','搜索过程')});let timer,seq=0;
  const load=attempt(async()=>{
    const n=++seq,r=await call('processes',{...args,...state});if(n!==seq)return;
    fill(list,table([plain(L('Process','过程')),num(L('Total requirement','总需求')),num(L('Direct','直接')),num('%'),num(L('With supply chain','含上游')),num('%')],r.rows.map(x=>E('tr',{},E('td',{},reach(x.type,x.process,x.name),E('small',{},[x.location,x.product].filter(Boolean).join(' · '))),E('td','num',number(x.need)+' '+x.productUnit),E('td','num',number(x.direct)),E('td','num share',part(x.direct,r.total)),E('td','num',number(x.upstream)),E('td','num share',part(x.upstream,r.total))))),
      E('p','note',L('Values in ','数值单位：')+r.unit+L('. Values with supply chain overlap, so they add up to more than the total.','。含上游的数值相互重叠，相加会超过总量。')+(r.exact?'':L(' In a list this long, they also count what flows back into the process.',' 列表较长时，其中还包含回流到过程自身的部分。'))),
      E('div','row',r.count>r.rows.length&&button(L('Show more ('+(r.count-r.rows.length)+')','显示更多（'+(r.count-r.rows.length)+'）'),()=>{state.limit+=200;load();},'small'),button(L('Export all as CSV','全部导出为 CSV'),attempt(async()=>{
        const all=await call('processes',{...args,limit:200000});save(name+' '+L('processes','过程')+'.csv',csv([['Process','Place','Product','Total requirement','Unit','Direct','With supply chain','Unit of the result','Includes loops'],...all.rows.map(x=>[x.name,x.location,x.product,x.need,x.productUnit,x.direct,x.upstream,all.unit,all.exact?'no':'yes'])]));}),'small')));
  });
  find.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{state.query=find.value;state.limit=50;load();},250);};
  box.append(E('div','row filters',find,select([['direct',L('Largest direct value','直接数值最大')],['upstream',L('Largest with supply chain','含上游数值最大')],['need',L('Largest requirement','需求量最大')],['name',L('Name','名称')]],state.sort,e=>{state.sort=e.target.value;load();})),list);
  await load();return box;
}

export function worldMap(rows,unit,total){
  const known=rows.filter(r=>Number.isFinite(r.latitude)&&Number.isFinite(r.longitude)&&(r.latitude||r.longitude)),top=Math.max(...known.map(r=>Math.abs(r.amount)))||1;
  if(!known.length)return E('p','note',L('None of these places has coordinates, so there is no map.','这些地点均无坐标，因此没有地图。'));
  const svg=S('svg',{viewBox:'0 5 360 145',class:'map',role:'img','aria-label':L('Map of the result by place','按地点的结果地图')},S('path',{d:land,class:'land'}));
  for(const r of known){
    const c=S('circle',{cx:r.longitude+180,cy:90-r.latitude,r:Math.max(.8,10*Math.sqrt(Math.abs(r.amount)/top)),class:r.amount<0?'negative':''},S('title',{},r.label+': '+number(r.amount)+' '+unit+' '+part(r.amount,total)));svg.append(c);
  }
  return svg;
}
export async function places(args,{bars,name}){
  const r=await call('grouped',{...args,by:'location'}),rows=r.rows,map=worldMap(rows,r.unit,r.total),without=rows.filter(x=>x.key&&!(x.latitude||x.longitude)).length;
  return E('div',{},E('p','note',r.regional?L('Places of the emissions and resources.','按排放和资源所在地点统计。'):L('Places of the processes. In a regionalised calculation, the places of the emissions and resources count.','按过程所在地点统计。区域化计算则按排放和资源所在地点统计。')),
    map,map.tagName==='svg'&&pictures(map,name+' '+L('map','地图')),map.tagName==='svg'&&without>0&&E('p','note',L(without+' places have no coordinates and are not on the map.',without+' 个地点没有坐标，未显示在地图上。')),
    bars(rows.slice(0,40).map(x=>({label:x.label||L('No place','无地点'),note:x.code||'',amount:x.amount})),r.total,r.unit,rows.slice(40).reduce((s,x)=>s+x.amount,0)),table2(r,name+' '+L('places','地点')));
}
const table2=(r,name)=>button(L('Export CSV','导出 CSV'),()=>save(name+'.csv',csv([['Name','Amount','Unit'],...r.rows.map(x=>[x.label,x.amount,r.unit]),['Total',r.total,r.unit]])),'small');
export async function byGroup(args,{bars,name,groups,setup,reach}){
  const box=E('div',{}),list=E('div',{}),kinds=[['category',L('Process category','过程分类')],['tag',L('Tag','标签')],...(groups?[['group',L('Analysis group of the system','产品系统的分析组')]]:[])];
  if(!kinds.some(([k])=>k===setup.group))setup.group='category';
  const load=attempt(async()=>{
    const r=await call('grouped',{...args,by:setup.group});
    fill(list,r.overlap&&E('p','note',L('A process with several tags counts in each of them.','带有多个标签的过程会在每个标签中计入。')),setup.group==='group'&&E('p','note',L('A process without a group counts for the group that it supplies.','未分组的过程计入其所供应的组。')),
      bars(r.rows.slice(0,60).map(x=>({label:x.label||(setup.group==='tag'?L('No tag','无标签'):L('No category','无分类')),amount:x.amount})),r.total,r.unit,setup.group==='tag'?0:r.rows.slice(60).reduce((s,x)=>s+x.amount,0)),table2(r,name+' '+L('groups','分组')),setup.group==='group'&&r.left>0&&E('details',{},E('summary',{},L('Processes without a group','未分组的过程')+' '+r.left.toLocaleString()),table([plain(L('Process','过程')),num(L('Direct','直接')),num('%')],r.open.map(x=>E('tr',{},E('td',{},reach?reach(x.type,x.process,x.name):x.name,E('small',{},x.location||'')),E('td','num',number(x.direct)+' '+r.unit),E('td','num share',part(x.direct,r.total))))),r.left>r.open.length&&E('p','note',L('The '+r.open.length+' with the largest direct values are shown.','仅显示直接数值最大的 '+r.open.length+' 个。'))));
  });
  box.append(E('div','row filters',field(L('Group by','分组依据'),select(kinds,setup.group,e=>{setup.group=e.target.value;load();}))),list);await load();return box;
}

export const coverNames={counted:['Counted','已计入'],'zero-weight':['Weight 0','权重为 0'],'no-factor':['No factor','无因子'],'no-result':['No result','无结果'],incomplete:['Incomplete','不完整']};
export function weighted(nw,impacts){
  if(!nw)return E('p','empty',L('Choose a set for normalisation and weighting above, then calculate again.','请在上方选择归一化与加权方案后重新计算。'));
  const unit=nw.unit,name=r=>impacts.find(i=>i.id===r.id)?.name||r.name;
  return E('div',{},nw.score!==null&&E('div','detail-head',E('h2',{},L('Single score','单一得分')),E('span','headline',number(nw.score),E('small',{},unit))),
    !nw.complete&&E('p','finding warning',L('Some categories have no factor in this set or no complete result. They are marked below. The score leaves them out or is incomplete, and what is left out is not an impact of 0.','部分类别在该方案中没有因子，或结果不完整，已在下方标出，评分因此不完整。未计入不代表影响为 0。')),
    table([plain(L('Impact category','影响类别')),...(nw.normalisation?[num(L('Normalised','归一化'))]:[]),...(nw.weighting?[num(L('Weighted','加权')+(unit?' ('+unit+')':'')),num('%')]:[]),''],nw.rows.map(r=>E('tr',{},E('td',{},name(r)),nw.normalisation&&E('td','num',r.cover==='no-factor'&&!r.normalised?'—':number(r.normalised)),nw.weighting&&E('td','num',r.cover==='no-factor'?'—':number(r.weighted)),nw.weighting&&E('td','num share',r.cover==='no-factor'?'':part(r.weighted||0,nw.score)),E('td',{},r.cover==='counted'?'':E('span','state '+(r.cover==='zero-weight'?'plain':'partial'),two(coverNames[r.cover])))))));
}

const risks={NO_OPPORTUNITY:['No opportunity','无机遇'],HIGH_OPPORTUNITY:['High opportunity','高机遇'],MEDIUM_OPPORTUNITY:['Medium opportunity','中等机遇'],LOW_OPPORTUNITY:['Low opportunity','低机遇'],NO_RISK:['No risk','无风险'],VERY_LOW_RISK:['Very low risk','极低风险'],LOW_RISK:['Low risk','低风险'],MEDIUM_RISK:['Medium risk','中等风险'],HIGH_RISK:['High risk','高风险'],VERY_HIGH_RISK:['Very high risk','极高风险'],NOT_APPLICABLE:['Not applicable','不适用'],NO_DATA:['No data','无数据']};
const risk=k=>two(risks[k]||[k,k]);
export async function people(args,{reach,name,tree}){
  // The supply chain of one indicator, opened step by step like that of an impact category.
  const chain=o=>{
    const at=E('div',{}),high=E('input',{type:'checkbox',onchange:()=>load()}),load=attempt(async()=>{fill(at,await tree({...args,category:'social:'+o.id+(high.checked?'@high':'')},{own:L('In this process itself','该过程自身'),level:k=>E('span',{class:'risk-tag'},E('i',{class:'risk dot '+k.toLowerCase()}),risk(k))}));});
    const d=E('details','chain',E('summary',{},L('Along the supply chain','沿供应链展开')),E('label','check',high,E('span',{},L('Count only high and very high risk','仅计高风险和极高风险'))),at);d.ontoggle=()=>{if(d.open&&!at.childNodes.length)load();};return d;
  };
  const r=await call('social',{result:args.result});
  if(!r.rows.length)return E('p','empty',L('No process in this system has social aspects.','该系统中没有带社会方面数据的过程。'));
  return E('div',{},E('p','note',L('The activity, for example working hours, behind each indicator, by risk level. '+r.without+' of '+r.processes+' processes have no social data.','各指标背后的活动量（例如工时），按风险等级划分。'+r.processes+' 个过程中有 '+r.without+' 个没有社会数据。')),
    ...r.rows.map(o=>{const order=Object.keys(risks),levels=Object.entries(o.levels).sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0]));return E('details','indicator',E('summary',{},E('strong',{},o.name),' ',E('small',{},number(o.total)+' '+o.unit+(o.activity?' '+o.activity:'')),
      E('span','levels',levels.filter(([,v])=>v>0).map(([k,v])=>E('i',{class:'risk '+k.toLowerCase(),style:'flex:'+v,title:risk(k)+': '+number(v)+' '+o.unit})))),
      table([plain(L('Risk level','风险等级')),num(L('Activity','活动量')),num('%')],levels.map(([k,v])=>E('tr',{},E('td',{},E('i',{class:'risk dot '+k.toLowerCase()}),risk(k)),E('td','num',number(v)+' '+o.unit),E('td','num share',part(v,o.total))))),
      o.mean!==undefined&&E('p','note',L('Mean value, weighted by activity: ','按活动量加权的平均值：')+number(o.mean)+(o.rawUnit?' '+o.rawUnit:'')+(o.rated<.9995?L('. Only '+percent(o.rated)+' of the activity has a value in numbers.','。仅 '+percent(o.rated)+' 的活动量有数值。'):'')),chain(o),
      table([plain(L('Process','过程')),plain(L('Risk level','风险等级')),plain(L('Value','数值')),num(L('Activity','活动量'))],o.processes.slice(0,50).map(p=>E('tr',{},E('td',{},reach(p.type,p.process,p.name),E('small',{},p.location||'')),E('td',{},risk(p.level)),E('td',{},p.value),E('td','num',number(p.amount)+' '+o.unit)))));}),
    button(L('Export CSV','导出 CSV'),()=>save(name+' '+L('social','社会')+'.csv',csv([['Indicator','Category','Risk level','Activity','Unit'],...r.rows.flatMap(o=>Object.entries(o.levels).map(([k,v])=>[o.name,o.category,k,v,o.unit]))])),'small'));
}

export async function dataQuality(args,{setup,reach}){
  const box=E('div',{}),list=E('div',{}),opt=setup.quality??={aggregation:'WEIGHTED_AVERAGE',ceiling:false,missing:'EXCLUDE'};
  const score=(system,i,v,covered)=>E('td','num',v?E('span',{class:'score',style:'--score:'+(system.scores>1?(v-1)/(system.scores-1):0),title:system.indicators[i].labels[v-1]||''},String(v)):'—',covered!==undefined&&E('small',{},' '+percent(covered)));
  const load=attempt(async()=>{
    const r=await call('quality',{result:args.result,...opt}),f=r.flowSystem,p=r.processSystem,heads=s=>s.indicators.map(i=>num(i.name));
    fill(list,f&&E('p','note',L('System: ','体系：')+f.name+L('. 1 is the best score. The percentage says how much of the value has a score. As in openLCA, parts without a score lower the average, so a low share makes a score look better than it is.','。1 为最佳。百分比表示有评分的部分所占比例。与 openLCA 相同，无评分部分会拉低平均值，因此比例较低时评分会显得过好。')),
      f&&r.impacts.length>0&&E('h3',{},L('Impact categories','影响类别')),f&&r.impacts.length>0&&table([plain(L('Impact category','影响类别')),...heads(f)],r.impacts.map(x=>E('tr',{},E('td',{},x.name),x.values.map((v,i)=>score(f,i,v,x.covered[i]))))),
      f&&E('details',{},E('summary',{},L('Flows','流')+' '+r.flows.length),table([plain(L('Flow','流')),...heads(f)],r.flows.slice(0,500).map(x=>E('tr',{},E('td',{},reach('Flow',x.id,x.name)),x.values.map((v,i)=>score(f,i,v,x.covered[i])))))),
      p&&E('details',{},E('summary',{},L('Processes','过程')+' '+r.processes.length+' · '+p.name),table([plain(L('Process','过程')),...heads(p)],r.processes.slice(0,500).map(x=>E('tr',{},E('td',{},reach(x.type,x.process,x.name),E('small',{},x.location||'')),x.values.map((v,i)=>score(p,i,v)))))));
  });
  box.append(E('div','row filters',field(L('Add up as','汇总方式'),select([['WEIGHTED_AVERAGE',L('Weighted average','加权平均')],['WEIGHTED_SQUARED_AVERAGE',L('Weighted squared average','加权平方平均')],['MAXIMUM',L('Worst score','最差评分')]],opt.aggregation,e=>{opt.aggregation=e.target.value;load();})),
    field(L('Without a score','无评分'),select([['EXCLUDE',L('Leave out','不计入')],['USE_MAX',L('Use the worst score','按最差评分')]],opt.missing,e=>{opt.missing=e.target.value;load();})),E('label','check',E('input',{type:'checkbox',checked:opt.ceiling,onchange:e=>{opt.ceiling=e.target.checked;load();}}),E('span',{},L('Round up','向上取整')))),list);
  await load();return box;
}

export function distribution(x){
  const h=x.histogram;if(!h)return '';
  const W=640,H=190,b=30,top=Math.max(...h.counts),w=(W-20)/h.counts.length,at=v=>10+(h.to>h.from?(v-h.from)/(h.to-h.from):.5)*(W-20);
  const svg=S('svg',{viewBox:'0 0 '+W+' '+H,class:'histogram',role:'img','aria-label':L('Distribution of ','分布：')+x.name},...h.counts.map((c,i)=>S('rect',{x:10+i*w+.5,width:Math.max(.5,w-1),y:H-b-c/top*(H-b-24),height:c/top*(H-b-24)},S('title',{},number(h.from+(h.to-h.from)*i/h.counts.length)+' – '+number(h.from+(h.to-h.from)*(i+1)/h.counts.length)+': '+c))),
    ...[['p5','5%'],['median',L('Median','中位数')],['p95','95%']].flatMap(([k,t])=>[S('line',{x1:at(x[k]),x2:at(x[k]),y1:16,y2:H-b,class:'mark'}),S('text',{x:Math.min(W-30,Math.max(30,at(x[k]))),y:12,'text-anchor':'middle'},t)]),
    S('text',{x:10,y:H-10},number(h.from)),S('text',{x:W-10,y:H-10,'text-anchor':'end'},number(h.to)+' '+x.unit));
  return svg;
}
// Follows a simulation that runs next to the app. Resolves with its result.
export async function follow(id,show,stopped=()=>false){
  let told=false;
  for(;;){
    const r=await call('runs.view',{id});if(r.state==='done')return r.result;if(r.state==='failed')throw Error(r.error);
    show(r);if(stopped()&&!told){told=true;await call('runs.stop',{id});}
    await new Promise(f=>setTimeout(f,300));
  }
}
export function lineChart(r,category){
  const s=r.series.find(x=>x.id===category)||r.series[0],p=r.parameters[0],pts=r.rows.map(x=>[x.parameters[p.key],x.values[s.id],x.status?.[s.id]]).filter(x=>Number.isFinite(x[1]));if(!pts.length)return E('p','empty',L('No step has a result','没有任何一步得出结果'));
  const W=640,H=240,xs=pts.map(x=>x[0]),ys=pts.map(x=>x[1]),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys),X=v=>80+(x1>x0?(v-x0)/(x1-x0):.5)*(W-100),Y=v=>H-36-(y1>y0?(v-y0)/(y1-y0):.5)*(H-60);
  return S('svg',{viewBox:'0 0 '+W+' '+H,class:'line-chart',role:'img','aria-label':s.name},S('line',{x1:80,x2:W-20,y1:H-36,y2:H-36,class:'axis'}),S('line',{x1:80,x2:80,y1:20,y2:H-36,class:'axis'}),S('path',{d:'M'+pts.map(([a,b])=>X(a)+' '+Y(b)).join('L'),class:'curve'}),
    ...pts.filter(([,,c],i)=>pts.length<=60||c==='partial').map(([a,b,c])=>S('circle',{cx:X(a),cy:Y(b),r:c==='partial'?4:3,...(c==='partial'&&{class:'partial'})},S('title',{},number(a)+' → '+number(b)+' '+s.unit+(c==='partial'?' · '+L('incomplete','不完整'):'')))),S('text',{x:74,y:Y(y1)+4,'text-anchor':'end'},number(y1,4)),y1>y0?S('text',{x:74,y:Y(y0)+4,'text-anchor':'end'},number(y0,4)):'',S('text',{x:80,y:H-20},number(x0,4)),S('text',{x:W-20,y:H-20,'text-anchor':'end'},number(x1,4)),S('text',{x:(W+60)/2,y:H-6,'text-anchor':'middle'},p.name),S('text',{x:80,y:12},s.unit));
}
