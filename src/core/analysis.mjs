import {invalid} from './errors.mjs';
import {Matrix} from './solver.mjs';

// Everything that can be traced through the supply chain: an impact category, "flow:<id>", "cost:net" or "cost:added".
// g is what one unit of each product causes directly, up what it causes with its supply chain.
export function subject(engine,s,id){
  if(!/^(flow|cost):/.test(id||'')){const k=engine.category(s,id);return {id,kind:'impact',name:s.categories[k].name,unit:s.categories[k].unit,g:s.intensity[k],up:s.upstream[k],k};}
  s.subjects??=new Map();
  if(s.subjects.has(id))return s.subjects.get(id);
  let out;
  if(id==='cost:net'||id==='cost:added'){
    const sign=id==='cost:net'?1:-1;out={id,kind:'cost',name:id==='cost:net'?'Life cycle costs':'Added value',unit:s.currency,g:Float64Array.from(s.costs,c=>c?sign*c:0)};
  }else{
    const flow=engine.object('Flow',id.slice(5)),g=new Float64Array(s.bio.length);
    if(!flow||!s.direction.has(flow['@id']))throw invalid('This flow is not in the inventory');
    const input=s.direction.get(flow['@id'])==='INPUT';
    s.bio.forEach((list,j)=>{for(const x of list)if(x.flow===flow['@id'])g[j]+=input?-x.value:x.value;});
    out={id,kind:'flow',name:flow.name,unit:engine.unitName(flow),g};
  }
  out.up=s.matrix.solve(out.g,true).x;
  if(s.subjects.size>=12)s.subjects.delete(s.subjects.keys().next().value);
  s.subjects.set(id,out);return out;
}
export const totalOf=(s,q)=>{let t=0;for(let j=0;j<s.x.length;j++)t+=q.g[j]*s.x[j];return t;};

// The upstream value of a process that also supplies itself would count its loop twice. This is the share without the loop.
// It takes one solution for each process, so in a large network only the processes on screen get it.
export function loop(s,j){
  s.loops??=new Map();
  if(!s.loops.has(j)){const d=new Float64Array(s.x.length);d[j]=1;s.loops.set(j,1/s.matrix.solve(d).x[j]);}
  return s.loops.get(j);
}

const word=v=>String(v||'').toLowerCase();
// Direct value, value with supply chain and total requirement of every process.
export function processes(engine,{result,category,query='',sort='direct',offset=0,limit=100}){
  const s=engine.state(result),q=subject(engine,s,category),total=totalOf(s,q),find=word(query).trim().split(/\s+/).filter(Boolean);
  let rows=s.nodes.map((n,j)=>({node:j,process:n.process,type:n.type,name:n.name,location:n.location,flow:n.flow,need:s.x[j],direct:q.g[j]*s.x[j],upstream:q.up[j]*s.x[j]}));
  if(find.length)rows=rows.filter(r=>{const t=word(r.name)+' '+word(r.location);return find.every(f=>t.includes(f));});
  const key=['direct','upstream','need','name'].includes(sort)?sort:'direct';
  rows.sort((a,b)=>key==='name'?a.name.localeCompare(b.name):Math.abs(b[key])-Math.abs(a[key])||a.node-b.node);
  const count=rows.length;limit=Math.min(200000,Math.max(1,limit));
  rows=rows.slice(offset,offset+limit).map(r=>{const f=engine.object('Flow',r.flow);return {...r,product:f?.name,productUnit:engine.unitName(f)};});
  const exact=rows.length<=100||s.x.length<=300;
  if(exact)for(const r of rows)if(r.upstream)r.upstream*=loop(s,r.node);
  return {total,unit:q.unit,name:q.name,count,rows,exact};
}

