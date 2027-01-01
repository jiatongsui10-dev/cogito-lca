import {createHash,randomUUID} from 'node:crypto';
import {invalid} from './errors.mjs';

// Frozen runs: calculated results that are saved with everything needed to repeat them. They never change afterwards.
export function freezing(engine,setup,name,request){
  const n=String(name||'').trim().slice(0,200);if(!n)throw invalid('Give the scenario a name');
  const r=engine.calculate(setup),{id,inventory,has,...kept}=r;engine.results.delete(id);const key=randomUUID();
  // Costs and the single score are compared like impact categories.
  kept.method??={id:'',name:''};
  if(r.costs)kept.impacts=[...kept.impacts,{id:'cost:net',name:'Life cycle costs',unit:r.costs.currency,amount:r.costs.net,status:r.costs.status,issues:[]}];
  if(Number.isFinite(r.nw?.score))kept.impacts=[...kept.impacts,{id:'score:'+r.nw.id,name:'Single score: '+r.nw.name,unit:r.nw.unit,amount:r.nw.score,status:r.nw.complete?'valid':'partial',issues:[]}];
  if(!kept.impacts.length)throw invalid('A calculation without a method and costs has nothing to compare');
  if(request)kept.request=request;
  return [key,r.at,n,JSON.stringify(kept)];
}
export const keepFrozen=(store,row)=>{store.db.prepare('INSERT INTO scenarios VALUES(?,?,?,?)').run(...row);return row[0];};
export const freeze=(store,...setup)=>keepFrozen(store,freezing(...setup));
export function frozen(store,id){
  const r=store.db.prepare('SELECT id,at,name,json FROM scenarios WHERE id=?').get(id);if(!r)throw invalid('This saved result no longer exists');
  // The digest shows a reader that a result is still the one it read before.
  return {id:r.id,name:r.name,...JSON.parse(r.json),at:r.at,digest:createHash('sha256').update(r.id+'\n'+r.at+'\n'+r.json).digest('hex')};
}

// The sources behind a calculation, with the page and quote of every number that has evidence.
export function sourcesOf(store,engine,target,limit=2000){
  const b=engine.build({target}),of=new Map(),seen=new Set();let cut=false;
  const add=(ref,use)=>{if(!ref?.['@id'])return;let s=of.get(ref['@id']);if(!s){const o=store.get('Source',ref['@id']);of.set(ref['@id'],s={id:ref['@id'],name:o?.name||ref.name||'',reference:o?.textReference||'',year:o?.year,url:o?.url||'',zotero:o?.zotero&&{library:o.zotero.library,item:o.zotero.item,attachment:o.zotero.attachment},processes:[],numbers:[]});}
    if(!s.processes.some(p=>p.id===use.id)){if(s.processes.length<50)s.processes.push(use);else s.more=(s.more||0)+1;}return s;};
  const walk=b=>{for(const n of b.nodes){
    if(seen.has(n.process))continue;seen.add(n.process);if(n.inner){walk(n.inner);continue;}if(n.type!=='Process')continue;
    const p=store.get('Process',n.process),use={id:n.process,name:n.name};if(!p)continue;
    for(const s of p.processDocumentation?.sources||[])add(s,use);
    for(const e of p.exchanges||[]){const v=e.evidence;if(!v?.source)continue;const s=add(v.source,use);if(s.numbers.length>=limit){cut=true;continue;}s.numbers.push({process:n.name,flow:e.flow?.name,amount:e.amount,unit:e.unit?.name,page:v.page,table:v.table,quote:v.quote,original:v.original});}
  }};walk(b);
  return {sources:[...of.values()].sort((a,b)=>b.numbers.length-a.numbers.length||a.name.localeCompare(b.name)),processes:seen.size,cut};
}

