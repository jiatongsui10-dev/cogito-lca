import {folders} from './store.mjs';
import {order} from './exchange-zip.mjs';
import {automatic} from './links.mjs';
import {invalid} from './errors.mjs';

// Compares two versions of a data set field by field, and combines changes that two people made to the same one.
// What openLCA writes in place of an empty field counts as empty too. References count by their ID, lists by the thing each row is about, and an empty field is the same as a missing one.
const id=x=>x?.['@id'],skip=new Set(['@type','lastChange','version','lastInternalId','linksDigest','savedWith']),owned=new Set(['','units','nwSets','parameters']);
export const empty=v=>v===undefined||v===null||v===''||v===false||typeof v==='object'&&(Array.isArray(v)?!v.length:!Object.keys(v).length);
const isRef=(v,list)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&!!v['@id']&&!owned.has(list);
const plain=v=>v&&typeof v==='object'&&!Array.isArray(v);
const rows=v=>Array.isArray(v)&&v.some(plain);
// What a row of a list is about. Two rows with the same key are numbered.
function keyOf(x,list,at){
  if(!plain(x))return JSON.stringify(x);
  if(isRef(x,list))return id(x);
  if(list==='processLinks')return id(x.process)+'|'+x.exchange?.internalId;
  if(x.internalId!==undefined)return '#'+x.internalId;
  if(list==='parameters'&&x.name)return x.name+(x.context?'|'+id(x.context):'');
  if(x['@id'])return x['@id'];
  if(list==='allocationFactors')return [x.allocationType,id(x.product),x.exchange?.internalId??''].join('|');
  const about=['indicator','impactCategory','socialIndicator','flow','flowProperty','system','product','process'].filter(k=>x[k]).map(k=>id(x[k]));if(x.location)about.push(id(x.location));
  if(about.length)return about.join('|');
  return x.name??x.position??x.date??String(at);
}
export function keyed(list,name){const m=new Map();(list||[]).forEach((x,i)=>{const k=String(keyOf(x,name,i));let n=k,j=2;while(m.has(n))n=k+' ('+j+++')';m.set(n,x);});return m;}
export function canonical(v,list){
  if(empty(v))return '';
  if(typeof v==='string')return JSON.stringify(v.replace(/\r\n/g,'\n').replace(/^(\d{4}-\d\d-\d\d)T00:00(:00(\.0+)?)?Z$/,'$1'));
  if(v===0&&(list==='latitude'||list==='longitude'))return '';
  if(typeof v!=='object')return JSON.stringify(v);
  if(Array.isArray(v))return list==='coordinates'||typeof v[0]==='number'?JSON.stringify(v):'['+v.map(x=>canonical(x,list)).sort().join(',')+']';
  if(isRef(v,list))return '@'+id(v);
  const row=list==='exchange'||list==='refExchange',fields=Object.keys(v).filter(k=>!skip.has(k)&&!(row&&k==='flow')).sort().map(k=>[k,canonical(v[k],k)]).filter(f=>f[1]).map(f=>f.join(':'));
  return fields.length?'{'+fields.join(',')+'}':'';
}
// Links that a system finds by itself are not part of what a person changed.
const bare=o=>o&&automatic(o)?{...o,linking:'auto',processLinks:undefined,processes:undefined}:o;
export const text=o=>o?canonical({...bare(o),'@id':undefined}):'';
export const same=(a,b)=>text(a)===text(b);

