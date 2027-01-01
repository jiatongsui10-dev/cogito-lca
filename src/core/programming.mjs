// Solvers for the optimisation. Every variable is scaled to 0…1, rows are {a,is,b} with is '<=', '>=' or '=', and all goals are minimised.
const eps=1e-9;

// Simplex with two phases on a dense table. Models here have tens of variables, not thousands.
export function linear(c,rows,low=c.map(()=>0),high=c.map(()=>1)){
  const n=c.length,list=[];
  if(low.some((l,i)=>l>high[i]+eps))return {state:'infeasible'};
  const put=(a,is,b)=>{const size=Math.max(0,...a.map(Math.abs));if(size<1e-14){if(is==='<='?b<-1e-9:is==='>='?b>1e-9:Math.abs(b)>1e-9)return false;return true;}
    a=a.map(v=>v/size);b/=size;if(b<0){a=a.map(v=>-v);b=-b;is=is==='<='?'>=':is==='>='?'<=':'=';}list.push({a,is,b});return true;};
  for(const r of rows)if(!put(r.a,r.is,r.b-r.a.reduce((s,v,i)=>s+v*low[i],0)))return {state:'infeasible'};
  for(let i=0;i<n;i++)put(c.map((_,k)=>+(k===i)),'<=',Math.max(0,high[i]-low[i]));
  const m=list.length,slack=list.filter(r=>r.is!=='=').length,made=list.filter(r=>r.is!=='<=').length,w=n+slack+made,t=[],base=[];let s=n,q=n+slack;
  for(const r of list){const row=new Float64Array(w+1);row.set(r.a);row[w]=r.b;if(r.is==='<='){row[s]=1;base.push(s++);}else{if(r.is==='>=')row[s++]=-1;row[q]=1;base.push(q++);}t.push(row);}
  const phase=(cost,limit)=>{
    const z=new Float64Array(w+1);z.set(cost);
    for(let i=0;i<m;i++){const f=z[base[i]];if(f)for(let j=0;j<=w;j++)z[j]-=f*t[i][j];}
    for(let step=0;step<50000;step++){
      // The steepest column first. After many steps the first one, which cannot run in circles.
      let col=-1,best=-eps;for(let j=0;j<limit;j++)if(z[j]<best){col=j;if(step>5000)break;best=z[j];}
      if(col<0)return true;
      let row=-1,least=Infinity;for(let i=0;i<m;i++)if(t[i][col]>1e-10){const v=t[i][w]/t[i][col];if(v<least-1e-13||v<=least+1e-13&&row>=0&&base[i]<base[row]){least=v;row=i;}}
      if(row<0)return false;
      const p=t[row],f=p[col];for(let j=0;j<=w;j++)p[j]/=f;
      for(let i=0;i<m;i++)if(i!==row&&t[i][col]){const g=t[i][col];for(let j=0;j<=w;j++)t[i][j]-=g*p[j];}
      const g=z[col];for(let j=0;j<=w;j++)z[j]-=g*p[j];base[row]=col;
    }
    return false;
  };
  if(made){
    const cost=new Float64Array(w);cost.fill(1,n+slack);if(!phase(cost,w))return {state:'failed'};
    let rest=0;for(let i=0;i<m;i++)if(base[i]>=n+slack)rest+=t[i][w];if(rest>1e-7)return {state:'infeasible'};
    for(let i=0;i<m;i++)if(base[i]>=n+slack){let col=-1;for(let j=0;j<n+slack;j++)if(Math.abs(t[i][j])>1e-8){col=j;break;}
      if(col<0){t[i].fill(0);continue;}const f=t[i][col];for(let j=0;j<=w;j++)t[i][j]/=f;for(let k=0;k<m;k++)if(k!==i&&t[k][col]){const g=t[k][col];for(let j=0;j<=w;j++)t[k][j]-=g*t[i][j];}base[i]=col;}
  }
  const cost=new Float64Array(w);cost.set(c);if(!phase(cost,n+slack))return {state:'failed'};
  const x=low.slice();for(let i=0;i<m;i++)if(base[i]<n)x[base[i]]=Math.min(high[base[i]],low[base[i]]+Math.max(0,t[i][w]));
  return {state:'optimal',x,value:c.reduce((v,k,i)=>v+k*x[i],0)};
}

