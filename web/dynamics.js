import {L,E,call,button,field,select,number,toast,attempt,dialog,picker,say,save,fill,csv,mark as labelled,svg as S} from './ui.js';
import {open,refresh} from './app.js';
import {refOf,line,text,long,numeric,refButton,refField,check,grid,head,removeButton,section,sheetKeys} from './forms.js';
import {follow} from './analysis.js';
import {saveFigure} from './figure.js';
import {clip} from './charts.js';
import {timeChart} from './timechart.js';
import './projects.js';

// System dynamics models: stocks and flows over time that drive product systems. The page follows Time, Diagram, Links, Run.
const key=t=>String(t??'').replace(/\\n|\s/g,'_').replace(/_+/g,'_').replace(/^_|_$/g,'').toLowerCase();
const kinds=()=>({stock:L('Stock','存量'),flow:L('Flow','流量'),aux:L('Variable','变量')}),fileName=t=>String(t||'model').replace(/[<>:"/\\|?*]/g,' ');
const allocations=()=>[['DEFAULT',L('As set in each process','按各过程设置')],['NONE',L('None','不分配')],['PHYSICAL',L('Physical','物理')],['ECONOMIC',L('Economic','经济')],['CAUSAL',L('Causal','因果')]],bytes=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));
const tableTypes=()=>[['continuous',L('Between the points, a straight line','点之间线性插值')],['extrapolate',L('Straight line, also beyond the ends','线性插值并向两端外推')],['discrete',L('Steps','阶梯')]];
const words=[['MIN(a, b)',['Smaller value','较小值']],['MAX(a, b)',['Larger value','较大值']],['ABS(x)',['Without sign','绝对值']],['SQRT(x)',['Square root','平方根']],['EXP(x)',['e to the power of x','e 的 x 次方']],['LN(x)',['Natural logarithm','自然对数']],['LOG10(x)',['Logarithm to base 10','以 10 为底的对数']],['INT(x)',['Next lower whole number','向下取整']],['SIN(x)',['Sine of an angle in radians','正弦（弧度）']],['COS(x)',['Cosine','余弦']],
  ['SUM(x)',['Sum of all elements of an array','数组元素之和']],['IF a > b THEN x ELSE y',['Choice between two values','条件选择']],['INIT(x)',['Value of x at the start','x 的初始值']],['TIME',['Time of the step','当前时间']],['DT',['Length of a time step','时间步长']],['STARTTIME',['Start of the run','开始时间']],['STOPTIME',['End of the run','结束时间']],['PI',['3.14159…','3.14159…']],['RANDOM(a, b)',['Random number between a and b','a 与 b 之间的随机数']],['NORMAL(mean, sd)',['Random number, normal distribution','正态分布随机数']]];

