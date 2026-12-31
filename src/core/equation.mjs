import {invalid} from './errors.mjs';

// The equation language of system dynamics models (XMILE), as openLCA reads it. A value is a number, an array of numbers or nothing.
export const label=name=>{let s=String(name??'').trim();if(s.length>1&&s.startsWith('"')&&s.endsWith('"'))s=s.slice(1,-1);return s.replace(/(?:[\p{Zs}\u2028\u2029]|\\n)+/gu,' ');};
export const key=name=>label(name).replace(/ /g,'_').toLowerCase();
const shown=v=>v===null?'nothing':typeof v==='number'?String(v):v.look?'a table':'an array';

export class Arr{
  constructor(dims,v){this.dims=dims;this.v=v||new Array(dims.reduce((n,d)=>n*d.keys.length,1)).fill(null);}
  get shape(){return this.dims.map(d=>d.keys.length);}
}
export const dimension=(name,elements)=>({name:label(name),key:key(name),elements:elements.map(label),keys:elements.map(key)});
export const sameDims=(a,b)=>a.length===b.length&&a.every((d,i)=>d.key===b[i].key&&d.keys.length===b[i].keys.length&&d.keys.every((k,j)=>k===b[i].keys[j]));
// The names of the elements of an array, in the order of its values.
export const places=dims=>dims.reduce((list,d)=>list.flatMap(p=>d.elements.map(e=>[...p,e])),[[]]);
// The positions that a list of subscripts selects, and the dimensions that are left.
export function selected(dims,subs){
  if(subs.length>dims.length)throw invalid('An array has '+dims.length+' dimensions, not '+subs.length);
  let list=[0];const left=[];
  dims.forEach((d,i)=>{
    const s=subs[i],n=d.keys.length;let own;
    if(s===undefined||s==='*'||typeof s==='string'&&key(s)===d.key&&!d.keys.includes(d.key)){left.push(d);own=[...Array(n).keys()];}
    else{const at=typeof s==='number'?s-1:d.keys.indexOf(key(s));if(!(at>=0&&at<n))throw invalid('Dimension "'+d.name+'" has no element '+s);own=[at];}
    list=list.flatMap(x=>own.map(o=>x*n+o));
  });
  return {at:list,left};
}
export const subscripts=text=>String(text??'').split(',').map(s=>s.trim()).map(s=>/^\d+$/.test(s)?+s:s);

