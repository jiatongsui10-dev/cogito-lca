import {L,E,call,button,field,select,number,toast,attempt,dialog,picker,say,mark as labelled,svg as S,two,fill} from './ui.js';
import {open} from './app.js';
import {refOf,line,head,grid,removeButton,numeric,uncertaintyButton,section} from './forms.js';
import {saveFigure} from './figure.js';

// The supply chain of a product system as a diagram and as a table. Both change the same links, so they are always in step.
const W=196,H=52,GX=116,GY=22,id=()=>crypto.randomUUID(),keyOf=l=>l.process['@id']+'|'+l.exchange.internalId;
const colors=['#257de0','#f47230','#00b894','#f2a600','#ee7fac','#008a17','#6a4ce2','#ec4647'];
const codes={'no-process':['Not in the database','不在数据库中'],gone:['The supplier does not supply this flow, or is missing','供应过程不供应该流或已缺失'],'no-input':['The process no longer has this input','该过程已没有此输入'],double:['Linked twice, only the first link counts','重复链接，仅第一条有效'],
  open:['No supplier','没有供应过程'],apart:['Not connected with the reference process','未与参考过程相连'],'left-out':['Left out on purpose','有意舍去']};
const nodeKinds={ProductSystem:['Product system','产品系统'],Result:['Result','结果']};

