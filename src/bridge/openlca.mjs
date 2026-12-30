import {setTimeout as sleep} from 'node:timers/promises';
import {browseLca} from './olca-browser.mjs';
import {modelLca} from './olca-model.mjs';
import {invalid} from '../core/errors.mjs';

export const partsKept=12;
// What each process adds by itself, largest first. Processes of one name count together; the rest is one sum, so that
// the parts always make up the total.
export function largest(values,total){
  const by=new Map();
  for(const v of values){
    const name=v?.techFlow?.provider?.name||v?.techFlow?.flow?.name;
    if(name&&Number.isFinite(v.amount)&&v.amount)by.set(name,(by.get(name)||0)+v.amount);
  }
  const list=[...by].sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,partsKept).map(([name,amount])=>[name.slice(0,300),amount]);
  const rest=total-list.reduce((s,p)=>s+p[1],0);
  return list.length?[...list,...(Math.abs(rest)>Math.abs(total)*1e-9?[['',rest]]:[])]:null;
}
// The totals stand without them, so nothing here stops a calculation. Both names of the call are in the documentation of openLCA 2.
async function contributions(rpc,ref,rows){
  const parts={},end=Date.now()+90000;let calls=['result/impact-contributions-of','result/direct-impact-values-of'];
  for(const {impactCategory:k,amount} of rows){
    if(Date.now()>end||!calls.length)break;
    for(const name of [...calls])try{
      const values=await rpc(name,{...ref,impactCategory:{'@type':'ImpactCategory','@id':k['@id']}});
      if(!Array.isArray(values))throw Error();
      calls=[name];
      const list=largest(values,amount);
      if(list)parts[k.name]=list;
      break;
    }catch{calls=calls.filter(c=>c!==name);}
  }
  return parts;
}
export async function openLca(args){
  const {port,mode,system,method,amount}=args;
  if(!Number.isInteger(port)||port<1024||port>65535)throw invalid('端口范围为 1024 至 65535');
  let seq=0;
  async function rpc(name,params){
    const id=++seq;
    let data;
    try{
      const res=await fetch('http://127.0.0.1:'+port+'/',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(name==='data/create/system'?180000:['result/calculate','result/impact-contributions-of','result/direct-impact-values-of'].includes(name)?60000:15000),
        headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method:name,params})
      });
      if(!res.ok)throw Error();
      data=await res.json();
    }catch{throw invalid('无法连接 openLCA，请打开数据库、启动 IPC 服务并核对端口。');}
    if(data?.id!==id)throw invalid('openLCA 返回格式异常');
    if(data.error)throw invalid('openLCA · '+data.error.message);
    return data.result;
  }
  async function list(type){
    const rows=await rpc('data/get/descriptors',{'@type':type});
    if(!Array.isArray(rows))throw invalid('openLCA 返回格式异常');
    return rows.map(r=>({id:r['@id'],name:r.name||r['@id'],unit:r.refUnit||'',category:r.category||''}))
      .sort((a,b)=>a.name.localeCompare(b.name));
  }
  if(mode==='browse')return browseLca(rpc,args);
  if(['catalog','providers','units','create'].includes(mode))return modelLca(rpc,args);
  if(mode==='describe'){
    // What the other side knows about the system. Anything it does not give stays undefined.
    const read=async(type,id)=>{try{const o=await rpc('data/get',{'@type':type,'@id':id});return o?.['@id']===id?o:null;}catch{return null;}};
    const s=await read('ProductSystem',system),m=await read('ImpactMethod',method),flow=s&&(await read('Process',s.refProcess?.['@id']))?.exchanges?.find(e=>e.internalId===s.refExchange?.internalId)?.flow;
    return {system:s&&{name:s.name,version:s.version,process:s.refProcess?.['@id'],flow:flow?.['@id'],amount:s.targetAmount,unit:s.targetUnit?.name,processes:s.processes?.length||0,links:s.processLinks?.length||0},
      method:m&&{name:m.name,version:m.version,categories:m.impactCategories?.length||0}};
  }
  if(mode==='list')return {systems:await list('ProductSystem'),methods:await list('ImpactMethod')};
  if(mode!=='calculate'||![system,method].every(id=>typeof id==='string'&&id.length>0&&id.length<=128)
     ||!Number.isFinite(amount)||amount<=0)throw invalid('请选择产品系统、评价方法并输入正数');
  let state=await rpc('result/calculate',{...args.setup,amount,target:{'@type':'ProductSystem','@id':system},
    impactMethod:{'@type':'ImpactMethod','@id':method}});
  const id=state?.['@id'];
  if(!id)throw invalid(state?.error||'openLCA 返回格式异常');
  const ref={'@id':id};
  try{
    const end=Date.now()+180000;
    while(!state?.isReady&&!state?.error){
      if(Date.now()>end)throw invalid('openLCA 计算超时');
      await sleep(500);
      state=await rpc('result/state',ref);
      if(!state)throw invalid('openLCA 返回格式异常');
    }
    if(state.error)throw invalid('openLCA · '+state.error);
    const rows=await rpc('result/total-impacts',ref);
    if(!Array.isArray(rows)||!rows.length||rows.some(r=>!r?.impactCategory?.name||args.ids!==true&&!Number.isFinite(r.amount)))
      throw invalid('未获得有效的环境影响结果');
    const totals=rows.map(r=>[r.impactCategory.name,r.amount,r.impactCategory.refUnit||'']);
    if(args.ids===true)return rows.map(r=>({id:r.impactCategory['@id'],name:r.impactCategory.name,unit:r.impactCategory.refUnit||'',amount:Number.isFinite(r.amount)?r.amount:null}));
    if(args.contributions!==true)return totals;
    return {rows:totals,parts:await contributions(rpc,ref,rows)};
  }finally{await rpc('result/dispose',ref).catch(()=>{});}
}