// ---- Reading
const token=/\s+|\{[^]*?\}|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|("[^]+?"|[A-Za-z_$\u00a1-\ufffd][A-Za-z_$\u00a1-\ufffd\d]*)|(\*\*|==|!=|<>|>=|<=|[-+*/^%!&|=<>()[\],])/y;
const words={mod:'%',not:'!',and:'&',or:'|',if:'if',then:'then',else:'else'},signs={'**':'^','==':'=','!=':'<>'};
export function tokens(text){
  const list=[];token.lastIndex=0;
  while(token.lastIndex<text.length){
    const at=token.lastIndex,m=token.exec(text);
    if(!m)throw invalid(text[at]==='"'?'A closing quote is missing':text[at]==='{'?'The end of a comment is missing':'"'+[...text.slice(at)][0]+'" cannot stand here');
    if(m[1])list.push({type:'number',value:+m[1],text:m[0],at});
    else if(m[2]){const w=words[m[2].toLowerCase()];list.push(w?{type:w,text:m[0],at}:{type:'name',text:m[0],at});}
    else if(m[3])list.push({type:signs[m[3]]||m[3],text:m[0],at});
  }
  return list;
}
const binary={'^':[12,12],'*':[9,10],'/':[9,10],'%':[9,10],'+':[8,9],'-':[8,9],'>':[7,8],'>=':[7,8],'<':[7,8],'<=':[7,8],'=':[6,7],'<>':[6,7],'&':[5,6],'|':[4,5]};
export function parse(text){
  const list=tokens(String(text));let i=0,depth=0;
  const stop=()=>{throw invalid(list[i]?'"'+list[i].text+'" cannot stand here':'The equation is not complete');},take=t=>{if(list[i]?.type!==t)stop();return list[i++];},is=t=>list[i]?.type===t;
  const several=(read,end)=>{const out=[];if(is(end)){i++;return out;}for(;;){out.push(read());if(is(',')){i++;continue;}take(end);return out;}};
  function first(){
    const t=list[i];if(!t)stop();i++;
    if(t.type==='number')return {op:'number',value:t.value};
    if(t.type==='('){const e=read(0);take(')');return {op:'group',a:e};}
    if(t.type==='+')return read(11);if(t.type==='-')return {op:'neg',a:read(11)};if(t.type==='!')return {op:'not',a:read(10)};
    if(t.type==='if'){const a=read(0);take('then');const b=read(0);take('else');return {op:'if',a,b,c:read(3)};}
    // MOD stands between two values, but some programs also write it as a function.
    if(t.type==='%'&&/^mod$/i.test(t.text)&&is('(')){i++;return {op:'call',name:'MOD',args:several(()=>read(0),')')};}
    if(t.type!=='name'){i--;stop();}
    if(is('(')){i++;return {op:'call',name:t.text,args:several(()=>read(0),')')};}
    if(is('[')){i++;if(is(']'))stop();return {op:'at',name:t.text,subs:several(()=>{if(is('number')){const n=list[i++].value;if(!Number.isInteger(n)||n<1)throw invalid('The number of an element must be 1 or more');return n;}return take('name').text;},']')};}
    return {op:'name',name:t.text};
  }
  function read(min){
    if(++depth>400)throw invalid('This equation is too long');
    let a=first();
    for(;;){const b=binary[list[i]?.type];if(!b||b[0]<min)break;const op=list[i++].type;a={op,a,b:read(b[1])};}
    depth--;return a;
  }
  if(!list.length)stop();const e=read(0);if(i<list.length)stop();return e;
}
const cache=new Map();
export function equation(text){let e=cache.get(text);if(!e){e=parse(text);if(cache.size>20000)cache.clear();cache.set(text,e);}return e;}
export const constants=['inf','pi','dt','starttime','stoptime','time'];
// Names of the variables and functions in an equation.
export function names(e,out={variables:new Set(),functions:new Set()}){
  if(e.op==='name'||e.op==='at'){const k=key(e.name);if(!constants.includes(k)&&k!=='self')out.variables.add(k);}
  if(e.op==='call')out.functions.add(key(e.name));
  for(const x of [e.a,e.b,e.c,...e.args||[]])if(x)names(x,out);
  return out;
}
// Writes a name so that the equation reads it as one name.
export const quoted=name=>{const k=key(name);return /^[a-z_$\u00a1-\ufffd][a-z_$\u00a1-\ufffd\d]*$/.test(k)&&!words[k]?label(name).replace(/ /g,'_'):'"'+label(name)+'"';};
export function renamed(text,from,to){
  let list;try{list=tokens(text);}catch{return text;}
  let out='',end=0,inside=false;
  for(const t of list){
    if(t.type==='[')inside=true;if(t.type===']')inside=false;
    if(t.type==='name'&&!inside&&key(t.text)===key(from)){out+=text.slice(end,t.at)+quoted(to);end=t.at+t.text.length;}
  }
  return out+text.slice(end);
}

