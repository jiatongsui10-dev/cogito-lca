import {invalid} from './errors.mjs';
import {scope} from './formula.mjs';
import {globalScope} from './checks.mjs';

// What a category says about every elementary flow of a result, and why a flow does not count. A flow without a factor is not an error:
// most flows do not concern most categories. The reasons are kept apart so that the few that matter can be seen.
const plain=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim(),cas=s=>String(s||'').replace(/^0+|[^\d-]/g,'');
const media=[['air',/\b(air|atmosphere)\b|空气|大气/],['water',/\b(water|ocean|river|lake|sea)\b|水/],['soil',/\b(soil|ground)\b|土壤/]];
export function compartment(category){
  const parts=String(category||'').split('/').map(plain).filter(Boolean);
  // "Resource/in water" is a resource, whatever comes after it.
  const medium=/resource|资源/.test(parts.join(' '))?'resource':media.find(([,r])=>parts.some(p=>r.test(p)))?.[0]||'',last=parts.at(-1)||'';
  return {medium,sub:/unspecified|^(emission(s)? to )?(air|water|soil|ground)$|未指定/.test(last)||parts.length<2?'':last};
}
export const states=['broken','formula','place','twin','medium','cas','unknown','other','zero','counted'];
export function coverage(engine,{result,category,state='',query='',offset=0,limit=100}){
  const s=engine.state(result),c=s.categories[engine.category(s,category)],{start,key,value,list}=engine.flat(s),n=list.length,amount=new Float64Array(n),users=new Int32Array(n);
  for(let j=0;j<s.x.length;j++)for(let i=start[j];i<start[j+1];i++){const v=value[i]*s.x[j];if(v){amount[key[i]]+=v;users[key[i]]++;}}
  const names=c.names||=(()=>{
    const name=new Map(),number=new Map(),put=(m,k,f)=>{if(!k)return;if(!m.has(k))m.set(k,[]);m.get(k).push(f);};
    for(const id of c.by.keys()){const f=engine.object('Flow',id);if(f){put(name,plain(f.name),f);put(number,cas(f.cas),f);}}return {name,number};
  })();
  const main=f=>(f.flowProperties?.find(p=>p.isRefFlowProperty)||f.flowProperties?.[0])?.flowProperty?.['@id'],factor=(at,loc)=>(c.regional?at.places?.get(loc):undefined)??at.any;
  const rows=[];
  for(let i=0;i<n;i++){
    if(!users[i])continue;const {flow:id,loc}=list[i],f=engine.object('Flow',id);if(f?.flowType!=='ELEMENTARY_FLOW')continue;
    const input=s.direction.get(c.regional?id+'|'+loc:id)==='INPUT',at=c.by.get(id),broken=c.broken.get(id),row={i,flow:id,name:f.name,category:f.category||'',loc,amount:input?-amount[i]:amount[i],unit:engine.unitName(f),users:users[i],impact:0};
    const now=at&&factor(at,loc);
    if(broken)Object.assign(row,{state:'broken',text:broken});
    else if(now!==undefined){row.impact=engine.impactOf(c,{flow:id,loc,value:amount[i]},s.direction);row.factor=now;row.state=broken===''?'formula':now?'counted':'zero';}
    else if(at||c.placed.has(id))row.state='place';
    else{
      const here=compartment(f.category),near=(list,same)=>(list||[]).map(o=>({o,k:compartment(o.category)})).filter(x=>same(x.k)).sort((a,b)=>(b.k.sub===here.sub)-(a.k.sub===here.sub))[0]?.o,all=names.name.get(plain(f.name)),number=names.number.get(cas(f.cas));
      let like=near(all,k=>k.medium===here.medium&&(k.sub===here.sub||!k.sub||!here.sub));
      if(like)row.state='twin';else if(like=near(all,()=>true))row.state='medium';else if(like=near(number,k=>k.medium===here.medium))row.state='cas';
      if(like){
        const v=factor(c.by.get(like['@id']),loc);row.like={id:like['@id'],name:like.name,category:like.category||'',unit:engine.unitName(like),...(v!==undefined&&{factor:v})};
        // What would be added if the flow had that factor. Only within one quantity, where no conversion is needed.
        if(v!==undefined&&main(like)===main(f)&&row.like.unit===row.unit)row.would=amount[i]*((c.direction||(input?'INPUT':''))==='INPUT'?-v:v);
      }else{const others=s.categories.filter(o=>o!==c&&(o.by.has(id)||o.placed.has(id))).map(o=>o.name);row.state=others.length?'other':'unknown';if(others.length)row.others=others.slice(0,6);}
    }
    rows.push(row);
  }
  const total=rows.reduce((a,r)=>a+r.impact,0),counts=Object.fromEntries(states.map(k=>[k,0]));for(const r of rows)counts[r.state]++;
  const words=plain(query).split(' ').filter(Boolean),place=r=>r.loc?engine.object('Location',r.loc):null,rank=new Map(states.map((k,i)=>[k,i]));
  const found=rows.filter(r=>(!state||(state==='open'?!['counted','other','zero'].includes(r.state):r.state===state))&&(!words.length||(t=>words.every(w=>t.includes(w)))(plain(r.name+' '+r.category+' '+(place(r)?.name||'')+' '+(place(r)?.code||'')))));
  found.sort((a,b)=>rank.get(a.state)-rank.get(b.state)||Math.abs(b.would||b.impact)-Math.abs(a.would||a.impact)||a.name.localeCompare(b.name)||a.loc.localeCompare(b.loc));
  const shown=found.slice(offset,offset+Math.min(100000,Math.max(1,limit))),at=new Map(shown.map(r=>[r.i,[]]));
  for(let j=0;j<s.x.length;j++)for(let i=start[j];i<start[j+1];i++){const l=at.get(key[i]),v=value[i]*s.x[j];if(l&&v){l.push({j,v});if(l.length>40)l.sort((a,b)=>Math.abs(b.v)-Math.abs(a.v)).length=5;}}
  return {category:{id:c.id,name:c.name,unit:c.unit},regional:!!c.regional,total,counts,count:found.length,rows:shown.map(({i,loc,...r})=>({...r,...(loc&&{place:{id:loc,name:place({loc})?.name||loc,code:place({loc})?.code||''}}),
    processes:at.get(i).sort((a,b)=>Math.abs(b.v)-Math.abs(a.v)).slice(0,5).map(({j,v})=>({id:s.nodes[j].process,type:s.nodes[j].type,name:s.nodes[j].name,location:s.nodes[j].location,amount:s.direction.get(c.regional?r.flow+'|'+loc:r.flow)==='INPUT'?-v:v}))}))};
}