// Finds the values of saved results in a text and says what stands there after an update. The text itself is never changed here.
const digits=/(?<![\p{L}\p{N}_.,])([-−–]?)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?:\s*[×x·*]\s*10\s*(?:\^\s*\{?\s*([-−–+]?\d+)\s*\}?|([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|([-−–]\d+))|[eE]([-−+]?\d+))?(?![\p{L}\p{N}_]|[.,]\d)/gu;
const raised='⁰¹²³⁴⁵⁶⁷⁸⁹',plain=s=>+[...s].map(c=>c==='⁻'?'-':c==='⁺'?'':raised.includes(c)?raised.indexOf(c):c).join('');
export function numbersIn(text){
  const out=[];for(const m of text.matchAll(digits)){
    const body=m[2],figure=body.replaceAll(',',''),places=(figure.split('.')[1]||'').length,power=m[3]!==undefined?+m[3].replace(/[−–]/,'-'):m[4]?plain(m[4]):m[5]?+m[5].replace(/[−–]/,'-'):m[6]!==undefined?+m[6].replace('−','-'):0;
    // A dash after another number is a range, not a minus.
    const range=m[1]&&/[\d%]\s*$/.test(text.slice(0,m.index)),minus=!!m[1]&&!range,at=m.index+(range?m[1].length:0),sign=minus?m[1]:'',value=(minus?-1:1)*Number(figure+'e'+power);
    // Zeros at the end of a whole number may be rounding. They count as exact, so 1,200 does not stand for 1,234.
    out.push({at,length:m.index+m[0].length-at,text:text.slice(at,m.index+m[0].length),value,step:10**(power-places),places,power,sign,body,tail:m[0].slice(m[1].length+body.length),significant:figure.replace('.','').replace(/^0+/,'').length,grouped:body.includes(',')});
  }return out;
}
const write=(n,value)=>{
  const v=value/10**n.power,shown=Math.abs(v).toFixed(n.places),[a,b]=shown.split('.');
  const whole=n.grouped?a.replace(/\B(?=(\d{3})+$)/g,','):a;
  return (v<0&&Number(shown)?n.sign||'−':'')+whole+(b?'.'+b:'')+n.tail;
};
const scales=[[1,''],[1e-3,'÷ 1,000'],[1e3,'× 1,000']];
export function stale(text,pairs){
  if(typeof text!=='string'||!text.trim())throw invalid('Enter the text of the paper');if(text.length>2e6)throw invalid('This text is too long');
  const values=[];
  for(const {from,to} of pairs){
    if(from.id===to.id)continue;
    for(const c of from.impacts){const now=to.impacts.find(x=>x.id===c.id);if(!Number.isFinite(c.amount)||!c.amount)continue;values.push({run:from.name,next:to.name,category:c.name,unit:c.unit,old:c.amount,now:Number.isFinite(now?.amount)?now.amount:null});}
  }
  if(!values.length)throw invalid('Choose an older and a newer result');
  const found=[];
  for(const n of numbersIn(text)){
    if(n.significant<2)continue;
    const near=text.slice(Math.max(0,n.at-200),n.at+n.length+80).toLowerCase(),just=text.slice(n.at+n.length,n.at+n.length+30).toLowerCase(),matches=[];
    for(const v of values)for(const [f,scale] of scales){
      // Another unit is only believed when three digits agree.
      if(scale&&n.significant<3)continue;if(Math.abs(Math.abs(n.value)-Math.abs(v.old*f))>n.step*.5000001||Math.abs(v.old*f)<n.step*.5)continue;
      // A paper may write a saving of −12 as "12 lower". The sign then stays with the words.
      const turned=Math.sign(n.value)!==Math.sign(v.old),new_=v.now===null?null:v.now*f*(turned?-1:1);
      const unit=v.unit.toLowerCase().replace(/[\s-]/g,''),words=v.category.toLowerCase().split(/[^\p{L}]+/u).filter(w=>w.length>3),hint=(unit.length>1&&just.replaceAll('₂','2').replace(/[\s-]/g,'').includes(unit.slice(0,Math.min(unit.length,5)))?2:0)+(words.some(w=>near.includes(w))?1:0)+(scale?0:1);
      matches.push({run:v.run,next:v.next,category:v.category,unit:v.unit,old:v.old,new:v.now,scale,turned,hint,replacement:new_===null?null:write(n,new_)});
    }
    if(!matches.length)continue;matches.sort((a,b)=>b.hint-a.hint);
    const best=matches.filter(m=>m.hint===matches[0].hint),answers=new Set(best.map(m=>m.replacement)),first=matches[0];
    found.push({at:n.at,length:n.length,text:n.text,before:text.slice(Math.max(0,n.at-70),n.at),after:text.slice(n.at+n.length,n.at+n.length+70),matches:matches.slice(0,8),
      state:answers.size>1?'unclear':first.replacement===null?'gone':first.replacement.replace(/[−–]/g,'-')===n.text.replace(/[−–]/g,'-')?'same':first.hint>=2&&!first.turned?'update':'check',replacement:answers.size>1?null:first.replacement});
    if(found.length>=2000)break;
  }
  return {found,values:values.length};
}
