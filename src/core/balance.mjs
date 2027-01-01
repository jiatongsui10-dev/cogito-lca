import {invalid} from './errors.mjs';
import {Matrix} from './solver.mjs';

// Element balances: what goes into a boundary, what leaves it, what stays in stock, and the rest that nobody has explained.
// Standard atomic weights, abridged (IUPAC 2021). Elements without a stable isotope have none and are left out.
const weights=Object.fromEntries(('H 1.0080 He 4.0026 Li 6.94 Be 9.0122 B 10.81 C 12.011 N 14.007 O 15.999 F 18.998 Ne 20.180 Na 22.990 Mg 24.305 Al 26.982 Si 28.085 P 30.974 S 32.06 Cl 35.45 Ar 39.95 K 39.098 Ca 40.078 Sc 44.956 Ti 47.867 V 50.942 Cr 51.996 Mn 54.938 '+
  'Fe 55.845 Co 58.933 Ni 58.693 Cu 63.546 Zn 65.38 Ga 69.723 Ge 72.630 As 74.922 Se 78.971 Br 79.904 Kr 83.798 Rb 85.468 Sr 87.62 Y 88.906 Zr 91.224 Nb 92.906 Mo 95.95 Ru 101.07 Rh 102.91 Pd 106.42 Ag 107.87 Cd 112.41 In 114.82 Sn 118.71 Sb 121.76 Te 127.60 I 126.90 Xe 131.29 '+
  'Cs 132.91 Ba 137.33 La 138.91 Ce 140.12 Pr 140.91 Nd 144.24 Sm 150.36 Eu 151.96 Gd 157.25 Tb 158.93 Dy 162.50 Ho 164.93 Er 167.26 Tm 168.93 Yb 173.05 Lu 174.97 Hf 178.49 Ta 180.95 W 183.84 Re 186.21 Os 190.23 Ir 192.22 Pt 195.08 Au 196.97 Hg 200.59 Tl 204.38 Pb 207.2 Bi 208.98 Th 232.04 U 238.03').split(' ').reduce((a,x,i,all)=>i%2?a:[...a,[x,+all[i+1]]],[]));
export const elements=Object.keys(weights);

