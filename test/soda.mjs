import {createServer} from 'node:http';
import JSZip from 'jszip';

// A small server with the answers of soda4LCA, filled with an ILCD export.
export async function sodaServer(zip,{packed=true}={}){
  const files=new Map(),names=new Map();for(const f of Object.values(zip.files))if(!f.dir){const [,type,id]=/ILCD\/(\w+)\/([\da-f-]{36}).*\.xml$/.exec(f.name)||[];if(id){const xml=await f.async('string');files.set(type+'/'+id,xml);names.set(type+'/'+id,/<(?:\w+:)?(?:baseName|shortName|name)[^>]*>\s*([^<\s][^<]*)</.exec(xml)?.[1]||'');}}
  const seen=[],server=createServer((req,res)=>{
    const u=new URL(req.url,'http://x'),p=u.pathname.replace('/node/resource/',''),send=(code,type,data)=>{res.writeHead(code,{'Content-Type':type});res.end(data);};seen.push(req.method+' '+p);
    if(p==='authenticate/getToken'){let b='';req.on('data',c=>b+=c).on('end',()=>send(b==='username=ann&password=secret'?200:401,'text/plain',b.includes('secret')?'token.'+'x'.repeat(30):'no'));return;}
    if(p==='authenticate/login')return send(401,'text/plain','incorrect password or user name');
    if(p==='datastocks')return send(200,'application/json',JSON.stringify({dataStock:[{root:true,uuid:'cab29b8f-a13c-4c43-bcb1-673b8bdd1ad4',shortName:'Main',name:[{value:'Haupt',lang:'de'}]}]}));
    const whole=async()=>{const z=new JSZip();for(const [k,x] of files)z.file('ILCD/'+k+'.xml',x);send(200,'application/zip',await z.generateAsync({type:'nodebuffer'}));};
    if(/^datastocks\/[^/]+\/export$/.test(p))return req.headers.authorization?whole():send(403,'text/plain','no');
    const [type,id,what]=p.replace(/^datastocks\/[^/]+\//,'').split('/');
    if(!id){const list=[...names].filter(([k,n])=>k.startsWith(type+'/')&&n.toLowerCase().includes((u.searchParams.get('name')||'').toLowerCase()));return send(200,'application/json',JSON.stringify({startIndex:0,pageSize:50,totalCount:list.length,data:list.map(([k,name])=>({uuid:k.split('/')[1],version:'01.00.000',name,geo:'RER',classific:'A / B',type:'EPD',owner:'Maker',validUntil:2030,compliance:[{name:'EN 15804+A2'}]}))}));}
    if(what==='zipexport')return packed?whole():send(404,'text/plain','');
    files.has(type+'/'+id)?send(200,'application/xml',files.get(type+'/'+id)):send(404,'text/plain','');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));return {url:'http://127.0.0.1:'+server.address().port+'/node',seen,files,close:()=>server.close()};
}
// The IDs of the example are words, but servers hold UUIDs only.
async function uuids(zip){
  const to=new Map(),change=x=>x.replace(/\bdemo-[\w-]+/g,k=>{if(!to.has(k))to.set(k,'00000000-0000-4000-8000-'+String(to.size+1).padStart(12,'0'));return to.get(k);}),out=new JSZip();
  for(const f of Object.values(zip.files))if(!f.dir)out.file(change(f.name),change(await f.async('string')));return out;
}
export async function epdExport(c){
  const [s]=await c.api('list',{type:'ProductSystem'}),[m]=await c.api('list',{type:'ImpactMethod'}),{object}=await c.api('get',{type:'ProductSystem',id:s.id});
  await c.api('save',{object:{...object,analysisGroups:[{name:'A3',processes:[object.refProcess]}]},lastChange:object.lastChange||''});
  const r=await c.api('calculate',{target:{type:'ProductSystem',id:s.id},method:m.id}),made=await c.api('epd.create',{result:r.id,name:'Battery EPD'});return {epd:(await c.api('get',{type:'Epd',id:made.id})).object,zip:await uuids(await JSZip.loadAsync(await c.take('ilcd')))};
}
