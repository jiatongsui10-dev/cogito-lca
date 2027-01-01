// Started by an AI program's own command line. It has no database access of its own and passes each call to the app.
// With COGITO_LCA_RUN it belongs to a conversation inside the app, otherwise it uses the port opened on the page "Tools".
import {readFileSync} from 'node:fs';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {toolServer} from './mcp-server.mjs';

const {COGITO_LCA_PORT:port='8080',COGITO_LCA_RUN:token}=process.env,{version}=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8'));
await toolServer(async(name,args)=>{
  const res=await fetch('http://127.0.0.1:'+port+'/tool',{method:'POST',headers:{'Content-Type':'application/json',...(token&&{'X-Run':token})},body:JSON.stringify({name,args}),signal:AbortSignal.timeout(180000)})
    .catch(()=>{throw Error('Cogito LCA cannot be reached. Start it, open a database and switch on the connection on its page "Tools".');});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'The app refused the call');
  return data;
},version).connect(new StdioServerTransport());