const step=(key,label)=>label===undefined||label===key?{key}:{key,label};
const title=x=>plain(x)?x.name||['flow','indicator','impactCategory','socialIndicator','process','flowProperty','system','product'].map(k=>x[k]?.name).find(Boolean)||'':'';
export function show(v,list){
  if(empty(v))return '';
  if(typeof v==='string')return v.length>400?v.slice(0,400)+' …':v;
  if(typeof v!=='object')return String(v);
  if(isRef(v,list))return v.name||id(v);
  if(list==='geometry'||list==='coordinates')return v.type||'…';
  if(Array.isArray(v))return v.slice(0,12).map(x=>show(x,list)).join(', ')+(v.length>12?' … ('+v.length+')':'');
  const main=title(v),rest=[v.amount??v.value??v.multiplier,v.unit?.name,v.formula].filter(x=>x!==undefined&&x!==null&&x!=='');
  if(main||rest.length)return [main,...rest].join(' ');
  return Object.entries(v).filter(([k,x])=>!skip.has(k)&&!empty(x)).slice(0,6).map(([k,x])=>k+': '+show(x,k)).join(', ');
}
export const pathText=p=>p.map(s=>s.key.replace(/[~/]/g,c=>c==='~'?'~0':'~1')).join('/');
// The fields in which b differs from a. A row that only one side has is one difference.
export function differences(a,b){
  const out=[],walk=(x,y,path,list)=>{
    if(canonical(x,list)===canonical(y,list))return;
    if((rows(x)||rows(y))&&(empty(x)||rows(x))&&(empty(y)||rows(y))&&list!=='coordinates'){
      const m=keyed(x,list),n=keyed(y,list);for(const k of new Set([...m.keys(),...n.keys()]))walk(m.get(k),n.get(k),[...path,step(k,title(m.get(k)??n.get(k)))],m.has(k)&&n.has(k)?list:list);return;
    }
    if(plain(x)&&plain(y)&&!isRef(x,list)&&!isRef(y,list)&&list!=='geometry'){for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(!skip.has(k)&&k!=='@id'&&!(k==='flow'&&/exchange$/i.test(list)))walk(x[k],y[k],[...path,{key:k}],k);return;}
    out.push({path,id:pathText(path),a:show(x,list),b:show(y,list)});
  };
  walk(bare(a)||{},bare(b)||{},[],'');return out;
}
// Three versions become one. Where only one side changed a field, that change is taken. Where both did, "choose" decides, and the field is listed.
// Without a common version nobody knows who changed what, so every difference is listed.
export function combine(base,mine,theirs,choose=()=>undefined){
  const open=[],known=!!base;
  const merge=(b,x,y,path,list)=>{
    const cx=canonical(x,list),cy=canonical(y,list);if(cx===cy)return x;
    if(known){const cb=canonical(b,list);if(cb===cx)return y;if(cb===cy)return x;}
    const table=v=>empty(v)||rows(v);
    if((rows(x)||rows(y))&&table(x)&&table(y)&&list!=='coordinates'){
      const [B,X,Y]=[b,x,y].map(v=>keyed(rows(v)?v:[],list)),out=[];
      for(const k of new Set([...X.keys(),...Y.keys()])){const v=merge(B.get(k),X.get(k),Y.get(k),[...path,step(k,title(X.get(k)??Y.get(k)))],list);if(v!==undefined)out.push(v);}
      return out;
    }
    if(plain(x)&&plain(y)&&!isRef(x,list)&&!isRef(y,list)&&list!=='geometry'){
      const out={},from=plain(b)&&!isRef(b,list)?b:{};
      for(const k of new Set([...Object.keys(x),...Object.keys(y)])){
        const v=skip.has(k)||k==='@id'?x[k]??y[k]:merge(from[k],x[k],y[k],[...path,{key:k}],k);if(v!==undefined)out[k]=v;
      }
      return out;
    }
    const at=pathText(path),pick=choose(at);open.push({path,id:at,base:show(b,list),mine:show(x,list),theirs:show(y,list),pick:pick||null});
    return pick==='theirs'?y:x;
  };
  return {object:merge(bare(base)||{},bare(mine),bare(theirs),[],''),open};
}

export function* references(v,list=''){
  if(Array.isArray(v)){for(const x of v)yield* references(x,list);return;}
  if(!plain(v))return;
  if(isRef(v,list)&&Object.hasOwn(folders,v['@type']||''))yield v;
  for(const [k,x] of Object.entries(v))if(x&&typeof x==='object')yield* references(x,k);
}
export const rank=t=>{const i=order.indexOf(t);return i<0?99:i;};
export const sorted=writes=>writes.sort((a,b)=>!a.object-!b.object||(a.object?1:-1)*(rank(a.type)-rank(b.type)));

// Two databases next to each other: what only one of them has, and what differs.
export function compareStores(here,there){
  const out=[],mine=new Map();
  for(const r of here.db.prepare('SELECT type,id,name,category FROM objects').iterate())mine.set(r.type+'|'+r.id,r);
  let equal=0;const find=here.q.get;
  for(const r of there.db.prepare('SELECT type,id,name,category,json FROM objects').iterate()){
    const k=r.type+'|'+r.id,m=mine.get(k),row={type:r.type,id:r.id,name:r.name,category:r.category};
    if(!m){out.push({...row,state:'there'});continue;}mine.delete(k);
    const json=find.get(r.type,r.id).json;
    if(json===r.json||same(JSON.parse(json),JSON.parse(r.json)))equal++;else out.push({...row,name:m.name,state:'different',...(m.name!==r.name&&{other:r.name})});
  }
  for(const m of mine.values())out.push({type:m.type,id:m.id,name:m.name,category:m.category,state:'here'});
  return {equal,rows:out.sort((a,b)=>rank(a.type)-rank(b.type)||a.name.localeCompare(b.name))};
}
// Takes data sets from the other database, with everything they refer to that is missing here. "fields" lists the fields to take from a data set that both have.
export function takeOver(here,there,items){
  const writes=new Map(),asked=new Set(items.map(i=>i.type+'|'+i.id)),gone=[];
  const add=(type,key,fields)=>{
    const k=type+'|'+key;if(writes.has(k))return;
    const o=there.get(type,key);if(!o){gone.push(key);return;}
    let object=o;if(fields){const wanted=new Set(fields);object=combine(null,here.need(type,key),o,p=>wanted.has(p)?'theirs':'mine').object;}
    writes.set(k,{type,id:key,object});
    for(const r of references(object))if(!here.get(r['@type'],r['@id']))add(r['@type'],r['@id']);
  };
  for(const i of items)add(i.type,i.id,i.fields);
  const list=sorted([...writes.values()]);if(!list.length)throw invalid('Choose at least one data set');
  const files=list.filter(w=>w.type==='Source').map(w=>[w.id,there.attached(w.id,true)]).filter(f=>f[1]&&!here.attached(f[0]));
  return {writes:list,files,extra:list.filter(w=>!asked.has(w.type+'|'+w.id)).length,gone:gone.length};
}
