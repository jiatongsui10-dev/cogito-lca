import {invalid} from './errors.mjs';
import {systemFacts} from './projects.mjs';
import {Arr,add,sub,mul,least,total,key,label,dimension,sameDims,places,selected,subscripts,equation,names,evaluate,functions,constants,tableValue,renamed} from './equation.mjs';

// System dynamics models: stocks, flows and auxiliaries over time, linked to product systems. They calculate as in openLCA, with Euler steps.
export const kinds=['stock','flow','aux'],tableTypes=['continuous','extrapolate','discrete'],allocations=['DEFAULT','NONE','PHYSICAL','ECONOMIC','CAUSAL'];
const said=(at,run)=>{try{return run();}catch(e){if(!e.statusCode)throw e;throw invalid('"'+at+'": '+e.message);}};
const written=c=>typeof c?.equation==='string'&&!!c.equation.trim(),blank=c=>!written(c)&&!c?.table;
const dimsOf=(v,all)=>(v.dimensions||[]).map(n=>{const d=all.get(key(n));if(!d)throw invalid('There is no dimension "'+n+'"');return d;});
const dimensionsOf=o=>new Map((o.dimensions||[]).map(d=>dimension(d.name,d.elements||[])).map(d=>[d.key,d]));
// The definition of each element of an array. A subscript can stand for several elements.
function cells(v,dims){
  const list=new Array(dims.reduce((n,d)=>n*d.keys.length,1)).fill(null);
  for(const e of v.elements||[]){const subs=subscripts(e.at);if(subs.length!==dims.length)throw invalid('"'+e.at+'" does not name one element of '+dims.map(d=>d.name).join(' × '));for(const i of selected(dims,subs).at)list[i]=blank(e)?null:e;}
  return list;
}
function needs(v){
  const all=new Set();
  for(const c of [v,...v.elements||[]])if(written(c)){const n=names(equation(c.equation));for(const x of [...n.variables,...n.functions].filter(x=>n.variables.has(x)||!functions[x]&&x!=='init'))all.add(x);}
  return all;
}
// Each variable comes after the ones it needs at the start.
function ordered(vars){
  const left=new Map(vars.map(v=>[key(v.name),{v,needs:said(v.name,()=>needs(v))}])),out=[];
  for(const {v,needs} of left.values())for(const n of needs)if(!left.has(n))throw invalid('"'+v.name+'": There is no variable or function "'+n+'"');
  while(left.size){
    const free=[...left].filter(([,x])=>![...x.needs].some(n=>left.has(n)));
    if(!free.length){
      let at=left.keys().next().value;const way=[];while(!way.includes(at)){way.push(at);at=[...left.get(at).needs].find(n=>left.has(n));}
      throw invalid('These variables need each other: '+[...way.slice(way.indexOf(at)),at].map(k=>left.get(k).v.name).join(' → '));
    }
    for(const [k,x] of free){out.push(x.v);left.delete(k);}
  }
  return out;
}
export function timeOf(o){
  const t=o.time||{},dt=t.step??1;
  for(const [k,n] of [['start','start'],['stop','end']])if(!Number.isFinite(t[k]))throw invalid('The '+n+' of the simulation needs a number');
  if(!Number.isFinite(dt)||dt<=0)throw invalid('The time step must be above 0');if(t.stop<t.start)throw invalid('The simulation ends before it starts');
  const steps=(t.stop-t.start)/dt;if(steps>200000)throw invalid('This simulation has more than 200,000 time steps');
  return {start:t.start,stop:t.stop,dt,unit:t.unit||'',count:Math.ceil(steps-1e-9)+1};
}
export class Simulation{
  constructor(o,random=Math.random){
    this.time=timeOf(o);this.dims=dimensionsOf(o);const vars=(o.variables||[]).filter(v=>kinds.includes(v.kind));if(!vars.length)throw invalid('This model has no variables');
    const seen=new Set();for(const v of vars){const k=key(v.name);if(!k)throw invalid('A variable needs a name');if(seen.has(k))throw invalid('Variable "'+v.name+'" is listed twice');seen.add(k);}
    this.vars=ordered(vars).map(v=>said(v.name,()=>{
      const dims=dimsOf(v,this.dims),list=dims.length?cells(v,dims):null;if(blank(v)&&!(v.elements||[]).length)throw invalid('An equation is missing');
      return {key:key(v.name),name:v.name,kind:v.kind,v,dims,cells:list,inflows:(v.inflows||[]).map(key),outflows:(v.outflows||[]).map(key)};
    }));
    this.now=new Map();this.begin=new Map();this.at=-1;this.fixed=new Map([['inf',Infinity],['pi',Math.PI],['dt',this.time.dt],['starttime',this.time.start],['stoptime',this.time.stop]]);
    this.scope={random,value:k=>this.fixed.has(k)?this.fixed.get(k):this.now.get(k),initial:k=>this.fixed.has(k)&&k!=='time'?this.fixed.get(k):k==='time'?this.time.start:this.begin.get(k)};
  }
  one(c){
    if(!c)return null;if(!written(c))return {look:c.table};
    let v=evaluate(equation(c.equation),this.scope);if(c.table){if(v===null)throw invalid('A table cannot use nothing');v=this.through(v,()=>c.table);}
    return c.nonNegative&&c.at!==undefined?least(v):v;
  }
  through(v,tableAt){return v instanceof Arr?new Arr(v.dims,v.v.map((x,i)=>{const t=tableAt(i);if(t&&typeof x!=='number')throw invalid('A table needs a number');return t?tableValue(t,x):x;})):tableAt(0)?tableValue(tableAt(0),v):v;}
  define(x){
    let v;
    if(!x.cells)v=this.one(x.v);
    else if(blank(x.v))v=new Arr(x.dims,x.cells.map(c=>{const r=this.one(c);if(r instanceof Arr)throw invalid('An element of an array needs one number');return r;}));
    else if(!written(x.v))v=new Arr(x.dims,x.cells.map(c=>{const r=this.one(c);if(typeof r!=='number')throw invalid('A table needs a number');return tableValue(x.v.table,r);}));
    else{
      v=this.one(x.v);if(typeof v==='number')v=new Arr(x.dims,x.cells.map(()=>v));
      if(!(v instanceof Arr))throw invalid('The equation gives no number');if(!sameDims(v.dims,x.dims))throw invalid('The equation gives an array with other dimensions');
      v=this.through(v,i=>x.cells[i]?.table);
    }
    return x.v.nonNegative&&!v?.look?least(v):v;
  }
  // What a flow adds to a stock. An array is summed up to the dimension of the stock.
  part(stock,flow){
    if(!this.now.has(flow))throw invalid('There is no flow "'+flow+'"');
    // An element without an equation adds nothing. openLCA multiplies such a gap with the time step and adds that.
    const v=this.now.get(flow),dt=n=>n===null?0:mul(n,this.time.dt),x=v instanceof Arr?new Arr(v.dims,v.v.map(dt)):dt(v);if(!(x instanceof Arr))return x;
    if(typeof stock==='number')return total(x);if(!(stock instanceof Arr)||sameDims(x.dims,stock.dims))return x;
    if(String(x.shape)===String(stock.shape))return new Arr(stock.dims,x.v);
    const at=stock.dims.length===1?x.dims.findIndex(d=>sameDims([d],stock.dims)):-1;if(at<0)throw invalid('The dimensions of flow "'+flow+'" do not fit');
    const out=new Arr(stock.dims,stock.v.map(()=>0)),after=x.dims.slice(at+1).reduce((n,d)=>n*d.keys.length,1),n=stock.v.length;x.v.forEach((v,i)=>{out.v[Math.floor(i/after)%n]+=typeof v==='number'?v:0;});return out;
  }
  get more(){return this.at<0||this.time.start+this.at*this.time.dt<this.time.stop;}
  step(){
    const at=++this.at,now=this.time.start+at*this.time.dt;this.fixed.set('time',now);
    const during=(x,run)=>{try{return run();}catch(e){if(!e.statusCode)throw e;throw invalid('"'+x.name+'" at '+(+now.toPrecision(12))+': '+e.message);}};
    if(!at){for(const x of this.vars){const v=during(x,()=>this.define(x));this.now.set(x.key,v);this.begin.set(x.key,v);}return now;}
    // Every flow still has its value of the last step here.
    for(const x of this.vars)if(x.kind==='stock')this.now.set(x.key,during(x,()=>{
      let v=this.now.get(x.key);for(const f of x.inflows)v=add(v,this.part(v,f));for(const f of x.outflows)v=sub(v,this.part(v,f));return x.v.nonNegative?least(v):v;
    }));
    for(const x of this.vars)if(x.kind!=='stock')this.now.set(x.key,during(x,()=>this.define(x)));
    return now;
  }
  number(name){const v=this.now.get(key(name));if(v===undefined)throw invalid('There is no variable "'+name+'"');if(typeof v!=='number')throw invalid('Variable "'+name+'" is not a single number');return v;}
}

