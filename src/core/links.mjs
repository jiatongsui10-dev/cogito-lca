import {Engine} from './engine.mjs';

export const automatic=o=>o['@type']==='ProductSystem'&&(o.linking==='auto'||o.linking==='lock'||!o.linking&&!o.processLinks?.length&&!(o.processes?.length>1));
// The links a system gets when its suppliers are chosen automatically, in the format of openLCA.
const written=({links,nodes})=>{
  const one=new Map(links.map(l=>[l.process+'|'+l.exchange,l]));
  return {processes:[...new Map(nodes.map(n=>[n.process,{'@type':n.type,'@id':n.process,name:n.name}])).values()],
    processLinks:[...one.values()].map(l=>({provider:{'@type':l.type,'@id':l.provider},flow:{'@type':'Flow','@id':l.flow},process:{'@type':'Process','@id':l.process},exchange:{internalId:l.exchange}}))};
};
// A system saved with "linking":"lock" keeps the suppliers it has at that moment. A supply chain the size of a background
// database is too large to store with every system. Then a fingerprint is kept, and a calculation says if the chain has changed.
export function settle(store,engine,batch,objects,limit=200000){
  const choices=[];
  for(const o of objects){
    if(o['@type']!=='ProductSystem'||!(o.linking==='lock'||o.linking==='auto'&&o.linksDigest))continue;
    o.linking='auto';o.processLinks=[];delete o.linksDigest;store.amend(batch,o);
    try{
      const found=engine.links(o['@id']),stored=found.links.length<=limit;
      Object.assign(o,stored?{linking:'given',overrides:undefined,...written(found)}:{linksDigest:found.digest});store.amend(batch,o);
      choices.push({id:o['@id'],links:found.links.length,stored,warnings:found.warnings.filter(w=>['ambiguous-provider','unlinked','provider-gone'].includes(w.code)).slice(0,100)});
    }catch(e){if(!e.statusCode)throw e;choices.push({id:o['@id'],links:0,stored:false,error:e.message,warnings:[]});}
  }
  return choices;
}
// openLCA calculates only the links stored in a product system. So a system that follows the providers of its processes gets them written out for a file.
// "linking" stays, and this program goes on choosing by itself. A network over the limit would make the file far too large and is reported instead.
export function withLinks(store,limit=200000){
  const engine=new Engine(store),open=[];
  const complete=o=>{
    if(!automatic(o))return o;
    try{const {processes,processLinks}=written(engine.links(o['@id'],limit));return {...o,linking:'auto',processes,processLinks};}
    catch(e){if(!e.statusCode)throw e;open.push(o.name);return o;}
  };
  return {complete,open};
}