export function dynamicsPage(page,o,touch,tab){
  o.time??={start:0,stop:10,step:1,unit:'a'};o.variables??=[];o.lca??={parameters:[],systems:[]};o.lca.parameters??=[];o.lca.systems??=[];
  const m=tab.sd??={x:0,y:0,scale:1,fresh:true,view:'graph',selected:null,links:[]},stage=E('div',{}),chosen=E('div',{}),bar=E('div',{}),issues=E('div',{role:'status'}),find=n=>o.variables.find(v=>key(v.name)===key(n)),same=(a,b)=>key(a)===key(b);
  // Every change marks the page as changed, and problems are looked for shortly after it.
  let timer,seq=0;
  const examine=async(soon)=>{const n=++seq;const r=await call('dynamics.check',{object:o}).catch(e=>({problems:[{variable:'',text:e.message}],links:m.links}));if(n!==seq||!page.isConnected&&!soon)return;const old=JSON.stringify(m.links);m.links=r.links;m.problems=r.problems;
    fill(issues,r.problems.slice(0,12).map(p=>E('p','finding error',p.variable&&(find(p.variable)?button(p.variable,()=>choose({variable:find(p.variable)}),'link'):E('strong',{},p.variable)),E('span',{},say(p.text)))),r.problems.length>12&&E('p','note',L((r.problems.length-12)+' more','另有 '+(r.problems.length-12)+' 条')));
    if(old!==JSON.stringify(m.links)&&m.view==='graph')draw();else marks();};
  const edited=()=>{touch();m.stale=true;old.hidden=!m.result;clearTimeout(timer);timer=setTimeout(examine,350);};
  const old=E('p',{class:'finding warning',hidden:!(m.result&&m.stale)},L('The model has changed since this run.','运行后模型已修改。'));
  const change=run=>{run();edited();draw();panel();};
  // Deleting takes the variable out of stocks, links and amounts, and can be taken back.
  const back=(what,run)=>{const before=structuredClone({variables:o.variables,lca:o.lca});change(run);toast(what,{label:L('Undo','撤销'),run:()=>change(()=>{o.variables.splice(0,Infinity,...before.variables);o.lca=before.lca;m.selected=null;})});};
  const drop=v=>back(L('"'+v.name+'" deleted','已删除「'+v.name+'」'),()=>{
    o.variables.splice(o.variables.indexOf(v),1);const k=key(v.name),out=l=>l.filter(b=>key(b.variable)!==k);
    for(const s of o.variables){if(s.inflows)s.inflows=s.inflows.filter(f=>key(f)!==k);if(s.outflows)s.outflows=s.outflows.filter(f=>key(f)!==k);}
    o.lca.parameters=out(o.lca.parameters);for(const s of o.lca.systems){s.parameters=out(s.parameters||[]);if(same(s.amountVariable||' ',v.name))delete s.amountVariable;}m.selected=null;});
  const add=kind=>{const base={stock:L('Stock','存量'),flow:L('Flow','流量'),aux:L('Variable','变量')}[kind];let i=1;while(find(base+' '+i))i++;
    const v={name:base+' '+i,kind,equation:'0'};change(()=>{v.position=place();o.variables.push(v);m.selected={variable:v};});chosen.querySelector('input')?.select();};
  const addSystem=()=>picker('ProductSystem',L('Product system','产品系统'),r=>{const s={productSystem:refOf('ProductSystem',r),allocation:'DEFAULT',amount:1,parameters:[]};change(()=>{s.position={...place(),width:170,height:50};o.lca.systems.push(s);m.selected={system:s};});});

  // ---- Diagram
  const nodes=()=>[...o.variables.map(v=>({v,id:'v:'+key(v.name),name:v.name,kind:v.kind,o:v})),...o.lca.systems.map((s,i)=>({s,id:'s:'+i,name:s.productSystem?.name||L('Product system','产品系统'),kind:'system',o:s}))];
  const width=n=>n.kind==='system'?170:n.kind==='stock'?130:120,height=n=>n.kind==='stock'||n.kind==='system'?50:34;
  const box=n=>{const p=n.o.position;return {x:p.x,y:p.y,w:p.width>0?Math.max(p.width,60):width(n),h:p.height>0?Math.max(p.height,30):height(n)};};
  const edges=()=>{
    const out=[];for(const v of o.variables){for(const f of v.inflows||[])out.push({from:'v:'+key(f),to:'v:'+key(v.name),pipe:true});for(const f of v.outflows||[])out.push({from:'v:'+key(v.name),to:'v:'+key(f),pipe:true});}
    for(const l of m.links)out.push({from:'v:'+l.from,to:'v:'+l.to});
    o.lca.systems.forEach((s,i)=>{for(const n of new Set([s.amountVariable,...(s.parameters||[]).map(p=>p.variable)].filter(Boolean).map(key)))out.push({from:'v:'+n,to:'s:'+i,use:true});});
    for(const b of o.lca.parameters)o.lca.systems.forEach((_,i)=>{const e={from:'v:'+key(b.variable),to:'s:'+i,use:true};if(!out.some(x=>x.from===e.from&&x.to===e.to))out.push(e);});return out;
  };
  // Without positions, causes stand left of what they act on. Loops are cut where the search meets them.
  const arrange=all=>{
    const ids=new Set(all.map(n=>n.id)),next=new Map(),depth=new Map(all.map(n=>[n.id,0])),state=new Map(),order=[];for(const e of edges())if(ids.has(e.from)&&ids.has(e.to)&&e.from!==e.to)(next.get(e.from)||next.set(e.from,[]).get(e.from)).push(e.to);
    const keep=new Map();const incoming=new Set([...next.values()].flat());
    for(const start of [...all.filter(n=>!incoming.has(n.id)),...all]){if(state.has(start.id))continue;const stack=[[start.id,0]];state.set(start.id,1);while(stack.length){const top=stack.at(-1),list=next.get(top[0])||[];if(top[1]<list.length){const to=list[top[1]++];if(state.get(to)===1)continue;(keep.get(top[0])||keep.set(top[0],[]).get(top[0])).push(to);if(!state.has(to)){state.set(to,1);stack.push([to,0]);}}else{state.set(top[0],2);order.unshift(top[0]);stack.pop();}}}
    for(const id of order)for(const to of keep.get(id)||[])depth.set(to,Math.max(depth.get(to),depth.get(id)+1));
    const last=Math.max(0,...all.filter(n=>n.v).map(n=>depth.get(n.id)))+1;for(const n of all)if(n.s)depth.set(n.id,last);
    // A cause without causes of its own stands right before its first effect.
    for(const n of all)if(!incoming.has(n.id)&&next.get(n.id))depth.set(n.id,Math.max(0,Math.min(...next.get(n.id).map(t=>depth.get(t)))-1));
    const layers=[];for(const n of all)(layers[depth.get(n.id)]??=[]).push(n);const y=new Map();
    layers.filter(Boolean).forEach((layer,d)=>{
      const before=n=>{const ys=[...next].filter(([f,t])=>t.includes(n.id)&&y.has(f)).map(([f])=>y.get(f));return ys.length?ys.reduce((a,b)=>a+b)/ys.length:0;};
      layer.map(n=>[before(n),n]).sort((a,b)=>a[0]-b[0]).forEach(([,n],i)=>{const at=Math.round((i-(layer.length-1)/2)*74);y.set(n.id,at);n.o.position={x:d*200,y:at+Math.round((50-height(n))/2),width:width(n),height:height(n)};});
    });
  };
  const place=()=>{const taken=nodes().filter(n=>n.o.position).map(box),c=m.svg?.clientWidth?{x:(m.svg.clientWidth/2-m.x)/m.scale-60,y:(m.svg.clientHeight/2-m.y)/m.scale-20}:{x:0,y:0};let x=Math.round(c.x),y=Math.round(c.y);while(taken.some(b=>Math.abs(b.x-x)<b.w+10&&Math.abs(b.y-y)<b.h+10))y+=60;return {x,y,width:120,height:40};};
  const clear=()=>{for(const n of nodes())delete n.o.position;};
  // From the middle of one box to the edge of the other.
  const rim=(b,x,y)=>{const cx=b.x+b.w/2,cy=b.y+b.h/2,dx=x-cx,dy=y-cy,f=Math.min(1,1/Math.max(Math.abs(dx)/(b.w/2+3),Math.abs(dy)/(b.h/2+3),1e-9));return [cx+dx*f,cy+dy*f];};
  let marks=()=>{};
  const diagram=()=>{
    const all=nodes(),by=new Map(all.map(n=>[n.id,n]));if(all.length&&all.every(n=>!n.o.position))arrange(all);
    for(const n of all)if(!n.o.position)n.o.position=place();
    const svg=S('svg',{class:'canvas dynamics',tabindex:0,role:'group','aria-label':L('Diagram of the model','模型图')}),world=S('g',{'data-view':''}),lines=S('g'),boxes=S('g');svg.append(world);world.append(lines,boxes);if(m.height)svg.style.height=m.height;
    const size=()=>({w:svg.clientWidth||900,h:svg.clientHeight||440}),set=()=>world.setAttribute('transform',`translate(${m.x} ${m.y}) scale(${m.scale})`);
    const bounds=()=>{const b=nodes().map(box);if(!b.length)return {x:0,y:0,width:400,height:200};const x=Math.min(...b.map(a=>a.x))-30,y=Math.min(...b.map(a=>a.y))-30;return {x,y,width:Math.max(...b.map(a=>a.x+a.w))+30-x,height:Math.max(...b.map(a=>a.y+a.h))+30-y};};
    const fit=()=>{const b=bounds(),w=size().w;svg.style.height=m.height=Math.round(Math.min(Math.max(b.height*Math.min(1,w/b.width)+24,260),innerHeight*.6))+'px';const h=size().h;m.scale=Math.min(1,Math.max(.15,Math.min(w/b.width,h/b.height)));m.x=(w-b.width*m.scale)/2-b.x*m.scale;m.y=(h-b.height*m.scale)/2-b.y*m.scale;set();};
    const zoom=(by,px=size().w/2,py=size().h/2)=>{const s=Math.min(2.5,Math.max(.1,m.scale*by));m.x=px-(px-m.x)*s/m.scale;m.y=py-(py-m.y)*s/m.scale;m.scale=s;set();};
    const mine=()=>{const s=m.selected;return s&&all.find(n=>n.o===(s.variable||s.system))?.id;};
    const wire=()=>{const on=mine(),list=edges();lines.replaceChildren(...list.flatMap(e=>{
      const a=by.get(e.from),b=by.get(e.to);if(!a||!b||a===b)return [];const p=box(a),q=box(b),pc=[p.x+p.w/2,p.y+p.h/2],qc=[q.x+q.w/2,q.y+q.h/2],bend=!e.pipe&&list.some(x=>x!==e&&(x.from===e.to&&x.to===e.from||x.from===e.from&&x.to===e.to))?26:0,len=Math.hypot(qc[0]-pc[0],qc[1]-pc[1])||1,mid=[(pc[0]+qc[0])/2-(qc[1]-pc[1])/len*bend,(pc[1]+qc[1])/2+(qc[0]-pc[0])/len*bend];
      const [x1,y1]=rim(p,...mid),[x2,y2]=rim(q,...mid),w=Math.atan2(y2-mid[1],x2-mid[0]),z=e.pipe?9:6,tip=(r,d)=>`${(x2-Math.cos(w+d)*r).toFixed(1)} ${(y2-Math.sin(w+d)*r).toFixed(1)}`,cls=(e.pipe?' pipe':e.use?' use':'')+(on&&(e.from===on||e.to===on)?' on':'');
      return [S('path',{d:`M${x1.toFixed(1)} ${y1.toFixed(1)}Q${mid.map(v=>v.toFixed(1)).join(' ')} ${tip(z*.7,0)}`,class:'edge'+cls}),S('path',{d:`M${x2.toFixed(1)} ${y2.toFixed(1)}L${tip(z*1.3,.45)}L${tip(z*1.3,-.45)}Z`,class:'tip-mark'+cls})];
    }));};wire();
    const drag=(e,move,end)=>{
      if(e.button)return;e.stopPropagation();e.preventDefault();svg.focus({preventScroll:true});const a={x:e.clientX,y:e.clientY};let far=false;
      const go=x=>{if(!far&&Math.hypot(x.clientX-a.x,x.clientY-a.y)<4)return;far=true;move((x.clientX-a.x)/m.scale,(x.clientY-a.y)/m.scale);},stop=()=>{removeEventListener('pointermove',go);removeEventListener('pointerup',stop);removeEventListener('pointercancel',stop);end(far);};
      addEventListener('pointermove',go);addEventListener('pointerup',stop);addEventListener('pointercancel',stop);
    };
    for(const n of all){
      const b=box(n),pick=()=>choose(n.v?{variable:n.v}:{system:n.s}),label=clip(n.name,Math.max(6,Math.floor((b.w-14)/6.9))),dims=n.v?.dimensions?.length;
      const shape=n.kind==='aux'?S('rect',{width:b.w,height:b.h,rx:b.h/2}):S('rect',{width:b.w,height:b.h,rx:n.kind==='system'?10:n.kind==='stock'?2:7});
      const g=S('g',{class:'node '+n.kind,'data-id':n.id,tabindex:0,role:'button','aria-label':(n.v?kinds()[n.kind]:L('Product system','产品系统'))+' '+n.name,transform:`translate(${b.x} ${b.y})`},...(dims?[S('rect',{x:4,y:-4,width:b.w,height:b.h,rx:n.kind==='aux'?b.h/2:3,class:'behind'})]:[]),shape,
        ...(n.kind==='flow'?[S('path',{d:`M${b.w/2-7} -12L${b.w/2+7} 0V-12L${b.w/2-7} 0Z`,class:'valve'})]:[]),
        ...(n.kind==='system'?[S('text',{x:b.w/2,y:b.h/2-4,'text-anchor':'middle'},label),S('text',{x:b.w/2,y:b.h/2+13,'text-anchor':'middle',class:'sub'},L('Product system','产品系统'))]:[S('text',{x:b.w/2,y:b.h/2+4,'text-anchor':'middle'},label)]),S('title',{},n.name+(n.v?.unit?' ('+n.v.unit+')':'')+(n.v?.equation?' = '+n.v.equation:'')));
      const from={x:b.x,y:b.y};g.addEventListener('pointerdown',e=>drag(e,(dx,dy)=>{Object.assign(n.o.position,{x:Math.round(from.x+dx),y:Math.round(from.y+dy)});g.setAttribute('transform',`translate(${n.o.position.x} ${n.o.position.y})`);wire();},far=>{if(far){from.x=n.o.position.x;from.y=n.o.position.y;touch();}else pick();}));
      g.addEventListener('keydown',e=>{if(e.key==='Enter')pick();else if(e.key==='Delete')n.v?drop(n.v):dropSystem(n.s);});boxes.append(g);
    }
    marks=()=>{const on=mine(),bad=new Set((m.problems||[]).map(p=>'v:'+key(p.variable)));for(const g of boxes.children){g.classList.toggle('chosen',g.dataset.id===on);g.classList.toggle('lost',bad.has(g.dataset.id));}wire();};marks();
    svg.addEventListener('pointerdown',e=>{const x=m.x,y=m.y;drag(e,(dx,dy)=>{m.x=x+dx*m.scale;m.y=y+dy*m.scale;set();},far=>{if(!far&&m.selected)choose(null);});});
    svg.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();const r=svg.getBoundingClientRect();zoom(Math.exp(-e.deltaY*.004),e.clientX-r.left,e.clientY-r.top);},{passive:false});
    m.svg=svg;m.bounds=bounds;requestAnimationFrame(()=>{if(m.fresh&&svg.clientWidth){m.fresh=false;fit();}else set();});
    return E('div','canvas-box',svg,!all.length&&E('p','canvas-hint',L('Add a stock, a flow or a variable to start.','添加存量、流量或变量以开始。')),E('div','zoom',button('+',()=>zoom(1.25),'icon',{'aria-label':L('Zoom in','放大')}),button('−',()=>zoom(.8),'icon',{'aria-label':L('Zoom out','缩小')}),button(L('Fit','适应窗口'),fit,'icon')));
  };
  const list=()=>{const t=E('div','scroll',grid([L('Name','名称'),L('Kind','类型'),L('Equation','方程'),L('Unit','单位'),''],o.variables.map(v=>E('tr',{},E('td',{},button(v.name,()=>choose({variable:v}),'link')),E('td',{},kinds()[v.kind]+(v.table&&v.equation?L(', table','，表格'):'')),
    E('td',{},v.elements?.length||v.table&&!v.equation?E('small',{},v.elements?.length?L(v.elements.length+' elements',v.elements.length+' 个元素'):L('Table, read as Name(x)','表格，以 名称(x) 读取')):E('input',{value:v.equation||'','data-col':'equation',spellcheck:false,'aria-label':L('Equation of ','方程：')+v.name,oninput:e=>{v.equation=e.target.value;edited();}})),
    E('td',{},line(v,'unit',edited,{'data-col':'unit','aria-label':L('Unit of ','单位：')+v.name})),E('td',{},removeButton(v.name,()=>drop(v))))),'equations')||E('p','empty',L('This model has no variables yet.','该模型尚无变量。')));sheetKeys(t);return t;};
  const draw=()=>{
    fill(bar,E('div','row tools',E('div','segments',[['graph',L('Diagram','图')],['table',L('Table','表格')]].map(([k,t])=>E('button',{type:'button','aria-pressed':String(m.view===k),onclick:()=>{m.view=k;m.fresh=k==='graph';draw();}},t))),
      ...[['stock',L('Stock','存量')],['flow',L('Flow','流量')],['aux',L('Variable','变量')]].map(([k,t])=>button(labelled('plus',t),()=>add(k),'small')),button(labelled('plus',L('Product system','产品系统')),addSystem,'small'),
      m.view==='graph'&&o.variables.length>0&&[button(L('Arrange','自动排列'),()=>{clear();m.fresh=true;touch();draw();},'small'),button(L('Image…','图片…'),()=>{const d=dialog(L('Save the diagram','保存图'),E('p','note',L('SVG can be edited and enlarged without loss. PNG has about 300 dots per inch.','SVG 可编辑并无损放大，PNG 约为 300 dpi。')),['svg','png'].map(t=>button(t.toUpperCase(),attempt(async()=>{const b=m.bounds();await saveFigure(m.svg,fileName(o.name),t,b);d.close();}))));},'small')]));
    fill(stage,m.view==='graph'?diagram():list());
  };
  const choose=s=>{m.selected=s;if(m.view==='graph')marks();panel();if(s&&chosen.getBoundingClientRect().top>innerHeight-80)chosen.scrollIntoView({block:'nearest',behavior:'smooth'});};

  // ---- The chosen variable or product system
  const names=(except,filter=()=>true)=>o.variables.filter(v=>v!==except&&filter(v)).map(v=>[v.name,v.name]);
  const tableDialog=(c,title)=>{
    const t=c.table?{...structuredClone(c.table),kept:true}:{type:'continuous',x:[0,1],y:[0,1]},rows=t.x.map((x,i)=>({x,y:t.y[i]})),area=E('div',{}),paint=()=>{area.replaceChildren(grid(['x','y',''],rows.map((r,i)=>E('tr',{},E('td',{},numeric(r,'x',()=>{},{'data-col':'x','aria-label':'x '+(i+1)})),E('td',{},numeric(r,'y',()=>{},{'data-col':'y','aria-label':'y '+(i+1)})),E('td',{},removeButton('x '+(i+1),()=>{rows.splice(i,1);paint();})))),'pairs')||'',
      button(labelled('plus',L('Point','点')),()=>{const a=rows.at(-1),b=rows.at(-2);rows.push({x:a&&b?a.x+(a.x-b.x):a?a.x+1:0,y:a?.y??0});paint();},'small'));};
    // Two columns from a spreadsheet replace the points.
    sheetKeys(area,{table:data=>{const got=data.split('\n').map(l=>l.split('\t').slice(0,2).map(v=>Number(v.trim()))).filter(p=>p.length===2&&p.every(Number.isFinite));if(got.length){rows.splice(0,Infinity,...got.map(([x,y])=>({x,y})));paint();}}});paint();
    const d=dialog(title,[E('p','note',L('The equation gives x, the table gives the value. TIME as the equation gives values over time. Without an equation, other equations read the table as Name(x). Two columns copied from a spreadsheet can be pasted.','方程给出 x，表格给出数值；方程写 TIME 即得到随时间变化的数值。没有方程时，其他方程可用 名称(x) 读取表格。可粘贴从电子表格复制的两列数据。')),field(L('Values between the points','点之间的取值'),select(tableTypes(),t.type,e=>{t.type=e.target.value;})),area],
      [c.table&&button(L('Remove the table','移除表格'),()=>{change(()=>{delete c.table;});d.close();}),button(L('Cancel','取消'),()=>d.close()),button(L('Apply','应用'),attempt(()=>{const r=rows.filter(p=>p.x!==''&&p.x!==undefined||p.y!==''&&p.y!==undefined);if(!r.length||r.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))throw Error(L('The table needs pairs of numbers','表格需要成对的数值'));
        r.sort((a,b)=>a.x-b.x);change(()=>{c.table={type:t.type,x:r.map(p=>p.x),y:r.map(p=>p.y)};if(!t.kept&&!c.equation)c.equation='TIME';});d.close();}),'primary')].filter(Boolean));
  };
  const insertInto=input=>picker('Parameter',L('Variable or function','变量或函数'),r=>{const t=r.insert,a=input.selectionStart??input.value.length,b=input.selectionEnd??a;input.setRangeText(t,a,b,'end');input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();},{rows:[
    ...o.variables.map(v=>({id:key(v.name),name:v.name,category:kinds()[v.kind],note:v.unit||'',insert:/^[\p{L}_][\p{L}\p{N}_ ]*$/u.test(v.name)?v.name.replace(/ /g,'_'):'"'+v.name.replace(/\n/g,' ')+'"'})),...words.map(([w,t])=>({id:w,name:w,category:L('Function','函数'),note:L(...t),insert:w}))]});
  const equationField=(c,label)=>{const input=E('textarea',{class:'equation',value:c.equation||'',rows:2,spellcheck:false,'aria-label':label,oninput:e=>{if(e.target.value.trim())c.equation=e.target.value;else delete c.equation;edited();}});
    return E('div','field',E('span',{},label),input,E('div','row',button(L('Insert…','插入…'),()=>insertInto(input),'small'),button(c.table?L('Table: '+c.table.x.length+' points','表格：'+c.table.x.length+' 个点'):L('Add a table','添加表格'),()=>tableDialog(c,L('Table of ','表格：')+m.selected.variable.name),'small')));};
  const flowsOf=(v,which,label)=>{const l=v[which]||[];return E('div','field',E('span',{},label),E('div','chips',l.map(f=>E('span','chip',f,button('×',()=>change(()=>{v[which]=l.filter(x=>x!==f);if(!v[which].length)delete v[which];}),'icon',{'aria-label':L('Remove ','移除 ')+f})))),
    select([['',L('Add a flow…','添加流量…')],...names(v,x=>x.kind==='flow'&&!l.some(f=>same(f,x.name)))],'',e=>change(()=>{v[which]=[...l,e.target.value];}),{'aria-label':label}));};
  const elements=v=>{
    const dims=(v.dimensions||[]).map(n=>(o.dimensions||[]).find(d=>same(d.name,n))).filter(Boolean),all=()=>dims.reduce((a,d)=>a.flatMap(p=>d.elements.map(e=>[...p,e])),[[]]).map(p=>p.join(', '));
    const free=(o.dimensions||[]).filter(d=>!(v.dimensions||[]).some(n=>same(n,d.name)));
    if(!free.length&&!v.dimensions?.length)return null;
    return E('div',{},E('div','field',E('span',{},L('Array over','数组维度')),E('div','chips',(v.dimensions||[]).map(n=>E('span','chip',n,button('×',()=>change(()=>{v.dimensions=v.dimensions.filter(x=>x!==n);if(!v.dimensions.length){delete v.dimensions;delete v.elements;}else if(v.elements)v.elements=[];}),'icon',{'aria-label':L('Remove ','移除 ')+n})))),
      free.length>0&&select([['',L('Add a dimension…','添加维度…')],...free.map(d=>[d.name,d.name])],'',e=>change(()=>{v.dimensions=[...v.dimensions||[],e.target.value];if(v.elements)v.elements=[];}),{'aria-label':L('Array over','数组维度')})),
      dims.length>0&&E('div',{},v.elements?.length?grid([L('Element','元素'),L('Equation','方程'),'',''],v.elements.map((c,i)=>E('tr',{},E('td',{},E('input',{value:c.at||'','data-col':'at','aria-label':L('Element','元素'),oninput:e=>{c.at=e.target.value;edited();}})),
        E('td',{},E('input',{value:c.equation||'','data-col':'equation',spellcheck:false,'aria-label':L('Equation of ','方程：')+c.at,oninput:e=>{if(e.target.value.trim())c.equation=e.target.value;else delete c.equation;edited();}})),E('td',{},button(c.table?L('Table: '+c.table.x.length+' points','表格：'+c.table.x.length+' 个点'):L('Table','表格'),()=>tableDialog(c,L('Table of ','表格：')+v.name+' ['+c.at+']'),'small')),E('td',{},removeButton(c.at,()=>change(()=>{v.elements.splice(i,1);if(!v.elements.length)delete v.elements;}))))),'elements'):null,
        button(v.elements?.length?L('Add missing elements','补全缺少的元素'):L('One equation for each element','为每个元素单独设方程'),()=>change(()=>{const have=new Set((v.elements||[]).map(c=>key(c.at)));v.elements=[...v.elements||[],...all().filter(a=>!have.has(key(a))).slice(0,2000).map(at=>({at,equation:v.equation||'0'}))];}),'small')));
  };
  const variablePanel=v=>{
    const name=E('input',{value:v.name,maxLength:255,onchange:attempt(async()=>{const to=name.value.trim();if(to===v.name)return;try{const r=await call('dynamics.rename',{object:o,from:v.name,to}),i=o.variables.indexOf(v);change(()=>{o.variables.splice(0,Infinity,...r.object.variables);o.lca=r.object.lca;m.selected={variable:o.variables[i]};});}catch(e){name.value=v.name;throw e;}})});
    const box=E('div','card chosen',head(kinds()[v.kind]+' · '+v.name,undefined,button(L('Delete','删除'),()=>drop(v),'small'),button(L('Close','关闭'),()=>choose(null),'small')),
      E('div','grid3',field(L('Name','名称'),name),field(L('Kind','类型'),select(Object.entries(kinds()),v.kind,e=>change(()=>{const was=v.kind;v.kind=e.target.value;if(was==='stock'){delete v.inflows;delete v.outflows;}if(was==='flow')for(const s of o.variables)for(const k of ['inflows','outflows'])if(s[k])s[k]=s[k].filter(f=>!same(f,v.name));delete v.position?.width;delete v.position?.height;}))),text(L('Unit','单位'),v,'unit',edited)),
      equationField(v,v.kind==='stock'?L('Value at the start','初始值'):L('Equation','方程')),v.kind==='stock'&&E('div','grid2',flowsOf(v,'inflows',L('Filled by','流入')),flowsOf(v,'outflows',L('Emptied by','流出'))),
      v.kind==='stock'&&check(L('Never below zero','不低于零'),v,'nonNegative',edited),elements(v),long(L('Description','说明'),v,'description',edited));
    return box;
  };
  // Parameters that a link can set, read once for each system and method.
  const known=m.parameters??=new Map(),parametersOf=s=>{const id=s.productSystem?.['@id'],k=id+'|'+(o.lca.impactMethod?.['@id']||'');if(!known.has(k))known.set(k,call('dynamics.parameters',{system:id,method:o.lca.impactMethod?.['@id']}).catch(e=>{known.delete(k);throw e;}));return known.get(k);};
  const bindings=(owner,offered,empty)=>{owner.parameters??=[];return E('div',{},head(L('Parameters from the model','由模型提供的参数'),owner.parameters.length,button(labelled('plus',L('Parameter','参数')),attempt(async()=>{
    if(!o.variables.length)throw Error(L('Add a variable first','请先添加变量'));const rows=await offered();if(!rows.length)throw Error(empty);
    picker('Parameter',L('Parameter','参数'),r=>change(()=>{owner.parameters.push({variable:o.variables[0].name,parameter:r.item.name,...(r.item.context&&{context:r.item.context})});}),{rows:rows.map(p=>({id:p.key,name:p.name,category:p.context?.name||L('global','全局'),note:number(p.value)+(p.description?' · '+p.description:''),item:p}))});}),'small')),
    grid([L('Parameter','参数'),L('Belongs to','所属'),L('Variable of the model','模型变量'),''],owner.parameters.map((b,i)=>E('tr',{},E('td',{},b.parameter),E('td',{},E('small',{},b.context?.name||L('global','全局'))),E('td',{},select(names(),find(b.variable)?.name,e=>change(()=>{b.variable=e.target.value;}),{'aria-label':L('Variable for ','变量：')+b.parameter})),E('td',{},removeButton(b.parameter,()=>change(()=>{owner.parameters.splice(i,1);}))))),'links')||'');};
  const dropSystem=s=>back(L('Product system removed','已移除产品系统'),()=>{o.lca.systems.splice(o.lca.systems.indexOf(s),1);m.selected=null;});
  const systemPanel=s=>E('div','card chosen',head(L('Product system','产品系统'),undefined,button(L('Open','打开'),()=>open('ProductSystem',s.productSystem['@id'],s.productSystem.name),'small'),button(L('Remove','移除'),()=>dropSystem(s),'small'),button(L('Close','关闭'),()=>choose(null),'small')),
    E('div','grid2',refField(L('Product system','产品系统'),s,'productSystem','ProductSystem',()=>{edited();draw();},{clear:false}),field(L('Allocation','分配方法'),select(allocations(),s.allocation||'DEFAULT',e=>{s.allocation=e.target.value;edited();}))),
    E('div','grid2',field(L('Amount in each time step','每个时间步的数量'),select([['',L('Always the same','固定数量')],...names()],s.amountVariable?find(s.amountVariable)?.name:'',e=>change(()=>{if(e.target.value)s.amountVariable=e.target.value;else delete s.amountVariable;})),L('In the unit of the product system','以产品系统的单位计')),!s.amountVariable&&field(L('Amount','数量'),numeric(s,'amount',edited))),
    bindings(s,()=>parametersOf(s),L('This product system has no parameters','该产品系统没有参数')));
  const panel=()=>{const s=m.selected;fill(chosen,s?.variable&&o.variables.includes(s.variable)?variablePanel(s.variable):s?.system&&o.lca.systems.includes(s.system)?systemPanel(s.system):null);};

  // ---- Dimensions, impact method and links for all systems
  const dimensions=()=>{
    const area=E('div',{}),paint=()=>{const l=o.dimensions||[];fill(area,E('p','note',L('Lists such as regions or products. A variable over a dimension has one value for each element.','例如地区或产品的列表。带维度的变量对每个元素各有一个数值。')),grid([L('Name','名称'),L('Elements, separated by ,','元素，用 , 分隔'),''],l.map((d,i)=>E('tr',{},E('td',{},E('input',{value:d.name,'aria-label':L('Name','名称'),onchange:e=>change(()=>{const to=e.target.value.trim();for(const v of o.variables)if(v.dimensions)v.dimensions=v.dimensions.map(n=>same(n,d.name)?to:n);d.name=to;})})),
      E('td',{},E('input',{value:d.elements.join(', '),'aria-label':L('Elements of ','元素：')+d.name,oninput:e=>{d.elements=e.target.value.split(/[,，;；]/).map(x=>x.trim()).filter(Boolean);edited();}})),E('td',{},removeButton(d.name,()=>{const used=o.variables.find(v=>v.dimensions?.some(n=>same(n,d.name)));if(used)return toast(L('"'+used.name+'" still uses this dimension','「'+used.name+'」仍在使用此维度'));l.splice(i,1);if(!l.length)delete o.dimensions;edited();paint();panel();})))),'dims'),
      button(labelled('plus',L('Dimension','维度')),()=>{let i=1;while(l.some(d=>same(d.name,L('Dimension ','维度 ')+i)))i++;(o.dimensions??=[]).push({name:L('Dimension ','维度 ')+i,elements:['A','B']});edited();paint();panel();},'small'));};paint();return area;
  };
  const assessment=()=>[E('div','grid2',refField(L('Impact method','评价方法'),o.lca,'impactMethod','ImpactMethod',()=>{edited();panel();}),E('div','checks',check(L('Regionalised','区域化'),o.lca,'regionalized',edited),check(L('Costs','成本'),o.lca,'withCosts',edited))),shared()];
  const shared=()=>{const area=E('div',{}),paint=()=>{const b=bindings(o.lca,async()=>{const seen=new Map();for(const s of o.lca.systems)for(const p of await parametersOf(s))if(p.context?.['@type']!=='Process')seen.set(p.key,p);return [...seen.values()];},L('There are no global parameters and none in the impact method, or the model has no product system yet','没有全局参数，评价方法中也没有参数，或模型中尚无产品系统'));fill(area,E('p','note',L('Global parameters and those of the impact method, for all product systems. A link at a product system comes first. Parameters of processes are linked at the product system.','适用于所有产品系统的全局参数和评价方法参数。产品系统自身的链接优先。过程参数请在产品系统中链接。')),b);};paint();m.shared=paint;return area;};

  // ---- Run
  // The page is drawn again after saving. A run that goes on then shows in the new page.
  const results=E('div',{}),status=E('span','note'),progress=E('div',{class:'bar',hidden:true},E('i')),run=button('',attempt(async()=>{
    if(m.running){m.stop=true;m.tell();return;}
    clearTimeout(timer);await examine(true);if(m.problems?.length)throw Error((m.problems[0].variable?m.problems[0].variable+': ':'')+say(m.problems[0].text));
    m.running={done:0,total:0};m.stop=false;m.stale=false;m.tell();
    try{const {id}=await call('runs.start',{kind:'dynamics',args:{object:o}});m.result=await follow(id,r=>{m.running=r;m.tell();},()=>m.stop);m.run=id;}
    finally{m.running=null;m.tell();}
    m.present(true);
  }),'primary');
  m.tell=()=>{const r=m.running;run.disabled=!!r&&m.stop;run.replaceChildren(...r?[L('Stop','停止')]:labelled('calculate',L('Run','运行')));progress.hidden=!r;progress.firstChild.style.width=r?.total?100*r.done/r.total+'%':'0';status.textContent=r?.total?L('Step ','步骤 ')+number(r.done,7)+' / '+number(r.total,7):'';};
  // One chart for each quantity, so that every one keeps its own scale.
  const present=m.present=scroll=>{
    const r=m.result;if(!r){fill(results);return;}old.hidden=!m.stale;
    const chart=(name,unit,series,extra)=>{const c=timeChart({name,unit,time:r.time,timeUnit:r.timeUnit,series:series.slice(0,8)});if(!c.frame)return E('figure','time-box',E('h4',{},name),c);
      return E('figure','time-box',E('div','row',E('h4',{title:name},name),E('span','grow'),...['png','svg'].map(t=>button(t.toUpperCase(),attempt(()=>saveFigure(c.chart,fileName(o.name+' '+name),t)),'link small',{'aria-label':L('Save '+name+' as ','保存 '+name+' 为 ')+t.toUpperCase()}))),c.keys,c.frame,series.length>8&&E('p','note',L('The first 8 of '+series.length+'. All are in the Excel file.','显示前 8 个，共 '+series.length+' 个。全部见 Excel 文件。')),extra);};
    const rank=v=>['stock','flow','aux'].indexOf(v.kind),shown=r.variables.filter(v=>!v.table),order=[...shown].sort((a,b)=>rank(a)-rank(b));if(!m.shown||![...m.shown].some(n=>shown.some(v=>v.name===n)))m.shown=new Set(order.slice(0,4).map(v=>v.name));
    const split=(total,systems)=>[{name:L('Total','合计'),values:total},...(systems.length>1?systems.map(s=>({name:s.name,values:s.values})):[])];
    const charts=E('div','time-grid'),paint=()=>{
      const list=shown.filter(v=>m.shown.has(v.name)),groups=new Map();for(const v of list){const k=m.together&&!v.series?'u:'+(v.unit||''):v.name;(groups.get(k)||groups.set(k,[]).get(k)).push(v);}
      fill(charts,[...groups.values()].flatMap(g=>{const out=[];for(let i=0;i<g.length;i+=8){const part=g.slice(i,i+8);out.push(chart(part.length>1?part.map(v=>v.name).join(', '):part[0].name,part[0].unit,part[0].series||part.map(v=>({name:v.name,values:v.values}))));}return out;}));
    };paint();
    const heads=[L('Time','时间')+(r.timeUnit?' ('+r.timeUnit+')':''),...r.impacts.map(i=>i.name+' ('+i.unit+')'),...(r.costs?[L('Net costs','净成本')+' ('+r.costs.currency+')']:[]),...shown.flatMap(v=>(v.series||[v]).map(s=>v.name+(v.series?' ['+s.name+']':'')+(v.unit?' ('+v.unit+')':'')))],columns=[r.time,...r.impacts.map(i=>i.values),...(r.costs?[r.costs.values]:[]),...shown.flatMap(v=>(v.series||[v]).map(s=>s.values))];
    fill(results,E('div','row',E('h2',{},L('Results','结果')),E('small',{},L(r.time.length+' time steps',r.time.length+' 个时间步')),E('span','grow'),button('Excel',attempt(async()=>save(fileName(o.name)+'.xlsx',new Blob([bytes((await call('dynamics.excel',{id:m.run})).data)])))),button('CSV',()=>save(fileName(o.name)+'.csv',csv([heads,...r.time.map((_,i)=>columns.map(c=>c[i]??''))])))),old,
      r.stopped&&E('p','finding warning',L('Stopped before the end. The steps so far are shown.','在结束前停止，仅显示已完成的步骤。')),r.warnings.map(w=>E('p','finding warning',say(w))),
      r.impacts.length>0&&[E('h3',{},L('Impacts','影响')),r.impacts.filter(i=>i.status!=='valid').map(i=>E('p','finding warning',i.name+': '+L(i.incomplete.length+' of '+r.time.length+' time steps are incomplete, first at '+number(r.time[i.incomplete[0]])+'. The Excel file lists them.',r.time.length+' 个时间步中有 '+i.incomplete.length+' 个不完整，最早出现于 '+number(r.time[i.incomplete[0]])+'，详见 Excel 文件。'))),E('div','time-grid',r.impacts.map(i=>chart(i.name,i.unit,split(i.values,i.systems))))],
      r.costs&&[E('h3',{},L('Costs','成本')),E('div','time-grid',chart(L('Net costs','净成本'),r.costs.currency,split(r.costs.values,r.costs.systems)))],
      E('h3',{},L('Variables','变量')),E('div','picks',shown.map(v=>E('label','check',E('input',{type:'checkbox',checked:m.shown.has(v.name),onchange:e=>{e.target.checked?m.shown.add(v.name):m.shown.delete(v.name);paint();}}),E('span',{},v.name)))),
      E('label','check',E('input',{type:'checkbox',checked:!!m.together,onchange:e=>{m.together=e.target.checked;paint();}}),E('span',{},L('Draw variables with the same unit together','将单位相同的变量画在一起'))),charts,
      E('details',{},E('summary',{},L('Values as a table','数值表')),E('div','scroll',E('table',{},E('thead',{},E('tr',{},heads.slice(0,40).map(h=>E('th','num',h)))),E('tbody',{},r.time.slice(0,300).map((_,i)=>E('tr',{},columns.slice(0,40).map(c=>E('td','num',number(c[i],6)))))))),(r.time.length>300||heads.length>40)&&E('p','note',L('The first 300 steps and 40 columns. All are in the Excel file.','显示前 300 步和 40 列。全部见 Excel 文件。'))));
    if(scroll)results.scrollIntoView({block:'start',behavior:'smooth'});
  };

  const step=(k,t)=>field(t,numeric(o.time,k,edited));
  page.append(E('div','times',step('start',L('Start','开始')),step('stop',L('End','结束')),step('step',L('Time step','时间步长')),text(L('Time unit','时间单位'),o.time,'unit',edited)),bar,stage,chosen,issues,
    section(tab,'dimensions',L('Dimensions','维度'),(o.dimensions||[]).map(d=>d.name).join(', '),dimensions),section(tab,'assessment',L('Impact assessment','影响评价'),o.lca.impactMethod?.name||'',assessment),E('div','row run',run,progress,status),results);
  page.querySelector('.actions')?.prepend(button('XMILE',attempt(async()=>save(fileName(o.name)+'.xmile',new Blob([(await call('dynamics.write',{object:o})).text],{type:'application/xml'}))),'',{title:L('File for Stella, Vensim, openLCA and other programs','用于 Stella、Vensim、openLCA 等软件的文件')}));
  if(m.selected){const s=m.selected;m.selected=s.variable?find(s.variable.name)&&{variable:find(s.variable.name)}:null;}
  m.fresh=true;draw();panel();present();m.tell();examine(true);
}

export const addModel=()=>{const f=E('input',{type:'file',accept:'.xmile,.stmx,.itmx,.xml',onchange:attempt(async()=>{if(f.files[0])await openModel(f.files[0]);})});f.click();};
export async function openModel(file){
  const r=await call('dynamics.read',{text:await file.text(),name:file.name.replace(/\.\w+$/,'')}),o=r.object;
  const take=async()=>{const x=await call('dynamics.create',{object:o});await refresh();open('SdModel',x.id,x.name);};
  if(!r.notes.length)return take();
  const d=dialog(o.name,[E('p',{},L(o.variables.length+' variables','变量：'+o.variables.length+' 个')),...r.notes.map(n=>E('p','finding warning',say(n)))],[button(L('Cancel','取消'),()=>d.close()),button(L('Add the model','添加模型'),attempt(async()=>{await take();d.close();}),'primary')]);
}