// Direct values added up by place, folder or tag.
export function grouped(engine,{result,category,by='location'}){
  const s=engine.state(result),q=subject(engine,s,category),sums=new Map(),total=totalOf(s,q);
  if(by==='group')return groups(engine,s,q,total);
  const add=(key,label,v,x)=>{if(!v&&!x)return;const o=sums.get(key)||{key,label,amount:0,count:0,...x};o.amount+=v;o.count++;sums.set(key,o);};
  const place=(id,v)=>{const o=id&&engine.object('Location',id);add(o?id:'',o?.name||'',v,o&&{code:o.code||'',latitude:o.latitude,longitude:o.longitude});};
  if(by==='location'){
    // A regionalised result belongs to the places of its flows, any other one to the places of its processes. This is openLCA's rule.
    if(s.regional&&q.kind!=='cost'){
      s.bio.forEach((list,j)=>{for(const x of list){
        const v=q.kind==='impact'?engine.impactOf(s.categories[q.k],x,s.direction):x.flow===q.id.slice(5)?(s.direction.get(x.flow)==='INPUT'?-x.value:x.value):0;
        if(v)place(x.loc,v*s.x[j]);
      }});
      if(q.kind==='impact')s.nodes.forEach((n,j)=>{const v=n.stored?.get(q.id);if(v)place('',v*s.x[j]);});
    }else s.nodes.forEach((n,j)=>place(n.type==='Process'?engine.object('Process',n.process).location?.['@id']:'',q.g[j]*s.x[j]));
  }else if(by==='category')s.nodes.forEach((n,j)=>{const c=engine.object(n.type,n.process).category||'';add(c,c,q.g[j]*s.x[j]);});
  else if(by==='tag')s.nodes.forEach((n,j)=>{
    const tags=n.type==='Process'&&engine.object('Process',n.process).tags||[];
    for(const t of tags.length?new Set(tags):[''])add(t,t,q.g[j]*s.x[j]);
  });else throw invalid('Unknown grouping');
  return {total,unit:q.unit,name:q.name,regional:s.regional,overlap:by==='tag',rows:[...sums.values()].filter(r=>r.amount).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))};
}
// Analysis groups of the product system. A process without a group belongs to the group that it supplies, so its value can be split.
function groups(engine,s,q,total){
  const list=(s.system?.analysisGroups||[]).filter(g=>g.name?.trim()&&g.processes?.length);
  if(!list.length)throw invalid('This product system has no analysis groups');
  const owner=new Map(list.flatMap(g=>g.processes.map(p=>[p['@id'],g.name]))),n=s.nodes.length,at=s.nodes.map(x=>owner.get(x.process));
  const names=new Set(list.map(g=>g.name));let top=at[0];
  if(!top){top=['Top','Base','Root'].find(t=>!names.has(t))||'_Top_';names.add(top);}
  const open=new Matrix(n,s.columns.map(c=>new Map([...c].filter(([i])=>!at[i])))),rows=[];
  for(const name of names){
    const d=new Float64Array(n);for(let j=0;j<n;j++)if(at[j]===name)d[j]=s.x[j];
    if(name===top&&!at[0])d[0]+=s.demand;
    const {x}=open.solve(d);let amount=0;for(let j=0;j<n;j++)amount+=q.g[j]*x[j];
    rows.push({key:name,label:name,amount,color:list.find(g=>g.name===name)?.color});
  }
  return {total,unit:q.unit,name:q.name,rows:rows.sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))};
}

// Normalised and weighted results with one set of the method. A category without a factor counts as 0, as in openLCA.
export function normalised(method,impacts,id){
  const set=method?.nwSets?.find(x=>x['@id']===id);if(!set)throw invalid('This normalisation and weighting set is not in the method');
  const by=new Map((set.factors||[]).map(f=>[f.impactCategory?.['@id'],f])),real=v=>typeof v==='number'&&Number.isFinite(v);
  const norm=[...by.values()].some(f=>real(f.normalisationFactor)),weight=[...by.values()].some(f=>real(f.weightingFactor));
  const rows=impacts.map(i=>{
    const f=by.get(i.id),n=real(f?.normalisationFactor)?f.normalisationFactor:0,w=real(f?.weightingFactor)?f.weightingFactor:0,a=i.amount;
    return {id:i.id,name:i.name,status:i.status,normalised:norm?a===null?null:n?a/n:0:undefined,weighted:weight?a===null?null:norm?n?a*w/n:0:a*w:undefined,factor:!!f&&(!norm||!!n)&&(!weight||real(f.weightingFactor))};
  });
  const sum=weight?rows.reduce((s,r)=>s+(r.weighted||0),0):null;
  return {id,name:set.name,unit:set.weightedScoreUnit||'',normalisation:norm,weighting:weight,rows,score:sum,complete:rows.every(r=>r.factor&&r.status==='valid')};
}

