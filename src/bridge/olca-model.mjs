import {randomUUID} from 'node:crypto';
import {invalid} from '../core/errors.mjs';

const ref=(type,id)=>{
  if(typeof id!=='string'||!id||id.length>128)throw invalid('请选择有效的建模对象');
  return {'@type':type,'@id':id};
};
const links=['PREFER_DEFAULTS','ONLY_DEFAULTS','IGNORE_DEFAULTS'];
const types=['PRODUCT_FLOW','WASTE_FLOW','ELEMENTARY_FLOW'];

export async function modelLca(rpc,args){
  const {mode,kind}=args;
  async function get(type,id){
    const obj=await rpc('data/get',ref(type,id));
    if(obj?.['@id']!==id)throw invalid('建模对象已变化，请重新连接');
    return obj;
  }
  const providerCache=new Map();
  async function providers(flow){
    if(providerCache.has(flow))return providerCache.get(flow);
    const items=await rpc('data/get/providers',ref('Flow',flow));
    if(!Array.isArray(items))throw invalid('openLCA 返回格式异常');
    const options=items.map(x=>x?.provider).filter(p=>p?.['@type']==='Process');
    providerCache.set(flow,options);
    return options;
  }
  if(mode==='catalog'){
    if(!['Flow','FlowProperty','Process'].includes(kind))throw invalid('请选择有效的建模对象');
    const list=await rpc('data/get/descriptors',{'@type':kind});
    if(!Array.isArray(list))throw invalid('openLCA 返回格式异常');
    return list.map(r=>({id:r['@id'],name:r.name,type:r.flowType,unit:r.refUnit,category:r.category,location:r.location}));
  }
  async function unitsFor(flow,cache){
    if(!Array.isArray(flow.flowProperties))throw invalid('openLCA 返回格式异常');
    const property=flow.flowProperties?.find(p=>p.isRefFlowProperty)?.flowProperty?.['@id'];
    if(!cache.has(property)){
      const prop=await get('FlowProperty',property);
      const group=await get('UnitGroup',prop.unitGroup?.['@id']);
      if(!Array.isArray(group.units))throw invalid('openLCA 返回格式异常');
      cache.set(property,group.units.map(u=>({id:u['@id'],name:u.name,reference:!!u.isRefUnit})));
    }
    return {property,options:cache.get(property)};
  }
  if(mode==='units')return (await unitsFor(await get('Flow',args.flow),new Map())).options;
  if(mode==='providers')return (await providers(args.flow)).map(p=>({id:p['@id'],name:p.name,location:p.location}));
  if(mode!=='create'||!['Flow','Process','ProductSystem'].includes(kind))throw invalid('请选择有效的建模对象');
  let saved;
  if(kind==='ProductSystem'){
    const process=await get('Process',args.process);
    if(!process.exchanges?.some(e=>e.isQuantitativeReference)||!links.includes(args.linking))throw invalid('请检查参考过程与链接策略');
    saved=await rpc('data/create/system',{process:ref('Process',args.process),
      config:{providerLinking:args.linking,preferUnitProcesses:args.preferUnit===true}});
  }else{
    const name=String(args.name||'').trim();
    if(!name||name.length>255)throw invalid('请填写名称');
    const obj={...ref(kind,randomUUID()),name,version:'01.00.000',lastChange:new Date().toISOString()};
    if(kind==='Flow'){
      if(!types.includes(args.type))throw invalid('请选择流类型');
      await get('FlowProperty',args.property);
      obj.flowType=args.type;
      obj.flowProperties=[{flowProperty:ref('FlowProperty',args.property),isRefFlowProperty:true,conversionFactor:1}];
    }else{
      const rows=args.rows;
      if(!Array.isArray(rows)||!rows.length||rows.length>200)throw invalid('需要 1 至 200 个交换项');
      obj.processType='UNIT_PROCESS';
      obj.exchanges=[];
      const units=new Map();
      for(const [i,row] of rows.entries()){
        if(!Number.isFinite(row.amount)||row.amount<=0)throw invalid('交换量必须为正数');
        const flow=await get('Flow',row.flow);
        const waste=flow.flowType==='WASTE_FLOW';
        if(!i&&!['PRODUCT_FLOW','WASTE_FLOW'].includes(flow.flowType))throw invalid('参考流须为产品或废物流');
        const {property,options}=await unitsFor(flow,units);
        const unit=options.find(u=>row.unit?u.id===row.unit:u.reference);
        if(!unit)throw invalid('单位与流属性不匹配');
        const isInput=i===0?waste:row.input===true;
        const exchange={internalId:i+1,isInput,isQuantitativeReference:i===0,amount:row.amount,
          flow:ref('Flow',row.flow),flowProperty:ref('FlowProperty',property),unit:ref('Unit',unit.id)};
        if(typeof row.description==='string'&&row.description.trim())exchange.description=row.description.trim().slice(0,2000);
        if(row.provider){
          if(!i||isInput===waste||flow.flowType==='ELEMENTARY_FLOW'||!(await providers(row.flow)).some(p=>p['@id']===row.provider))
            throw invalid('供应过程与流不匹配');
          exchange.defaultProvider=ref('Process',row.provider);
        }
        obj.exchanges.push(exchange);
      }
      obj.lastInternalId=rows.length;
    }
    saved=await rpc('data/put',obj);
    if(saved?.['@id']!==obj['@id'])throw invalid('未确认写入，请刷新列表核对');
  }
  const id=saved?.['@id'];
  if(!id)throw invalid('未确认写入，请刷新列表核对');
  const record=await get(kind,id);
  return {id,name:record.name,unit:saved.refUnit,type:record.flowType,
    processes:record.processes?.length,links:record.processLinks?.length};
}
