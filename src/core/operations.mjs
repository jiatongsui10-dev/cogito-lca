import {checkModel} from './dynamics.mjs';
import {newId,ref,supplies} from './store.mjs';
import {invalid} from './errors.mjs';
import {scope} from './formula.mjs';
import {checkSystem} from './model.mjs';
import {checkProject} from './projects.mjs';
import {checks,checkFlow,checkParameters,checkProcessDetails} from './checks.mjs';

// Named steps that the assistant may propose and a person confirms. plan() works on copies and writes nothing.
const version='01.00.000';
const text=(v,max=2000)=>typeof v==='string'?v.trim().slice(0,max):'';
const number=(v,what)=>{if(typeof v!=='number'||!Number.isFinite(v))throw invalid(what+' needs a number');return v;};
const nameKey=n=>/^[\p{L}_][\p{L}\p{N}_]*$/u.test(n||'');
export const sources=['user','database','document','estimate'];

export function plan(store,operations){
  if(!Array.isArray(operations)||!operations.length||operations.length>100)throw invalid('Give 1 to 100 steps');
  const draft=new Map(),keys=new Map(),steps=[],before=new Map();
  const at=(type,id)=>type+'|'+id;
  const read=(type,id)=>{
    if(draft.has(at(type,id)))return draft.get(at(type,id));
    const o=store.get(type,id);
    if(o){draft.set(at(type,id),o);before.set(at(type,id),JSON.stringify(o));}
    return o;
  };
  const make=(type,name,rest)=>{const o={'@type':type,'@id':newId(),name,version,...rest};draft.set(at(type,o['@id']),o);return o;};
  // Refers to an object by ID, by a key given earlier in the same proposal ($name), or by an exact unique name.
  function find(type,value){
    if(typeof value!=='string'||!value.trim())throw invalid(type+' is missing');
    const v=value.trim();
    if(v.startsWith('$')){
      const id=keys.get(v);if(!id||!draft.has(at(type,id)))throw invalid('Unknown key '+v+' for '+type);
      return draft.get(at(type,id));
    }
    const direct=read(type,v);if(direct)return direct;
    const fresh=[...draft.values()].filter(o=>o['@type']===type&&o.name===v);
    const known=store.db.prepare('SELECT id FROM objects WHERE type=? AND name=? LIMIT 3').all(type,v).filter(r=>!fresh.some(o=>o['@id']===r.id));
    if(fresh.length+known.length>1)throw invalid('More than one '+type+' is named "'+v+'". Use the ID.');
    const hit=fresh[0]||(known[0]&&read(type,known[0].id));
    if(!hit)throw invalid(type+' "'+v+'" was not found');
    return hit;
  }
  const keep=(key,o)=>{if(!key)return;const k=key.startsWith('$')?key:'$'+key;if(keys.has(k))throw invalid('Key '+k+' is used twice');keys.set(k,o['@id']);};
  function unit(flow,name){
    const all=(flow.flowProperties||[]).slice().sort((a,b)=>!!b.isRefFlowProperty-!!a.isRefFlowProperty);
    for(const f of all){
      const property=read('FlowProperty',f.flowProperty?.['@id']),group=property&&read('UnitGroup',property.unitGroup?.['@id']);
      const u=group?.units?.find(u=>name?u.name===name||u['@id']===name||u.synonyms?.includes?.(name):u.isRefUnit);
      if(u)return {flowProperty:ref(property),unit:{'@type':'Unit','@id':u['@id'],name:u.name}};
    }
    throw invalid('Unit "'+(name||'')+'" does not fit flow "'+flow.name+'"');
  }
  const flowRef=f=>({...ref(f),flowType:f.flowType});
  const location=v=>{
    if(!text(v))return undefined;
    const row=store.db.prepare("SELECT id FROM objects WHERE type='Location' AND (id=? OR name=? OR json_extract(extra,'$.code')=?) LIMIT 1").get(v,v,v);
    const l=row?read('Location',row.id):[...draft.values()].find(o=>o['@type']==='Location'&&(o.code===v||o.name===v))||make('Location',text(v,120),{code:text(v,40)});
    return {...ref(l),name:l.name};
  };
  const origin=s=>{if(s!==undefined&&!sources.includes(s))throw invalid('source must be one of '+sources.join(', '));return s;};
  const note=(e,x)=>{
    const s=origin(x.source),d=text(x.description);
    if(d||s)e.description=[s&&'['+s+']',d].filter(Boolean).join(' ');
    const v=x.evidence;if(!v)return;
    const paper=find('Source',v.source_id),o=v.original;
    e.evidence={source:ref(paper),...(v.page!==undefined&&{page:number(v.page,'The page')}),...(text(v.table)&&{table:text(v.table,200)}),...(text(v.quote)&&{quote:text(v.quote,2000)}),
      ...(o&&{original:{amount:number(o.amount,'The original value'),unit:text(o.unit,60),factor:o.factor===undefined?1:number(o.factor,'The conversion'),...(text(o.note)&&{note:text(o.note,500)})}}),...(v.checked===true&&{checked:true})};
  };
  const supplier=(p,flow)=>supplies(p,id=>id===flow['@id']?flow.flowType:read('Flow',id)?.flowType).includes(flow['@id']);
  function setProvider(e,flow,value){
    if(value===null||value===''){delete e.defaultProvider;return;}
    if(flow.flowType==='ELEMENTARY_FLOW')throw invalid('Elementary flow "'+flow.name+'" cannot have a provider');
    const p=find('Process',value);
    if(!supplier(p,flow))throw invalid('"'+p.name+'" does not supply "'+flow.name+'"');
    e.defaultProvider=ref(p);
  }
  function exchange(process,x){
    const flow=find('Flow',x.flow);
    const e={internalId:process.lastInternalId=(process.lastInternalId||Math.max(0,...(process.exchanges||[]).map(e=>e.internalId||0)))+1,
      isInput:x.input===true,amount:number(x.amount,'Amount of "'+flow.name+'"'),flow:flowRef(flow),...unit(flow,x.unit)};
    if(text(x.formula))e.amountFormula=text(x.formula,1000);
    if(x.avoided===true){
      if(flow.flowType==='ELEMENTARY_FLOW')throw invalid('Only products and wastes can be credited');
      // openLCA stores a credited product as an input and a credited waste as an output.
      e.isAvoidedProduct=true;e.isInput=flow.flowType==='PRODUCT_FLOW';
    }
    if(x.provider)setProvider(e,flow,x.provider);
    note(e,x);process.exchanges.push(e);return {e,flow};
  }
  const show=(e,name)=>name+' '+(e.amountFormula?e.amountFormula+' = ':'')+e.amount+' '+(e.unit?.name||'')+(e.defaultProvider?.name?' ← '+e.defaultProvider.name:'');
  const line=(p,x,e,flow)=>({label:e.isAvoidedProduct?'credit':e.isInput?'input':'output',after:show(e,flow.name),source:x.source,note:text(x.description,300),...(e.evidence&&{evidence:e.evidence}),flow:flow['@id'],...(e.defaultProvider&&{provider:e.defaultProvider['@id'],providerName:e.defaultProvider.name})});
  function parameter(list,x,scopeName){
    const name=text(x.name,80);
    if(!nameKey(name))throw invalid('Parameter name "'+name+'" may only hold letters, digits and _');
    let p=list.find(p=>p.name.toLowerCase()===name.toLowerCase());
    const old=p&&(p.isInputParameter===false?p.formula:String(p.value));
    if(!p){p={'@type':'Parameter','@id':newId(),name,version,parameterScope:scopeName};list.push(p);}
    if(text(x.formula)){p.formula=text(x.formula,1000);p.isInputParameter=false;p.value??=0;}
    else{p.value=number(x.value,'Parameter "'+name+'"');p.isInputParameter=true;delete p.formula;}
    if(x.description!==undefined||x.source)note(p,x);
    return {label:'parameter',before:old,after:p.name+' = '+(p.isInputParameter?p.value:p.formula),source:x.source,note:text(x.description,300)};
  }
  const handlers={
    create_flow(x){
      const name=text(x.name,255);if(!name)throw invalid('A flow needs a name');
      const type={product:'PRODUCT_FLOW',waste:'WASTE_FLOW',elementary:'ELEMENTARY_FLOW'}[x.flowType]||x.flowType;
      if(!['PRODUCT_FLOW','WASTE_FLOW','ELEMENTARY_FLOW'].includes(type))throw invalid('flowType must be product, waste or elementary');
      const same=store.db.prepare("SELECT COUNT(*) AS n FROM objects WHERE type='Flow' AND name=?").get(name).n;
      const property=find('FlowProperty',x.property||'Mass');
      const o=make('Flow',name,{category:text(x.category,500),flowType:type,flowProperties:[{flowProperty:ref(property),isRefFlowProperty:true,conversionFactor:1}]});
      if(x.location)o.location=location(x.location);
      if(text(x.description))o.description=text(x.description);
      keep(x.key,o);
      return {title:name,kind:'Flow',lines:[{label:'type',after:type.replace('_FLOW','').toLowerCase()+' · '+property.name}],warning:same?'A flow with this name already exists':''};
    },
    create_process(x){
      const name=text(x.name,255);if(!name)throw invalid('A process needs a name');
      if(!x.reference)throw invalid('A process needs a reference flow');
      const o=make('Process',name,{category:text(x.category,500),processType:'UNIT_PROCESS',defaultAllocationMethod:'NO_ALLOCATION',exchanges:[],parameters:[]});
      keep(x.key,o);
      if(x.location)o.location=location(x.location);
      if(text(x.description))o.description=text(x.description,8000);
      const lines=(x.parameters||[]).map(p=>parameter(o.parameters,p,'PROCESS_SCOPE'));
      const f=find('Flow',x.reference.flow);
      if(f.flowType==='ELEMENTARY_FLOW')throw invalid('The reference flow must be a product or a waste');
      const {e}=exchange(o,{...x.reference,input:f.flowType==='WASTE_FLOW',provider:undefined,avoided:false});
      e.isQuantitativeReference=true;
      if(!(e.amount>0))throw invalid('The reference amount must be positive');
      lines.unshift({...line(o,x.reference,e,f),label:'reference'});
      if((x.exchanges||[]).length>300)throw invalid('A process may have up to 300 exchanges here');
      (x.exchanges||[]).forEach((row,i)=>{const {e,flow}=exchange(o,row);lines.push({...line(o,row,e,flow),row:i});});
      return {title:name,kind:'Process',lines};
    },
    add_exchange(x){
      const p=find('Process',x.process);p.exchanges??=[];
      const {e,flow}=exchange(p,x);
      return {title:p.name,kind:'Process',lines:[line(p,x,e,flow)]};
    },
    update_exchange(x){
      const p=find('Process',x.process),e=p.exchanges?.find(e=>e.internalId===x.internalId);
      if(!e)throw invalid('"'+p.name+'" has no exchange '+x.internalId);
      const flow=find('Flow',e.flow['@id']),old=show(e,flow.name);
      if(x.amount!==undefined){e.amount=number(x.amount,'Amount');if(x.formula===undefined)delete e.amountFormula;}
      if(x.formula!==undefined){if(text(x.formula))e.amountFormula=text(x.formula,1000);else delete e.amountFormula;}
      if(x.unit)Object.assign(e,unit(flow,x.unit));
      if(x.provider!==undefined)setProvider(e,flow,x.provider);
      if(x.description!==undefined||x.source)note(e,x);
      return {title:p.name,kind:'Process',lines:[{...line(p,x,e,flow),before:old}]};
    },
    remove_exchange(x){
      const p=find('Process',x.process),i=p.exchanges?.findIndex(e=>e.internalId===x.internalId)??-1;
      if(i<0)throw invalid('"'+p.name+'" has no exchange '+x.internalId);
      const e=p.exchanges[i];
      if(e.isQuantitativeReference)throw invalid('The reference flow cannot be removed');
      p.exchanges.splice(i,1);
      return {title:p.name,kind:'Process',lines:[{label:e.isInput?'input':'output',before:show(e,e.flow.name),after:''}]};
    },
    set_parameter(x){
      if(x.process){const p=find('Process',x.process);return {title:p.name,kind:'Process',lines:[parameter(p.parameters??=[],x,'PROCESS_SCOPE')]};}
      const known=store.all('Parameter').find(p=>p.name.toLowerCase()===text(x.name).toLowerCase()&&p.parameterScope!=='PROCESS_SCOPE');
      const drafted=[...draft.values()].find(p=>p['@type']==='Parameter'&&p.name.toLowerCase()===text(x.name).toLowerCase());
      const list=drafted?[drafted]:known?[read('Parameter',known['@id'])]:[];
      const row=parameter(list,x,'GLOBAL_SCOPE');draft.set(at('Parameter',list[0]['@id']),list[0]);
      return {title:'Global parameters',kind:'Parameter',lines:[row]};
    },
    create_system(x){
      const p=find('Process',x.process),e=p.exchanges.find(e=>e.isQuantitativeReference);
      if(!e)throw invalid('"'+p.name+'" has no quantitative reference');
      const amount=x.amount===undefined?e.amount:number(x.amount,'Amount');
      if(!(amount>0))throw invalid('The amount must be positive');
      const o=make('ProductSystem',text(x.name,255)||p.name,{category:text(x.category,500),refProcess:ref(p),refExchange:{internalId:e.internalId},
        targetAmount:amount,targetUnit:e.unit,targetFlowProperty:e.flowProperty,processes:[ref(p)],processLinks:[],linking:'lock'});
      if(text(x.description))o.description=text(x.description);
      keep(x.key,o);
      return {title:o.name,kind:'ProductSystem',lines:[{label:'reference',after:amount+' '+(e.unit?.name||'')+' '+e.flow.name+' · '+p.name}]};
    },
    set_factor(x){
      const c=find('ImpactCategory',x.category),flow=find('Flow',x.flow);
      if(flow.flowType!=='ELEMENTARY_FLOW')throw invalid('Factors belong to elementary flows');
      const u=unit(flow,x.unit),value=number(x.value,'Factor');
      c.impactFactors??=[];
      let f=c.impactFactors.find(f=>f.flow?.['@id']===flow['@id']&&!f.location);
      const old=f&&f.value+' '+c.refUnit+'/'+f.unit?.name;
      if(!f)c.impactFactors.push(f={flow:flowRef(flow)});
      Object.assign(f,{value,...u});delete f.formula;
      return {title:c.name,kind:'ImpactCategory',lines:[{label:'factor',before:old,after:flow.name+' '+value+' '+c.refUnit+'/'+u.unit.name,source:origin(x.source),note:text(x.description,300)}]};
    }
  };
  operations.forEach((x,i)=>{
    const run=Object.hasOwn(handlers,x?.op)&&handlers[x.op];
    if(!run)throw invalid('Step '+(i+1)+': unknown operation "'+x?.op+'"');
    try{steps.push({op:x.op,...run(x)});}catch(e){if(e.statusCode)throw invalid('Step '+(i+1)+' ('+x.op+'): '+e.message);throw e;}
  });
  const writes=[];
  for(const [key,o] of draft){
    if(before.get(key)===JSON.stringify(o))continue;
    writes.push({type:o['@type'],id:o['@id'],object:o});
  }
  // Formulas are resolved once, so that a stored amount never disagrees with its formula.
  const drafts=new Map([...draft.values()].filter(o=>o['@type']==='Parameter').map(o=>[o['@id'],o]));
  const globals=scope([...store.all('Parameter').filter(p=>p.parameterScope!=='PROCESS_SCOPE'&&!drafts.has(p['@id'])),...drafts.values()]);
  for(const p of drafts.values())p.value=globals.look(p.name.toLowerCase(),p.name);
  for(const w of writes)if(w.type==='Process')settle(w.object,globals);
  if(!writes.length)throw invalid('These steps change nothing');
  return {steps,writes,base:[...before].filter(([k])=>writes.some(w=>at(w.type,w.id)===k)).map(([key,json])=>({key,json}))};
}

