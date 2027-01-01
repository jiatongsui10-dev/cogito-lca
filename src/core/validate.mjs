import {folders,supplies} from './store.mjs';
import {parse,scope} from './formula.mjs';
import {uncertaintyFaults} from './checks.mjs';

// Looks for damaged or doubtful data in a whole database, as the validation of openLCA does. Nothing is changed.
const errors=new Set(['no-name','missing','no-reference','no-id','double-id','flow-property','unit','amount','formula','parameter','allocation','no-unit','bad-factor','no-property','supplier','link','set','uncertainty']);
export function validate(store,{limit=2000,progress=()=>true}={}){
  const names=new Map(),flows=new Map(),groups=new Map(),properties=new Map(),gives=new Map(),findings=[],counts={};let checked=0;
  for(const r of store.db.prepare('SELECT type,id FROM objects').all()){if(!names.has(r.type))names.set(r.type,new Set());names.get(r.type).add(r.id);}
  const has=(type,id)=>!!names.get(type)?.has(id),total=[...names.values()].reduce((a,s)=>a+s.size,0);
  const add=(o,code,detail,more)=>{counts[code]=(counts[code]||0)+1;if(findings.length<limit&&counts[code]<=300)findings.push({type:o['@type'],id:o['@id'],name:o.name||o['@id'],code,level:errors.has(code)?'error':'warning',...(detail&&{detail:String(detail).slice(0,300)}),...more});};
  for(const g of store.all('UnitGroup'))groups.set(g['@id'],new Set((g.units||[]).filter(u=>u.conversionFactor>0).map(u=>u['@id'])));
  for(const p of store.all('FlowProperty'))properties.set(p['@id'],groups.get(p.unitGroup?.['@id']));
  for(const r of store.each('Flow')){const f=JSON.parse(r.json);flows.set(f['@id'],{type:f.flowType,name:f.name,properties:new Set((f.flowProperties||[]).map(p=>p.flowProperty?.['@id'])),side:0});}
  for(const r of store.db.prepare('SELECT flow,process FROM providers').iterate()){if(!gives.has(r.process))gives.set(r.process,new Set());gives.get(r.process).add(r.flow);}
  const globals=scope(store.all('Parameter').filter(p=>p.parameterScope!=='PROCESS_SCOPE'&&p.parameterScope!=='IMPACT_SCOPE'));
  const parsed=new Map(),formula=(o,local,text,what)=>{if(typeof text!=='string'||!text.trim())return;try{if(!parsed.has(text)){parse(text);parsed.set(text,true);}const v=local.evaluate(text);if(!Number.isFinite(v))throw Error('The result is not a number');}catch(e){add(o,'formula',what+': '+e.message);}};
  const own=(o,local)=>{
    const seen=new Set();
    for(const p of o.parameters||[]){const n=String(p.name||'').trim();if(!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(n))add(o,'parameter',n||'?');else if(seen.has(n.toLowerCase()))add(o,'parameter',n);seen.add(n.toLowerCase());if(p.isInputParameter===false)formula(o,local,p.formula,n);}
  };
  const measured=(o,x)=>{
    const f=flows.get(x.flow?.['@id']);if(!f)return;const property=x.flowProperty?.['@id'],unit=x.unit?.['@id'];
    if(property&&!f.properties.has(property))add(o,'flow-property',f.name);else if(unit&&property&&!properties.get(property)?.has(unit))add(o,'unit',f.name);
  };
  // Every reference must lead somewhere.
  const missing=(o,v,seen)=>{
    if(Array.isArray(v)){for(const x of v)if(x&&typeof x==='object')missing(o,x,seen);return;}
    const id=v['@id'],type=v['@type'];
    if(v!==o&&id&&Object.hasOwn(folders,type||'')&&type!=='Parameter'&&!has(type,id)&&!(type==='Process'&&(has('ProductSystem',id)||has('Result',id)))&&!seen.has(id)){seen.add(id);add(o,'missing',type+' "'+(v.name||id)+'"');}
    for(const x of Object.values(v))if(x&&typeof x==='object')missing(o,x,seen);
  };
  const run={
    UnitGroup(o){if((o.units||[]).filter(u=>u.isRefUnit).length!==1)add(o,'no-unit');for(const u of o.units||[])if(!(u.conversionFactor>0))add(o,'bad-factor',u.name);},
    FlowProperty(o){if(!o.unitGroup)add(o,'no-unit');},
    Flow(o){const l=o.flowProperties||[];if(!l.length||l.filter(p=>p.isRefFlowProperty).length!==1)add(o,'no-property');for(const p of l)if(!(p.conversionFactor>0))add(o,'bad-factor',p.flowProperty?.name);},
    Process(o){
      const list=o.exchanges||[],ids=new Set(),local=scope(o.parameters||[],globals);own(o,local);
      if(list.filter(e=>e.isQuantitativeReference).length!==1)add(o,'no-reference');
      for(const e of list){
        const f=flows.get(e.flow?.['@id']);
        if(e.internalId===undefined)add(o,'no-id',e.flow?.name);else if(ids.has(e.internalId))add(o,'double-id',e.internalId);ids.add(e.internalId);
        if(!Number.isFinite(e.amount))add(o,'amount',e.flow?.name);
        measured(o,e);formula(o,local,e.amountFormula,e.flow?.name);formula(o,local,e.costFormula,e.flow?.name);
        if(f?.type==='ELEMENTARY_FLOW')f.side|=e.isInput?1:2;
        const p=e.defaultProvider?.['@id'];if(p&&has('Process',p)&&!gives.get(p)?.has(e.flow?.['@id']))add(o,'supplier',e.flow?.name+' – '+e.defaultProvider.name);
      }
      const made=supplies(o,id=>flows.get(id)?.type),sums=new Map();
      for(const f of o.allocationFactors||[]){
        const v=f.formula?.trim()?(()=>{try{return local.evaluate(f.formula);}catch(e){add(o,'formula',e.message);return NaN;}})():f.value||0,k=f.allocationType+'|'+(f.allocationType==='CAUSAL_ALLOCATION'?f.exchange?.internalId:'');
        if(!made.includes(f.product?.['@id'])||f.allocationType==='CAUSAL_ALLOCATION'&&!ids.has(f.exchange?.internalId))add(o,'allocation',f.product?.name);sums.set(k,(sums.get(k)||0)+v);
      }
      if(made.length>1)for(const s of sums.values())if(Math.abs(s-1)>1e-3){add(o,'allocation-sum',+s.toPrecision(6));break;}
      if(made.length>1&&!sums.size)add(o,'allocation-none');
    },
    ImpactCategory(o){
      const local=scope(o.parameters||[],globals),seen=new Set();own(o,local);
      for(const f of o.impactFactors||[]){const k=f.flow?.['@id']+'|'+(f.location?.['@id']||'');if(seen.has(k))add(o,'double-factor',f.flow?.name);seen.add(k);measured(o,f);formula(o,local,f.formula,f.flow?.name);}
    },
    Parameter(o){if(!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(String(o.name||'').trim()))add(o,'parameter',o.name);if(o.isInputParameter===false)formula(o,globals,o.formula,o.name);},
    ProductSystem(o){
      if(!o.refProcess)add(o,'no-reference');const at=new Set();
      for(const l of o.processLinks||[]){
        const p=l.provider?.['@id'],k=l.process?.['@id']+'|'+l.exchange?.internalId;if(at.has(k))add(o,'link',l.flow?.name);at.add(k);
        if(has('Process',p)&&!gives.get(p)?.has(l.flow?.['@id']))add(o,'link',(l.flow?.name||'?')+' – '+(l.provider.name||p));
      }
      if(o.parameterSets?.length&&o.parameterSets.filter(s=>s.isBaseline).length!==1)add(o,'set');
    }
  };
  let stopped=false;
  for(const type of names.keys()){
    if(stopped)break;const seen=new Set();
    for(const r of store.each(type)){
      const o=JSON.parse(r.json);if(!String(o.name||'').trim())add(o,'no-name');missing(o,o,new Set());run[type]?.(o);
      // The same rules as in the editors. An unknown kind has no effect in a simulation, here and in openLCA.
      if(r.json.includes('distributionType'))for(const f of uncertaintyFaults(o))add(o,f.reason==='unknown'?'uncertainty-kind':'uncertainty',f.at+': '+f.field+' = '+f.value,f);
      if(['UnitGroup','FlowProperty','Location','Parameter'].includes(type)){const n=String(type==='Location'?o.code||o.name:o.name).toLowerCase();if(seen.has(n))add(o,'double-name');seen.add(n);}
      if(progress(++checked,total)===false){stopped=true;break;}
    }
  }
  if(!stopped)for(const [id,f] of flows)if(f.side===3)add({'@type':'Flow','@id':id,name:f.name},'both-sides');
  const order=x=>x.level==='error'?0:1;
  return {checked,total,stopped,counts,errors:Object.entries(counts).reduce((a,[k,n])=>a+(errors.has(k)?n:0),0),warnings:Object.entries(counts).reduce((a,[k,n])=>a+(errors.has(k)?0:n),0),findings:findings.sort((a,b)=>order(a)-order(b)||a.code.localeCompare(b.code))};
}