// ---- Product systems
const bound=b=>(b.context?.['@id']?b.context['@id']+'::':'')+String(b.parameter||'').trim();
// Every parameter a system and the impact method can take a value for.
export function open(store,engine,id,method){
  const list=engine.parameters({type:'ProductSystem',id}).map(p=>({...p,...(p.key.includes('::')&&{context:{'@type':'Process','@id':p.key.slice(0,p.key.indexOf('::')),name:p.process}})}));
  for(const c of method&&store.get('ImpactMethod',method)?.impactCategories||[])for(const p of store.get('ImpactCategory',c['@id'])?.parameters||[])if(p.isInputParameter!==false)list.push({key:c['@id']+'::'+p.name,name:p.name,value:p.value,context:{'@type':'ImpactCategory','@id':c['@id'],name:c.name},description:p.description||''});
  return list;
}
function coupled(store,engine,lca,warn){
  const method=lca.impactMethod?.['@id'];if(method)store.need('ImpactMethod',method);if(!method&&!lca.withCosts)return null;
  // As in openLCA, a link for all systems reaches global parameters and those of the impact method. Parameters of a process are linked at the system.
  const used=new Set(),general=(lca.parameters||[]).filter(b=>b.context?.['@type']!=='Process'||void warn('Parameter "'+b.parameter+'" belongs to a process and is linked at a product system. Its link is left out')),systems=(lca.systems||[]).map(s=>{
    const id=s.productSystem?.['@id'],system=store.need('ProductSystem',id),facts=systemFacts(engine,id),flow=engine.object('Flow',facts.flow),keys=new Map(open(store,engine,id,method).map(p=>[p.key.toLowerCase(),p.key])),given=new Map();
    for(const b of general){const k=keys.get(bound(b).toLowerCase());if(k){given.set(k,b.variable);used.add(b);}}
    for(const b of s.parameters||[]){const k=keys.get(bound(b).toLowerCase());if(k)given.set(k,b.variable);else warn('"'+system.name+'" has no parameter "'+b.parameter+'". Its link is left out');}
    return {id,name:system.name,s,given,unit:engine.toReference(flow,facts.flowProperty?.['@id'],facts.unit?.['@id']),known:new Map()};
  });
  for(const b of general)if(!used.has(b)&&systems.length)warn('No system uses parameter "'+b.parameter+'". Its link is left out');
  // The impacts of one unit stay the same as long as the parameters do.
  return sim=>systems.map(x=>said(x.name,()=>{
    const parameters=Object.fromEntries([...x.given].map(([k,v])=>[k,sim.number(v)])),mark=JSON.stringify(parameters),amount=(x.s.amountVariable?sim.number(x.s.amountVariable):x.s.amount??1)*x.unit;
    let r=x.known.get(mark);
    if(!r){
      const c=engine.calculate({target:{type:'ProductSystem',id:x.id},method,amount:1,allocation:x.s.allocation||'DEFAULT',regionalized:!!lca.regionalized,parameters});engine.results.delete(c.id);
      for(const w of c.warnings)if(!['no-factor','regional-off'].includes(w.code))warn('"'+x.name+'": '+w.text);
      r={impacts:c.impacts.map(i=>({id:i.id,name:i.name,unit:i.unit,amount:i.amount,status:i.status})),costs:c.costs};if(x.known.size>=50)x.known.delete(x.known.keys().next().value);x.known.set(mark,r);
    }
    return {name:x.name,impacts:r.impacts.map(i=>({...i,amount:i.amount===null?null:i.amount*amount})),costs:r.costs&&{currency:r.costs.currency,net:r.costs.net*amount}};
  }));
}
// Calculates the whole time span. progress returns false to stop; the steps so far are kept.
export function simulate(store,engine,o,{progress=()=>true,random}={}){
  const sim=new Simulation(o,random),lca=o.lca||{},warnings=[],warn=t=>{if(!warnings.includes(t)&&warnings.length<100)warnings.push(t);},link=lca.systems?.length&&engine?coupled(store,engine,lca,warn):null;
  const time=[],variables=sim.vars.map(x=>({name:x.name,kind:x.kind,unit:x.v.unit||'',values:[]})),categories=new Map(),costs={currency:'',values:[],systems:(lca.systems||[]).map(()=>[])};let priced=false,stopped=false,size=0;
  if(sim.vars.some(x=>[x.v,...x.v.elements||[]].some(c=>written(c)&&[...names(equation(c.equation)).functions].some(f=>functions[f]?.random))))warn('This model uses random numbers. Each run gives other results');
  while(sim.more){
    const now=sim.step();time.push(now);
    sim.vars.forEach((x,i)=>{
      const v=sim.now.get(x.key),row=variables[i];if(v?.look){row.table=true;row.values.push(null);return;}
      if(v instanceof Arr&&!row.series){row.dimensions=v.dims.map(d=>d.name);row.series=places(v.dims).map(p=>({name:p.join(', '),values:[]}));}
      const keep=n=>{if(typeof n==='number'&&!Number.isFinite(n))warn('"'+x.name+'" is not a finite number from '+(+now.toPrecision(12))+' on');return Number.isFinite(n)?n:null;};
      if(row.series)row.series.forEach((s,k)=>s.values.push(keep(v instanceof Arr?v.v[k]:v)));else row.values.push(keep(v));
      size+=row.series?.length||1;
    });
    if(size>2e7)throw invalid('This simulation gives more numbers than fit into memory. Use longer time steps');
    if(link){
      const at=time.length-1,all=link(sim);
      all.forEach((r,k)=>{
        for(const i of r.impacts){if(!categories.has(i.id))categories.set(i.id,{id:i.id,name:i.name,unit:i.unit,values:[],systems:all.map(x=>({name:x.name,values:[]})),status:'valid',incomplete:[]});const c=categories.get(i.id);c.systems[k].values[at]=i.amount;if(i.status!=='valid'){if(c.status!=='failed')c.status=i.amount===null?'failed':'partial';if(c.incomplete.at(-1)!==at)c.incomplete.push(at);}}
        if(lca.withCosts){costs.systems[k][at]=r.costs?.net??0;if(r.costs){priced=true;costs.currency=r.costs.currency;}}
      });
      for(const c of categories.values())c.values[at]=c.systems.some(s=>s.values[at]===null)?null:c.systems.reduce((a,s)=>a+s.values[at],0);
      if(lca.withCosts)costs.values[at]=costs.systems.reduce((a,s)=>a+s[at],0);
    }
    if(!progress(time.length,sim.time.count)&&sim.more){stopped=true;break;}
  }
  if(link&&lca.withCosts&&!priced)warn('No process of these product systems has costs');
  return {name:o.name||'',time,timeUnit:sim.time.unit,step:sim.time.dt,variables,impacts:[...categories.values()],...(priced&&{costs:{currency:costs.currency,values:costs.values,systems:costs.systems.map((values,k)=>({name:lca.systems[k].productSystem.name,values}))}}),systems:(lca.systems||[]).map(s=>s.productSystem.name),warnings,stopped,at:new Date().toISOString()};
}