// Data quality of flows and impacts, as openLCA adds it up: an average of the scores, weighted by each contribution.
export function quality(engine,{result,aggregation='WEIGHTED_AVERAGE',ceiling=false,missing='EXCLUDE'}){
  const s=engine.state(result),root=engine.object('Process',s.root['@id']),own=engine.object('DQSystem',root.dqSystem?.['@id']),system=engine.object('DQSystem',root.exchangeDqSystem?.['@id']);
  if(!own&&!system)throw invalid('The reference process has no data quality system');
  if(!['WEIGHTED_AVERAGE','WEIGHTED_SQUARED_AVERAGE','MAXIMUM'].includes(aggregation))throw invalid('Unknown way to add up data quality');
  const order=o=>[...(o?.indicators||[])].sort((a,b)=>a.position-b.position),scores=o=>order(o)[0]?.scores?.length||0;
  const read=(o,entry)=>{const n=scores(o),out=new Array(order(o).length).fill(0),v=String(entry||'').trim().replace(/^\(|\)$/g,'').split(';');out.forEach((_,i)=>{const x=/^\d+$/.test((v[i]||'').trim())?+v[i]:0;if(x>0&&x<=n)out[i]=x;});return out;};
  const describe=o=>o&&{id:o['@id'],name:o.name,scores:scores(o),indicators:order(o).map(i=>({name:i.name,labels:[...(i.scores||[])].sort((a,b)=>a.position-b.position).map(x=>x.label||String(x.position))}))};
  const processRows=own?s.nodes.map((n,j)=>{const p=n.type==='Process'&&engine.object('Process',n.process);return p&&p.dqSystem?.['@id']===own['@id']&&p.dqEntry?{process:n.process,type:n.type,name:n.name,location:n.location,values:read(own,p.dqEntry),need:s.x[j]}:null;}).filter(Boolean):[];
  const out={processSystem:describe(own),flowSystem:describe(system),processes:processRows.slice(0,2000),impacts:[],flows:[]};
  if(!system)return out;
  const q=order(system).length,max=scores(system);
  const box=()=>({sum:new Float64Array(q),weight:0,scored:new Float64Array(q),all:0});
  const put=(o,v,values)=>{
    const w=aggregation==='WEIGHTED_SQUARED_AVERAGE'?v*v:Math.abs(v);o.weight+=w;o.all+=Math.abs(v);
    for(let i=0;i<q;i++){if(values[i])o.scored[i]+=Math.abs(v);const d=values[i]||(missing==='USE_MAX'?max:0);if(d)o.sum[i]=aggregation==='MAXIMUM'?Math.max(o.sum[i],d):o.sum[i]+d*w;}
  };
  const end=o=>({values:Array.from(o.sum,v=>!v?0:Math.min(max,aggregation==='MAXIMUM'?v:o.weight?Math.round(ceiling?Math.ceil(v/o.weight):v/o.weight):max)),covered:Array.from(o.scored,v=>o.all?v/o.all:0)});
  const flows=new Map(),impacts=s.categories.map(box),none=new Array(q).fill(0);
  s.nodes.forEach((n,j)=>{
    const p=n.type==='Process'&&engine.object('Process',n.process),entries=new Map(),rows=new Map(),key=(flow,loc)=>s.regional?flow+'|'+loc:flow;
    if(p&&p.exchangeDqSystem?.['@id']===system['@id'])for(const e of p.exchanges)if(e.dqEntry)entries.set(key(e.flow?.['@id'],e.location?.['@id']||p.location?.['@id']||''),read(system,e.dqEntry));
    for(const x of s.bio[j]){const k=key(x.flow,x.loc),o=rows.get(k);if(o)o.value+=x.value;else rows.set(k,{...x});}
    for(const [k,x] of rows){
      const v=x.value*s.x[j];if(!v)continue;
      const values=entries.get(k)||none;if(!flows.has(x.flow))flows.set(x.flow,box());put(flows.get(x.flow),v,values);
      s.categories.forEach((c,i)=>{const a=engine.impactOf(c,{...x,value:v},s.direction);if(a)put(impacts[i],a,values);});
    }
  });
  out.impacts=s.categories.map((c,i)=>({id:c.id,name:c.name,...end(impacts[i])}));
  out.flows=[...flows].map(([id,o])=>({id,name:engine.object('Flow',id).name,...end(o)})).sort((a,b)=>a.name.localeCompare(b.name));
  return out;
}

