// Compares simulations with openLCA's library on random models and on given files:
//   node test/dynamics/compare.mjs <folder with olca-sd and what it needs> <number of random models> [files…]
import {execFileSync} from 'node:child_process';import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {readXmile,writeXmile} from '../../src/core/xmile.mjs';import {simulate} from '../../src/core/dynamics.mjs';import {key} from '../../src/core/equation.mjs';
const [lib,count,...given]=process.argv.slice(2),dir=mkdtempSync(path.join(tmpdir(),'sd-')),files=[...given];
// openLCA 2.7.1 does not know letters outside of English and reads NOT differently. PLAIN=1 leaves both out.
const plain=!!process.env.PLAIN;
let seed=7;const r=()=>{seed=seed+0x6d2b79f5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;},pick=l=>l[Math.floor(r()*l.length)],
  num=()=>String(+(r()*(r()<.2?100:3)).toFixed(3));
const D={d2:['a','b'],d3:['x','y','z']},size={d2:2,d3:3};
// shape: list of dimensions an expression has; [] is a number.
function expr(vars,shape,deep){
  const same=vars.filter(v=>!v.table&&String(v.shape)===String(shape)),scalar=()=>expr(vars,[],deep-1),own=()=>expr(vars,shape,deep-1);
  if(deep<=0||r()<.15){if(same.length&&r()<.8){const v=pick(same);return r()<.3?v.name.toUpperCase().replace(/ /g,'_'):'"'+v.name+'"';}return shape.length?'('+(same.length?pick(same).name.replace(/ /g,'_'):num())+')':pick([num(),num(),'TIME','DT','PI','STOPTIME'])}
  const k=r();
  if(k<.3)return own()+pick([' + ',' - ','+'])+own();if(k<.42)return own()+' * '+own();if(k<.5)return own()+' / (1.5 + ABS('+scalar()+'))';
  if(k<.56)return '-'+own();if(k<.6)return '('+own()+')';if(k<.64)return pick(['ABS','SIN','COS','INT','ARCTAN'])+'('+own()+')';if(k<.67)return own()+' MOD 7.5';
  if(shape.length)return own();
  if(k<.72)return 'IF '+scalar()+pick([' > ',' < ',' >= ',' <> ',' = '])+scalar()+pick(plain?[' ']:[' ',' AND NOT 0 = 1 ',' OR 1 = 2 '])+'THEN '+scalar()+' ELSE '+scalar();
  if(k<.77)return pick(['MAX','MIN','SUM'])+'('+scalar()+', '+scalar()+')';if(k<.8)return '-'+num()+pick(['^2','**2','^-1','^2^0.5']);
  const arrays=vars.filter(v=>v.shape?.length&&!v.table);
  if(k<.86&&arrays.length)return pick(['SUM','MAX','MIN'])+'('+pick(arrays).name.replace(/ /g,'_')+')';
  if(k<.93&&arrays.length){const v=pick(arrays);return v.name.replace(/ /g,'_')+'['+v.shape.map(d=>r()<.5?pick(D[d]):1+Math.floor(r()*size[d])).join(', ')+']';}
  if(k<.96&&same.length)return 'INIT('+pick(same).name.replace(/ /g,'_')+')';
  return 'EXP(-ABS('+scalar()+'))';
}
const table=()=>{const n=2+Math.floor(r()*4);let x=r()*3;return {type:pick(['continuous','extrapolate','discrete']),x:Array.from({length:n},()=>+(x+=r()*3+.1).toFixed(3)),y:Array.from({length:n},()=>+(r()*9).toFixed(3))};};
const places=s=>s.reduce((l,d)=>l.flatMap(p=>D[d].map(e=>[...p,e])),[[]]);
for(let m=0;m<+count;m++){
  const vars=[],o={name:'Random '+m,time:{start:+(r()*3).toFixed(1),stop:0,step:pick([1,.25,.1,.5,.3]),unit:'a'},dimensions:Object.entries(D).map(([name,elements])=>({name,elements})),variables:[]};o.time.stop=+(o.time.start+3+r()*8).toFixed(1);
  const stocks=1+Math.floor(r()*3),others=3+Math.floor(r()*7),shapes=[[],[],[],['d2'],['d3'],['d3','d2'],['d2','d2']];
  const define=(name,kind,shape)=>{
    const v={name,kind};let scalarOnly=false;const form=r();
    if(!shape.length){v.equation=expr(vars,[],3);if(form<.2)v.table=table();}
    // openLCA leaves the last columns empty when one equation stands for all elements and there are more columns than rows.
    else if(form<.45&&String(shape)!=='d2,d3'){v.dimensions=shape;v.equation=r()<.5?expr(vars,[],2):expr(vars,shape,2);}
    else{v.dimensions=shape;v.elements=places(shape).map((p,i)=>({at:p.map((e,k)=>r()<.2?D[shape[k]].indexOf(e)+1:e).join(', '),equation:expr(vars,[],2),...(r()<.15&&{table:table()}),...(r()<.15&&{nonNegative:true})}));}
    if(r()<.15)v.nonNegative=true;vars.push({name,shape});o.variables.push(v);return v;
  };
  for(let i=0;i<stocks;i++)define('Stock '+i,'stock',pick(shapes));
  for(let i=0;i<others;i++)define(pick(plain?['aux ','x_']:['aux ','Höhe ','变量 '])+i,'aux',pick(shapes));
  for(const s of o.variables.filter(v=>v.kind==='stock')){const own=s.dimensions||[];s.inflows=[];s.outflows=[];
    for(let i=0;i<1+Math.floor(r()*2);i++){const shape=own.length===1&&r()<.4?pick([[own[0]==='d2'?'d3':'d2',own[0]],own]):own.length?own:pick(shapes),f=define('flow '+o.variables.length,'flow',shape);(r()<.6?s.inflows:s.outflows).push(f.name);}}
  const f=path.join(dir,m+'.xmile');writeFileSync(f,writeXmile(o));files.push(f);
}
const java=(cls)=>execFileSync('java',['-cp',cls,path.join(import.meta.dirname,'Dynamics.java'),...files],{encoding:'utf8',maxBuffer:1e9,stdio:['ignore','pipe','ignore']});
const out=java(lib),blocks=out.split(/^FILE /m).slice(1);let same=0,values=0,worst=0,both=0,rough=0;const bad=[];
for(const b of blocks){
  const [file,...lines]=b.trimEnd().split('\n');let ours,error,model;
  try{model=readXmile(readFileSync(file,'utf8')).object;ours=simulate(null,null,model);}catch(e){if(!e.statusCode)throw e;error=e.message;}
  const theirs=lines[0].startsWith('ERROR')?lines[0]:null;
  if(theirs||error){if(theirs&&error)both++;else bad.push([file,'only '+(error?'ours: '+error:'theirs: '+theirs)]);continue;}
  // Some random models magnify rounding, such as the remainder of a very large number. A time step longer by 1e-13 shows which.
  let shaken;const unsteady=(v,at,gap)=>{shaken??=simulate(null,null,{...model,time:{...model.time,step:model.time.step*(1+1e-13)}});const n=v.series?.length||1,x=shaken.variables.find(w=>w.name===v.name),y=(x.series||[x])[at%n].values[Math.floor(at/n)];return Math.abs(y-(v.series||[v])[at%n].values[Math.floor(at/n)])>gap/1000;};
  let ok=+lines[0].slice(6)===ours.time.length;if(!ok)bad.push([file,'steps '+lines[0]+' / '+ours.time.length]);
  for(const l of lines.slice(1)){
    const [n,t]=l.split('\t'),v=ours.variables.find(v=>key(v.name)===n);if(!v||v.table)continue;const mine=ours.time.flatMap((_,i)=>(v.series||[v]).map(s=>s.values[i])),them=t.split(' ').map(x=>x==='-'||/NaN|Inf/.test(x)?null:+x);
    const at=mine.findIndex((x,i)=>{if(x===null||them[i]===null)return x!==them[i];values++;const d=Math.abs(x-them[i])/Math.max(Math.abs(x),Math.abs(them[i]),1e-9);worst=Math.max(worst,d<1e-9?d:0);return !(d<1e-9);});
    if(at>=0&&mine.length===them.length&&mine[at]!==null&&them[at]!==null&&unsteady(v,at,Math.abs(mine[at]-them[at]))){ok=false;rough++;break;}
    if(at>=0||mine.length!==them.length){ok=false;bad.push([file,n+' at '+at+': '+mine[at]+' / '+them[at]+' ('+mine.length+'/'+them.length+')']);break;}
  }
  if(ok)same++;
}
console.log({files:blocks.length,same,magnifyRounding:rough,bothRefuse:both,differ:bad.length,values,worst});for(const b of bad.slice(0,15))console.log(b.join('  '));
if(!process.env.KEEP)rmSync(dir,{recursive:true});process.exitCode=bad.length?1:0;