export function modelSection(o,touch,tab){
  const m=tab.model??={view:'graph',shown:new Set(),past:[],scale:1,x:0,y:0,info:new Map(),inputs:new Map()},root=o.refProcess?.['@id'],box=E('div','model');
  if(!root)return box;
  // Names and inputs can have changed since the page was drawn.
  m.info.clear();m.inputs.clear();if(m.root!==root){m.root=root;m.shown=new Set([root]);m.selected=null;m.past=[];m.fresh=true;}
  const fixed=()=>o.linking==='given'||!!o.processLinks?.length||o.processes?.length>1;
  let links,single,cuts;
  const index=()=>{links=new Map();for(const l of o.processLinks||[]){const k=keyOf(l);if(!links.has(k))links.set(k,l);}single=new Map((o.overrides||[]).map(l=>[keyOf(l),l]));cuts=new Map((o.cutoffs||[]).map(l=>[keyOf(l),l.reason]));};index();
  const supplier=(p,r)=>{const k=p+'|'+r.exchange;if(cuts.has(k))return null;if(fixed())return links.get(k)?.provider['@id']||null;return single.has(k)?single.get(k).provider?.['@id']||null:r.chosen;};
  const rowsOf=p=>m.inputs.get(p)?.rows||[],below=p=>[...new Set(rowsOf(p).map(r=>supplier(p,r)).filter(Boolean))];
  async function know(ids){
    const list=[...new Set(ids)].filter(i=>i&&!m.inputs.has(i));
    for(let i=0;i<list.length;i+=200){const r=await call('model.inputs',{ids:list.slice(i,i+200)});for(const n of r.nodes)m.info.set(n.id,n);for(const p of r.processes)m.inputs.set(p.id,p);}
    const names=[...m.shown,...list.flatMap(below)].filter(i=>!m.info.has(i));
    if(names.length)for(const n of await call('model.nodes',{ids:[...new Set(names)]}))m.info.set(n.id,n);
  }
  const name=i=>m.info.get(i)?.name||o.processes?.find(p=>p['@id']===i)?.name||i;
  // Lists are replaced, never changed in place, so a step back only needs the old ones.
  const parts=['processes','processLinks','overrides','cutoffs','analysisGroups','layout'];
  const state=()=>({...Object.fromEntries(parts.map(k=>[k,o[k]])),shown:new Set(m.shown),selected:m.selected});
  const edit=attempt(async(run,quiet)=>{m.past.push(state());if(m.past.length>60)m.past.shift();await run();index();touch();if(!quiet)await draw();else tools();});
  const back=attempt(async()=>{const s=m.past.pop();if(!s)return;for(const k of parts)if(s[k]===undefined)delete o[k];else o[k]=s[k];m.shown=s.shown;m.selected=s.selected;index();touch();await draw();});
  const addProcess=(r)=>{if(fixed()&&!(o.processes||[]).some(p=>p['@id']===r['@id']))o.processes=[...o.processes||[],r];m.shown.add(r['@id']);};
  // Sets the supplier of one input, or none. A reason makes a missing supplier a deliberate cut-off.
  function connect(p,r,to,reason){
    const at={process:{'@type':'Process','@id':p},exchange:{internalId:r.exchange},flow:{'@type':'Flow','@id':r.flow,name:r.name}},k=p+'|'+r.exchange,list=fixed()?'processLinks':'overrides';
    o.cutoffs=(o.cutoffs||[]).filter(l=>keyOf(l)!==k);if(!to&&reason)o.cutoffs=[...o.cutoffs,{...at,reason}];
    o[list]=(o[list]||[]).filter(l=>keyOf(l)!==k);
    const provider=to&&{'@type':to.type,'@id':to.id,name:to.name};
    if(to){m.info.set(to.id,to);o[list]=[...o[list],{...at,provider}];addProcess(provider);}else if(!fixed()&&!reason)o[list]=[...o[list],at];
  }
  const without=gone=>{
    o.processes=(o.processes||[]).filter(p=>!gone.has(p['@id']));o.processLinks=(o.processLinks||[]).filter(l=>!gone.has(l.process['@id'])&&!gone.has(l.provider['@id']));
    o.cutoffs=(o.cutoffs||[]).filter(l=>!gone.has(l.process['@id']));o.analysisGroups=(o.analysisGroups||[]).map(g=>({...g,processes:g.processes.filter(p=>!gone.has(p['@id']))}));
    for(const i of gone)m.shown.delete(i);if(gone.has(m.selected))m.selected=null;
  };
  const reach=skip=>{const into=new Map();for(const l of o.processLinks||[]){const p=l.process['@id'];if(!into.has(p))into.set(p,[]);into.get(p).push(l.provider['@id']);}
    const seen=new Set([root]),queue=[root];for(let i=0;i<queue.length;i++)for(const x of into.get(queue[i])||[])if(x!==skip&&!seen.has(x)){seen.add(x);queue.push(x);}return seen;};
  const needFixed=()=>{if(!fixed())throw Error(L('This system chooses its suppliers at every calculation. Single suppliers can be set, but processes can only be removed from a system with fixed links.','该系统在每次计算时选择供应过程。可以指定单个供应过程，但只有固定链接的系统才能移除过程。'));};

  // Supplier of one input: from the list, by dragging, or left out with a reason.
  const chooseSupplier=attempt(async(p,r)=>{
    const now=supplier(p,r),list=await call('model.suppliers',{flow:r.flow,system:o['@id']}),reason=E('textarea',{value:cuts.get(p+'|'+r.exchange)||'','aria-label':L('Reason','原因')}),search=E('input',{type:'search',placeholder:L('Search','搜索')}),rows=E('div','pick-list');
    const d=dialog(r.name,[E('p','note',L('Supplier for ','供应给：')+name(p)),list.length>8&&search,rows,field(L('Reason for leaving it out','舍去原因'),reason,L('For example: below 1% of the mass, and no data available.','例如：低于质量的 1%，且无数据。'))].filter(Boolean),
      [button(L('Leave open','暂不链接'),()=>{d.close();edit(()=>connect(p,r,null));}),button(L('Leave out on purpose','有意舍去'),()=>{if(!reason.value.trim())return toast(L('Give a reason first','请先填写原因'));d.close();edit(()=>connect(p,r,null,reason.value.trim()));})]);
    const paint=()=>{const q=search.value.toLowerCase();fill(rows,list.filter(x=>[x.name,x.location,x.id].join(' ').toLowerCase().includes(q)).slice(0,300).map(x=>E('button',{type:'button',class:'pick','aria-current':String(x.id===now),onclick:()=>{d.close();edit(()=>connect(p,r,x));}},E('strong',{},(x.id===now?'✓ ':'')+x.name),E('small',{},[x.type!=='Process'&&two(nodeKinds[x.type]),x.system&&L('system process','系统过程'),x.location].filter(Boolean).join(' · ')))),!list.length&&E('p','empty',L('Nothing in this database supplies this flow','数据库中没有过程供应该流')));};
    search.oninput=paint;paint();
  });
  const inputTable=p=>{
    const rows=rowsOf(p);if(!rows.length)return E('p','note',m.info.get(p)?.type==='Process'?L('This process needs no other process.','该过程不需要其他过程。'):L('The inner part of this supplier is edited in its own page.','请在其自身页面中编辑该供应项的内部。'));
    return grid([L('Input or output','输入或输出'),L('Amount','数量'),L('Supplier','供应过程'),L('Reason if left out','舍去原因')],rows.map(r=>{
      const k=p+'|'+r.exchange,to=supplier(p,r),why=cuts.get(k);
      return E('tr',{'data-input':r.exchange},E('td',{},button(r.name,()=>open('Flow',r.flow,r.name),'link'),(r.credit||r.waste)&&E('small',{},r.credit?L('Credit','抵扣'):L('Waste to be treated','待处理废物'))),E('td','num',number(r.amount)+' '+r.unit),
        E('td',{},button(to?name(to):why!==undefined?L('Left out','已舍去'):L('Choose…','选择…'),()=>chooseSupplier(p,r),'pickfield'+(to?'':why!==undefined?' faded':' bad'),{'aria-label':L('Supplier of ','供应过程：')+r.name})),
        E('td',{},why??'',!fixed()&&single.has(k)&&E('small',{},L('Set for this system','为本系统指定'))));
    }),'plain inputs');
  };
  // Processes supplied, details and actions of the chosen process.
  const details=()=>{
    const p=m.selected;if(!p)return E('p','note',L('Click a process to see and change its suppliers. Drag the dot on its right edge to the process it should supply.','点击过程可查看和修改其供应过程。拖动方框右侧的圆点到需要它的过程即可建立链接。'));
    const group=(o.analysisGroups||[]).find(g=>g.processes?.some(x=>x['@id']===p)),info=m.info.get(p)||{},drop=chain=>edit(()=>{needFixed();const gone=new Set([p]);if(chain){const all=new Set(o.processes.map(x=>x['@id'])),before=reach(),after=reach(p);for(const x of all)if(before.has(x)&&!after.has(x))gone.add(x);}without(gone);});
    return E('div','card',head(info.name||name(p),undefined,button(L('Open','打开'),()=>open(info.type||'Process',p,info.name),'small'),...(info.type==='Process'&&fixed()?[button(L('Build its supply chain','构建其供应链'),()=>build(p),'small')]:[]),...(p===root?[]:[button(L('Remove','移除'),()=>drop(false),'small'),button(L('Remove with suppliers','连同上游移除'),()=>drop(true),'small')])),
      p!==root&&E('div','row',field(L('Analysis group','分析组'),select([['',L('None','无')],...(o.analysisGroups||[]).map(g=>[g.name,g.name]),['+',L('New group…','新建分析组…')]],group?.name||'',e=>{
        const v=e.target.value,set=g=>edit(()=>{const info=m.info.get(p);o.analysisGroups=[...(o.analysisGroups||[]).map(x=>({...x,processes:x.processes.filter(y=>y['@id']!==p)})),...(g&&!(o.analysisGroups||[]).some(x=>x.name===g)?[{name:g,color:colors[(o.analysisGroups||[]).length%colors.length],processes:[]}]:[])].map(x=>x.name===g?{...x,processes:[...x.processes,{'@type':info.type,'@id':p,name:info.name}]}:x);});
        if(v!=='+')return set(v);
        e.target.value=group?.name||'';const n=E('input',{maxLength:80}),d=dialog(L('New analysis group','新建分析组'),field(L('Name','名称'),n),[button(L('Create','创建'),()=>{const t=n.value.trim();if(!t)return;d.close();set(t);},'primary')]);n.focus();
      }))),inputTable(p));
  };

  // Diagram: suppliers stand to the left of what they supply. Positions moved by hand are kept in the system.
  const graph=()=>{
    const shown=[...m.shown].filter(i=>i===root||m.info.has(i)),on=new Set(shown),depth=new Map([[root,0]]),edges=[];
    // A process stands left of everything it supplies. Links that close a loop do not count.
    const state=new Map([[root,1]]),order=[],after=new Map(),stack=[[root,below(root).filter(i=>on.has(i))]];
    while(stack.length){const [j,next]=stack.at(-1),i=next.pop();if(i===undefined){state.set(j,2);order.push(j);stack.pop();continue;}if(state.get(i)===1)continue;if(!after.has(j))after.set(j,[]);after.get(j).push(i);if(!state.has(i)){state.set(i,1);stack.push([i,below(i).filter(x=>on.has(x))]);}}
    for(const j of order.reverse())for(const i of after.get(j)||[])depth.set(i,Math.max(depth.get(i)||0,depth.get(j)+1));
    const loose=shown.filter(i=>!depth.has(i));for(const i of loose)depth.set(i,1);
    for(const j of shown){const by=new Map();for(const r of rowsOf(j)){const i=supplier(j,r);if(i&&on.has(i)){if(!by.has(i))by.set(i,[]);by.get(i).push(r);}}for(const [i,rows] of by)edges.push({from:i,to:j,rows});}
    const layers=[];for(const i of shown)(layers[depth.get(i)]??=[]).push(i);
    // Each layer follows the order of the processes it supplies, so lines cross less.
    const pos=new Map(),moved=o.layout?.nodes||{};
    layers.forEach((layer,d)=>{
      const want=i=>{const ys=edges.filter(e=>e.from===i&&pos.has(e.to)).map(e=>pos.get(e.to).y);return ys.length?ys.reduce((a,b)=>a+b,0)/ys.length:1e6;};
      layer.sort((a,b)=>want(a)-want(b)||name(a).localeCompare(name(b)));layer.forEach((i,k)=>pos.set(i,{x:-d*(W+GX),y:(k-(layer.length-1)/2)*(H+GY)}));
    });
    for(const i of shown)if(moved[i])pos.set(i,{x:moved[i][0],y:moved[i][1]});
    const svg=S('svg',{class:'canvas',tabindex:0,role:'group','aria-label':L('Diagram of the supply chain','供应链图')}),world=S('g',{'data-view':''}),lines=S('g'),boxes=S('g'),notes=S('g');svg.append(world);if(m.height)svg.style.height=m.height;world.append(lines,boxes,notes);
    const bounds=()=>{const all=[...pos.values()].map(p=>[p.x,p.y,W,H]).concat((o.layout?.notes||[]).map(n=>[n.x,n.y,180,60])),x=Math.min(...all.map(a=>a[0]))-34,y=Math.min(...all.map(a=>a[1]))-24;return {x,y,width:Math.max(...all.map(a=>a[0]+a[2]))+34-x,height:Math.max(...all.map(a=>a[1]+a[3]))+24-y};};
    const size=()=>({w:svg.clientWidth||900,h:svg.clientHeight||440}),place=()=>world.setAttribute('transform',`translate(${m.x} ${m.y}) scale(${m.scale})`);
    const fit=()=>{const b=bounds(),w=size().w;svg.style.height=m.height=Math.round(Math.min(Math.max(b.height*Math.min(1,w/b.width)+24,260),innerHeight*.6))+'px';const h=size().h;m.scale=Math.min(1,Math.max(.15,Math.min(w/b.width,h/b.height)));m.x=(w-b.width*m.scale)/2-b.x*m.scale;m.y=(h-b.height*m.scale)/2-b.y*m.scale;m.fitted=svg.clientWidth;place();};
    const zoom=(by,px=size().w/2,py=size().h/2)=>{const s=Math.min(2.5,Math.max(.1,m.scale*by));m.x=px-(px-m.x)*s/m.scale;m.y=py-(py-m.y)*s/m.scale;m.scale=s;m.fitted=0;place();};
    // A diagram that was fitted stays fitted when its room changes. One that a person zoomed or moved stays as they left it.
    new ResizeObserver(()=>{if(m.svg===svg&&m.fitted&&svg.clientWidth&&svg.clientWidth!==m.fitted)fit();}).observe(svg);
    const curve=(a,b)=>{const x1=a.x+W,y1=a.y+H/2,x2=b.x,y2=b.y+H/2,c=Math.max(46,Math.abs(x2-x1)/2);return x2>x1?`M${x1} ${y1} C${x1+c} ${y1} ${x2-c} ${y2} ${x2} ${y2}`:`M${x1} ${y1} C${x1+70} ${y1+60} ${x2-70} ${y2+60} ${x2} ${y2}`;};
    const wire=()=>lines.replaceChildren(...edges.map(e=>S('path',{d:curve(pos.get(e.from),pos.get(e.to)),class:'edge'+(e.rows.every(r=>r.credit)?' negative':'')+(m.selected===e.from||m.selected===e.to?' on':'')},S('title',{},e.rows.map(r=>r.name).join('\n')))));wire();
    const spot=e=>{const r=svg.getBoundingClientRect();return {x:(e.clientX-r.left-m.x)/m.scale,y:(e.clientY-r.top-m.y)/m.scale};};
    // Follows the pointer until it is released. A press without movement counts as a click.
    const drag=(e,move,end)=>{
      if(e.button)return;e.stopPropagation();e.preventDefault();svg.focus({preventScroll:true});const a={x:e.clientX,y:e.clientY};let far=false;
      const go=x=>{if(!far&&Math.hypot(x.clientX-a.x,x.clientY-a.y)<4)return;far=true;move((x.clientX-a.x)/m.scale,(x.clientY-a.y)/m.scale,x);},stop=x=>{removeEventListener('pointermove',go);removeEventListener('pointerup',stop);removeEventListener('pointercancel',stop);end(far,x);};
      addEventListener('pointermove',go);addEventListener('pointerup',stop);addEventListener('pointercancel',stop);
    };
    const layout=change=>edit(()=>{o.layout={...o.layout,...change(o.layout||{})};},true);
    for(const i of shown){
      const info=m.info.get(i)||{name:name(i),type:'Process'},p=pos.get(i),group=(o.analysisGroups||[]).find(g=>g.processes?.some(x=>x['@id']===i)),up=below(i),hidden=up.filter(x=>!on.has(x)),openInputs=rowsOf(i).filter(r=>!supplier(i,r)&&!cuts.has(i+'|'+r.exchange)).length,left=rowsOf(i).filter(r=>cuts.has(i+'|'+r.exchange)).length;
      const cut=info.name.length>27?info.name.slice(0,26)+'…':info.name,sub=[info.type!=='Process'&&two(nodeKinds[info.type]),info.location,openInputs&&L(openInputs+' open',openInputs+' 项未链接'),left&&L(left+' left out',left+' 项舍去')].filter(Boolean).join(' · ');
      const node=S('g',{class:'node'+(i===root?' root':'')+(i===m.selected?' chosen':'')+(info.type?'':' lost'),'data-id':i,tabindex:0,role:'button','aria-label':info.name+(sub?', '+sub:''),transform:`translate(${p.x} ${p.y})`},S('rect',{width:W,height:H,rx:8}),...(group?[S('rect',{x:0,y:8,width:4,height:H-16,rx:2,style:'fill:'+group.color+';stroke:none',class:'stripe'})]:[]),
        S('text',{x:13,y:22},cut),S('text',{x:13,y:40,class:'sub'+(openInputs?' warn':'')},sub),S('title',{},info.name));
      if(up.length){
        const t=S('g',{class:'twig','data-screen':'',role:'button',tabindex:0,'aria-label':hidden.length?L('Show suppliers of ','显示上游：')+info.name:L('Hide suppliers of ','隐藏上游：')+info.name,transform:`translate(0 ${H/2})`},S('circle',{r:9}),S('text',{y:4,'text-anchor':'middle'},hidden.length?'+':'−'));
        const flip=attempt(async e=>{e.stopPropagation();if(hidden.length){if(m.shown.size+hidden.length>400)throw Error(L('The diagram is limited to 400 processes. Hide some first, or use the table.','图中最多显示 400 个过程。请先隐藏一部分，或使用表格。'));for(const x of hidden)m.shown.add(x);}
          else{const seen=new Set([root]),q=[root];for(let k=0;k<q.length;k++)if(q[k]!==i)for(const x of below(q[k]))if(on.has(x)&&!seen.has(x)){seen.add(x);q.push(x);}for(const x of shown)if(!seen.has(x)&&x!==i&&!loose.includes(x))m.shown.delete(x);}await draw();});
        t.addEventListener('pointerdown',e=>e.stopPropagation());t.addEventListener('click',flip);t.addEventListener('keydown',e=>{if(e.key==='Enter')flip(e);});node.append(t);
      }
      const dot=S('circle',{class:'port','data-screen':'',cx:W,cy:H/2,r:6},S('title',{},L('Drag to the process it should supply','拖动到需要它的过程')));node.append(dot);
      dot.addEventListener('pointerdown',e=>{
        const wireNow=S('path',{class:'edge on'}),from=pos.get(i);lines.append(wireNow);
        drag(e,(dx,dy,x)=>{const q=spot(x);wireNow.setAttribute('d',curve(from,{x:q.x,y:q.y-H/2}));},(far,x)=>{wireNow.remove();const to=document.elementFromPoint(x.clientX,x.clientY)?.closest('.node')?.dataset.id;if(far&&to)joinTo(i,to);});
      });
      node.addEventListener('pointerdown',e=>drag(e,(dx,dy)=>{const q={x:p.x+dx,y:p.y+dy};pos.set(i,q);node.setAttribute('transform',`translate(${q.x} ${q.y})`);wire();},far=>{if(far){const q=pos.get(i);p.x=q.x;p.y=q.y;layout(l=>({nodes:{...l.nodes,[i]:[Math.round(q.x),Math.round(q.y)]}}));}else choose(i);}));
      node.addEventListener('dblclick',()=>open(info.type||'Process',i,info.name));node.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target===node)choose(i);});boxes.append(node);
    }
    for(const n of o.layout?.notes||[]){
      // Chinese characters take about twice the width of Latin ones.
      const rows=[];for(const part of n.text.split('\n')){let t='',w=0;for(const bit of part.match(/[\u2e80-\uffff]|[^\s\u2e80-\uffff]{1,28}|\s+/g)||[]){const x=bit.length*(bit.codePointAt(0)>0x2e7f?2:1);if(w+x>30&&t.trim()){rows.push(t);t='';w=0;if(!bit.trim())continue;}t+=bit;w+=x;}rows.push(t);}
      const g=S('g',{class:'memo',tabindex:0,role:'button','aria-label':L('Note: ','备注：')+n.text,transform:`translate(${n.x} ${n.y})`},S('rect',{width:200,height:rows.length*17+16,rx:4}),...rows.map((t,k)=>S('text',{x:10,y:21+k*17},t)));
      const q={x:n.x,y:n.y},change=()=>noteDialog(n);g.addEventListener('pointerdown',e=>drag(e,(dx,dy)=>{q.x=n.x+dx;q.y=n.y+dy;g.setAttribute('transform',`translate(${q.x} ${q.y})`);},far=>{if(far)edit(()=>{o.layout={...o.layout,notes:o.layout.notes.map(z=>z===n?{...n,x:Math.round(q.x),y:Math.round(q.y)}:z)};});else change();}));g.addEventListener('keydown',e=>{if(e.key==='Enter')change();});notes.append(g);
    }
    svg.addEventListener('pointerdown',e=>{const x=m.x,y=m.y;drag(e,(dx,dy)=>{m.x=x+dx*m.scale;m.y=y+dy*m.scale;m.fitted=0;place();},far=>{if(!far&&m.selected)choose(null);});});
    // The wheel scrolls the page, and zooms the diagram with Ctrl or a pinch.
    svg.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();const r=svg.getBoundingClientRect();zoom(Math.exp(-e.deltaY*.004),e.clientX-r.left,e.clientY-r.top);},{passive:false});
    svg.addEventListener('keydown',e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();back();}
      if(e.key==='Delete'&&m.selected&&m.selected!==root)edit(()=>{needFixed();without(new Set([m.selected]));});
    });
    m.bounds=bounds;m.svg=svg;m.arrange=()=>edit(()=>{o.layout={...o.layout,nodes:{}};m.fresh=true;});
    requestAnimationFrame(()=>{if(m.fresh&&svg.clientWidth){m.fresh=false;fit();}else place();});
    return E('div','canvas-box',svg,E('div','zoom',button('+',()=>zoom(1.25),'icon',{'aria-label':L('Zoom in','放大')}),button('−',()=>zoom(.8),'icon',{'aria-label':L('Zoom out','缩小')}),button(L('Fit','适应窗口'),fit,'icon')));
  };
  const choose=attempt(async p=>{m.selected=p;await draw();});
  const joinTo=(from,to)=>{
    const flows=new Set(m.inputs.get(from)?.supplies||[]),rows=rowsOf(to).filter(r=>flows.has(r.flow)),me=m.info.get(from);
    if(!rows.length)return toast(L('"'+name(to)+'" needs nothing that "'+name(from)+'" supplies','「'+name(to)+'」不需要「'+name(from)+'」供应的任何流'));
    const link=list=>edit(()=>{for(const r of list)connect(to,r,me);m.selected=to;});
    if(rows.length===1)return link(rows);
    const chosen=new Set(rows),d=dialog(L('What should be linked?','链接哪些项？'),rows.map(r=>E('label','check',E('input',{type:'checkbox',checked:true,onchange:e=>{e.target.checked?chosen.add(r):chosen.delete(r);}}),E('span',{},r.name),E('small',{},number(r.amount)+' '+r.unit))),[button(L('Link','链接'),()=>{d.close();if(chosen.size)link([...chosen]);},'primary')]);
  };
  const noteDialog=n=>{
    const t=E('textarea',{value:n?.text||'',maxLength:1000}),save=()=>{const text=t.value.trim();d.close();edit(()=>{const list=o.layout?.notes||[];const c=m.svg&&{x:Math.round((60-m.x)/m.scale),y:Math.round((30-m.y)/m.scale)};
      o.layout={...o.layout,notes:n?list.flatMap(x=>x===n?(text?[{...n,text}]:[]):[x]):[...list,...(text?[{id:id(),...c,text}]:[])]};});};
    const d=dialog(n?L('Note','备注'):L('New note','新建备注'),field(L('Text. An empty note is removed.','内容。清空后备注会被删除。'),t),[button(L('Apply','应用'),save,'primary')]);t.focus();
  };
  // Adds suppliers with the options of openLCA.
  const build=attempt(async from=>{
    needFixed();
    const s={linking:'PREFER',preferred:'',cutoff:0,...o.linkingOptions},cut={cutoff:s.cutoff||''},
      d=dialog(L('Build the supply chain','构建供应链'),[E('p','note',L('Suppliers are added from "'+name(from)+'" on. Links that exist stay as they are.','从「'+name(from)+'」开始添加供应过程，已有链接保持不变。')),
      field(L('Suppliers set in the processes','过程中指定的供应过程'),select([['PREFER',L('Use them, and choose where none is set','优先采用，未指定时自动选择')],['ONLY',L('Use only these','仅采用已指定的')],['IGNORE',L('Ignore them','忽略')]],s.linking,e=>{s.linking=e.target.value;})),
      field(L('If there are several','有多个可选时'),select([['',L('Same location, then by name','同一地点优先，其次按名称')],['UNIT_PROCESS',L('Prefer unit processes','优先单元过程')],['LCI_RESULT',L('Prefer system processes','优先系统过程')],['RESULT',L('Prefer stored results','优先已存储的结果')]],s.preferred,e=>{s.preferred=e.target.value;})),
      field(L('Leave out links below','舍去低于此值的链接'),numeric(cut,'cutoff',()=>{},{placeholder:'0'}),L('Amount in the reference unit of each flow, for one unit of the product. As in openLCA, amounts of different units are not converted. Leave it empty to keep everything.','以各流参考单位计，对应一个单位的产品。与 openLCA 相同，不同单位之间不作换算。留空则全部保留。'))],
      [button(L('Build','构建'),attempt(async()=>{
        s.cutoff=+cut.cutoff||0;const r=await call('model.complete',{object:o,options:{...s,from}});d.close();
        if(!r.links.length)return toast(L('Nothing to add','没有可添加的链接'));
        await edit(()=>{o.linking='given';o.linkingOptions={linking:s.linking,preferred:s.preferred,cutoff:s.cutoff};o.processLinks=[...o.processLinks||[],...r.links];o.processes=[...o.processes||[],...r.processes];
          if(r.processes.length<=30)for(const p of r.processes)m.shown.add(p['@id']);m.fresh=true;});
        toast(L(r.links.length+' links and '+r.processes.length+' processes added','已添加 '+r.links.length+' 条链接和 '+r.processes.length+' 个过程'));
      }),'primary')]);
  });
  const table=()=>{
    const list=[...new Set([root,...(fixed()?(o.processes||[]).map(p=>p['@id']):m.shown)])],q=(m.query||'').toLowerCase(),only=m.only||'',body=E('div',{});
    const fits=p=>(!q||name(p).toLowerCase().includes(q))&&(!only||rowsOf(p).some(r=>only==='cut'?cuts.has(p+'|'+r.exchange):!supplier(p,r)&&!cuts.has(p+'|'+r.exchange)));
    let shown=0;const found=list.filter(fits).sort((a,b)=>(b===root)-(a===root)||name(a).localeCompare(name(b))),more=()=>{const part=found.slice(shown,shown+60);shown+=60;
      const lines=part.map(p=>{const at=E('div','section-body'),d=E('details',{class:'section',open:p===m.selected||only||found.length<4},E('summary',{},E('strong',{},name(p)),E('small',{},[m.info.get(p)?.location,L(rowsOf(p).length+' inputs',rowsOf(p).length+' 项')].filter(Boolean).join(' · '))),at),fillIt=attempt(async()=>{if(at.childNodes.length)return;await know([p]);if(!at.childNodes.length)at.append(inputTable(p));});d.firstChild.onclick=fillIt;if(d.open)fillIt();return d;});
      body.append(...lines);if(shown<found.length){const b=button(L('Show more','显示更多'),()=>{b.remove();more();},'small');body.append(b);}};
    more();if(!found.length)body.append(E('p','empty',L('Nothing found','没有找到')));
    return E('div',{},!fixed()&&E('p','note',L('Suppliers of this system are chosen at every calculation. The table lists the processes opened in the diagram.','该系统在每次计算时选择供应过程，表格列出图中已展开的过程。')),E('div','setup few',field(L('Search','搜索'),E('input',{type:'search',value:m.query||'',onchange:e=>{m.query=e.target.value;draw();}})),
      field(L('Show','显示'),select([['',L('All processes','全部过程')],['open',L('With open inputs','有未链接项')],['cut',L('With inputs left out','有舍去项')]],only,attempt(async e=>{m.only=e.target.value;if(m.only&&list.length>4000)throw Error(L('Use "Check" for a system of this size','此规模的系统请使用「检查」'));if(m.only)await know(list);await draw();})))),body);
  };
  const checkView=()=>{
    const out=E('div',{}),show=r=>{
      const fact=(t,v)=>E('div',{},E('small',{},t),E('strong',{},v)),names=(t,list)=>!!list.length&&E('div',{},E('h4',{},t),list.map(x=>E('div','',button(x.name,()=>go(x.id),'link'),' ',E('small',{class:'inline'},x.n))));
      fill(out,E('div','facts-row',fact(L('Processes','过程'),r.processes.toLocaleString()),fact(L('Links','链接'),r.links.toLocaleString()),fact(L('Products','产品'),r.products.toLocaleString()),fact(L('Only one supplier possible','仅有一个可选'),r.single.toLocaleString()),fact(L('Several possible','有多个可选'),r.several.toLocaleString()),fact(L('Set in the process','过程中已指定'),r.preset.toLocaleString())),
        E('p','note',r.connected?L('All processes are connected with the reference process.','所有过程均与参考过程相连。'):L('Some processes are not connected with the reference process. They have no effect on the result.','部分过程未与参考过程相连，不影响结果。')),
        E('div','grid2',names(L('Most suppliers','上游最多'),r.inputs),names(L('Used by the most processes','下游最多'),r.users)),
        Object.entries(r.counts).map(([k,n])=>E('div',{},E('h4',{},two(codes[k])+' ('+n+')'),r.findings.filter(f=>f.code===k).slice(0,40).map(f=>E('div','finding'+(k==='left-out'?'':' warning'),button(f.process.name||f.process.id,()=>go(f.process.id),'link'),f.flow&&E('span',{},f.flow.name),f.note&&E('span',{},f.note))))),!r.findings.length&&E('p','finding',L('No problems found','未发现问题')));
    };
    const go=p=>{m.view='graph';m.shown.add(p);choose(p);};
    if(tab.dirty)out.append(E('p','note',L('Save the changes to check the system.','请先保存修改再检查。')));
    else{out.append(E('p','thinking',L('Checking…','检查中…')));call('model.inspect',{id:o['@id']}).then(show,e=>fill(out,E('p','finding error',e.message)));}
    return out;
  };
  const bar=E('div','model-bar'),area=E('div',{}),under=E('div',{});
  const tools=()=>{
    fill(bar,E('div','segments',[['graph',L('Diagram','图')],['table',L('Table','表格')],['check',L('Check','检查')]].map(([k,t])=>E('button',{type:'button','aria-pressed':String(m.view===k),onclick:attempt(async()=>{m.view=k;if(k==='graph')m.fresh=true;await draw();})},t))),
      E('div','actions',button(labelled('plus',L('Process','过程')),()=>picker('Process',L('Add a process','添加过程'),r=>edit(async()=>{needFixed();addProcess(refOf('Process',r));m.selected=r.id;m.view='graph';m.fresh=true;})),'small'),button(L('Build supply chain…','构建供应链…'),()=>build(root),'small'),
        m.view==='graph'&&[button(L('Note','备注'),()=>noteDialog(),'small'),button(L('Arrange','自动排列'),()=>m.arrange(),'small'),button(L('Image…','图片…'),()=>{const d=dialog(L('Save the diagram','保存图'),E('p','note',L('SVG can be edited and scaled. PNG suits documents and slides.','SVG 可编辑和缩放，PNG 适合文档和幻灯片。')),['svg','png'].map(t=>button(t.toUpperCase(),attempt(async()=>{const b=m.bounds();d.close();await saveFigure(m.svg,o.name||'model',t,b);}))));},'small')],
        button(L('Undo','撤销'),back,'small',{disabled:!m.past.length})));
  };
  let turn=0;
  async function draw(){
    const mine=++turn;
    // A small system is shown whole at first.
    if(m.start!==root){m.start=root;await know([root]);if(fixed()&&(o.processes||[]).length<=40)for(const p of o.processes||[])m.shown.add(p['@id']);else for(const i of below(root).slice(0,30))m.shown.add(i);}
    await know([...m.shown]);if(m.selected)await know([m.selected]);
    if(m.view==='table'&&fixed()){const list=o.processes.map(p=>p['@id']);if(list.length<=300)await know(list);}
    if(mine!==turn)return;
    tools();fill(area,m.view==='graph'?graph():m.view==='table'?table():checkView());fill(under,m.view==='graph'&&details());
  }
  box.append(head(L('Supply chain','供应链')),bar,area,under,groupSection(o,()=>m,edit,tab));
  attempt(draw)();return box;
}
function groupSection(o,model,edit,tab){
  return section(tab,'groups',L('Analysis groups','分析组'),(o.analysisGroups||[]).length||'',()=>{
    const box=E('div',{}),paint=()=>fill(box,E('p','note',L('Results can be split by group. Choose a process in the diagram to add it. Everything a group needs belongs to it, up to the next group.','结果可按分析组拆分。在图中选中过程即可加入。组内过程所需的上游均计入该组，直到遇到另一组。')),
      grid(['',L('Name','名称'),L('Processes','过程'),''],(o.analysisGroups||[]).map(g=>E('tr',{},E('td',{},E('input',{type:'color',value:g.color||'#888888','aria-label':L('Colour of ','颜色：')+g.name,onchange:e=>change(g,{color:e.target.value})})),E('td',{},E('input',{value:g.name,'aria-label':L('Name','名称'),onchange:e=>change(g,{name:e.target.value.trim()})})),
        E('td',{},g.processes.map(p=>p.name).join(', ')),E('td',{},removeButton(g.name,()=>{edit(()=>{o.analysisGroups=o.analysisGroups.filter(x=>x!==g);});paint();})))),'groups')||E('p','note',L('No groups yet','暂无分析组'))),
      change=(g,x)=>{edit(()=>{o.analysisGroups=o.analysisGroups.map(y=>y===g?{...g,...x}:y);});paint();};
    paint();return box;
  });
}