// ---- Categories that resemble each other, over the whole database. Nothing is merged.
// The factors of a category in the reference units of their flows, for each flow and place.
function vector(engine,o,globals){
  const out=new Map(),local=scope(o.parameters||[],globals);
  for(const f of o.impactFactors||[]){
    const flow=engine.object('Flow',f.flow?.['@id']);if(!flow)continue;
    try{const v=(f.formula?.trim()?local.evaluate(f.formula):f.value||0)/engine.toReference(flow,f.flowProperty?.['@id'],f.unit?.['@id']);if(Number.isFinite(v))out.set(flow['@id']+'|'+(f.location?.['@id']||''),v);}catch(e){if(!e.statusCode)throw e;}
  }
  return out;
}
const alike=(a,b)=>a===b?1:a*b<=0?0:Math.min(Math.abs(a),Math.abs(b))/Math.max(Math.abs(a),Math.abs(b));
const places=v=>new Set([...v.keys()].map(k=>k.slice(k.indexOf('|')+1)).filter(Boolean)).size;
function match(a,b){
  let both=0,sum=0;const ratios=[];
  for(const [k,v] of a){const w=b.get(k);if(w===undefined)continue;both++;sum+=alike(v,w);if(v&&w)ratios.push(w/v);}
  const union=a.size+b.size-both;ratios.sort((x,y)=>x-y);const ratio=ratios.length?ratios[ratios.length>>1]:null;
  return {both,only:a.size-both,other:b.size-both,similarity:union?sum/union:0,ratio,steady:ratio===null?0:ratios.filter(r=>Math.abs(r/ratio-1)<.01).length/ratios.length};
}
export function similar(engine,{id,limit=40}){
  const store=engine.store,own=store.need('ImpactCategory',id),globals=globalScope(store),a=vector(engine,own,globals),methods=new Map();
  for(const m of store.all('ImpactMethod'))for(const c of m.impactCategories||[]){if(!methods.has(c['@id']))methods.set(c['@id'],[]);methods.get(c['@id']).push(m.name);}
  const describe=(o,v)=>({id:o['@id'],name:o.name,unit:o.refUnit||'',direction:o.direction||'',methods:(methods.get(o['@id'])||[]).slice(0,5),factors:v.size,places:places(v)}),rows=[];
  for(const r of store.each('ImpactCategory')){const o=JSON.parse(r.json);if(o['@id']===id)continue;const v=vector(engine,o,globals),m=match(a,v);if(m.both)rows.push({...describe(o,v),...m});}
  // Two categories can hold the same factors in another unit. Then the values differ and their ratio is the same everywhere.
  rows.sort((x,y)=>Math.max(y.similarity,y.steady*y.both/(y.both+y.only+y.other))-Math.max(x.similarity,x.steady*x.both/(x.both+x.only+x.other))||y.both-x.both);
  return {self:describe(own,a),count:rows.length,rows:rows.slice(0,limit)};
}
export function factorsBeside(engine,{a,b,only='different',query='',offset=0,limit=200}){
  const store=engine.store,globals=globalScope(store),x=store.need('ImpactCategory',a),y=store.need('ImpactCategory',b),v=vector(engine,x,globals),w=vector(engine,y,globals),m=match(v,w),words=plain(query).split(' ').filter(Boolean);
  let rows=[...new Set([...v.keys(),...w.keys()])].map(k=>{const at=k.indexOf('|'),f=engine.object('Flow',k.slice(0,at)),loc=k.slice(at+1),p=loc&&engine.object('Location',loc),l=v.get(k),r=w.get(k);return {flow:f['@id'],name:f.name,category:f.category||'',unit:engine.unitName(f),place:loc?p?.name||loc:'',a:l??null,b:r??null,ratio:l&&r?r/l:null,state:l===undefined?'b':r===undefined?'a':alike(l,r)>1-1e-9?'same':'different'};});
  const counts={same:0,different:0,a:0,b:0};for(const r of rows)counts[r.state]++;
  rows=rows.filter(r=>(!only||r.state===only)&&(!words.length||(t=>words.every(z=>t.includes(z)))(plain(r.name+' '+r.category+' '+r.place))));
  // The flows whose ratio is furthest from the usual one come first.
  const far=r=>r.ratio&&m.ratio?Math.abs(Math.log(Math.abs(r.ratio/m.ratio))):0;rows.sort((p,q)=>far(q)-far(p)||p.name.localeCompare(q.name));
  return {a:{id:a,name:x.name,unit:x.refUnit||''},b:{id:b,name:y.name,unit:y.refUnit||''},...m,counts,count:rows.length,rows:rows.slice(offset,offset+Math.min(100000,limit))};
}