export function settle(process,globals){
  const local=scope(process.parameters||[],globals);
  for(const p of process.parameters||[])p.value=local.look(p.name.toLowerCase(),p.name);
  for(const e of process.exchanges||[]){
    if(e.amountFormula?.trim())e.amount=local.evaluate(e.amountFormula);
    if(e.costFormula?.trim())e.costValue=local.evaluate(e.costFormula);
  }
  for(const f of process.allocationFactors||[])if(f.formula?.trim())f.value=local.evaluate(f.formula);
}

// Checks an object edited by hand before it is stored.
export function check(store,o){
  const type=o?.['@type'],old=store.get(type,o?.['@id']);
  if(!text(o?.name,255))throw invalid('A name is required');
  if(o.tags)o.tags=[...new Set(o.tags.map(t=>text(t,100).replaceAll(',',' ')).filter(Boolean))];
  if(type==='Process'){
    for(const e of o.exchanges||[])if(e.isAvoidedProduct)e.isInput=store.flowType(e.flow?.['@id'])==='PRODUCT_FLOW';
    const list=o.exchanges||[],main=list.filter(e=>e.isQuantitativeReference),ids=new Set();
    if(main.length!==1)throw invalid('A process needs exactly one quantitative reference');
    for(const e of list){
      const flow=store.need('Flow',e.flow?.['@id']);
      if(!Number.isInteger(e.internalId)||ids.has(e.internalId))throw invalid('Exchange numbers must be unique');
      ids.add(e.internalId);
      if(!e.amountFormula)number(e.amount,'Amount of "'+flow.name+'"');
      const f=(flow.flowProperties||[]).find(p=>p.flowProperty?.['@id']===e.flowProperty?.['@id']);
      const group=f&&store.get('UnitGroup',store.get('FlowProperty',f.flowProperty['@id'])?.unitGroup?.['@id']);
      if(!group?.units?.some(u=>u['@id']===e.unit?.['@id']))throw invalid('Choose a unit that fits "'+flow.name+'"');
      if(e.defaultProvider){
        const own=e.defaultProvider['@id']===o['@id'],p=own?o:store.need('Process',e.defaultProvider['@id']);
        if(!supplies(p,id=>store.flowType(id)).includes(flow['@id']))throw invalid('"'+p.name+'" does not supply "'+flow.name+'"');
      }
    }
    const flow=store.need('Flow',main[0].flow['@id']);
    if(flow.flowType==='ELEMENTARY_FLOW'||!!main[0].isInput!==(flow.flowType==='WASTE_FLOW'))throw invalid('The reference must be a product output or a waste input');
    checkParameters(o.parameters);checkProcessDetails(store,o);
    // Factors of products and exchanges that are gone would stay in the file without any effect.
    if(o.allocationFactors){
      const made=new Set(supplies(o,id=>store.flowType(id)));
      o.allocationFactors=o.allocationFactors.filter(f=>made.has(f.product?.['@id'])&&(f.allocationType!=='CAUSAL_ALLOCATION'||ids.has(f.exchange?.internalId)));
      for(const f of o.allocationFactors)if(!f.formula?.trim()){delete f.formula;number(f.value,'The allocation factor of "'+(f.product.name||'?')+'"');}
    }
    settle(o,scope(store.all('Parameter').filter(p=>p.parameterScope!=='PROCESS_SCOPE')));
    if(!(main[0].amount>0))throw invalid('The reference amount must be positive');
    o.lastInternalId=Math.max(o.lastInternalId||0,...ids);
  }else if(type==='Flow'){
    const list=o.flowProperties||[];
    if(!['PRODUCT_FLOW','WASTE_FLOW','ELEMENTARY_FLOW'].includes(o.flowType))throw invalid('Choose a flow type');
    if(list.filter(p=>p.isRefFlowProperty).length!==1)throw invalid('A flow needs one reference property');
    for(const p of list){store.need('FlowProperty',p.flowProperty?.['@id']);if(!(p.conversionFactor>0))throw invalid('Conversion factors must be positive');}
    checkFlow(store,o,old);
    if(old&&old.flowType!==o.flowType&&store.usedBy('Flow',o['@id'],1).length)throw invalid('The type of a flow in use cannot change');
  }else if(type==='Parameter'){
    if(!nameKey(o.name))throw invalid('Parameter names may only hold letters, digits and _');
    const rest=store.all('Parameter').filter(p=>p['@id']!==o['@id']&&p.parameterScope!=='PROCESS_SCOPE');
    if(rest.some(p=>p.name.toLowerCase()===o.name.toLowerCase()))throw invalid('A parameter with this name already exists');
    checkParameters([o]);o.value=scope([...rest,o]).look(o.name.toLowerCase(),o.name);
  }else if(type==='ProductSystem'){
    store.need('Process',o.refProcess?.['@id']);
    if(o.targetAmount!==undefined&&!(o.targetAmount>0))throw invalid('The amount must be positive');
    checkSystem(store,o);
  }else if(type==='Project')checkProject(store,o);
  else if(type==='SdModel')checkModel(o);
  else if(Object.hasOwn(checks,type))checks[type](store,o,old);
  else throw invalid(type+' cannot be edited here');
  return o;
}

