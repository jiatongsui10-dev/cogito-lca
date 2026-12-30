import {Engine} from './engine.mjs';

export const automatic=o=>o['@type']==='ProductSystem'&&(o.linking==='auto'||!o.linking&&!o.processLinks?.length&&!(o.processes?.length>1));
// openLCA calculates only the links stored in a product system. So a system that follows the providers of its processes gets them written out for a file.
// "linking" stays, and this program goes on choosing by itself. A network over the limit would make the file far too large and is reported instead.
export function withLinks(store,limit=200000){
  const engine=new Engine(store),open=[];
  const complete=o=>{
    if(!automatic(o))return o;
    try{
      const {links,nodes}=engine.build({target:{type:'ProductSystem',id:o['@id']},allocation:'NONE',limit}),fixed=new Map(links.map(l=>[l.process+'|'+l.exchange,l]));
      return {...o,linking:'auto',processes:[...new Map(nodes.map(n=>[n.process,{'@type':n.type,'@id':n.process,name:n.name}])).values()],
        processLinks:[...fixed.values()].map(l=>({provider:{'@type':l.type,'@id':l.provider},flow:{'@type':'Flow','@id':l.flow},process:{'@type':'Process','@id':l.process},exchange:{internalId:l.exchange}}))};
    }catch(e){if(!e.statusCode)throw e;open.push(o.name);return o;}
  };
  return {complete,open};
}