// Whole numbers by branch and bound. steps[i] is the number of whole steps of variable i, or 0 if it may take any value.
export function whole(c,rows,steps=[],limit=20000){
  if(!steps.some(Boolean))return linear(c,rows);
  let best=null,nodes=0,failed=false;const open=[{low:c.map(()=>0),high:c.map(()=>1),bound:-Infinity}];
  while(open.length){
    if(++nodes>limit)return best?{...best,cut:true}:{state:'failed'};
    const at=open.pop();if(best&&at.bound>=best.value-1e-10)continue;
    const r=linear(c,rows,at.low,at.high);if(r.state==='failed')failed=true;if(r.state!=='optimal'||best&&r.value>=best.value-1e-10)continue;
    let pick=-1,far=1e-6;steps.forEach((k,i)=>{if(k){const v=r.x[i]*k,d=Math.abs(v-Math.round(v));if(d>far){far=d;pick=i;}}});
    if(pick<0){
      const x=r.x.map((v,i)=>steps[i]?Math.round(v*steps[i])/steps[i]:v);best={state:'optimal',x,value:c.reduce((s,k,i)=>s+k*x[i],0)};continue;
    }
    const v=r.x[pick]*steps[pick],down={low:at.low,high:at.high.slice(),bound:r.value},up={low:at.low.slice(),high:at.high,bound:r.value};
    down.high[pick]=Math.floor(v)/steps[pick];up.low[pick]=Math.ceil(v)/steps[pick];
    if(v%1>.5)open.push(down,up);else open.push(up,down);
  }
  return best||{state:failed?'failed':'infeasible'};
}

export const dominates=(a,b,tolerance=0)=>{let better=false;for(let i=0;i<a.length;i++){if(a[i]>b[i]+tolerance)return false;if(a[i]<b[i]-tolerance)better=true;}return better;};
// What remains when everything that is beaten in one goal without being better in another is taken away.
export function front(list,of=x=>x.f){
  if(!list.length)return [];
  const k=of(list[0]).length,span=[];for(let i=0;i<k;i++){let a=Infinity,b=-Infinity;for(const x of list){a=Math.min(a,of(x)[i]);b=Math.max(b,of(x)[i]);}span.push(b-a>1e-12*Math.max(Math.abs(a),Math.abs(b))?b-a:1);}
  const scaled=list.map(x=>({x,f:of(x).map((v,i)=>v/span[i])})).sort((a,b)=>{for(let i=0;i<k;i++)if(a.f[i]!==b.f[i])return a.f[i]-b.f[i];return 0;}),kept=[];
  for(const p of scaled)if(!kept.some(q=>dominates(q.f,p.f,1e-9)))kept.push(p);
  return kept.filter(p=>!kept.some(q=>dominates(q.f,p.f,1e-9))).map(p=>p.x);
}

