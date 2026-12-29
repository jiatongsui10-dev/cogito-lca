#!/usr/bin/env node
// Stands in for the Claude Code command line in tests. It starts the configured MCP server and really calls the tools.
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const argv=process.argv.slice(2);
if(argv.includes('--version')){console.log('2.0.0 (Claude Code)');process.exit(0);}
let prompt='';for await(const c of process.stdin)prompt+=c;
const say=o=>console.log(JSON.stringify({session_id:'test-session',...o}));
const {command,args,env}=JSON.parse(argv[argv.indexOf('--mcp-config')+1]).mcpServers.lca;
const client=new Client({name:'fake',version:'1'});await client.connect(new StdioClientTransport({command,args,env:{...process.env,...env}}));
let n=0;
const tool=async(name,a)=>{const id='t'+n++;say({type:'assistant',message:{content:[{type:'tool_use',id,name:'mcp__lca__'+name,input:a}]}});const r=await client.callTool({name,arguments:a});say({type:'user',message:{content:[{type:'tool_result',tool_use_id:id}]}});if(r.isError)throw Error(r.content[0].text);return JSON.parse(r.content[0].text);};
try{
  const flows=await tool('lca_search',{type:'Flow',query:'electricity'});
  await tool('lca_propose',{title:'Add cathode drying',reason:'Vacuum drying as described.',operations:[
    {op:'create_flow',key:'dried',name:'Dried cathode',flowType:'product'},
    {op:'create_process',key:'p',name:'Cathode drying',location:'CN',description:'Vacuum drying, foreground data',reference:{flow:'$dried',amount:1,unit:'kg'},
      exchanges:[{flow:flows.rows[0].id,amount:2,unit:'kWh',input:true,provider:'Electricity production, demo mix',source:'user'},{flow:'Heat, natural gas',amount:1.5,unit:'MJ',input:true,source:'estimate',description:'Typical preheating demand'}]}]});
  say({type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text:'I drafted **Cathode drying** with 2 kWh per kg. The heat demand is my estimate.'}}});
  say({type:'result',subtype:'success',is_error:false,result:'ok'});
}catch(e){say({type:'result',is_error:true,result:e.message});}
await client.close();
