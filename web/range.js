import {L,E,call,button,field,select,number,attempt,save,csv,say,fill,mark} from './ui.js';
import {removeButton} from './forms.js';
import {pictures,lineChart} from './analysis.js';

// Moves several parameters between two values each, together or in every combination.
export function rangePanel({params,kept,setup,name,running,span,series,rowName,changedNote,problemLine,problemText}){
  const o=kept.range,rows=E('tbody',{}),count=E('small','note'),value=p=>setup.parameters?.[p.key]??p.value,label=p=>p.name+(p.process?' · '+p.process:''),know=key=>params.find(p=>p.key===key);
  const start=key=>{const v=value(know(key));return {key,from:+(v*.5).toPrecision(6),to:+(v*1.5||1).toPrecision(6)};};
  o.list=o.list.filter(x=>know(x.key));if(!o.list.length&&params.length)o.list.push(start(params[0].key));
  const tell=()=>{const n=o.combine&&o.list.length>1?o.steps**o.list.length:o.steps;count.textContent=n>2000?L(n.toLocaleString()+' combinations. 2,000 are possible.',n.toLocaleString()+' 种组合，最多 2,000 种。'):L(n.toLocaleString()+' calculations','共 '+n.toLocaleString()+' 次计算');count.classList.toggle('bad',n>2000);go.disabled=n>2000;};
  const limit=(x,k,t)=>E('input',{type:'number',step:'any',value:x[k],'aria-label':t,oninput:e=>{x[k]=e.target.value===''?'':+e.target.value;}});
  const paint=()=>{
    fill(rows,o.list.map(x=>{const own=params.filter(p=>p.key===x.key||!o.list.some(y=>y.key===p.key));return E('tr',{},E('td',{},select(own.map(p=>[p.key,label(p)]),x.key,e=>{Object.assign(x,start(e.target.value));paint();},{'aria-label':L('Parameter','参数')})),E('td','num',number(value(know(x.key)))),E('td',{},limit(x,'from',L('From','从'))),E('td',{},limit(x,'to',L('To','到'))),E('td',{},o.list.length>1&&removeButton(label(know(x.key)),()=>{o.list.splice(o.list.indexOf(x),1);paint();})));}));
    add.disabled=o.list.length>=Math.min(20,params.length);both.hidden=o.list.length<2;tell();
  };
  const add=button(mark('plus',L('Parameter','参数')),()=>{const p=params.find(p=>!o.list.some(x=>x.key===p.key));if(p){o.list.push(start(p.key));paint();rows.lastChild.querySelector('select').focus();}},'small');
  const go=button(L('Calculate the range','计算范围'),()=>{
    if(o.list.some(x=>x.from===''||x.to==='')){fill(span,E('p','finding error',L('Enter the first and the last value','请输入起始值和结束值')));return;}
    running(span,'range',()=>({...setup,ranges:o.list.map(({key,from,to})=>({key,from,to})),steps:+o.steps,combine:o.combine&&o.list.length>1}),(r,id)=>{kept.ranged=r;kept.rangeRun=id;show(r,id);})();},'primary');
  const both=field(L('Change them','变化方式'),select([['',L('Together, step by step','同步逐步变化')],['1',L('In every combination','所有组合')]],o.combine?'1':'',e=>{o.combine=!!e.target.value;tell();}));
  const node=E('div',{},E('table','plain ranges',E('thead',{},E('tr',{},[L('Parameter','参数'),L('Now','当前值'),L('From','从'),L('To','到'),''].map((t,i)=>E('th',i===1?'num':'',t)))),rows),
    E('div','setup few',add,both,field(L('Steps','步数'),E('input',{type:'number',min:2,max:1000,value:o.steps,oninput:e=>{o.steps=Math.round(+e.target.value)||2;tell();}})),go,count));
  const inputs=(r,x)=>r.parameters.map(p=>number(x.parameters[p.key])),state=(x,id)=>x.error?E('span','state failed',L('Failed','计算失败')):x.status[id]!=='valid'?E('span','state partial',L('Incomplete','不完整')):'';
  // Two parameters in every combination: one down, one across.
  const crossed=(r,id)=>{const n=r.steps,[a,b]=r.parameters;return E('div','scroll',E('table','crossed',E('thead',{},E('tr',{},E('th',{},a.name+' ↓  '+b.name+' →'),...r.rows.slice(0,n).map(x=>E('th','num',number(x.parameters[b.key]))))),E('tbody',{},Array.from({length:Math.ceil(r.rows.length/n)},(_,i)=>E('tr',{},E('th','num',number(r.rows[i*n].parameters[a.key])),...r.rows.slice(i*n,i*n+n).map(x=>E('td','num',number(x.values[id]),state(x,id))))))));};
  function show(r,run){
    const chart=E('div',{}),bad=r.rows.filter(x=>x.error).length,part=r.rows.filter(x=>x.problems),why=new Map(part.flatMap(x=>x.problems.map(p=>[problemText(p),p]))),id=[kept.series,series(),r.series[0]?.id].find(k=>r.series.some(s=>s.id===k)),title=name+' '+r.parameters.map(p=>p.name).join(', ').slice(0,60);let limit=50;
    const draw=id=>{
      kept.series=id;const s=r.series.find(s=>s.id===id),c=!r.combine&&lineChart(r,id),table=()=>E('div','scroll',E('table','scan',E('thead',{},E('tr',{},E('th','num',L('Step','步')),...r.parameters.map(p=>E('th','num',p.name,p.process&&E('small','block',p.process))),E('th','num',rowName(s)+' ('+s.unit+')'),E('th',{}))),E('tbody',{},r.rows.slice(0,limit).map((x,i)=>E('tr',{},E('td','num',String(i+1)),...inputs(r,x).map(v=>E('td','num',v)),E('td','num strong',number(x.values[id])),E('td',{},state(x,id)))))));
      const body=E('div',{}),list=()=>fill(body,r.combine&&r.parameters.length===2&&r.steps<=21?crossed(r,id):[table(),r.rows.length>limit&&button(L('Show more','显示更多'),()=>{limit+=500;list();},'small')]);list();
      fill(chart,c,c&&c.tagName==='svg'&&pictures(c,title),c&&r.parameters.length>1&&E('p','note',L('The axis shows '+r.parameters[0].name+'. The other parameters move at the same time, as the table says.','横轴为 '+r.parameters[0].name+'，其他参数同时变化，见下表。')),r.parameters.length>1||r.combine?body:null);
    };
    fill(span,changedNote(r),r.rows.length<r.count&&E('p','finding note',L('Stopped after '+r.rows.length+' of '+r.count+' steps','已停止，完成 '+r.rows.length+' / '+r.count+' 步')),r.series.length>0&&field(L('Impact category','影响类别'),select(r.series.map(s=>[s.id,rowName(s)]),id,e=>draw(e.target.value))),bad>0&&E('p','finding warning',L(bad+' steps could not be calculated: ',bad+' 步无法计算：')+say(r.rows.find(x=>x.error).error)),part.length>0&&E('p','finding warning',L(part.length+' of '+r.rows.length+' steps are incomplete. '+(r.combine?'The table marks them, and the files name the reasons.':'Their points are hollow in the chart, and the files name the reasons.'),r.rows.length+' 步中有 '+part.length+' 步不完整，'+(r.combine?'表中已标出，':'图中以空心点标出，')+'导出文件列出原因。')),[...why.values()].slice(0,8).map(p=>problemLine(p)),chart,
      E('div','row',button(mark('download','Excel'),attempt(async()=>{const {data}=await call('range.excel',{id:run,name,setup});save(title+'.xlsx',new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));}),'small'),
        button(L('Export CSV','导出 CSV'),()=>save(title+'.csv',csv([[...r.parameters.map(p=>p.name+(p.process?' ('+p.process+')':'')),...r.series.flatMap(s=>[s.name+' ('+s.unit+')',s.name+': status']),'Problems'],...r.rows.map(x=>[...r.parameters.map(p=>x.parameters[p.key]),...r.series.flatMap(s=>[x.values[s.id]??'',x.error?'failed':x.status[s.id]]),x.error||(x.problems||[]).map(p=>[p.category,p.flow,p.text||p.code,p.where.map(w=>w.name).join('/')].filter(Boolean).join(' | ')).join('; ')])])),'small')));
    if(id)draw(id);span.querySelector('select')?.closest('label,.field')?.classList.add('narrow');
  }
  if(params.length)paint();return {node,go,show};
}