// Problems that can be found without a model or a calculation.
export function review(store,process){
  const found=[],add=(level,textValue,exchangeId)=>found.push({level,text:textValue,exchange:exchangeId});
  const list=process.exchanges||[];
  if(!list.some(e=>e.isQuantitativeReference))add('error','No quantitative reference');
  if(!text(process.description))add('note','No description of scope, year or data source');
  if(!process.location)add('note','No location');
  const seen=new Map();
  for(const e of list){
    const flow=store.get('Flow',e.flow?.['@id']);
    if(!flow){add('error','Flow "'+(e.flow?.name||'?')+'" is missing',e.internalId);continue;}
    const key=flow['@id']+!!e.isInput+(e.defaultProvider?.['@id']||'')+!!e.isAvoidedProduct;
    if(seen.has(key))add('warning','"'+flow.name+'" is listed twice on the same side',e.internalId);seen.set(key,1);
    if(!e.amount&&!e.amountFormula)add('warning','"'+flow.name+'" has the amount 0',e.internalId);
    if(e.amount<0)add('warning','"'+flow.name+'" has a negative amount',e.internalId);
    const supply=!e.isAvoidedProduct&&(flow.flowType==='PRODUCT_FLOW'&&!e.isInput||flow.flowType==='WASTE_FLOW'&&e.isInput);
    if(flow.flowType!=='ELEMENTARY_FLOW'&&!supply){
      if(e.defaultProvider&&!store.get('Process',e.defaultProvider['@id']))add('error','The provider of "'+flow.name+'" is missing',e.internalId);
      else if(!e.defaultProvider){
        const n=store.providers(flow['@id']).length;
        if(!n)add('error','Nothing supplies "'+flow.name+'"',e.internalId);
        else if(n>1)add('warning','"'+flow.name+'" has '+n+' possible providers and none is chosen',e.internalId);
      }
    }
    if(!e.isQuantitativeReference&&/^\[estimate\]/.test(e.description||''))add('warning','"'+flow.name+'" is an estimate that still needs a source',e.internalId);
  }
  const products=new Set(supplies(process,id=>store.flowType(id)));
  if(products.size>1&&(!process.defaultAllocationMethod||process.defaultAllocationMethod==='NO_ALLOCATION'))add('warning','Several products and no allocation method');
  if(list.length===1)add('warning','Only the reference flow is listed');
  // A mass balance is only a hint: it needs every relevant flow to be measured by mass.
  let input=0,output=0,other=0;
  for(const e of list){
    const f=store.get('Flow',e.flow?.['@id']),p=f?.flowProperties?.find(p=>p.flowProperty?.name==='Mass');
    const u=p&&store.get('UnitGroup',store.get('FlowProperty',e.flowProperty?.['@id'])?.unitGroup?.['@id'])?.units?.find(u=>u['@id']===e.unit?.['@id']);
    if(!u||e.isAvoidedProduct){other++;continue;}
    if(e.flowProperty?.name!=='Mass'){other++;continue;}
    if(e.isInput)input+=e.amount*u.conversionFactor;else output+=e.amount*u.conversionFactor;
  }
  if(input&&output&&Math.abs(input-output)/Math.max(input,output)>.1)add('note','Mass in '+(+input.toPrecision(4))+' kg, mass out '+(+output.toPrecision(4))+' kg'+(other?' ('+other+' flows without mass not counted)':''));
  return found;
}
