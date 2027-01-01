import {plan,review} from '../core/operations.mjs';
import {grouped} from '../core/analysis.mjs';
import {invalid} from '../core/errors.mjs';
import {judged,shared,read} from './evidence.mjs';

const str={type:'string'},num={type:'number'};
const kinds=['Flow','Process','ProductSystem','ImpactMethod','ImpactCategory','Parameter','FlowProperty','Location'];
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const target={target_type:{enum:['Process','ProductSystem']},target_id:str,method_id:str,amount:{type:'number',exclusiveMinimum:0,description:'In the reference unit of the product. Omit for the stored amount.'},
  allocation:{enum:['DEFAULT','NONE','PHYSICAL','ECONOMIC','CAUSAL']},regionalized:{type:'boolean',description:'Use impact factors for single places where the method has them. Off by default, as in openLCA.'},parameters:{type:'object',additionalProperties:{type:'number'},description:'Parameter values for this run only. Use "name" for global and "processId::name" for process parameters.'}};
export const tools=[
  {name:'lca_overview',description:'Counts, impact methods and product systems of the open LCA database.',inputSchema:obj({})},
  {name:'lca_search',description:'Search objects by words in name, category, location or ID. Search before proposing new flows, and reuse existing ones.',
    inputSchema:obj({type:{enum:kinds},query:str,limit:{type:'integer',minimum:1,maximum:60}},['type'])},
  {name:'lca_get',description:'Read one object: exchanges with internalId, units, providers, parameters, or impact factors.',inputSchema:obj({type:{enum:kinds},id:str},['type','id'])},
  {name:'lca_check',description:'Rule-based check of a process: missing providers, estimates, allocation, mass hint.',inputSchema:obj({process_id:str},['process_id'])},
  {name:'lca_calculate',description:'Calculate impacts, life cycle costs and, with a set, the single score. Without method_id only the inventory and costs. Returns totals, warnings and a result_id. The status of a total is valid, partial (the value of openLCA, but the listed issues are missing in it), unavailable or failed (no value). Always tell the user about any status other than valid. Never compute impacts yourself.',inputSchema:obj({...target,nw_set_id:{type:'string',description:'Normalisation and weighting set of the method, from lca_get. Adds normalised and weighted values and a single score.'},parameter_set:{type:'string',description:'Name of a parameter set of the product system. The baseline set if left out.'}},['target_type','target_id'])},
  {name:'lca_breakdown',description:'One impact category or the costs of a calculated result, added up by place, process category, tag or analysis group.',
    inputSchema:obj({result_id:str,category_id:{type:'string',description:'As in lca_contributions'},by:{enum:['location','category','tag','group']}},['result_id','category_id','by'])},
  {name:'lca_contributions',description:'Largest processes and elementary flows behind one impact category of a calculated result. category_id can also be "cost:net" or "flow:<flow id>" for a flow of the inventory.',
    inputSchema:obj({result_id:str,category_id:str,limit:{type:'integer',minimum:1,maximum:40}},['result_id','category_id'])},
  {name:'lca_upstream',description:'One step of the supply chain behind an impact category or cost of a calculated result: the product at the path and what it needs, largest first. path holds the node numbers returned before, and starts as [0].',
    inputSchema:obj({result_id:str,category_id:{type:'string',description:'As in lca_contributions'},path:{type:'array',items:{type:'integer',minimum:0},maxItems:60},limit:{type:'integer',minimum:1,maximum:60}},['result_id','category_id'])},
  {name:'lca_usage',description:'Everything that uses one object, for example the processes with a flow. Read it before proposing to change or replace something.',inputSchema:obj({type:{enum:kinds},id:str},['type','id'])},
  {name:'lca_papers',description:'Papers and tables attached to the database that the user has shared with you, with the pages you may read.',inputSchema:obj({})},
  {name:'lca_read_paper',description:'The text of shared pages of a paper. Columns of a table are separated by tabs. With find, only pages with these words are returned.',inputSchema:obj({source_id:str,from:{type:'integer',minimum:1},to:{type:'integer',minimum:1},find:str},['source_id'])},
  {name:'lca_propose',description:'Draft changes for the user to review. Nothing is saved until the user confirms in the app. Put related steps in one call and refer to new objects as "$key".',
    inputSchema:obj({title:str,reason:str,operations:{type:'array',minItems:1,maxItems:100,items:{type:'object',required:['op'],properties:{
      op:{enum:['create_flow','create_process','add_exchange','update_exchange','remove_exchange','set_parameter','create_system','set_factor']},
      key:{type:'string',description:'Name for a new object, used later as "$key"'},name:str,category:str,location:str,description:str,
      flowType:{enum:['product','waste','elementary']},property:{type:'string',description:'Flow property such as Mass, Energy, Volume'},
      process:str,flow:{type:'string',description:'ID, "$key" or exact name'},internalId:{type:'integer'},amount:num,value:num,unit:str,input:{type:'boolean'},avoided:{type:'boolean',description:'Credit for a substituted product'},
      provider:str,formula:str,source:{enum:['user','database','document','estimate'],description:'Where the number comes from. Use estimate for anything you supply yourself.'},evidence:{type:'object',description:'Where a number from a paper stands. Give it for every number with the source "document" that comes from lca_read_paper.',properties:{source_id:str,page:{type:'integer',description:'Page number as given by lca_read_paper'},table:str,quote:{type:'string',description:'The sentence or table row, copied word for word, with the number in it'},original:{type:'object',properties:{amount:num,unit:str,factor:{type:'number',description:'amount = original amount × factor'},note:{type:'string',description:'How the factor comes about, for example "per t to per kg"'}},required:['amount','unit']}},required:['source_id','page','quote','original']},
      reference:{type:'object',properties:{flow:str,amount:num,unit:str,source:{enum:['user','database','document','estimate']}}},
      exchanges:{type:'array',items:{type:'object',properties:{flow:str,amount:num,unit:str,input:{type:'boolean'},avoided:{type:'boolean'},provider:str,formula:str,description:str,source:{enum:['user','database','document','estimate']},evidence:{type:'object',description:'As above',properties:{source_id:str,page:{type:'integer'},table:str,quote:str,original:{type:'object',properties:{amount:num,unit:str,factor:num,note:str},required:['amount','unit']}},required:['source_id','page','quote','original']}},required:['flow','amount','source']}},
      parameters:{type:'array',items:{type:'object',properties:{name:str,value:num,formula:str,description:str,source:{enum:['user','database','document','estimate']}},required:['name']}}
    }}}},['title','operations'])}
];
const round=v=>typeof v==='number'?+v.toPrecision(7):v;

