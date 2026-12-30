import JSZip from 'jszip';
import {folders} from './store.mjs';
import {invalid} from './errors.mjs';
import {withLinks} from './links.mjs';

// openLCA 2 JSON-LD packages. Order matters on import: units before flows, flows before processes.
export const order=['Location','UnitGroup','FlowProperty','Currency','Source','Actor','DQSystem','SocialIndicator','Flow','Parameter','Process','ImpactCategory','ImpactMethod','ProductSystem','Project','Result','Epd'];

export async function readPackage(buffer){
  let zip;
  try{zip=await JSZip.loadAsync(buffer);}catch{throw invalid('This file is not a readable ZIP package');}
  const names=Object.keys(zip.files),known=new Map(Object.entries(folders).map(([t,f])=>[f,t]));
  const marker=['olca-schema.json','openlca.json'].find(n=>names.includes(n));
  if(marker){
    const v=JSON.parse(await zip.file(marker).async('string'));
    if((v.version??v.schemaVersion)<2)throw invalid('This package uses the openLCA 1 format. Open it in openLCA 2 and export it again as JSON-LD.');
  }else if(names.includes('context.json'))throw invalid('This package uses the openLCA 1 format. Open it in openLCA 2 and export it again as JSON-LD.');
  const by=new Map(order.map(t=>[t,[]]));let skipped=0;
  for(const name of names){
    const m=/^([a-z_]+)\/([^/]+)\.json$/.exec(name);
    if(!m)continue;
    const type=known.get(m[1]);
    if(!type){skipped++;continue;}
    let o;
    try{o=JSON.parse(await zip.file(name).async('string'));}catch{throw invalid('Cannot read '+name);}
    if(o['@id']!==m[2])throw invalid(name+' does not match its ID');
    o['@type']=type;by.get(type).push(o);
  }
  const objects=order.flatMap(t=>by.get(t));
  if(!objects.length)throw invalid('No openLCA JSON-LD data was found in this file');
  return {objects,skipped};
}

// openLCA leaves the inputs of a system without links open. Systems made here say so when they follow the providers of the processes.
export const received=o=>o['@type']==='ProductSystem'&&!o.linking&&!o.processLinks?.length?{...o,linking:'given'}:o;

export function importObjects(store,objects,mode='keep'){
  const result={added:0,updated:0,kept:0};
  const rank=t=>order.indexOf(t);
  store.transaction(()=>{
    for(const o of objects.slice().sort((a,b)=>rank(a['@type'])-rank(b['@type']))){
      const exists=store.q.get.get(o['@type'],o['@id']);
      if(exists&&mode!=='replace'){result.kept++;continue;}
      store.write(received(o));result[exists?'updated':'added']++;
    }
    store.db.prepare('INSERT INTO batches(at,label,actor) VALUES(?,?,?)').run(new Date().toISOString(),'Import: '+result.added+' added, '+result.updated+' updated','import');
    store.bump();
  });
  return result;
}

export async function writePackage(store){
  const zip=new JSZip(),{complete}=withLinks(store);
  zip.file('olca-schema.json','{"version":2}');zip.file('openlca.json','{"schemaVersion":2}');
  for(const [type,folder] of Object.entries(folders))for(const row of store.each(type)){
    const o=JSON.parse(row.json);
    zip.file(folder+'/'+o['@id']+'.json',type==='ProductSystem'?JSON.stringify(complete(o)):row.json);
  }
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}
