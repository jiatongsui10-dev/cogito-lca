import {invalid} from './errors.mjs';

// The formula language of openLCA: same functions, operators and order of evaluation. A power binds from left to right and a sign
// binds before it, so -2^2 is 4 and 2^3^2 is 64. As an extra, "," may separate arguments as well as ";".
const whole=a=>Math.max(-2147483648,Math.min(2147483647,Math.trunc(a)))+0,total=a=>a.reduce((s,v)=>s+v,0),mean=(...a)=>a.length?total(a)/a.length:0;
const functions={
  abs:Math.abs,sqrt:Math.sqrt,sqr:a=>a*a,exp:Math.exp,ln:Math.log,log:Math.log10,lg:Math.log10,log10:Math.log10,
  sin:Math.sin,cos:Math.cos,tan:Math.tan,cot:a=>1/Math.tan(a),cotan:a=>1/Math.tan(a),asin:Math.asin,arcsin:Math.asin,acos:Math.acos,arccos:Math.acos,atan:Math.atan,arctan:Math.atan,
  sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh,floor:Math.floor,ceil:Math.ceil,round:Math.round,int:whole,trunc:whole,frac:a=>a-whole(a),
  min:(...a)=>a.length?Math.min(...a):0,max:(...a)=>a.length?Math.max(...a):0,sum:(...a)=>total(a),avg:mean,mean,
  pow:Math.pow,power:Math.pow,ipow:(a,b)=>a**whole(b),ipower:(a,b)=>a**whole(b),random:()=>Math.random(),rand:()=>Math.random(),
  and:(...a)=>+a.every(Boolean),or:(...a)=>+a.some(Boolean),not:(...a)=>a.length?+!a[0]:0,pi:()=>Math.PI,e:()=>Math.E,true:()=>1,false:()=>0
};
const count={pow:2,power:2,ipow:2,ipower:2,random:0,rand:0,pi:0,e:0,true:0,false:0},any=new Set(['min','max','sum','avg','mean','and','or','not']);
const choice=new Set(['if','iff','iif']),words=new Set(['mod','div','xor']);
const constants={pi:Math.PI,e:Math.E,true:1,false:0};
const token=/\s*(?:(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([\p{L}_$][\p{L}\p{N}_$]*)|(&&|\|\||<=|>=|<>|!=|==|[-+*/^()<>=;,&|]))/iuy;

function tokens(text){
  const list=[];token.lastIndex=0;
  const source=text.trimEnd();
  while(token.lastIndex<source.length){
    const at=token.lastIndex,m=token.exec(source);
    if(!m)throw invalid('Cannot read formula "'+text+'" at position '+(at+1));
    list.push(m[1]!==undefined?{n:+m[1]}:m[2]===undefined?{op:m[3]==='&&'?'&':m[3]==='||'?'|':m[3]}:words.has(m[2].toLowerCase())?{op:m[2].toLowerCase()}:{id:m[2]});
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
  // Weakest first: or, xor, and, comparisons, sums, products, powers, signs.
  const levels=[['|'],['xor'],['&'],['<','>','<=','>=','=','==','<>','!='],['+','-'],['*','/','div','mod'],['^']];
  function level(k=0){
    if(k===levels.length)return unary();
    let a=level(k+1);
    while(is(...levels[k])){const op=list[i++].op;a={op,a,b:level(k+1)};}
    return a;
  }
  function unary(){
    if(++depth>200)throw invalid('Formula is nested too deeply');
    try{
      if(is('-')){i++;return {op:'neg',a:is('-','+')?unary():atom()};}
      if(is('+')){i++;return is('-','+')?unary():atom();}
      return atom();
    }finally{depth--;}
  }
  function atom(){
    const t=list[i++];
    if(!t)throw invalid('Formula "'+text+'" is incomplete');
    if(t.n!==undefined)return t;
    if(t.id!==undefined){
      if(!is('('))return {id:t.id.toLowerCase(),name:t.id};
      i++;const args=[];
      if(!is(')')){args.push(level());const by=is(';')?';':',';while(is(by)){i++;args.push(level());}}
      expect(')');
      const fn=t.id.toLowerCase();
      if(choice.has(fn)){if(args.length!==3)throw invalid(fn+'() needs a condition and two values');return {fn:'if',args};}
      if(!Object.hasOwn(functions,fn))throw invalid('Unknown function "'+t.id+'"');
      const need=count[fn]??1;
      if(!any.has(fn)&&args.length!==need)throw invalid(fn+'() needs '+(need?need+' value'+(need>1?'s':''):'no value'));
      return {fn,args};
    }
    if(t.op==='('){const a=level();expect(')');return a;}
    throw invalid('Formula "'+text+'" has an unexpected "'+t.op+'"');
  }
  const tree=level();
  if(i<list.length)throw invalid('Formula "'+text+'" has unexpected text after the end');
  if(parsed.size>20000)parsed.clear();
  parsed.set(text,tree);
  return tree;
}

function run(t,look){
  if(t.n!==undefined)return t.n;
  if(t.id!==undefined)return look(t.id,t.name);
  if(t.fn==='random'||t.fn==='rand')return look.random();
  if(t.fn)return t.fn==='if'?(run(t.args[0],look)?run(t.args[1],look):run(t.args[2],look)):functions[t.fn](...t.args.map(a=>run(a,look)));
  const a=run(t.a,look);
  if(t.op==='neg')return -a;
  const b=run(t.b,look);
  switch(t.op){
    case '+':return a+b;case '-':return a-b;case '*':return a*b;case '/':return a/b;case '^':return a**b;case 'mod':return a%b;case 'div':return Math.trunc(Math.round(a)/Math.round(b));
    case '&':return +!!(a&&b);case '|':return +!!(a||b);case 'xor':return +(!!a!==!!b);
    case '<':return +(a<b);case '>':return +(a>b);case '<=':return +(a<=b);case '>=':return +(a>=b);
    case '=':case '==':return +(a===b);default:return +(a!==b);
  }
}

// A scope of named values and formulas. Names ignore case, inner scopes win, and formulas are resolved on demand.
// random is the source of random numbers of the formulas in it. Without one the source of the outer scope counts.
export function scope(parameters=[],parent=null,overrides={},random=parent?.look.random||Math.random){
  const defs=new Map(),done=new Map(),busy=new Set(),used=new Set();look.random=random;
  for(const p of parameters)if(p?.name)defs.set(p.name.toLowerCase(),p);
  const fixed=new Map(Object.entries(overrides).map(([k,v])=>[k.toLowerCase(),v]));
  function look(key,name=key){
    if(done.has(key))return done.get(key);
    if(!defs.has(key)&&fixed.has(key)){used.add(key);return fixed.get(key);}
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
  // A replaced value is known here if a parameter has this name, or if a formula has asked for it.
  return {look,has:key=>defs.has(key.toLowerCase()),known:key=>defs.has(key)||used.has(key),evaluate(text){
    const value=run(parse(text),look);
    if(!Number.isFinite(value))throw invalid('Formula "'+text+'" has no finite value');
    return value;
  }};
}