// run.proposals collects drafts. The model has no tool that writes.
export function callTool({store,engine,run},name,a={}){
  if(name==='lca_overview')return {database:run.database,counts:store.counts(),methods:store.list('ImpactMethod',{limit:60}).map(m=>({id:m.id,name:m.name})),
    systems:store.list('ProductSystem',{limit:60}).map(s=>({id:s.id,name:s.name}))};
  if(name==='lca_search'){
    if(!kinds.includes(a.type))throw invalid('Unknown type');
    const limit=Math.min(60,Math.max(1,a.limit||25)),rows=store.list(a.type,{query:a.query||'',limit:limit+1});
    return {rows:rows.slice(0,limit),more:rows.length>limit};
  }
  if(name==='lca_get'){
    if(!kinds.includes(a.type))throw invalid('Unknown type');
    const o=store.need(a.type,a.id),base={id:o['@id'],name:o.name,category:o.category,description:o.description,location:o.location?.name};
    if(a.type==='Process')return {...base,allocation:o.defaultAllocationMethod,parameters:(o.parameters||[]).map(p=>({name:p.name,value:p.value,formula:p.formula,description:p.description})),
      exchanges:(o.exchanges||[]).slice(0,400).map(e=>({internalId:e.internalId,side:e.isAvoidedProduct?'credit':e.isInput?'input':'output',reference:e.isQuantitativeReference||undefined,
        flow:e.flow?.name,flow_id:e.flow?.['@id'],flow_type:store.flowType(e.flow?.['@id']),amount:e.amount,formula:e.amountFormula,unit:e.unit?.name,provider:e.defaultProvider?.name,provider_id:e.defaultProvider?.['@id'],description:e.description})),
      exchange_count:o.exchanges?.length||0};
    if(a.type==='Flow')return {...base,flow_type:o.flowType,properties:(o.flowProperties||[]).map(p=>({name:p.flowProperty?.name,reference:p.isRefFlowProperty,factor:p.conversionFactor})),
      providers:o.flowType==='ELEMENTARY_FLOW'?undefined:store.providers(o['@id']).slice(0,60)};
    if(a.type==='ImpactMethod')return {...base,sets:(o.nwSets||[]).map(x=>({id:x['@id'],name:x.name})),categories:(o.impactCategories||[]).map(c=>({id:c['@id'],name:c.name,unit:c.refUnit||store.get('ImpactCategory',c['@id'])?.refUnit}))};
    if(a.type==='ImpactCategory')return {...base,unit:o.refUnit,factor_count:o.impactFactors?.length||0,factors:(o.impactFactors||[]).slice(0,200).map(f=>({flow:f.flow?.name,flow_id:f.flow?.['@id'],value:f.value,per:f.unit?.name,location:f.location?.name}))};
    if(a.type==='ProductSystem')return {...base,process:o.refProcess?.name,process_id:o.refProcess?.['@id'],amount:o.targetAmount,unit:o.targetUnit?.name,parameter_sets:(o.parameterSets||[]).map(x=>x.name)};
    return {...base,value:o.value,formula:o.formula,code:o.code};
  }
  if(name==='lca_check')return {findings:review(store,store.need('Process',a.process_id))};
  if(name==='lca_calculate'){
    const r=engine.calculate({target:{type:a.target_type,id:a.target_id,...(a.parameter_set&&{set:a.parameter_set})},method:a.method_id||null,nwSet:a.nw_set_id,amount:a.amount,allocation:a.allocation,regionalized:a.regionalized===true,parameters:a.parameters});
    run.results.push(r.id);
    return {result_id:r.id,target:r.target.name,product:r.product,amount:r.amount,unit:r.unit,method:r.method?.name||'none',allocation:r.allocation,parameter_set:r.target.set,costs:r.costs?{net:round(r.costs.net),currency:r.costs.currency,status:r.costs.status}:undefined,
      weighting:r.nw&&{set:r.nw.name,unit:r.nw.unit,score:round(r.nw.score),complete:r.nw.complete,rows:r.nw.rows.map(x=>({name:x.name,normalised:round(x.normalised),weighted:round(x.weighted),...(x.cover!=='counted'&&{in_score:x.cover})}))},...(!r.method&&{inventory:r.inventory.slice(0,200).map(f=>({id:f.id,name:f.name,input:f.input,amount:round(f.amount),unit:f.unit})),inventory_count:r.inventory.length}),regionalized:r.regionalized,processes:r.check.processes,
      status:r.status,impacts:r.impacts.map(({issues,more,...i})=>({...i,amount:round(i.amount),...(issues.length&&{issue_count:issues.length+(more||0),issues:issues.slice(0,8).map(x=>({code:x.code,flow:x.flow?.name,places:x.places,processes:x.processes.map(p=>p.name),times:x.count}))})})),warnings:r.warnings.map(w=>({text:w.text,count:w.count,where:w.where.map(x=>x.name)}))};
  }
  if(name==='lca_breakdown'){
    const g=grouped(engine,{result:a.result_id,category:a.category_id,by:a.by});
    return {name:g.name,unit:g.unit,total:round(g.total),overlap:g.overlap||undefined,rows:g.rows.slice(0,40).map(x=>({name:x.label||'none',amount:round(x.amount)})),more:Math.max(0,g.rows.length-40)};
  }
  if(name==='lca_contributions'){
    const c=engine.contributions({result:a.result_id,category:a.category_id,limit:Math.min(40,a.limit||12)});
    const share=v=>c.total?+(v/c.total*100).toFixed(1):null;
    return {category:c.category,total:round(c.total),processes:c.processes.map(p=>({id:p.process,name:p.name,location:p.location,amount:round(p.amount),percent:share(p.amount)})),
      flows:c.flows.map(f=>({id:f.id,name:f.name,amount:round(f.amount),percent:share(f.amount)})),rest:round(c.rest)};
  }
  if(name==='lca_upstream'){
    const t=engine.tree({result:a.result_id,category:a.category_id,path:a.path||[0]}),row=x=>({node:x.node,name:x.name,location:x.location,product:x.product,need:round(x.need),unit:x.unit,amount:round(x.amount),direct:round(x.direct),percent:t.total?+(x.amount/t.total*100).toFixed(1):null}),limit=Math.min(60,Math.max(1,a.limit||15));
    return {unit:t.unit,total:round(t.total),self:row(t.self),inputs:t.children.slice(0,limit).map(row),more:Math.max(0,t.children.length-limit)};
  }
  if(name==='lca_usage'){if(!kinds.includes(a.type))throw invalid('Unknown type');store.need(a.type,a.id);const u=store.usedBy(a.type,a.id,201);return {used_by:u.slice(0,200),more:u.length>200};}
  if(name==='lca_papers')return {papers:store.all('Source').filter(s=>shared(store,s['@id'])).map(s=>({source_id:s['@id'],name:s.name,reference:s.textReference,file:store.attached(s['@id'])?.name,pages:shared(store,s['@id'])}))};
  if(name==='lca_read_paper')return read(store,a);
  if(name==='lca_propose'){
    if(run.proposals.filter(p=>p.state==='open').length>=10)throw invalid('Too many open proposals. The user has to answer some of them first');
    const p=plan(store,a.operations);
    const draft={title:String(a.title||'Changes').slice(0,200),reason:String(a.reason||'').slice(0,2000),steps:p.steps,plan:p,operations:structuredClone(a.operations),state:'open'};
    const show=()=>{draft.id=run.id+'-'+(run.proposals.length+1);run.proposals.push(draft);run.notify?.();return {proposal:draft.id,status:'Shown to the user for review. Nothing is saved yet.',steps:p.steps.length};};
    if(!p.steps.some(s=>s.lines.some(l=>l.evidence)))return show();
    // The assistant and the person hear at once which numbers cannot be found where they are said to stand.
    return judged(store,draft).then(rows=>{
      draft.unverified=rows.filter(r=>r.verdict&&r.verdict.state!=='verified').length;const doubtful=rows.filter(r=>r.verdict?.state==='doubtful'),done=show();
      return doubtful.length?{...done,not_verified:doubtful.slice(0,40).map(r=>({line:r.after,problems:r.verdict.problems})),advice:'These numbers were not found as given. Read the page again. If you were wrong, say so and draft a corrected proposal.'}:done;});
  }
  throw invalid('Unknown tool');
}
