import http from 'node:http';
import {pathToFileURL} from 'node:url';
// Answers like the local interface of Zotero 7. items: {library: {key: data}}, files: {key: path}.
export async function fakeZotero({items,files,groups=[]}){
  const state={items,files,on:true,asked:[]},server=http.createServer((q,r)=>{
    const u=new URL(q.url,'http://x'),send=(code,body,head={})=>{r.writeHead(code,{'Content-Type':typeof body==='string'?'text/plain':'application/json',...head});r.end(typeof body==='string'?body:JSON.stringify(body));};state.asked.push(q.method+' '+q.url);
    if(!state.on)return send(403,'Local API is not enabled');if(q.method!=='GET')return send(401,'');
    if(u.pathname==='/api/users/0/groups')return send(200,groups.map(g=>({id:g.id,data:g})));
    const m=/^\/api\/(users\/0|groups\/\d+)\/items(?:\/([A-Z0-9]{8}|top))?(\/children|\/file\/view\/url)?$/.exec(u.pathname);if(!m)return send(404,'Not found');
    const all=state.items[m[1]==='users/0'?'user':m[1]]||{},wrap=d=>({key:d.key,data:d});
    if(m[2]==='top'){const s=(u.searchParams.get('q')||'').toLowerCase();return send(200,Object.values(all).filter(d=>!d.parentItem&&!d.deleted&&JSON.stringify(d).toLowerCase().includes(s)).map(wrap));}
    const d=all[m[2]];if(!d)return send(404,'Not found');
    if(m[3]==='/children')return send(200,Object.values(all).filter(c=>c.parentItem===d.key).map(wrap));
    if(m[3])return send(200,String(state.files[d.key]?pathToFileURL(state.files[d.key]):false));return send(200,wrap(d));
  });
  await new Promise(f=>server.listen(0,'127.0.0.1',f));return Object.assign(state,{port:server.address().port,close:()=>server.close()});
}