// Li2CO3, NiSO4·6H2O, LiNi0.8Mn0.1Co0.1O2, Ca(OH)2, Li+ and SO4-2. Gives the share of each element in the mass.
export function shares(formula){
  const digits='₀₁₂₃₄₅₆₇₈₉';
  let text=String(formula||'').replace(/[₀-₉]/g,c=>digits.indexOf(c)).replace(/\s+/g,'').replace(/[⁰¹²³⁴-⁹]*[⁺⁻]$/,'').replace(/\((?:\d*[+-]|[+-]\d*|[IVX]+)\)/g,'');
  // A charge has no mass: Li+, Ca+2, CrO4-2. In SO42- the last digit is the charge, in NH4+ it is not.
  const charge=/^(.*?)(\^\d*|\d*)([+-]+)\d*$/.exec(text);
  if(charge)text=charge[1]+(charge[2].startsWith('^')?'':charge[2].length>1?charge[2].slice(0,-1):charge[2]);
  if(!text)return null;
  const sum=new Map();
  for(const part of text.split(/[·•*]|\.(?=\d*\.?\d*H2O$|[A-Z(])/)){
    const m=/^(\d+(?:\.\d+)?)?(.+)$/.exec(part);if(!m)return null;
    const stack=[new Map()],re=/([A-Z][a-z]?)(\d+(?:\.\d+)?|\.\d+)?|([([{])|([)\]}])(\d+(?:\.\d+)?)?/y;let at=0;
    while(at<m[2].length){
      re.lastIndex=at;const t=re.exec(m[2]);if(!t)return null;at=re.lastIndex;
      if(t[1]){if(!weights[t[1]])return null;const top=stack.at(-1);top.set(t[1],(top.get(t[1])||0)+(t[2]===undefined?1:+t[2]));}
      else if(t[3])stack.push(new Map());
      else{if(stack.length<2)return null;const inner=stack.pop(),top=stack.at(-1),n=t[5]===undefined?1:+t[5];for(const [k,v] of inner)top.set(k,(top.get(k)||0)+v*n);}
    }
    if(stack.length!==1)return null;
    for(const [k,v] of stack[0])sum.set(k,(sum.get(k)||0)+v*(m[1]===undefined?1:+m[1]));
  }
  let mass=0;for(const [k,v] of sum)mass+=v*weights[k];
  return mass>0?Object.fromEntries([...sum].map(([k,v])=>[k,v*weights[k]/mass])):null;
}

// Water is followed as moisture, not as hydrogen and oxygen.
const water='H2O',isWater=f=>/^H2O$/.test(String(f||'').replace('₂','2').replace(/\s/g,''));
export const contentUnits={'%':.01,'g/kg':1e-3,'mg/kg':1e-6,'g/L':1,'mg/L':1e-3};
const perVolume=new Set(['g/L','mg/L']);
export function checkComposition(flow){
  const c=flow.composition;if(!c)return;
  const what='"'+flow.name+'"',share=(v,name)=>{if(v!==undefined&&!(typeof v==='number'&&v>=0&&v<=100))throw invalid('The '+name+' of '+what+' must lie between 0 and 100%');};
  share(c.moisture,'moisture');share(c.purity,'purity');
  if(c.moisture===100&&(c.amounts==='dry'||c.basis!=='wet'&&c.contents?.length))throw invalid('With a moisture of 100% '+what+' holds no dry matter');
  if(c.density!==undefined&&!(c.density>0))throw invalid('The density of '+what+' must be positive');
  if(c.formula&&!shares(c.formula))throw invalid('The formula of '+what+' cannot be read: '+c.formula);
  const seen=new Set();let sum=0;
  for(const x of c.contents||[]){
    if(x.element!==water&&!weights[x.element])throw invalid('"'+(x.element||'')+'" is not a chemical element');
    if(seen.has(x.element))throw invalid('"'+x.element+'" is listed twice in '+what);seen.add(x.element);
    if(!Object.hasOwn(contentUnits,x.unit)||!(typeof x.value==='number'&&x.value>=0))throw invalid('The content of '+x.element+' in '+what+' needs a number and a unit');
    if(!perVolume.has(x.unit))sum+=x.value*contentUnits[x.unit];
  }
  if(sum>1.0001)throw invalid('The contents of '+what+' add up to more than 100%');
}

// Quantities that carry no matter. Anything else without a mass, such as pieces, stays unknown.
const immaterial=new Set(['MJ','kWh','t*km','tkm','p*km','v*km','m2*a','m2a','m3*a','kBq','Bq','h','EUR']);
// What one reference unit of a flow holds, in kg. "of" says where it comes from: composition, formula, none (no matter) or unknown.
export function contentOf(engine,flow){
  const c=flow.composition||(flow.formula&&shares(flow.formula)?{formula:flow.formula,plain:true}:null),of=c?(c.plain?'formula':'composition'):'unknown';
  const unit=name=>{for(const p of flow.flowProperties||[]){
    const u=engine.object('UnitGroup',engine.object('FlowProperty',p.flowProperty?.['@id'])?.unitGroup?.['@id'])?.units?.find(u=>u.name===name);
    if(u)return (p.isRefFlowProperty?1:p.conversionFactor||0)/u.conversionFactor;}return null;};
  const volume=unit('m3');let mass=unit('kg');
  if(mass===null&&volume!==null&&c?.density)mass=volume*c.density;
  if(!c){
    const ref=(flow.flowProperties||[]).find(p=>p.isRefFlowProperty)||flow.flowProperties?.[0],units=engine.object('UnitGroup',engine.object('FlowProperty',ref?.flowProperty?.['@id'])?.unitGroup?.['@id'])?.units||[];
    if(mass===null&&volume===null&&units.some(u=>immaterial.has(u.name)))return {of:'none',mass:0,get:()=>0};
    return {of,mass,get:()=>null};
  }
  const m=(c.moisture||0)/100,wet=mass===null?null:c.amounts==='dry'?mass/(1-m):mass,dry=wet===null?null:wet*(1-m),base=c.basis==='wet'?wet:dry;
  const pure=c.formula?shares(c.formula):null,given=new Map((c.contents||[]).map(x=>[x.element,x]));
  return {of,mass:wet,get(e){
    const x=given.get(e);
    if(x){const by=perVolume.has(x.unit)?volume:e===water?wet:base;return by===null?null:by*x.value*contentUnits[x.unit];}
    if(e===water){
      if(isWater(c.formula))return wet;
      return c.moisture!==undefined?(wet===null?null:wet*m):pure||c.others==='none'?0:null;
    }
    if(pure)return pure[e]?(base===null?null:base*(c.purity??100)/100*pure[e]):0;
    return c.others==='none'?0:null;
  }};
}
// A composition that the name of a flow suggests. It counts only after a person has accepted it.
const names={lithium:'Li',nickel:'Ni',cobalt:'Co',manganese:'Mn',copper:'Cu',aluminium:'Al',aluminum:'Al',iron:'Fe',zinc:'Zn',lead:'Pb',cadmium:'Cd',chromium:'Cr',mercury:'Hg',arsenic:'As',sodium:'Na',potassium:'K',calcium:'Ca',magnesium:'Mg',phosphorus:'P',silver:'Ag',gold:'Au',tin:'Sn',titanium:'Ti',vanadium:'V',barium:'Ba',boron:'B',antimony:'Sb',selenium:'Se',strontium:'Sr',molybdenum:'Mo',
  锂:'Li',镍:'Ni',钴:'Co',锰:'Mn',铜:'Cu',铝:'Al',铁:'Fe',
  'carbon dioxide':'CO2','carbon monoxide':'CO',methane:'CH4','dinitrogen monoxide':'N2O','nitrous oxide':'N2O','sulfur dioxide':'SO2','sulphur dioxide':'SO2',ammonia:'NH3','hydrogen chloride':'HCl','hydrogen fluoride':'HF',oxygen:'O2',nitrogen:'N2',hydrogen:'H2',water:'H2O',二氧化碳:'CO2',甲烷:'CH4',水:'H2O',
  'lithium carbonate':'Li2CO3','lithium hydroxide':'LiOH','lithium chloride':'LiCl','sulfuric acid':'H2SO4','sulphuric acid':'H2SO4','hydrochloric acid':'HCl','sodium hydroxide':'NaOH','sodium carbonate':'Na2CO3','soda ash':'Na2CO3','hydrogen peroxide':'H2O2','nickel sulfate':'NiSO4','cobalt sulfate':'CoSO4','manganese sulfate':'MnSO4',limestone:'CaCO3','calcium carbonate':'CaCO3','sodium sulfate':'Na2SO4','sodium chloride':'NaCl',
  碳酸锂:'Li2CO3',氢氧化锂:'LiOH',硫酸:'H2SO4',盐酸:'HCl',氢氧化钠:'NaOH',碳酸钠:'Na2CO3',双氧水:'H2O2',硫酸镍:'NiSO4',硫酸钴:'CoSO4',硫酸锰:'MnSO4'};
export function suggestion(flow){
  const f=names[String(flow.name||'').toLowerCase().split(/[,(，（]/)[0].replace(/ (?:[ivx]+|ion)$/,'').trim()];
  return f?{formula:f}:null;
}

const sum=(list,f)=>list.reduce((a,x)=>a+f(x),0);
// How often each process runs. Its reference product decides, and by-products come along with it, so a stream that goes round between
// two processes does not make them run twice. "need" is the amount of the product at "node" that belongs to these runs.
function run(engine,b,single){
  const lead=new Map(),out=new Map();
  b.nodes.forEach((n,j)=>{if(n.type!=='Process'||!n.own)return;const main=engine.object('Process',n.process).exchanges?.find(e=>e.isQuantitativeReference)?.flow?.['@id'];if(!lead.has(n.process)||n.process!==b.nodes[0].process&&n.flow===main)lead.set(n.process,j);});
  if(single)return new Map([[b.nodes[0].process,{node:0,need:b.demand,times:b.demand/b.nodes[0].own}]]);
  const free=j=>b.nodes[j].type!=='Process'||lead.get(b.nodes[j].process)===j,d=new Float64Array(b.nodes.length);d[0]=b.demand;
  const x=new Matrix(d.length,b.columns.map((c,j)=>free(j)?new Map([...c].filter(([i])=>free(i))):new Map())).solve(d).x;
  for(const [p,j] of lead)out.set(p,{node:j,need:x[j],times:x[j]/b.nodes[j].own});
  return out;
}
// The balance of a process, or of chosen processes in a product system. The settings are kept in the data set itself, as "balance".
export function balance(engine,{type,id,settings,parameters}){
  engine.fresh();
  const o=engine.store.need(type,id),set={elements:['Li','Ni','Co','Mn'],relative:1,absolute:0,...(settings||o.balance)},list=set.elements||[];
  if(!list.length||list.length>30)throw invalid('Choose 1 to 30 elements');
  for(const e of list)if(e!==water&&!weights[e])throw invalid('"'+e+'" is not a chemical element');
  if(!(set.relative>=0)||!(set.absolute>=0))throw invalid('A tolerance cannot be negative');
  // Matter does not care about allocation or credits: every process runs as it is written, and substituted products do not exist.
  const b=engine.build({target:{type,id},allocation:'NONE',physical:true,...(parameters&&{parameters})}),runs=run(engine,b,type==='Process');
  const root=b.nodes[0].process,chosen=new Set(type==='Process'?[root]:set.processes?.length?set.processes.map(p=>p['@id']):[root]);
  const members=[...runs].filter(([p,r])=>chosen.has(p)&&r.times).map(([process,r])=>({process,name:b.nodes[r.node].name,...r}));
  const missing=[...chosen].filter(p=>!members.some(n=>n.process===p)).map(p=>({id:p,name:engine.object('Process',p)?.name||p}));
  const contents=new Map(),content=flow=>{let c=contents.get(flow['@id']);if(!c)contents.set(flow['@id'],c=contentOf(engine,engine.store.get('Flow',flow['@id'])));return c;};
  // Each flow is counted where it crosses the boundary. A link between two processes inside does not count, whatever its size.
  const rows=new Map(),cross=(flow,input,amount,n)=>{
    const key=flow['@id']+'|'+(input?'in':'out');let r=rows.get(key);
    if(!r){const c=content(flow);rows.set(key,r={key,flow:flow['@id'],name:flow.name,type:flow.flowType,category:flow.category||'',input,amount:0,unit:engine.unitName(flow),of:c.of,mass:c.mass,values:list.map(e=>c.get(e)),processes:[]});}
    r.amount+=amount;if(!r.processes.some(p=>p.id===n.process)&&r.processes.length<20)r.processes.push({id:n.process,name:n.name});
  };
  const used=new Map(),internal=i=>chosen.has(b.nodes[i].process);
  for(const n of members)for(const [i,v] of b.columns[n.node])if(internal(i))used.set(i,(used.get(i)||0)+v*n.need);
  const each=[],between=new Map();
  for(const n of members){
    const own={id:n.process,name:n.name,product:engine.object('Flow',b.nodes[n.node].flow)?.name,residual:list.map(()=>0),gross:list.map(()=>0),unknown:list.map(()=>[])},gross=new Map();
    for(const e of b.amounts(n.process)){
      if(e.e.isAvoidedProduct)continue;
      const c=content(e.flow),amount=e.amount*n.times,input=!!e.e.isInput;
      if(amount)list.forEach((el,k)=>{const v=c.get(el);if(v===null){between.set(e.flow['@id'],e.flow);if(!own.unknown[k].includes(e.flow.name))own.unknown[k].push(e.flow.name);}else{own.residual[k]+=(input?1:-1)*v*amount;own.gross[k]+=Math.abs(v*amount);}});
      const key=e.flow['@id']+'|'+input;let g=gross.get(key);if(!g)gross.set(key,g={flow:e.flow,input,amount:0});g.amount+=amount;
    }
    for(const g of gross.values()){
      let amount=g.amount;const waste=g.flow.flowType==='WASTE_FLOW';
      if(g.flow.flowType!=='ELEMENTARY_FLOW'){
        if(waste===g.input){const i=b.nodes.findIndex(x=>x.process===n.process&&x.flow===g.flow['@id']);if(i>=0)amount-=used.get(i)||0;}
        else for(const [i,v] of b.columns[n.node])if(internal(i)&&b.nodes[i].flow===g.flow['@id'])amount-=v*n.need;
      }
      // Fewer by-products than the processes inside need: the rest has to come from outside.
      if(Math.abs(amount)>1e-10*Math.abs(g.amount))cross(g.flow,g.amount<0||amount>0?g.input:!g.input,g.amount<0||amount>0?amount:-amount,n);
    }
    each.push(own);
  }
  const stock=(set.stock||[]).map(s=>{
    const flow=engine.object('Flow',s.flow?.['@id']);if(!flow)throw invalid('A flow in the stock is not in this database');
    if(!Number.isFinite(s.amount))throw invalid('The change of stock of "'+flow.name+'" needs a number');
    const c=content(flow),amount=s.amount*engine.toReference(flow,s.flowProperty?.['@id'],s.unit?.['@id']);
    return {flow:flow['@id'],name:flow.name,amount,unit:engine.unitName(flow),of:c.of,mass:c.mass,values:list.map(e=>c.get(e)),process:s.process?.['@id']||root};
  });
  for(const s of stock){const own=each.find(p=>p.id===s.process);if(own)list.forEach((e,k)=>{const v=s.values[k];if(v===null)own.unknown[k].push(s.name);else{own.residual[k]-=v*s.amount;own.gross[k]+=Math.abs(v*s.amount);}});}
  const all=[...rows.values()].sort((a,z)=>z.input-a.input||a.name.localeCompare(z.name)),ins=all.filter(r=>r.input),outs=all.filter(r=>!r.input);
  // The recovery rate has its own numerator and denominator. A closed balance says nothing about it.
  const rate=set.recovery||{},to=new Set(rate.to||outs.filter(r=>r.type==='PRODUCT_FLOW').map(r=>r.flow)),from=new Set(rate.from||ins.map(r=>r.flow));
  const verdict=(residual,scale,gross,unknown)=>unknown?'unknown':!gross?'absent':Math.abs(residual)<=Math.max(set.absolute,scale*set.relative/100,gross*1e-12)?'closed':'open';
  const result=list.map((element,k)=>{
    const total=l=>sum(l,r=>r.values[k]===null?0:r.values[k]*r.amount),unknown=[...new Set([...all,...stock].filter(r=>r.values[k]===null&&r.amount).map(r=>r.name))];
    const input=total(ins),output=total(outs),stored=total(stock),residual=input-output-stored,gross=sum([...all,...stock],r=>Math.abs((r.values[k]||0)*r.amount));
    const top=outs.filter(r=>to.has(r.flow)),base=ins.filter(r=>from.has(r.flow)),blind=[...top,...base].some(r=>r.values[k]===null),den=total(base);
    return {element,input,output,stock:stored,residual,relative:input?residual/input:null,status:verdict(residual,Math.abs(input),gross,unknown.length),unknown,recovery:blind||!(den>0)?null:total(top)/den,recovered:total(top),available:den};
  });
  return {target:{type,id,name:o.name},demand:b.demand,unit:b.unit,product:b.reference.name,elements:result,
    flows:all.map(r=>({...r,mass:r.mass===null?null:r.mass*r.amount,values:r.values.map(v=>v===null?null:v*r.amount),shares:r.values.map(v=>v===null||!r.mass?null:v/r.mass),recovery:r.input?from.has(r.flow):to.has(r.flow),...(r.of==='unknown'&&{suggested:suggestion(engine.object('Flow',r.flow))})})),
    stock:stock.map(r=>({...r,values:r.values.map(v=>v===null?null:v*r.amount)})),
    processes:each.map(p=>({id:p.id,name:p.name,product:p.product,residual:p.residual,share:p.residual.map((v,k)=>p.gross[k]?2*v/p.gross[k]:0),status:p.residual.map((v,k)=>verdict(v,p.gross[k]/2,p.gross[k],p.unknown[k].length)),unknown:p.unknown})).sort((a,z)=>Math.max(...z.residual.map(Math.abs))-Math.max(...a.residual.map(Math.abs))),
    between:[...between.values()].filter(f=>!all.some(r=>r.flow===f['@id'])).map(f=>({flow:f['@id'],name:f.name,of:'unknown',suggested:suggestion(f)})),
    chain:type==='Process'?[]:[...new Map(b.nodes.map((n,j)=>[n.process,{id:n.process,name:n.name,type:n.type,location:n.location}])).values()].filter(n=>n.type==='Process').slice(0,2000),
    missing,settings:set,warnings:b.warnings.list().filter(w=>['formula','missing-flow','zero-output'].includes(w.code))};
}
