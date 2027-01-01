import {DatabaseSync} from 'node:sqlite';
// Answers one query. The views show the parts of the data sets that people usually ask for as plain tables.
const get=(...x)=>x.map(([path,name])=>`json_extract(o.json,'$.${path}') AS ${name}`).join(','),part=(...x)=>x.map(([path,name])=>`json_extract(e.value,'$.${path}') AS ${name}`).join(',');
export const views={
  processes:`SELECT o.id,o.name,o.category,json_extract(o.extra,'$.location') AS location,${get(['processType','type'],['version','version'],['lastChange','last_change'])} FROM objects o WHERE o.type='Process'`,
  flows:`SELECT o.id,o.name,o.category,json_extract(o.extra,'$.flowType') AS type,json_extract(o.extra,'$.unit') AS unit,${get(['cas','cas'],['formula','formula'])} FROM objects o WHERE o.type='Flow'`,
  exchanges:`SELECT o.id AS process_id,o.name AS process,${part(['internalId','number'],['flow.@id','flow_id'],['flow.name','flow'],['amount','amount'],['unit.name','unit'],['amountFormula','formula'],['isInput','is_input'],['isQuantitativeReference','is_reference'],['isAvoidedProduct','is_credit'],['defaultProvider.@id','provider_id'],['defaultProvider.name','provider'])} FROM objects o,json_each(o.json,'$.exchanges') e WHERE o.type='Process'`,
  impact_categories:`SELECT o.id,o.name,o.category,${get(['refUnit','unit'])} FROM objects o WHERE o.type='ImpactCategory'`,
  impact_factors:`SELECT o.id AS category_id,o.name AS category,${part(['flow.@id','flow_id'],['flow.name','flow'],['value','value'],['unit.name','unit'],['formula','formula'],['location.name','location'])} FROM objects o,json_each(o.json,'$.impactFactors') e WHERE o.type='ImpactCategory'`,
  impact_methods:`SELECT o.id AS method_id,o.name AS method,${part(['@id','category_id'],['name','category'])} FROM objects o,json_each(o.json,'$.impactCategories') e WHERE o.type='ImpactMethod'`,
  product_systems:`SELECT o.id,o.name,o.category,${get(['refProcess.@id','process_id'],['refProcess.name','process'],['targetAmount','amount'],['targetUnit.name','unit'])} FROM objects o WHERE o.type='ProductSystem'`,
  parameters:`SELECT '' AS owner_id,'' AS owner,o.name,${get(['value','value'],['formula','formula'],['description','description'])} FROM objects o WHERE o.type='Parameter' UNION ALL SELECT o.id,o.name,${part(['name','name'],['value','value'],['formula','formula'],['description','description'])} FROM objects o,json_each(o.json,'$.parameters') e WHERE o.type IN ('Process','ImpactCategory')`
};
const limit=5000;
let input='';for await(const d of process.stdin)input+=d;
if(input)try{
  const {file,text}=JSON.parse(input),started=performance.now(),db=new DatabaseSync(file,{readOnly:true});db.exec('PRAGMA busy_timeout=5000');
  for(const [name,sql] of Object.entries(views))db.exec('CREATE TEMP VIEW '+name+' AS '+sql);
  db.exec('PRAGMA query_only=ON');
  const q=db.prepare(text),columns=q.columns().map(c=>c.name),rows=[];q.setReturnArrays?.(true);let more=false;
  for(const r of q.iterate()){if(rows.length>=limit){more=true;break;}rows.push((Array.isArray(r)?r:Object.values(r)).map(v=>v instanceof Uint8Array?'('+v.length+' bytes)':typeof v==='string'&&v.length>2000?v.slice(0,2000)+'…':v));}
  process.stdout.write(JSON.stringify({columns,rows,more,ms:Math.round(performance.now()-started)}));
}catch(e){process.stdout.write(JSON.stringify({error:'SQL: '+e.message}));}