// Activity, for example working hours, behind each social indicator, by the risk level that the processes state.
export function social(engine,{result}){
  const s=engine.state(result),rows=new Map();let without=0;
  s.nodes.forEach((n,j)=>{
    const p=n.type==='Process'&&engine.object('Process',n.process),runs=s.x[j]/(n.own||1);if(!p||!runs)return;
    if(!p.socialAspects?.length){without++;return;}
    for(const a of p.socialAspects){
      const id=a.socialIndicator?.['@id'],i=engine.object('SocialIndicator',id);if(!i)continue;
      const o=rows.get(id)||{id,name:i.name,category:i.category||'',activity:i.activityVariable||'',unit:i.activityUnit?.name||'',total:0,levels:{},processes:[]},v=(a.activityValue||0)*runs,level=a.riskLevel||'NO_DATA';
      o.total+=v;o.levels[level]=(o.levels[level]||0)+v;o.processes.push({process:n.process,type:n.type,name:n.name,location:n.location,level,amount:v,value:a.rawAmount||'',comment:a.comment||''});rows.set(id,o);
    }
  });
  return {without,processes:s.nodes.length,rows:[...rows.values()].map(o=>({...o,processes:o.processes.sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount)).slice(0,200)})).sort((a,b)=>a.category.localeCompare(b.category)||a.name.localeCompare(b.name))};
}

// Processes and links that carry at least a share of the total, largest first, up to a number of processes.
export function sankey(engine,{result,category,cutoff=.01,limit=25}){
  const s=engine.state(result),q=subject(engine,s,category),n=s.x.length,total=q.up[0]*s.x[0]*loop(s,0),size=Math.abs(total);
  if(!(cutoff>=0&&cutoff<=1)||!(limit>=1&&limit<=200))throw invalid('Choose a cut-off from 0 to 100% and 1 to 200 processes');
  const value=j=>q.up[j]*s.x[j]*(n<=300?loop(s,j):1),keep=new Set([0]),heap=[],seen=new Set([0]);let below=0;
  const offer=j=>{for(const i of s.columns[j].keys())if(!seen.has(i)){seen.add(i);const v=value(i);if(size&&Math.abs(v)/size>=cutoff&&v)heap.push([Math.abs(v),i]);else below++;}};
  offer(0);
  while(heap.length&&keep.size<limit){let k=0;for(let i=1;i<heap.length;i++)if(heap[i][0]>heap[k][0])k=i;const [,j]=heap.splice(k,1)[0];keep.add(j);offer(j);}
  const nodes=[...keep].map(j=>{const t=s.nodes[j];return {node:j,process:t.process,type:t.type,name:t.name,location:t.location,total:value(j),direct:q.g[j]*s.x[j]};}),links=[];
  // A link carries the part of the supplier's value that goes to this user. What a process uses of its own product is left out.
  for(const j of keep)for(const [i,z] of s.columns[j])if(keep.has(i)&&i!==j&&s.x[i]){const share=z*s.x[j]/(s.x[i]*(1-(s.columns[i].get(i)||0)));if(share)links.push({from:i,to:j,amount:value(i)*share,share:size?value(i)*share/size:0});}
  return {name:q.name,unit:q.unit,total,nodes,links,hidden:n-keep.size,below};
}