// Parameter sets: several sets of values for one system. One of them is the baseline.
export function parameterSets(o,touch,tab){
  return section(tab,'sets',L('Parameter sets','参数集'),(o.parameterSets||[]).length||'',note=>{
    const box=E('div',{}),known=attempt(async()=>{if(!o['@id'])throw Error(L('Save the system first','请先保存系统'));return call('parameters',{target:{type:'ProductSystem',id:o['@id']}});});
    const paint=()=>{
      const sets=o.parameterSets||[];note(sets.length||'');
      const add=()=>{o.parameterSets??=[];let i=1;while(o.parameterSets.some(s=>s.name===(o.parameterSets.length?'Set '+i:'Baseline')))i++;const from=o.parameterSets.at(-1);
        o.parameterSets.push({name:o.parameterSets.length?'Set '+i:'Baseline',isBaseline:!o.parameterSets.length,parameters:structuredClone(from?.parameters||[])});touch();paint();};
      fill(box,E('p','note',L('Each set replaces values of parameters in this system. A calculation uses the baseline set unless you choose another one. A new set starts as a copy of the last one.','每个参数集替换本系统中的参数值。计算默认采用基准集，也可另选。新建时复制上一个参数集。')),
        sets.map(s=>E('div','card',E('div','grid2',field(L('Name','名称'),line(s,'name',touch)),field(L('Description','说明'),line(s,'description',touch))),
          E('label','check',E('input',{type:'radio',name:'baseline',checked:!!s.isBaseline,onchange:()=>{for(const x of sets)x.isBaseline=x===s;touch();}}),E('span',{},L('Baseline','基准集'))),
          grid([L('Parameter','参数'),L('Value','数值'),L('Uncertainty','不确定性'),L('Protected','受保护'),''],(s.parameters||[]).map(p=>E('tr',{},E('td',{},p.name,E('small',{},p.context?.name||L('global','全局'))),E('td',{},numeric(p,'value',touch,{'aria-label':L('Value of ','数值：')+p.name})),
            E('td',{},uncertaintyButton(p,()=>p.value,touch,p.name)),E('td',{},E('input',{type:'checkbox',checked:!!p.isProtected,title:L('Keeps its value when another system uses this one','其他系统引用本系统时保持此值'),'aria-label':L('Protected: ','受保护：')+p.name,onchange:e=>{if(e.target.checked)p.isProtected=true;else delete p.isProtected;touch();}})),
            E('td',{},removeButton(p.name,()=>{s.parameters.splice(s.parameters.indexOf(p),1);touch();paint();})))),'plain')||'',
          E('div','row',button(labelled('plus',L('Parameter','参数')),attempt(async()=>{const list=await known();if(!list)return;pickParameter(list.filter(p=>!(s.parameters||[]).some(x=>redefKey(x)===p.key.toLowerCase())),p=>{(s.parameters??=[]).push(redef(p));touch();paint();});}),'small'),button(L('Remove set','移除参数集'),()=>{o.parameterSets.splice(sets.indexOf(s),1);if(s.isBaseline&&sets[0])sets[0].isBaseline=true;touch();paint();},'small')))),
        button(labelled('plus',L('Parameter set','参数集')),add,'small'));
    };paint();return box;
  });
}
export const redefKey=p=>((p.context?.['@id']?p.context['@id']+'::':'')+p.name).toLowerCase();
export function redef(p){const at=p.key.indexOf('::');return {'@type':'ParameterRedef',name:p.name,value:p.value,...(p.description&&{description:p.description}),...(at>0&&{context:{'@type':'Process','@id':p.key.slice(0,at),name:p.process}})};}
export const pickParameter=(list,use)=>picker('Parameter',L('Parameter','参数'),r=>use(r.item),{rows:list.map(p=>({id:p.key,name:p.name,category:p.process||L('global','全局'),note:number(p.value)+(p.description?' · '+p.description:''),item:p}))});