// ---- Checks
export function problems(store,o){
  const out=[],vars=(o.variables||[]).filter(v=>kinds.includes(v.kind)),by=new Map(),note=(variable,text)=>out.push({variable,text});
  const attempt=(name,run)=>{try{return run();}catch(e){if(!e.statusCode)throw e;note(name,e.message);}};
  attempt('',()=>timeOf(o));const dims=dimensionsOf(o);if(!vars.length)note('','This model has no variables');
  for(const v of vars){const k=key(v.name);if(!k)note(v.name,'A variable needs a name');else if(by.has(k))note(v.name,'Variable "'+v.name+'" is listed twice');else if(constants.includes(k)||functions[k]||k==='init')note(v.name,'"'+v.name+'" is a word of the equation language');by.set(k,v);}
  for(const v of vars){
    if(blank(v)&&!(v.elements||[]).some(e=>!blank(e)))note(v.name,'An equation is missing');
    for(const c of [v,...v.elements||[]]){
      if(c.table&&(!c.table.x?.length||c.table.x.length!==c.table.y?.length||[...c.table.x,...c.table.y].some(n=>!Number.isFinite(n))))note(v.name,'The table needs pairs of numbers');
      else if(c.table?.x.some((x,i,l)=>i&&x<l[i-1]))note(v.name,'The x values of the table must rise');
      if(written(c))attempt(v.name,()=>{const n=names(equation(c.equation));for(const x of n.variables)if(!by.has(x))throw invalid('There is no variable "'+x+'"');for(const f of n.functions)if(!functions[f]&&f!=='init'&&!by.has(f))throw invalid('There is no function "'+f+'"');});
    }
    attempt(v.name,()=>{const d=dimsOf(v,dims);if(d.length)cells(v,d);});
    for(const f of [...v.inflows||[],...v.outflows||[]])if(by.get(key(f))?.kind!=='flow')note(v.name,'There is no flow "'+f+'"');
  }
  if(!out.length)attempt('',()=>{ordered(vars);});
  const lca=o.lca||{},known=n=>{const v=by.get(key(n));if(!v)note('','There is no variable "'+(n||'?')+'"');else if(v.dimensions?.length||v.table&&!written(v))note(v.name,'Variable "'+v.name+'" is not a single number');};
  if(lca.impactMethod&&!store.get('ImpactMethod',lca.impactMethod['@id']))note('','ImpactMethod '+lca.impactMethod.name+' is not in this database');
  for(const b of lca.parameters||[])known(b.variable);
  for(const s of lca.systems||[]){if(!store.get('ProductSystem',s.productSystem?.['@id']))note('','ProductSystem '+(s.productSystem?.name||'?')+' is not in this database');if(s.amountVariable)known(s.amountVariable);else if(!Number.isFinite(s.amount??1))note('','The amount of "'+s.productSystem?.name+'" needs a number');for(const b of s.parameters||[])known(b.variable);}
  if(lca.systems?.length&&!lca.impactMethod&&!lca.withCosts)note('','Choose an impact method or switch on costs, or the product systems are not calculated');
  return out;
}
// Only what would break the file is refused. Equations can be saved half-finished.
export function checkModel(o){
  const seen=new Set();o.variables??=[];
  for(const v of o.variables){if(!kinds.includes(v.kind))throw invalid('Unknown kind of variable');v.name=label(v.name);const k=key(v.name);if(!k)throw invalid('A variable needs a name');if(seen.has(k))throw invalid('Variable "'+v.name+'" is listed twice');seen.add(k);}
  const dims=new Set();for(const d of o.dimensions||[]){const k=key(d.name);if(!k)throw invalid('A dimension needs a name');if(dims.has(k))throw invalid('Dimension "'+d.name+'" is listed twice');dims.add(k);d.elements=(d.elements||[]).map(label).filter(Boolean);if(!d.elements.length)throw invalid('Dimension "'+d.name+'" needs elements');if(new Set(d.elements.map(key)).size!==d.elements.length)throw invalid('An element of "'+d.name+'" is listed twice');}
}
// What each variable is calculated from, for the drawing.
export const links=o=>(o.variables||[]).flatMap(v=>{let n;try{n=[...needs(v)];}catch{n=[];}return n.map(from=>({from,to:key(v.name)}));});
export function renameVariable(o,from,to){
  const old=key(from),name=label(to),k=key(to);if(!k)throw invalid('A variable needs a name');
  if(constants.includes(k)||functions[k]||k==='init')throw invalid('"'+name+'" is a word of the equation language');
  if(k!==old&&o.variables.some(v=>key(v.name)===k))throw invalid('Variable "'+name+'" is listed twice');
  const swap=n=>key(n)===old?name:n;
  for(const v of o.variables){
    if(key(v.name)===old)v.name=name;for(const c of [v,...v.elements||[]])if(c.equation)c.equation=renamed(c.equation,from,to);
    for(const f of ['inflows','outflows'])if(v[f])v[f]=v[f].map(swap);
  }
  for(const b of [...o.lca?.parameters||[],...(o.lca?.systems||[]).flatMap(s=>s.parameters||[])])b.variable=swap(b.variable);
  for(const s of o.lca?.systems||[])if(s.amountVariable)s.amountVariable=swap(s.amountVariable);
  return o;
}
export function resultSheets(r){
  const time='Time'+(r.timeUnit?' ('+r.timeUnit+')':''),unit=u=>u?' ('+u+')':'',sheet=(name,columns)=>({name,rows:[[time,...columns.map(c=>c.name)],...r.time.map((t,i)=>[t,...columns.map(c=>c.values[i])])]});
  const shown=r.variables.filter(v=>!v.table),wide=r.impacts.length&&r.impacts[0].systems.length>1;
  return [{name:'Model',rows:[['Model',r.name],['Calculated',r.at],['Time step',r.step],['Steps',r.time.length],['Product systems',r.systems.join(', ')],...r.warnings.map(w=>['Warning',w])]},
    ...(r.impacts.some(i=>i.incomplete.length)?[{name:'Incomplete steps',rows:[[time,'Impact category','Value'],...r.impacts.flatMap(i=>i.incomplete.map(k=>[r.time[k],i.name,i.values[k]]))]}]:[]),
    ...(r.impacts.length?[sheet('Impacts',r.impacts.map(i=>({name:i.name+unit(i.unit),values:i.values})))]:[]),...(wide?[sheet('Impacts by system',r.impacts.flatMap(i=>i.systems.map(s=>({name:i.name+', '+s.name+unit(i.unit),values:s.values}))))]:[]),
    ...(r.costs?[sheet('Costs',[{name:'Net costs'+unit(r.costs.currency),values:r.costs.values},...(r.costs.systems.length>1?r.costs.systems.map(s=>({name:s.name+unit(r.costs.currency),values:s.values})):[])])]:[]),
    sheet('Variables',shown.flatMap(v=>v.series?v.series.map(s=>({name:v.name+' ['+s.name+']'+unit(v.unit),values:s.values})):[{name:v.name+unit(v.unit),values:v.values}]))];
}