// ---- Calculating
function each(v,f,what){
  if(typeof v==='number')return f(v);
  if(v instanceof Arr)return new Arr(v.dims,v.v.map(x=>each(x,f,what)));
  throw invalid(what+' cannot use '+shown(v));
}
function both(a,b,f,what,empty){
  if(typeof a==='number'&&typeof b==='number')return f(a,b);
  if(a===null&&empty?.left)return b;if(b===null&&empty)return a;
  if(a instanceof Arr&&b instanceof Arr){
    if(String(a.shape)!==String(b.shape))throw invalid('Two arrays have different sizes: '+a.shape.join(' × ')+' and '+b.shape.join(' × '));
    return new Arr(a.dims,a.v.map((x,i)=>both(x,b.v[i],f,what,empty)));
  }
  if(a instanceof Arr&&typeof b==='number')return new Arr(a.dims,a.v.map(x=>both(x,b,f,what,empty)));
  if(b instanceof Arr&&typeof a==='number')return new Arr(b.dims,b.v.map(x=>both(a,x,f,what,empty)));
  throw invalid('"'+what+'" cannot use '+shown(a)+' and '+shown(b));
}
export const add=(a,b)=>both(a,b,(x,y)=>x+y,'+',{left:true}),sub=(a,b)=>both(a,b,(x,y)=>x-y,'-',{}),mul=(a,b)=>both(a,b,(x,y)=>x*y,'*',{left:true}),least=v=>v===null?null:v instanceof Arr?new Arr(v.dims,v.v.map(least)):each(v,x=>x>=0?x:0,'A limit at zero');
const div=(a,b)=>both(a,b,(x,y)=>{if(y===0)throw invalid('Division by zero');return x/y;},'/');
const mod=(a,b)=>{if(b instanceof Arr)throw invalid('"MOD" cannot use '+shown(a)+' and '+shown(b));return both(a,b,(x,y)=>{if(y===0)throw invalid('Division by zero');return x%y;},'MOD');};
const pow=(a,b)=>{if(typeof a!=='number'||typeof b!=='number')throw invalid('"^" cannot use '+shown(a)+' and '+shown(b));return a**b;};
function equal(a,b){
  if(typeof a==='number'&&typeof b==='number')return a===b;if(a===null&&b===null)return true;
  if(a instanceof Arr&&b instanceof Arr)return String(a.shape)===String(b.shape)&&a.v.every((x,i)=>equal(x,b.v[i]));
  if(a instanceof Arr&&typeof b==='number')return a.v.every(x=>equal(x,b));if(b instanceof Arr&&typeof a==='number')return b.v.every(x=>equal(a,x));
  return false;
}
const num=(v,what)=>{if(typeof v!=='number')throw invalid('"'+what+'" needs a number, not '+shown(v));return v;};
export const total=v=>v instanceof Arr?v.v.reduce((s,x)=>s+(x===null?0:total(x)),0):num(v,'SUM');
const gauss=r=>{let u;do u=r();while(!u);return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*r());};
const positive=(x,name)=>{if(!(x>0))throw invalid(name+' needs a number above 0');return x;};
const extreme=(name,f,start)=>args=>{
  if(args.length===1)return args[0] instanceof Arr?args[0].v.reduce((m,x)=>f(m,num(x,name)),start):num(args[0],name);
  return args.reduce((m,x)=>f(m,num(x,name)),start);
};
const one=(name,f)=>Object.assign(a=>each(a[0],f,name),{n:1});
const limited=(name,f)=>one(name,x=>{if(x<-1||x>1)throw invalid(name+' needs a number from -1 to 1');return f(x);});
export const functions={
  abs:one('ABS',Math.abs),sqrt:one('SQRT',x=>{if(x<0)throw invalid('SQRT needs a number of 0 or more');return Math.sqrt(x);}),sin:one('SIN',Math.sin),cos:one('COS',Math.cos),tan:one('TAN',Math.tan),exp:one('EXP',Math.exp),int:one('INT',Math.floor),
  ln:one('LN',x=>Math.log(positive(x,'LN'))),log10:one('LOG10',x=>Math.log10(positive(x,'LOG10'))),arccos:limited('ARCCOS',Math.acos),arcsin:limited('ARCSIN',Math.asin),arctan:one('ARCTAN',Math.atan),
  max:extreme('MAX',Math.max,-Infinity),min:extreme('MIN',Math.min,Infinity),sum:a=>a.length===1?a[0] instanceof Arr?total(a[0]):a[0]:a.reduce(add),mod:Object.assign(a=>mod(a[0],a[1]),{n:2}),
  random:Object.assign(([a,b],r)=>{if(!(num(a,'RANDOM')<num(b,'RANDOM')))throw invalid('The first limit of RANDOM must be below the second');return a+(b-a)*r();},{n:2,random:true}),
  normal:Object.assign(([m,s],r)=>num(m,'NORMAL')+positive(num(s,'NORMAL'),'NORMAL')*gauss(r),{n:2,random:true}),
  lognormal:Object.assign(([m,s],r)=>{const v=Math.log(1+(num(s,'LOGNORMAL')/positive(num(m,'LOGNORMAL'),'LOGNORMAL'))**2);return Math.exp(Math.log(m)-v/2+Math.sqrt(v)*gauss(r));},{n:2,random:true}),
  exprnd:Object.assign(([m],r)=>-positive(num(m,'EXPRND'),'EXPRND')*Math.log(1-r()),{n:1,random:true}),
  poisson:Object.assign(([m],r)=>{let left=positive(num(m,'POISSON'),'POISSON'),k=0;while(left>0){const part=Math.min(left,500),end=Math.exp(-part);let p=r();while(p>end){k++;p*=r();}left-=part;}return k;},{n:1,random:true})
};
Object.assign(functions,{acos:functions.arccos,asin:functions.arcsin,atan:functions.arctan});
export function tableValue({type,x:xs,y:ys},x){
  const n=Math.min(xs.length,ys.length);if(!n)return 0;if(n===1)return ys[0];
  const between=(i,j)=>xs[i]===xs[j]?ys[i]:ys[i]+(x-xs[i])*(ys[j]-ys[i])/(xs[j]-xs[i]);
  if(x<xs[0])return type==='extrapolate'?between(0,1):ys[0];if(x>xs[n-1])return type==='extrapolate'?between(n-2,n-1):ys[n-1];
  for(let i=0;i<n-1;i++){if(x===xs[i])return ys[i];if(x<xs[i+1])return type==='discrete'?ys[i]:between(i,i+1);}
  return ys[n-1];
}
// scope: {value(key), initial(key), random()}. value gives undefined for a name that does not exist.
export function evaluate(e,scope){
  const go=x=>evaluate(x,scope),find=n=>{const v=scope.value(key(n));if(v===undefined)throw invalid('There is no variable "'+label(n)+'"');return v;};
  switch(e.op){
    case 'number':return e.value;case 'group':return go(e.a);case 'name':return find(e.name);
    case 'at':{const v=find(e.name);if(!(v instanceof Arr))throw invalid('"'+label(e.name)+'" is not an array');const {at,left}=selected(v.dims,e.subs);return left.length?new Arr(left,at.map(i=>v.v[i])):v.v[at[0]];}
    case 'neg':return each(go(e.a),x=>-x,'A minus sign');case 'not':return num(go(e.a),'NOT')?0:1;
    case 'if':return go(num(go(e.a),'IF')?e.b:e.c);
    case '+':return add(go(e.a),go(e.b));case '-':return sub(go(e.a),go(e.b));case '*':return mul(go(e.a),go(e.b));case '/':return div(go(e.a),go(e.b));case '%':return mod(go(e.a),go(e.b));case '^':return pow(go(e.a),go(e.b));
    case '=':return equal(go(e.a),go(e.b))?1:0;case '<>':return equal(go(e.a),go(e.b))?0:1;
    case 'call':{
      const k=key(e.name);
      if(k==='init'){if(e.args.length!==1||e.args[0].op!=='name')throw invalid('INIT needs the name of one variable');const v=scope.initial(key(e.args[0].name));if(v===undefined)throw invalid('There is no variable "'+label(e.args[0].name)+'"');return v;}
      const f=functions[k],args=e.args.map(go);
      if(!f){const t=scope.value(k);if(t?.look&&args.length===1)return each(args[0],x=>tableValue(t.look,x),'A table');throw invalid('There is no function "'+label(e.name)+'"');}
      if(f.n?args.length!==f.n:!args.length)throw invalid(label(e.name).toUpperCase()+' needs '+(f.n||'at least 1')+(f.n===2?' values':' value'));
      return f(args,scope.random);
    }
  }
  const a=num(go(e.a),e.op),b=num(go(e.b),e.op);
  switch(e.op){case '>':return a>b?1:0;case '>=':return a>=b?1:0;case '<':return a<b?1:0;case '<=':return a<=b?1:0;case '&':return a&&b?1:0;case '|':return a||b?1:0;}
  throw invalid('This equation cannot be calculated');
}