// The front of a linear model: one goal is minimised while the others are held below a limit that moves from their best to their worst value.
// solve(goal, extra rows) returns a solution. goals are {a,b}, so that the value is a·x+b.
export function sweep(goals,rows,steps,points){
  const n=steps.length,k=goals.length,size=goals.map(g=>g.a.reduce((s,v)=>s+Math.abs(v),0)||1),unit=goals.map((g,i)=>g.a.map(v=>v/size[i]));
  const state={cut:false},ask=(c,more)=>{const r=whole(c,[...rows,...more],steps);if(r.cut)state.cut=true;return r;};
  // The other goals are improved as far as the first allows, so that no better solution is overlooked.
  const best=(c,more)=>{
    const first=ask(c,more);if(first.state!=='optimal')return first;if(k<2)return first;
    const second=ask(Array.from({length:n},(_,i)=>unit.reduce((s,u)=>s+u[i],0)),[...more,{a:c,is:'<=',b:first.value+1e-9}]);return second.state==='optimal'?second:first;
  };
  const ends=unit.map(u=>best(u,[]));const bad=ends.find(r=>r.state!=='optimal');if(bad)return {state:bad.state,solutions:[]};
  const solutions=ends.map(r=>r.x),f=x=>unit.map(u=>u.reduce((s,v,i)=>s+v*x[i],0));
  if(k>1){
    const all=ends.map(r=>f(r.x)),low=unit.map((_,i)=>Math.min(...all.map(v=>v[i]))),high=unit.map((_,i)=>Math.max(...all.map(v=>v[i]))),per=Math.max(2,Math.round(points**(1/(k-1)))),at=Array(k-1).fill(0);
    for(;;){
      const more=at.map((s,i)=>({a:unit[i+1],is:'<=',b:low[i+1]+(high[i+1]-low[i+1])*s/(per-1)+1e-10})),r=best(unit[0],more);if(r.state==='optimal')solutions.push(r.x);
      let i=0;while(i<k-1&&++at[i]===per)at[i++]=0;if(i===k-1)break;
    }
  }
  // Steps of the sweep often end in the same place.
  const kept=[];for(const p of front(solutions.map(x=>({x,f:f(x)}))))if(!kept.some(q=>q.f.every((v,i)=>Math.abs(v-p.f[i])<1e-7)))kept.push(p);
  return {state:'optimal',solutions:kept.map(p=>p.x),...state};
}
// How far each variable can move while every goal keeps its value. Several solutions are then equally good.
export function freedom(goals,rows,steps,x){
  const hold=goals.map(g=>{const size=g.a.reduce((s,v)=>s+Math.abs(v),0)||1,a=g.a.map(v=>v/size);return {a,is:'<=',b:a.reduce((s,v,i)=>s+v*x[i],0)+1e-9};});
  return x.map((_,i)=>{const c=x.map((_,j)=>+(i===j)),a=whole(c,[...rows,...hold],steps),b=whole(c.map(v=>-v),[...rows,...hold],steps);return a.state==='optimal'&&b.state==='optimal'?[a.x[i],b.x[i]]:[x[i],x[i]];});
}
// The solution closest to fulfilling every row. Each row may be missed, and the misses are kept small.
export function nearest(rows,steps){
  const n=steps.length,size=r=>r.a.reduce((s,v)=>s+Math.abs(v),0)+Math.abs(r.b)||1,m=rows.length*2,c=[...Array(n).fill(0),...Array(m).fill(1)];
  const loose=rows.map((r,i)=>{const extra=Array(m).fill(0);if(r.is!=='<=')extra[2*i]=1;if(r.is!=='>=')extra[2*i+1]=-1;return {a:[...r.a.map(v=>v/size(r)),...extra],is:r.is,b:r.b/size(r)};});
  const r=whole(c,loose,[...steps,...Array(m).fill(0)]);return r.state==='optimal'?r.x.slice(0,n):null;
}

