import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {ListToolsRequestSchema,CallToolRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {tools} from './tools.mjs';

// The tools of tools.mjs as an MCP server. call(name,args) answers with plain data or throws.
export function toolServer(call,version='0'){
  const server=new Server({name:'cogito-lca',version},{capabilities:{tools:{}}});
  server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:tools.map(t=>({...t,annotations:{readOnlyHint:t.name!=='lca_propose',destructiveHint:false,openWorldHint:false}}))}));
  server.setRequestHandler(CallToolRequestSchema,async({params:{name,arguments:args}})=>{
    try{return {content:[{type:'text',text:JSON.stringify(await call(name,args||{}))}]};}
    catch(e){return {content:[{type:'text',text:e.message}],isError:true};}
  });
  return server;
}
