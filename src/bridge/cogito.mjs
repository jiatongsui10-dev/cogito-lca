import {invalid} from '../core/errors.mjs';
import {freeze,frozen,sourcesOf,stale} from '../core/frozen.mjs';

// What the Cogito research client may ask: POST /cogito/v1/<name> with JSON. It reads and calculates. It cannot change a model, and a paper is only previewed.
const kept=a=>JSON.stringify([a.system,a.process||null,a.set||null,a.method||null,a.amount??null,a.allocation||'DEFAULT',!!a.regionalized,Object.entries(a.parameters||{}).sort()]);
const brief=r=>({run:r.id,name:r.name,at:r.at,digest:r.digest,target:r.target,product:r.product,amount:r.amount,unit:r.unit,method:r.method,status:r.status});
export function cogito({store,engine,name,software},ask,a={}){
  const text=(v,what,max=200)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw invalid(what);return v.trim();},one=id=>frozen(store,text(id,'A run is needed'));
  switch(ask){
    case 'info':return {api:1,software,database:name,revision:store.revision};
    case 'systems':return {systems:store.all('ProductSystem').slice(0,5000).map(s=>({id:s['@id'],name:s.name,category:s.category||'',process:s.refProcess?.name||'',amount:s.targetAmount,sets:(s.parameterSets||[]).map(x=>({name:x.name,baseline:!!x.isBaseline}))}))};
    case 'methods':return {methods:store.all('ImpactMethod').slice(0,1000).map(m=>({id:m['@id'],name:m.name,categories:(m.impactCategories||[]).map(c=>({id:c['@id'],name:c.name}))}))};
    case 'parameters':return {parameters:engine.parameters({type:'ProductSystem',id:text(a.system,'A product system is needed')}).slice(0,5000).map(({key,name,process,value,description})=>({key,name,process,value,description}))};
    // The same request twice, for example after a lost connection, gives the same run.
    case 'calculate':{
      const request=text(a.request,'A request needs an ID of up to 100 characters',100),as=kept(a),old=store.db.prepare("SELECT id FROM scenarios WHERE json_extract(json,'$.request.id')=?").get(request);
      if(old){const r=one(old.id);if(r.request.as!==as)throw invalid('This request ID was already used with other settings');return {...brief(r),repeated:true,impacts:r.impacts};}
      const target={type:a.process?'Process':'ProductSystem',id:text(a.process||a.system,'A product system is needed'),...(a.set&&{set:text(a.set,'Unknown parameter set')})};
      const known=new Set(engine.parameters(target).map(p=>p.key));for(const k of Object.keys(a.parameters||{}))if(!known.has(k))throw invalid('Unknown parameter "'+k.split('::').at(-1)+'"');
      const id=freeze(store,engine,{target,method:a.method||null,amount:a.amount,allocation:a.allocation||'DEFAULT',regionalized:!!a.regionalized,parameters:a.parameters||{}},a.name||'Cogito '+new Date().toISOString().slice(0,16).replace('T',' '),{id:request,as,from:'cogito'}),r=one(id);
      return {...brief(r),repeated:false,impacts:r.impacts};
    }
    case 'runs':return {runs:store.db.prepare('SELECT id FROM scenarios ORDER BY at DESC LIMIT 1000').all().map(r=>brief(frozen(store,r.id)))};
    case 'run':{const r=one(a.run),{request,...rest}=r;return {...rest,run:r.id,request:request?.id,current:r.revision===store.revision};}
    case 'sources':{const target=a.run?one(a.run).target:{type:'ProductSystem',id:text(a.system,'A product system is needed')};return {...sourcesOf(store,engine,{type:target.type,id:target.id,...(target.set&&{set:target.set})}),note:'Read from the model as it is now'};}
    case 'preview':{
      if(!Array.isArray(a.pairs)||!a.pairs.length||a.pairs.length>50)throw invalid('Choose an older and a newer result');
      const pairs=a.pairs.map(p=>({from:one(p.from),to:one(p.to)}));return {...stale(a.text,pairs),runs:pairs.map(p=>({from:brief(p.from),to:brief(p.to)})),note:'A preview. Nothing was changed'};
    }
    default:throw invalid('Unknown request');
  }
}
