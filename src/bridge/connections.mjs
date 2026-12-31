import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {Rpc} from './rpc.mjs';
import {toolServer} from '../ai/mcp-server.mjs';
import {callTool} from '../ai/tools.mjs';
import {cogito} from './cogito.mjs';
import {invalid} from '../core/errors.mjs';

// The door for other programs on this computer: scripts written for openLCA (JSON-RPC at /) and AI programs (MCP at /mcp, or /tool for the stdio bridge).
// Closed until the user opens it. Web pages are always refused, like in openLCA.
export class Connections{
  constructor({context,aiAllowed,changed,note,software,remember=()=>{}}){
    Object.assign(this,{context,aiAllowed,note,software,remember});this.options={port:8080,scripts:true,ai:false,cogito:false,write:false};
    this.rpc=new Rpc({context,changed,software,stop:()=>this.stop()});this.run=null;
  }
  // The proposals and results of AI programs. They belong to one database, like a conversation in the app.
  outside(){
    const {name}=this.context();
    if(this.run?.database!==name)this.run={id:randomUUID(),engine:'outside',database:name,state:'open',proposals:[],results:[],kept:new Map(),version:0,notify(){this.version++;}};
    return this.run;
  }
  use(tool,args){
    const {store,engine}=this.context();
    if(!this.aiAllowed())throw invalid('Allow AI programs to read this database in Cogito LCA first');
    const run=this.outside(),kept=engine.results,started=Date.now();engine.results=run.kept;
    try{const r=callTool({store,engine,run},tool,args);if(r instanceof Promise)return r.then(v=>{this.note('ai',tool,Date.now()-started);return v;},e=>{this.note('ai',tool,Date.now()-started,e.message);throw e;});this.note('ai',tool,Date.now()-started);return r;}
    catch(e){this.note('ai',tool,Date.now()-started,e.message);throw e;}
    finally{run.kept=engine.results;engine.results=kept;}
  }
  reset(){this.rpc.forget();this.run=null;}
  view(){return {...this.options,open:!!this.server,used:this.used||null,proposals:(this.run?.proposals||[]).map(({plan,operations,...p})=>p)};}
  async start(options={}){
    const next={port:Math.round(+options.port||8080),scripts:!!options.scripts,ai:!!options.ai,cogito:!!options.cogito,write:!!options.write};
    if(!(next.port>=1024&&next.port<=65535))throw invalid('Choose a port from 1024 to 65535');
    if(!next.scripts&&!next.ai&&!next.cogito)throw invalid('Choose who may connect');
    this.stop();
    const server=createServer((req,res)=>this.answer(req,res).catch(e=>{console.error(e);if(!res.headersSent)res.writeHead(500);res.end();}));
    await new Promise((resolve,reject)=>{server.once('error',e=>reject(e.code==='EADDRINUSE'?invalid('Port '+next.port+' is already in use, perhaps by openLCA. Choose another one'):e));server.listen(next.port,'127.0.0.1',resolve);});
    this.options=next;this.server=server;this.rpc.write=next.write;this.remember({...next,open:true});return this.view();
  }
  stop(remember=true){
    const {server}=this;this.server=null;if(server){server.close();server.closeAllConnections();}
    this.rpc.forget();if(server&&remember)this.remember({...this.options,open:false});return this.view();
  }
  async answer(req,res){
    const send=(code,data)=>{const text=JSON.stringify(data);res.writeHead(code,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(text)});res.end(text);};
    const host=/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host||'');
    if(!host||req.headers.origin!==undefined||req.headers['sec-fetch-site'])return send(403,{error:{code:403,message:'requests from web pages are not allowed'}});
    const {pathname}=new URL(req.url,'http://127.0.0.1');this.used=new Date().toISOString();
    if(req.method!=='POST')return send(405,{error:{code:405,message:'only HTTP POST is allowed'}});
    const parts=[];let size=0;for await(const c of req){size+=c.length;if(size>2e8)return send(413,{error:{code:413,message:'The request is too large'}});parts.push(c);}
    let body;try{body=JSON.parse(Buffer.concat(parts).toString());}catch{return send(200,{jsonrpc:'2.0',error:{code:-32600,message:'The JSON sent is not a valid Request object: failed to parse request body'}});}
    if(pathname==='/mcp'||pathname==='/tool'){
      if(!this.options.ai)return send(403,{error:'AI programs are not allowed to connect. Allow them in Cogito LCA on the page "Tools"'});
      if(pathname==='/tool'){try{return send(200,this.use(body?.name,body?.args||{}));}catch(e){if(!e.statusCode)console.error(e);return send(e.statusCode||500,{error:e.message});}}
      const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true}),mcp=toolServer(async(name,args)=>this.use(name,args),this.software);
      res.on('close',()=>{transport.close();mcp.close();});
      await mcp.connect(transport);return transport.handleRequest(req,res,body);
    }
    if(pathname.startsWith('/cogito/v1/')){
      if(!this.options.cogito)return send(403,{error:'Cogito is not allowed to connect. Allow it in Cogito LCA on the page "Tools"'});
      const ask=pathname.slice(11),started=Date.now();
      // Cogito works with AI models, so a database needs the same consent as for the assistant.
      try{const c=this.context();if(!this.aiAllowed())throw invalid('Allow AI programs to read this database in Cogito LCA first');const r=cogito({...c,software:this.software},ask,body||{});this.note('cogito',ask,Date.now()-started);return send(200,r);}
      catch(e){if(!e.statusCode)console.error(e);this.note('cogito',ask.slice(0,40),Date.now()-started,e.message);return send(e.statusCode||500,{error:e.statusCode?e.message:'Unexpected error'});}
    }
    if(pathname!=='/')return send(404,{error:{code:404,message:'Not found'}});
    if(!this.options.scripts)return send(403,{error:{code:403,message:'Scripts are not allowed to connect. Allow them in Cogito LCA on the page "Tools"'}});
    const started=Date.now(),out=await this.rpc.handle(body);this.note('script',String(body?.method||'?').slice(0,60),Date.now()-started,out.error?.message);
    send(200,out);
  }
}
