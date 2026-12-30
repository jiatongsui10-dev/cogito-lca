// Started by the model's own command-line tool. It has no database access of its own and passes each call to the app.
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {ListToolsRequestSchema,CallToolRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {tools} from './tools.mjs';

const {COGITO_LCA_PORT:port,COGITO_LCA_RUN:token}=process.env;
const server=new Server({name:'cogito-lca',version:'0.8.0'},{capabilities:{tools:{}}});
server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:tools.map(t=>({...t,annotations:{readOnlyHint:t.name!=='lca_propose',destructiveHint:false,openWorldHint:false}}))}));
server.setRequestHandler(CallToolRequestSchema,async({params:{name,arguments:args}})=>{
  try{
    const res=await fetch('http://127.0.0.1:'+port+'/tool',{method:'POST',headers:{'Content-Type':'application/json','X-Run':token},body:JSON.stringify({name,args}),signal:AbortSignal.timeout(180000)});
    const data=await res.json();
    if(!res.ok)throw Error(data.error||'The app refused the call');
    return {content:[{type:'text',text:JSON.stringify(data)}]};
  }catch(e){return {content:[{type:'text',text:e.message}],isError:true};}
});
await server.connect(new StdioServerTransport());
