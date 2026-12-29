import {invalid} from './errors.mjs';

// openLCA-style formulas: numbers, names, + - * / ^, comparisons, and functions with ; or , between arguments.
const functions={
  abs:Math.abs,sqrt:Math.sqrt,exp:Math.exp,ln:Math.log,log:Math.log10,log10:Math.log10,sin:Math.sin,cos:Math.cos,tan:Math.tan,
  floor:Math.floor,ceil:Math.ceil,round:Math.round,min:Math.min,max:Math.max,sum:(...a)=>a.reduce((s,v)=>s+v,0),
  avg:(...a)=>a.reduce((s,v)=>s+v,0)/a.length,pow:Math.pow,and:(...a)=>+a.every(Boolean),or:(...a)=>+a.some(Boolean),not:a=>+!a
};
const constants={pi:Math.PI,e:Math.E,true:1,false:0};
const token=/\s*(?:(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([\p{L}_][\p{L}\p{N}_]*)|(<=|>=|<>|!=|==|[-+*/^()<>=;,]))/iuy;

function tokens(text){
  const list=[];token.lastIndex=0;
  const source=text.trimEnd();
  while(token.lastIndex<source.length){
    const at=token.lastIndex,m=token.exec(source);
    if(!m)throw invalid('Cannot read formula "'+text+'" at position '+(at+1));
    list.push(m[1]!==undefined?{n:+m[1]}:m[2]!==undefined?{id:m[2]}:{op:m[3]});
  }
  return list;
}

const parsed=new Map();
export function parse(text){
  if(parsed.has(text))return parsed.get(text);
  if(text.length>4000)throw invalid('Formula is too long');
  const list=tokens(text);let i=0,depth=0;
  const is=(...ops)=>list[i]?.op&&ops.includes(list[i].op);
  const expect=op=>{if(!is(op))throw invalid('Formula "'+text+'" is missing "'+op+'"');i++;};
  function compare(){
    let a=sum();
    while(is('<','>','<=','>=','=','==','<>','!=')){const op=list[i++].op;a={op,a,b:sum()};}
    return a;
  }
  function sum(){let a=product();while(is('+','-')){const op=list[i++].op;a={op,a,b:product()};}return a;}
  function product(){let a=unary();while(is('*','/')){const op=list[i++].op;a={op,a,b:unary()};}return a;}
  function unary(){
    if(++depth>200)throw invalid('Formula is nested too deeply');
    try{
      if(is('-')){i++;return {op:'neg',a:unary()};}
      if(is('+')){i++;return unary();}
      const a=atom();
      if(is('^')){i++;return {op:'^',a,b:unary()};}
      return a;
    }finally{depth--;}
  }
  function atom(){
    const t=list[i++];
    if(!t)throw invalid('Formula "'+text+'" is incomplete');
    if(t.n!==undefined)return t;
    if(t.id!==undefined){
      if(!is('('))return {id:t.id.toLowerCase(),name:t.id};
      i++;const args=[];
      if(!is(')')){args.push(compare());while(is(';',',')){i++;args.push(compare());}}
      expect(')');
      const fn=t.id.toLowerCase();
      if(fn==='if'){if(args.length!==3)throw invalid('if() needs a condition and two values');}
      else if(!Object.hasOwn(functions,fn))throw invalid('Unknown function "'+t.id+'"');
      return {fn,args};
    }
    if(t.op==='('){const a=compare();expect(')');return a;}
    throw invalid('Formula "'+text+'" has an unexpected "'+t.op+'"');
  }
  const tree=compare();
  if(i<list.length)throw invalid('Formula "'+text+'" has unexpected text after the end');
  if(parsed.size>20000)parsed.clear();
  parsed.set(text,tree);
  return tree;
}

function run(t,look){
  if(t.n!==undefined)return t.n;
  if(t.id!==undefined)return look(t.id,t.name);
  if(t.fn)return t.fn==='if'?(run(t.args[0],look)?run(t.args[1],look):run(t.args[2],look)):functions[t.fn](...t.args.map(a=>run(a,look)));
  const a=run(t.a,look);
  if(t.op==='neg')return -a;
  const b=run(t.b,look);
  switch(t.op){
    case '+':return a+b;case '-':return a-b;case '*':return a*b;case '/':return a/b;case '^':return a**b;
    case '<':return +(a<b);case '>':return +(a>b);case '<=':return +(a<=b);case '>=':return +(a>=b);
    case '=':case '==':return +(a===b);default:return +(a!==b);
  }
}

// A scope of named values and formulas. Names ignore case, inner scopes win, and formulas are resolved on demand.
export function scope(parameters=[],parent=null,overrides={}){
  const defs=new Map(),done=new Map(),busy=new Set();
  for(const p of parameters)if(p?.name)defs.set(p.name.toLowerCase(),p);
  const fixed=new Map(Object.entries(overrides).map(([k,v])=>[k.toLowerCase(),v]));
  function look(key,name=key){
    if(done.has(key))return done.get(key);
    if(!defs.has(key)){
      if(parent)return parent.look(key,name);
      if(Object.hasOwn(constants,key))return constants[key];
      throw invalid('Unknown parameter "'+name+'"');
    }
    if(busy.has(key))throw invalid('Parameter "'+name+'" refers to itself');
    busy.add(key);
    try{
      const p=defs.get(key);
      const value=fixed.has(key)?fixed.get(key):p.isInputParameter===false&&p.formula?run(parse(p.formula),look):p.value;
      if(!Number.isFinite(value))throw invalid('Parameter "'+name+'" has no valid value');
      done.set(key,value);
      return value;
    }finally{busy.delete(key);}
  }
  return {look,has:key=>defs.has(key.toLowerCase()),evaluate(text){
    const value=run(parse(text),look);
    if(!Number.isFinite(value))throw invalid('Formula "'+text+'" has no finite value');
    return value;
  }};
}
