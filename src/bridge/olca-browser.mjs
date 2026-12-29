import {invalid} from '../core/errors.mjs';

const kinds=['ProductSystem','Process','Flow','ImpactMethod'];
function ref(r){
  if(!r?.['@id'])return null;
  return {id:r['@id'],kind:r['@type'],name:r.name||r['@id'],location:r.location,unit:r.refUnit,type:r.flowType};
}

export async function browseLca(rpc,{kind,id}){
  if(!kinds.includes(kind))throw invalid('请选择有效的建模对象');
  if(id===undefined){
    const rows=await rpc('data/get/descriptors',{'@type':kind});
    if(!Array.isArray(rows))throw invalid('openLCA 返回格式异常');
    return rows.filter(r=>r?.['@id']).map(r=>({...ref(r),category:r.category||''}));
  }
  if(typeof id!=='string'||!id||id.length>128)throw invalid('请选择有效的建模对象');
  const key={'@type':kind,'@id':id};
  const obj=await rpc('data/get',key);
  if(obj?.['@id']!==id||obj['@type']!==kind)throw invalid('建模对象已变化，请重新连接');
  const result={...ref(obj),description:obj.description,category:obj.category,version:obj.version};
  if(kind==='Process'){
    result.location=obj.location?.name||obj.location?.code;
    result.rows=(obj.exchanges||[]).map(e=>({
      flow:ref(e.flow),provider:ref(e.defaultProvider),input:!!e.isInput,reference:!!e.isQuantitativeReference,
      amount:e.amount,unit:e.unit?.name,formula:e.amountFormula
    }));
  }else if(kind==='ProductSystem'){
    result.root=ref(obj.refProcess);
    result.processes=(obj.processes||[]).map(ref).filter(Boolean);
    result.links=(obj.processLinks||[]).map(l=>({flow:ref(l.flow),provider:ref(l.provider),process:ref(l.process)}));
  }else if(kind==='Flow'){
    result.properties=(obj.flowProperties||[]).map(p=>({property:ref(p.flowProperty),reference:p.isRefFlowProperty,factor:p.conversionFactor}));
    if(obj.flowType!=='ELEMENTARY_FLOW'){
      const providers=await rpc('data/get/providers',key);
      if(!Array.isArray(providers))throw invalid('openLCA 返回格式异常');
      result.providers=providers.map(p=>ref(p?.provider)).filter(Boolean);
    }
  }else result.categories=(obj.impactCategories||[]).map(ref).filter(Boolean);
  return result;
}