export function randomly(seed){seed=seed>>>0;return ()=>{seed=seed+0x6D2B79F5>>>0;let t=seed;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};}
// Moves a solution into the linear limits, one after the other. Whole variables keep their steps.
export function mend(x,rows,steps){
  x=x.map((v,i)=>steps[i]?Math.round(v*steps[i])/steps[i]:v);
  for(let round=0;round<200;round++){
    let off=0;
    for(const r of rows){
      const now=r.a.reduce((s,v,i)=>s+v*x[i],0),miss=r.is==='<='?Math.max(0,now-r.b):r.is==='>='?Math.min(0,now-r.b):now-r.b;if(!miss)continue;
      const size=Math.max(...r.a.map(Math.abs));if(Math.abs(miss)<1e-12*(size||1))continue;off=Math.max(off,Math.abs(miss)/(size||1));
      const free=r.a.map((v,i)=>!steps[i]&&v&&(v*miss>0?x[i]>0:x[i]<1)?v:0),sum=free.reduce((s,v)=>s+v*v,0);if(!sum)continue;
      x=x.map((v,i)=>free[i]?Math.min(1,Math.max(0,v-miss*free[i]/sum)):v);
    }
    if(off<1e-11)break;
  }
  return x;
}
// NSGA-II (Deb et al. 2002): simulated binary crossover, polynomial mutation, and feasible solutions before infeasible ones.
// measure(x) returns {f, miss}: the goals and the total amount by which limits are missed.
export function evolve({steps,rows=[],measure,size=40,generations=50,seed=1,begin=[],progress=()=>{}}){
  const n=steps.length,random=randomly(seed),seen=new Map();let archive=[],asked=0,stopped=false;
  const make=x=>{
    x=mend(x,rows,steps);const key=x.map(v=>v.toPrecision(12)).join();let p=seen.get(key);
    if(!p){p={x,...measure(x)};asked++;seen.set(key,p);if(!p.miss&&!archive.some(q=>dominates(q.f,p.f)||q.f.every((v,i)=>v===p.f[i]))){archive=archive.filter(q=>!dominates(p.f,q.f));archive.push(p);if(archive.length>400)archive=spread(archive,300);}}
    return {...p};
  };
  const beats=(a,b)=>a.miss||b.miss?a.miss<b.miss:dominates(a.f,b.f);
  const crowd=list=>{for(const p of list)p.room=0;for(let i=0;i<(list[0]?.f.length||0);i++){const s=[...list].sort((a,b)=>a.f[i]-b.f[i]),span=s.at(-1).f[i]-s[0].f[i]||1;s[0].room=s.at(-1).room=Infinity;for(let j=1;j<s.length-1;j++)s[j].room+=(s[j+1].f[i]-s[j-1].f[i])/span;}return list;};
  const rank=list=>{let left=list,r=0;const out=[];while(left.length){const now=left.filter(p=>!left.some(q=>beats(q,p)));for(const p of now)p.rank=r;out.push(crowd(now));left=left.filter(p=>!now.includes(p));r++;}return out;};
  const pick=list=>{const a=list[Math.floor(random()*list.length)],b=list[Math.floor(random()*list.length)];return a.rank<b.rank||a.rank===b.rank&&a.room>b.room?a:b;};
  const child=(a,b)=>{
    const swap=random()<.9;return a.map((v,i)=>{
      let y=v;if(swap&&random()<.5){const u=random(),q=u<=.5?(2*u)**(1/16):(1/(2*(1-u)))**(1/16);y=.5*((1+q)*v+(1-q)*b[i]);if(random()<.5)y=v+b[i]-y;}
      if(random()<1/n){const u=random();y+=steps[i]&&random()<.5?(u<.5?-1:1)/steps[i]:u<.5?(2*u)**(1/21)-1:1-(2*(1-u))**(1/21);}
      return Math.min(1,Math.max(0,y));});
  };
  const total=size*(generations+1);let done=0;const tell=()=>{done++;if(progress(done,total)===false)stopped=true;return !stopped;};
  let people=[];for(let i=0;i<size&&!stopped;i++){people.push(make(begin[i]||Array.from({length:n},random)));tell();}rank(people);let g=0;
  for(;g<generations&&!stopped;g++){
    const next=[];while(next.length<size&&!stopped){next.push(make(child(pick(people).x,pick(people).x)));tell();}
    const keep=[];for(const group of rank([...people,...next])){if(keep.length+group.length<=size)keep.push(...group);else{keep.push(...group.sort((a,b)=>b.room-a.room).slice(0,size-keep.length));break;}}
    people=keep;
  }
  return {solutions:archive,closest:people.sort((a,b)=>a.miss-b.miss)[0],generations:g,evaluated:asked,stopped};
}
// Thins a front out and keeps its ends.
export function spread(list,count){
  list=[...list];
  while(list.length>count){
    const k=list[0].f.length,room=new Map(list.map(p=>[p,0]));
    for(let i=0;i<k;i++){const s=[...list].sort((a,b)=>a.f[i]-b.f[i]),span=s.at(-1).f[i]-s[0].f[i]||1;room.set(s[0],Infinity);room.set(s.at(-1),Infinity);for(let j=1;j<s.length-1;j++)room.set(s[j],room.get(s[j])+(s[j+1].f[i]-s[j-1].f[i])/span);}
    let least=list[0];for(const p of list)if(room.get(p)<room.get(least))least=p;list.splice(list.indexOf(least),1);
  }
  return list;
}
