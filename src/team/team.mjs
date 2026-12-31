import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {folders} from '../core/store.mjs';
import {withLinks,automatic} from '../core/links.mjs';
import {received} from '../core/exchange-zip.mjs';
import {invalid} from '../core/errors.mjs';
import {same,canonical,combine,differences,references,rank,sorted} from '../core/compare.mjs';
import {Repository,prepareFolder,blobId,main,remoteMain} from './git.mjs';

// Several people work on one database, each on a copy of their own. Versions are kept in a Git repository with the file layout of
// openLCA ("olca-git"), so openLCA and its Collaboration Server can use the same repository.
const names=Object.fromEntries(Object.keys(folders).map(t=>[t,t==='DQSystem'?'DQ_SYSTEM':t.replace(/(?<=[a-z])(?=[A-Z])/g,'_').toUpperCase()])),types=Object.fromEntries(Object.entries(names).map(([a,b])=>[b,a]));
const codes={'<':'%3C','>':'%3E',':':'%3A','"':'%22','\\':'%5C','|':'%7C','?':'%3F','*':'%2A'};
export const encode=s=>s.split('/').map(p=>p.replace(/[<>:"\\|?*]/g,c=>codes[c]).replace(/^\.|\.$/g,'%2E')).join('/');
export const decode=s=>s.split('/').map(p=>{for(const [a,b] of Object.entries(codes))p=p.replaceAll(b,a);return p.replace(/^%2E|%2E$/g,'.');}).join('/');
const software='Cogito LCA',foreign=['linking','overrides','cutoffs','layout','evidence','composition','balance','optimisation','zotero'];
const pause=()=>new Promise(setImmediate),keyOf=(type,id)=>type+'|'+id,hash=t=>createHash('sha1').update(t).digest('base64');
const goodId=id=>/^[\w.+-]{1,36}$/.test(id)&&!/(\.json|_bin|\.empty)$/i.test(id),goodFolder=c=>!c||c.split('/').every(s=>s.trim()&&!/(\.json|_bin|\.empty)$/.test(s));
const place=(type,category,id)=>names[type]+'/'+(category?encode(category)+'/':'')+id;

export class Team{
  constructor(store,dir,logins=new Map()){this.store=store;this.dir=dir;this.trees=new Map();this.logins=logins;}
  get link(){try{return JSON.parse(this.store.meta('team')||'null');}catch{return null;}}
  setLink(v){this.store.meta('team',JSON.stringify(v));}
  get repo(){
    const l=this.link;if(!l)throw invalid('This database is not connected to a repository');
    if(this.open?.id!==l.id){const dir=path.join(this.dir,l.id);if(!fs.existsSync(dir))throw invalid('The local part of the repository is missing. Disconnect the database and connect it again');this.open={id:l.id,repo:new Repository(dir)};this.trees.clear();}
    return this.open.repo;
  }
  get remote(){const l=this.link;return l.folder?{folder:l.folder}:{url:l.url,login:this.logins.get(new URL(l.url).origin)};}
  signIn({user,password}){const l=this.link;this.logins.set(new URL(l.url).origin,{user:String(user||''),password:String(password||'')});}
  tables(){this.store.db.exec(`CREATE TABLE IF NOT EXISTS shared(type TEXT NOT NULL,id TEXT NOT NULL,path TEXT NOT NULL,oid TEXT NOT NULL,hash TEXT NOT NULL,file TEXT NOT NULL DEFAULT '',PRIMARY KEY(type,id)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS withheld(type TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(type,id)) WITHOUT ROWID;`);}

  async connect({address,name,email}){
    if(this.link)throw invalid('This database is already connected');
    const at=String(address||'').trim();if(!at)throw invalid('Give the address of a repository or a shared folder');
    if(!String(name||'').trim())throw invalid('Give the name that others will see');
    const link={id:randomUUID(),name:String(name).trim().slice(0,100),email:String(email||'').trim().slice(0,200)};let created=false;
    if(/^https?:\/\//i.test(at)){let u;try{u=new URL(at);}catch{throw invalid('This is not a valid address');}if(u.username||u.password)throw invalid('Leave the password out of the address. The program asks for it');link.url=u.href.replace(/\/$/,'');}
    else if(/^[a-z][\w+.-]+:\/\/|^git@/i.test(at))throw invalid('Only addresses with https:// and folders are supported');
    else{link.folder=path.normalize(at);created=await prepareFolder(link.folder);}
    fs.mkdirSync(this.dir,{recursive:true});await Repository.create(path.join(this.dir,link.id));
    this.tables();this.store.db.exec('DELETE FROM shared;DELETE FROM withheld');this.setLink(link);return {created};
  }
  // The shared data stay where they are. Only this database is no longer connected with them.
  disconnect(){
    const l=this.link;if(!l)return;this.store.db.prepare("DELETE FROM meta WHERE key='team'").run();this.store.db.exec('DROP TABLE IF EXISTS shared;DROP TABLE IF EXISTS withheld');
    this.open=null;this.seen=null;this.trees.clear();if(/^[0-9a-f-]{36}$/.test(l.id))fs.rmSync(path.join(this.dir,l.id),{recursive:true,force:true});
  }

  // All data sets of a version: key -> {type,id,path,oid,bin}
  async entries(commit){
    if(!commit)return new Map();if(this.trees.has(commit))return this.trees.get(commit);
    const repo=this.repo,out=new Map();
    const walk=async(oid,type,at)=>{
      const list=await repo.tree(oid),bins=new Map(list.filter(e=>e.dir&&/_bin$/.test(e.name)&&goodId(e.name.slice(0,-4))).map(e=>[e.name.slice(0,-4),e.oid]));
      for(const e of list){
        if(e.dir){if(!(/_bin$/.test(e.name)&&goodId(e.name.slice(0,-4))))await walk(e.oid,type,at+'/'+e.name);}
        else if(e.name.endsWith('.json')){const id=e.name.slice(0,-5);if(goodId(id))out.set(keyOf(type,id),{type,id,path:at+'/'+id,oid:e.oid,...(bins.has(id)&&{bin:bins.get(id)})});}
      }
    };
    for(const e of await repo.tree((await repo.commitOf(commit)).tree))if(e.dir&&types[e.name])await walk(e.oid,types[e.name],e.name);
    this.trees.set(commit,out);if(this.trees.size>4)this.trees.delete(this.trees.keys().next().value);return out;
  }
  async info(commit){if(!commit)return {};const e=(await this.repo.tree((await this.repo.commitOf(commit)).tree)).find(e=>e.name==='openlca.json');if(!e)return {};try{return await this.repo.json(e.oid);}catch{return {};}}
  async object(e){
    let o;try{o=await this.repo.json(e.oid);}catch{throw invalid('A data set in the repository cannot be read: '+e.path);}
    const category=decode(e.path.split('/').slice(1,-1).join('/'));o['@type']=e.type;o['@id']=e.id;if(category)o.category=category;else delete o.category;return o;
  }
  async fileOf(e){if(e?.type!=='Source'||!e.bin)return null;const f=(await this.repo.tree(e.bin)).find(x=>!x.dir);return f?{name:decode(f.name),oid:f.oid}:null;}
  // openLCA drops the fields it does not know. They are kept, unless the version was written by this program.
  adopt(o,base){
    const {savedWith,...x}=o;if(savedWith||!base){delete x.savedWith;if(automatic(x)&&savedWith)x.processLinks=[];return received(x);}
    for(const k of foreign)if(base[k]!==undefined&&x[k]===undefined&&k!=='linking')x[k]=base[k];
    if(x['@type']==='ProductSystem'&&base.linking)x.linking=canonical(x.processLinks,'processLinks')===canonical(base.processLinks,'processLinks')?base.linking:'given';
    const kept=new Map((base.exchanges||[]).filter(e=>e.evidence).map(e=>[e.internalId,e]));
    if(kept.size)x.exchanges=(x.exchanges||[]).map(e=>{const b=kept.get(e.internalId);return b&&!e.evidence&&b.amount===e.amount?{...e,evidence:b.evidence}:e;});
    return received(x);
  }

  // What was changed in the database since the version it is based on.
  async status(){
    this.tables();const head=await this.repo.ref(main),mark=[this.store.revision,head,...this.store.db.prepare('SELECT source,name,size FROM files').all().map(f=>f.source+f.name+f.size)].join('|');if(this.seen?.mark===mark)return this.seen.rows;
    const db=this.store.db,shared=new Map(db.prepare('SELECT * FROM shared').all().map(r=>[keyOf(r.type,r.id),r])),held=new Set(db.prepare('SELECT type,id FROM withheld').all().map(r=>keyOf(r.type,r.id))),rows=[],settled=[],check=[];
    const files=new Map(db.prepare('SELECT source FROM files').all().map(r=>[r.source,blobId(Buffer.from(this.store.attached(r.source,true).data))]));
    for(const r of db.prepare('SELECT type,id,name,category,json FROM objects').iterate()){
      const k=keyOf(r.type,r.id),s=shared.get(k),row={type:r.type,id:r.id,name:r.name,category:r.category};
      if(!s){rows.push({...row,state:'new',...(held.has(k)&&{withheld:true})});continue;}
      shared.delete(k);const h=hash(r.json),file=r.type==='Source'?files.get(r.id)||'':'';
      if(s.hash===h&&s.file===file)continue;check.push({row,json:r.json,s,h,file});
    }
    for(const c of check){
      if(c.s.file===c.file&&same(this.adopt(await this.object({...c.s}),null),JSON.parse(c.json))){settled.push(c);continue;}
      rows.push({...c.row,state:'changed'});
    }
    for(const s of shared.values()){let name=s.id;try{name=(await this.object(s)).name||name;}catch{}rows.push({type:s.type,id:s.id,name,category:decode(s.path.split('/').slice(1,-1).join('/')),state:'deleted'});}
    if(settled.length){const q=db.prepare('UPDATE shared SET hash=? WHERE type=? AND id=?');this.store.transaction(()=>{for(const c of settled)q.run(c.h,c.row.type,c.row.id);});}
    rows.sort((a,b)=>rank(a.type)-rank(b.type)||a.name.localeCompare(b.name));this.seen={mark,rows};return rows;
  }
  async withhold(items,on){const q=this.store.db.prepare(on?'INSERT OR IGNORE INTO withheld VALUES(?,?)':'DELETE FROM withheld WHERE type=? AND id=?');this.tables();this.store.transaction(()=>{for(const i of items)q.run(i.type,i.id);});this.seen=null;}
  // Notes for which data sets the database holds exactly what a version says.
  async note(commit,keys){
    const at=await this.entries(commit),db=this.store.db,put=db.prepare('INSERT INTO shared(type,id,path,oid,hash,file) VALUES(?,?,?,?,?,?) ON CONFLICT(type,id) DO UPDATE SET path=excluded.path,oid=excluded.oid,hash=excluded.hash,file=excluded.file'),old=new Map(db.prepare('SELECT type,id,path,oid,hash,file FROM shared').all().map(r=>[keyOf(r.type,r.id),r])),rows=[];
    for(const [k,e] of at){
      const o=old.get(k);old.delete(k);
      if(!keys.has(k)){if(o?.oid===e.oid&&o.path===e.path)continue;rows.push([e,'',(await this.fileOf(e))?.oid||'']);continue;}
      const t=this.store.q.get.get(e.type,e.id)?.json;rows.push([e,t?hash(t):'',(await this.fileOf(e))?.oid||'']);
    }
    this.store.transaction(()=>{for(const [e,h,f] of rows)put.run(e.type,e.id,e.path,e.oid,h,f);const del=db.prepare('DELETE FROM shared WHERE type=? AND id=?'),free=db.prepare('DELETE FROM withheld WHERE type=? AND id=?');for(const o of old.values())del.run(o.type,o.id);for(const [e] of rows)free.run(e.type,e.id);});
    this.seen=null;
  }

  async overview(){
    const l=this.link;if(!l)return {connected:false};const r=this.repo,head=await r.ref(main),there=await r.ref(remoteMain),rows=await this.status();
    const base=await r.base(head,there),info=await this.info(there||head);
    return {connected:true,address:l.folder||l.url,folder:!!l.folder,name:l.name,email:l.email,signedIn:!!this.remote.login,head,changes:rows.filter(x=>!x.withheld).length,withheld:rows.filter(x=>x.withheld).length,
      ahead:(await r.ahead(head,there)).length,behind:(await r.ahead(there,head)).length,based:base,libraries:(info.libraries||[]).map(x=>typeof x==='string'?x:x.id).filter(Boolean)};
  }
  async fetch(){const r=this.repo;await r.fetch(this.remote);return this.overview();}
  person({name,email}){const l=this.link;if(!String(name||'').trim())throw invalid('Give the name that others will see');this.setLink({...l,name:String(name).trim().slice(0,100),email:String(email||'').trim().slice(0,200)});}

  // Data sets that the chosen ones refer to, but that nobody else would get.
  async needs(items){
    const rows=new Map((await this.status()).map(r=>[keyOf(r.type,r.id),r])),chosen=new Set(items.map(i=>keyOf(i.type,i.id))),extra=new Map(),queue=[...chosen].filter(k=>rows.get(k)?.state!=='deleted');
    while(queue.length){const [t,i]=queue.pop().split('|'),o=this.store.get(t,i);if(!o)continue;for(const r of references(o)){const k=keyOf(r['@type'],r['@id']);if(!chosen.has(k)&&!extra.has(k)&&rows.get(k)?.state==='new'){extra.set(k,rows.get(k));queue.push(k);}}}
    return [...extra.values()];
  }
  // openLCA reads version and date only if they stand before the first list or object.
  blob(o,complete){const {library,...x}=complete(o),first=Object.fromEntries(['@type','@id','name','category','description','version','lastChange'].filter(k=>x[k]!==undefined).map(k=>[k,x[k]]));return this.repo.add('blob',JSON.stringify({...first,...x,savedWith:software}));}
  // Turns data sets of the database into changes of the file tree.
  async changesFor(keys,at){
    const store=this.store,{complete}=withLinks(store),out=new Map(),bad=[],seen={schema:2};
    let n=0;for(const k of keys){
      if(++n%100===0)await pause();
      const [type,...rest]=k.split('|'),id=rest.join('|'),o=store.get(type,id),old=at.get(k);
      if(!o){if(old){out.set(old.path+'.json',null);if(old.bin)out.set(old.path+'_bin',null);}continue;}
      if(!goodId(id)||!goodFolder(o.category)){bad.push(o.name);continue;}
      const p=place(type,o.category,id);if(old&&old.path!==p){out.set(old.path+'.json',null);if(old.bin)out.set(old.path+'_bin',null);}
      out.set(p+'.json',{oid:this.blob(o,complete)});
      const f=type==='Source'&&store.attached(id,true);
      if(f)out.set(p+'_bin',{mode:'40000',oid:this.repo.writeTree([{mode:'100644',name:encode(f.name),oid:this.repo.add('blob',Buffer.from(f.data))}])});
      else if(type==='Source'&&old?.bin)out.set(p+'_bin',null);else if(old?.bin&&old.path!==p)out.set(p+'_bin',{mode:'40000',oid:old.bin});
      const any=(x,...f)=>x&&f.some(n=>n in x);
      if(type==='ProductSystem'&&any(o,'analysisGroups'))seen.schema=5;else if(type==='Epd'&&any(o,'epdType','validFrom','validUntil','location','originalEpd','manufacturing','productUsage','useAdvice','registrationId','dataGenerator'))seen.schema=Math.max(seen.schema,4);
      else if(type==='Process'&&any(o.processDocumentation,'flowCompleteness','reviews','complianceDeclarations','useAdvice'))seen.schema=Math.max(seen.schema,3);
    }
    if(bad.length)throw invalid('These data sets have an ID or a folder name that a repository cannot hold: '+bad.slice(0,5).join(', ')+(bad.length>5?' …':''));
    return {out,schema:seen.schema};
  }
  // openLCA reads from this file which of its versions can open the repository.
  packageInfo(schema,infos){
    const max=k=>Math.max(...infos.map(i=>+i[k]||0),0),s=Math.max(schema,max('schemaVersion'),2),client=[2,4,5,6][s-2]||6,server=[2,4,5,5][s-2]||5,libraries=[...new Map(infos.flatMap(i=>i.libraries||[]).map(l=>[JSON.stringify(l),l])).values()];
    return this.repo.add('blob',JSON.stringify({schemaVersion:s,repositoryClientVersion:Math.max(client,max('repositoryClientVersion')),repositoryServerVersion:Math.max(server,max('repositoryServerVersion')),...(libraries.length&&{libraries})}));
  }
  async commit({items,message}){
    if(!String(message||'').trim())throw invalid('Describe the changes in a few words');
    const rows=new Map((await this.status()).map(r=>[keyOf(r.type,r.id),r])),keys=new Set(items.map(i=>keyOf(i.type,i.id)).filter(k=>rows.has(k)));if(!keys.size)throw invalid('Choose at least one changed data set');
    const r=this.repo,head=await r.ref(main),at=await this.entries(head),{out,schema}=await this.changesFor(keys,at),info=await this.info(head);
    out.set('openlca.json',{oid:this.packageInfo(schema,[info])});
    const id=await r.commit({tree:await r.update(head&&(await r.commitOf(head)).tree,out),parents:head?[head]:[],message,author:this.link});
    await this.note(id,keys);return {id,count:keys.size};
  }

  still(revision){if(this.store.revision!==revision)throw invalid('The database was changed in the meantime. Try again');}

  // What the versions of the others would change here. Nothing is written yet.
  async incoming(choices={}){
    const r=this.repo,head=await r.ref(main),there=await r.ref(remoteMain);if(!there||head&&await r.base(head,there)===there)return {there,head,writes:[],conflicts:[],combined:[],changes:[],kept:[]};
    if(!head&&this.vacant()){
      const all=[...(await this.entries(there)).values()].sort((a,b)=>rank(a.type)-rank(b.type)),changes=[];for(const e of all.slice(0,300)){const o=await this.object(e);changes.push({type:e.type,id:e.id,name:o.name||e.id,category:o.category||'',state:'new'});}
      return {head,there,all,changes,writes:{length:all.length},count:all.length,combined:[],conflicts:[],kept:[]};
    }
    const [B,H,T]=await Promise.all([this.entries(await r.base(head,there)),this.entries(head),this.entries(there)]),local=new Map((await this.status()).map(x=>[keyOf(x.type,x.id),x]));
    const plan={head,there,writes:[],changes:[],combined:[],conflicts:[],kept:[],resolved:new Set(),files:[]},eq=(a,b)=>a?.oid===b?.oid&&a?.path===b?.path&&a?.bin===b?.bin;
    for(const k of new Set([...T.keys(),...B.keys()])){
      const b=B.get(k),t=T.get(k),h=H.get(k);if(eq(b,t))continue;
      const e=t||b,type=e.type,id=e.id,mineChanged=local.has(k)||!eq(b,h);
      const base=b?await this.object(b):null,theirs=t?this.adopt(await this.object(t),base):null,mine=this.store.get(type,id),name=(theirs||base).name||id,row={type,id,name,category:(theirs||base).category||''},file=t&&await this.fileOf(t);
      const take=object=>{plan.writes.push({type,id,object});if(object&&type==='Source')plan.files.push([id,file]);};
      if(!mineChanged){if(!theirs&&!mine)continue;take(theirs);plan.changes.push({...row,state:!theirs?'deleted':mine?'changed':'new'});continue;}
      if(theirs&&mine&&same(theirs,mine)||!theirs&&!mine)continue;
      const c=choices[k]||{};
      if(!theirs||!mine){
        // One side deleted what the other one changed.
        plan.conflicts.push({...row,whole:true,mine:!!mine,theirs:!!theirs,pick:c.keep||null});if(c.keep)plan.resolved.add(k);if(c.keep==='theirs')take(theirs);continue;
      }
      if(c.keep==='mine'){plan.resolved.add(k);plan.conflicts.push({...row,mine:true,theirs:true,pick:'mine',fields:[]});continue;}
      if(c.keep==='theirs'){plan.resolved.add(k);take(theirs);plan.conflicts.push({...row,mine:true,theirs:true,pick:'theirs',fields:[]});continue;}
      const baseHere=base&&this.adopt(base,null),{object,open}=combine(baseHere,mine,theirs,p=>c.fields?.[p]);object['@type']=type;object['@id']=id;object.lastChange=new Date().toISOString();
      if(open.length){plan.conflicts.push({...row,mine:true,theirs:true,pick:open.every(o=>o.pick)?'fields':null,fields:open});if(open.some(o=>!o.pick))continue;}
      else plan.combined.push({...row,fields:differences(mine,object)});
      plan.resolved.add(k);if(!same(object,mine))take(object);
    }
    this.keepUsed(plan);return plan;
  }
  // A data set that they deleted stays if something here still refers to it.
  keepUsed(plan){
    const gone=new Map(plan.writes.filter(w=>!w.object).map(w=>[keyOf(w.type,w.id),w]));if(!gone.size)return;
    const written=new Map(plan.writes.filter(w=>w.object).map(w=>[keyOf(w.type,w.id),w.object])),texts=function*(store){for(const r of store.db.prepare('SELECT type,id,name,json FROM objects').iterate()){const k=keyOf(r.type,r.id);if(!gone.has(k)&&!written.has(k))yield [r.name,r.json];}for(const o of written.values())yield [o.name,JSON.stringify(o)];};
    const users=new Map();for(const [name,json] of texts(this.store))for(const [k,w] of gone)if(!users.has(k)&&json.includes('"'+w.id+'"'))users.set(k,name);
    // What a kept data set needs is kept as well.
    for(let more=[...users.keys()];more.length;){const next=[];for(const k of more){const w=gone.get(k),o=this.store.get(w.type,w.id);if(o)for(const r of references(o)){const q=keyOf(r['@type'],r['@id']);if(gone.has(q)&&!users.has(q)){users.set(q,o.name);next.push(q);}}}more=next;}
    plan.writes=plan.writes.filter(w=>w.object||!users.has(keyOf(w.type,w.id)));plan.changes=plan.changes.filter(c=>c.state!=='deleted'||!users.has(keyOf(c.type,c.id)));
    for(const [k,by] of users){const w=gone.get(k);plan.kept.push({type:w.type,id:w.id,name:this.store.get(w.type,w.id)?.name||w.id,by});}
  }
  missing(objects){const lack=new Map();for(const o of objects)for(const r of references(o)){const k=keyOf(r['@type'],r['@id']);if(!lack.has(k)&&!this.store.q.get.get(r['@type'],r['@id']))lack.set(k,{type:r['@type'],id:r['@id'],name:r.name||r['@id'],by:o.name});}return [...lack.values()];}
  async merge({choices={},expect,label='Get changes of others'}){
    const start=this.store.revision,plan=await this.incoming(choices);if(expect&&expect!==plan.there)throw invalid('More changes have arrived. Look at them again');
    if(!plan.there||plan.there===plan.head)return {count:0,missing:[]};
    if(plan.all)return this.copyAll(plan);
    if(plan.conflicts.some(c=>!c.pick))throw invalid('Decide first about the data sets that both sides changed');
    const store=this.store,r=this.repo,writes=sorted(plan.writes);let batch=null;
    const files=[];for(const [id,f] of plan.files){const old=store.attached(id,true);if(f?blobId(Buffer.from(old?.data||[]))!==f.oid||!old:old)files.push([id,f?{name:f.name,data:await r.read(f.oid)}:null]);}
    this.still(start);
    if(writes.length)batch=store.commit(label,'person',writes,{dated:false});
    for(const [id,f] of files)store.attach(id,f);if(files.length)store.bump();
    let head=plan.there;const base=await r.base(plan.head,plan.there);
    if(plan.head&&base!==plan.head){
      // Both sides have versions of their own: a version with two predecessors joins them.
      const [B,H,T]=[await this.entries(base),await this.entries(plan.head),await this.entries(plan.there)],keys=new Set(plan.resolved),out=new Map();
      for(const k of new Set([...B.keys(),...H.keys()])){
        const b=B.get(k),h=H.get(k),t=T.get(k);if(keys.has(k)||b?.oid===h?.oid&&b?.path===h?.path&&b?.bin===h?.bin)continue;
        if(t&&(!h||t.path!==h.path)){out.set(t.path+'.json',null);if(t.bin)out.set(t.path+'_bin',null);}
        if(h){out.set(h.path+'.json',{oid:h.oid});if(h.bin)out.set(h.path+'_bin',{mode:'40000',oid:h.bin});else if(t?.bin&&t.path===h.path)out.set(h.path+'_bin',null);}
      }
      for(const k of plan.kept)keys.add(keyOf(k.type,k.id));
      const {out:more,schema}=await this.changesFor(keys,T);for(const [p,v] of more)out.set(p,v);
      out.set('openlca.json',{oid:this.packageInfo(schema,[await this.info(plan.head),await this.info(plan.there)])});
      head=await r.commit({tree:await r.update((await r.commitOf(plan.there)).tree,out),parents:[plan.head,plan.there],message:'Merge remote-tracking branch',author:this.link});
      await this.note(head,new Set([...keys,...writes.map(w=>keyOf(w.type,w.id))]));
    }else{await r.setRef(main,head);await this.note(head,new Set(plan.writes.map(w=>keyOf(w.type,w.id)).filter(k=>!plan.resolved.has(k))));}
    return {batch,count:writes.length,missing:this.missing(writes.filter(w=>w.object).map(w=>w.object))};
  }
  vacant(){return !Object.values(this.store.counts()).some(n=>n>0);}
  // The first copy of a repository can be large. It goes into the empty database in portions, without a history.
  // If that is interrupted, the next attempt finds the same data sets there and adds the rest.
  async copyAll({all,there}){
    const s=this.store,lack=new Map();s.bulk=new Map();
    try{
      for(let i=0;i<all.length;i+=250){
        const part=[];for(const e of all.slice(i,i+250)){const f=await this.fileOf(e);part.push([this.adopt(await this.object(e),null),f&&{name:f.name,data:await this.repo.read(f.oid)}]);}
        s.transaction(()=>{for(const [o,f] of part){s.write(o);if(f)s.attach(o['@id'],f);for(const r of references(o)){const k=keyOf(r['@type'],r['@id']);if(!lack.has(k))lack.set(k,{type:r['@type'],id:r['@id'],name:r.name||r['@id'],by:o.name});}}s.bump();});
      }
    }finally{s.bulk=null;}
    await this.repo.setRef(main,there);await this.note(there,new Set(all.map(e=>keyOf(e.type,e.id))));
    return {batch:null,count:all.length,missing:[...lack.values()].filter(r=>!s.q.get.get(r.type,r.id))};
  }
  async push(){
    const r=this.repo,head=await r.ref(main);if(!head)throw invalid('Save a version first');
    await r.fetch(this.remote);const there=await r.ref(remoteMain);if(there===head)return {count:0};
    if(there&&await r.base(head,there)!==there)throw invalid('Someone sent changes in the meantime. Get them first');
    const count=(await r.ahead(head,there)).length;await r.push(this.remote);return {count};
  }

  async history(){
    const r=this.repo,head=await r.ref(main),there=await r.ref(remoteMain),mine=new Set((await r.ahead(head,there)).map(c=>c.id)),theirs=await r.ahead(there,head);
    return [...theirs.map(c=>({...c,state:'theirs'})),...(await r.log(head,500)).map(c=>({...c,state:mine.has(c.id)?'mine':'shared'}))].sort((a,b)=>b.at.localeCompare(a.at));
  }
  async version(id){
    const c=await this.repo.commitOf(id).catch(()=>{throw invalid('This version does not exist');}),a=await this.entries(c.parent[0]||null),b=await this.entries(id),rows=[];
    for(const k of new Set([...a.keys(),...b.keys()])){const x=a.get(k),y=b.get(k);if(x?.oid===y?.oid&&x?.path===y?.path&&x?.bin===y?.bin)continue;rows.push({e:y||x,state:!x?'new':!y?'deleted':'changed'});}
    rows.sort((x,y)=>rank(x.e.type)-rank(y.e.type));const list=[];for(const {e,state} of rows.slice(0,1000)){let name=e.id;try{name=(await this.object(e)).name||name;}catch{}list.push({type:e.type,id:e.id,name,category:decode(e.path.split('/').slice(1,-1).join('/')),state});}
    return {rows:list,count:rows.length};
  }
  async at(commit,type,id){const e=(await this.entries(commit)).get(keyOf(type,id));return e?this.adopt(await this.object(e),null):null;}
  // Fields of one data set between two versions. "to" empty: the database as it is now.
  async fields({type,id,from,to}){
    const b=to?await this.at(to,type,id):this.store.get(type,id);let a;
    if(from==='parent'){const p=(await this.repo.commitOf(to)).parent[0];a=p?await this.at(p,type,id):null;}else a=await this.at(from||await this.repo.ref(main),type,id);
    return {before:!!a,after:!!b,rows:a&&b?differences(a,b).slice(0,500):[]};
  }
  // Brings data sets back to a version. It is an ordinary change: it can be undone, and others get it with the next version.
  async restore({items,commit}){
    const now=await this.repo.ref(main),id=commit||now,at=await this.entries(id),local=await this.status(),all=new Set(items?.map(i=>keyOf(i.type,i.id))),writes=[],files=[],start=this.store.revision;
    if(!items){for(const r of local)if(r.state!=='new'||!commit)all.add(keyOf(r.type,r.id));const head=await this.entries(now);if(id!==now)for(const k of new Set([...at.keys(),...head.keys()])){const a=at.get(k),b=head.get(k);if(a?.oid!==b?.oid||a?.path!==b?.path)all.add(k);}}
    for(const k of all){const [type,...rest]=k.split('|'),oid=rest.join('|'),e=at.get(k),here=this.store.get(type,oid),then=e?this.adopt(await this.object(e),null):null;if(!then&&!here)continue;
      if(!then||!here||!same(then,here))writes.push({type,id:oid,object:then});if(type==='Source'){const f=await this.fileOf(e),old=this.store.attached(oid,true);if((f?.oid||'')!==(old?blobId(Buffer.from(old.data)):''))files.push([oid,f?{name:f.name,data:await this.repo.read(f.oid)}:null]);}}
    if(!writes.length&&!files.length)throw invalid('Nothing differs from this version');
    this.still(start);const gone=writes.filter(w=>!w.object),list=sorted(writes);for(const w of gone)this.store.unused(w.type,w.id,writes);
    const batch=list.length?this.store.commit('Go back to an earlier version','person',list,{dated:false}):null;for(const [i,f] of files)this.store.attach(i,f);if(files.length)this.store.bump();
    return {batch,count:list.length+files.length,missing:this.missing(list.filter(w=>w.object).map(w=>w.object))};
  }
}
