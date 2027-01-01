import {invalid} from '../core/errors.mjs';

// The complete list of flows, units, places and currencies of openLCA. It has no licence of its own, so it is not part of this program:
// it is fetched from GreenDelta's public repository when someone asks for it.
const at='https://raw.githubusercontent.com/GreenDelta/data/master/refdata/';
export function table(text){
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c!=='"')cell+=c;else if(text[i+1]==='"'){cell+='"';i++;}else quoted=false;}
    else if(c==='"')quoted=true;else if(c===','){row.push(cell);cell='';}
    else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell='';}else if(c!=='\r')cell+=c;
  }
  if(cell||row.length){row.push(cell);rows.push(row);}
  const head=rows.shift()||[];return rows.filter(r=>r.length>1).map(r=>Object.fromEntries(head.map((h,i)=>[h.trim(),r[i]??''])));
}
export function objects({unit_groups,units,flow_properties,flows,currencies,locations}){
  const base=(r,type)=>({'@type':type,'@id':r.ID,name:r.Name,...(r.Description&&{description:r.Description}),...(r.Category&&{category:r.Category}),version:'01.00.000'}),by=l=>new Map(l.map(r=>[r.Name,r.ID])),group=by(unit_groups),property=by(flow_properties),money=by(currencies),out=[];
  const ref=(type,map,name)=>{const id=map.get(name);if(!id)throw invalid('The list of flows is not complete. Try again later');return {'@type':type,'@id':id,name};};
  for(const g of unit_groups)out.push({...base(g,'UnitGroup'),...(g['Default flow property']&&{defaultFlowProperty:ref('FlowProperty',property,g['Default flow property'])}),units:units.filter(u=>u['Unit group']===g.Name).map(u=>({'@type':'Unit','@id':u.ID,name:u.Name,...(u.Description&&{description:u.Description}),conversionFactor:+u['Conversion factor'],...(u.Synonyms&&{synonyms:u.Synonyms.split(';').map(s=>s.trim())}),...(u.Name===g['Reference unit']&&{isRefUnit:true})}))});
  for(const p of flow_properties)out.push({...base(p,'FlowProperty'),flowPropertyType:p['Property type']==='economic'?'ECONOMIC_QUANTITY':'PHYSICAL_QUANTITY',unitGroup:ref('UnitGroup',group,p['Unit group'])});
  for(const l of locations)out.push({...base(l,'Location'),code:l.Code,...(l.Latitude&&{latitude:+l.Latitude,longitude:+l.Longitude})});
  for(const c of currencies)out.push({...base(c,'Currency'),code:c['Currency code'],conversionFactor:+c['Conversion factor'],refCurrency:ref('Currency',money,c['Reference currency'])});
  for(const f of flows)out.push({...base(f,'Flow'),flowType:f['Flow type']==='product'?'PRODUCT_FLOW':f['Flow type']==='waste'?'WASTE_FLOW':'ELEMENTARY_FLOW',...(f['CAS number']&&{cas:f['CAS number']}),...(f['Chem. formula']&&{formula:f['Chem. formula']}),flowProperties:[{'@type':'FlowPropertyFactor',flowProperty:ref('FlowProperty',property,f['Reference flow property']),conversionFactor:1,isRefFlowProperty:true}]});
  return out;
}
export async function fetchReference(){
  try{
    const names=['unit_groups','units','flow_properties','flows','currencies','locations'];
    const texts=await Promise.all(names.map(async n=>{const r=await fetch(at+n+'.csv',{signal:AbortSignal.timeout(120000)});if(!r.ok)throw Error('HTTP '+r.status);return r.text();}));
    return objects(Object.fromEntries(names.map((n,i)=>[n,table(texts[i])])));
  }catch(e){if(e.statusCode)throw e;throw invalid('The list of flows cannot be fetched from GitHub: '+e.message);}
}
