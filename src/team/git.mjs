import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {deflateSync,inflateSync,crc32} from 'node:zlib';
import git from 'isomorphic-git';
import {invalid} from '../core/errors.mjs';

// The Git side of working in a team. A repository is kept next to the databases. Its remote is a Git server (such as the openLCA
// Collaboration Server) or a folder that several people can reach.
const sha=(...b)=>{const h=createHash('sha1');for(const x of b)h.update(x);return h.digest();};
const kinds={commit:1,tree:2,blob:3};
export const blobId=data=>sha('blob '+data.length+'\0',data).toString('hex');
export const main='refs/heads/main',remoteMain='refs/remotes/origin/main';

export class Repository{
  constructor(dir){this.dir=dir;this.cache={};this.fresh=new Map();this.at={fs,gitdir:dir};}
  static async create(dir){await git.init({fs,gitdir:dir,dir,bare:true,defaultBranch:'main'});return new Repository(dir);}
  async ref(name){try{return await git.resolveRef({...this.at,ref:name});}catch(e){if(e.code==='NotFoundError')return null;throw e;}}
  setRef(name,value){return git.writeRef({...this.at,ref:name,value,force:true});}
  async read(oid){const f=this.fresh.get(oid);if(f)return inflateSync(f.body);return Buffer.from((await git.readObject({...this.at,oid,format:'content',cache:this.cache})).object);}
  json=async oid=>JSON.parse((await this.read(oid)).toString('utf8'));
  // New objects wait here until flush(), so that a commit leaves nothing half written.
  add(type,data){data=Buffer.from(data);const id=sha(type+' '+data.length+'\0',data),oid=id.toString('hex');if(!this.fresh.has(oid))this.fresh.set(oid,{type,id,size:data.length,body:deflateSync(data)});return oid;}
  async tree(oid){
    if(!oid)return [];const b=await this.read(oid),out=[];
    for(let i=0;i<b.length;){const s=b.indexOf(32,i),z=b.indexOf(0,s),mode=b.toString('latin1',i,s);out.push({mode,name:b.toString('utf8',s+1,z),oid:b.toString('hex',z+1,z+21),dir:mode==='40000'});i=z+21;}
    return out;
  }
  writeTree(entries){
    const key=e=>Buffer.from(e.name+(e.dir?'/':''));entries=entries.map(e=>[key(e),e]).sort((a,b)=>Buffer.compare(a[0],b[0]));
    return this.add('tree',Buffer.concat(entries.flatMap(([,e])=>[Buffer.from(e.mode+' '+e.name+'\0'),Buffer.from(e.oid,'hex')])));
  }
  // changes: Map of path -> {oid,mode} or null for a deletion. Folders that become empty disappear.
  async update(root,changes){
    const by=new Map();for(const [p,v] of changes){const i=p.indexOf('/'),head=i<0?p:p.slice(0,i);if(!by.has(head))by.set(head,{below:new Map()});const e=by.get(head);if(i<0)e.self=v;else e.below.set(p.slice(i+1),v);}
    const entries=new Map((await this.tree(root)).map(e=>[e.name,e]));
    for(const [name,c] of by){
      if(c.self!==undefined){if(c.self)entries.set(name,{name,mode:c.self.mode||'100644',oid:c.self.oid,dir:c.self.mode==='40000'});else entries.delete(name);}
      if(c.below.size){const old=entries.get(name),oid=await this.update(old?.dir?old.oid:null,c.below);if(oid)entries.set(name,{name,mode:'40000',oid,dir:true});else entries.delete(name);}
    }
    return entries.size?this.writeTree([...entries.values()]):null;
  }
  async commit({tree,parents,message,author}){
    const now=new Date(),zone=-now.getTimezoneOffset(),z=(zone<0?'-':'+')+String(Math.floor(Math.abs(zone)/60)).padStart(2,'0')+String(Math.abs(zone)%60).padStart(2,'0');
    const clean=s=>String(s||'').replace(/[<>\n\r\0]/g,' ').trim(),who=(clean(author.name)||'anonymous')+' <'+clean(author.email)+'> '+Math.floor(now/1000)+' '+z;
    const oid=this.add('commit',['tree '+(tree||this.writeTree([])),...parents.map(p=>'parent '+p),'author '+who,'committer '+who,'',String(message).trim()+'\n'].join('\n'));
    this.flush();await this.setRef(main,oid);return oid;
  }
  // A handful of objects become single files, as Git does it. More of them go into one pack.
  flush(){
    const all=[...this.fresh.values()];this.fresh.clear();if(!all.length)return;
    const put=(file,data)=>{if(fs.existsSync(file))return;fs.mkdirSync(path.dirname(file),{recursive:true});const t=file+'.'+process.pid+'.tmp';fs.writeFileSync(t,data);fs.renameSync(t,file);};
    if(all.length<=200){for(const o of all){const h=o.id.toString('hex');put(path.join(this.dir,'objects',h.slice(0,2),h.slice(2)),deflateSync(Buffer.concat([Buffer.from(o.type+' '+o.size+'\0'),inflateSync(o.body)])));}return;}
    const head=Buffer.alloc(12);head.write('PACK');head.writeUInt32BE(2,4);head.writeUInt32BE(all.length,8);const parts=[head],rows=[];let at=12;
    for(const o of all){
      let n=o.size,b=kinds[o.type]<<4|n&15;n=Math.floor(n/16);const size=[];while(n>0){size.push(b|128);b=n&127;n=Math.floor(n/128);}size.push(b);
      const body=Buffer.concat([Buffer.from(size),o.body]);rows.push({id:o.id,at,crc:crc32(body)});parts.push(body);at+=body.length;
    }
    if(at>=2**31)throw invalid('These data sets are too large for one version. Save them in smaller groups');
    const sum=sha(...parts);parts.push(sum);rows.sort((a,b)=>Buffer.compare(a.id,b.id));
    const fan=Buffer.alloc(1024);let i=0;for(let f=0;f<256;f++){while(i<rows.length&&rows[i].id[0]<=f)i++;fan.writeUInt32BE(i,f*4);}
    const four=k=>{const b=Buffer.alloc(rows.length*4);rows.forEach((r,j)=>b.writeUInt32BE(r[k],j*4));return b;},index=[Buffer.from([255,116,79,99,0,0,0,2]),fan,...rows.map(r=>r.id),four('crc'),four('at'),sum];index.push(sha(...index));
    const name=path.join(this.dir,'objects','pack','pack-'+sha(...rows.map(r=>r.id)).toString('hex'));put(name+'.pack',Buffer.concat(parts));put(name+'.idx',Buffer.concat(index));this.cache={};
  }
  async base(a,b){if(!a||!b)return null;if(a===b)return a;return (await git.findMergeBase({...this.at,oids:[a,b],cache:this.cache}))[0]||null;}
  async commitOf(oid){return (await git.readCommit({...this.at,oid,cache:this.cache})).commit;}
  async log(oid,depth=200){return oid?(await git.log({...this.at,ref:oid,depth,cache:this.cache})).map(c=>({id:c.oid,message:c.commit.message.trim(),author:c.commit.author.name,at:new Date(c.commit.author.timestamp*1000).toISOString(),parents:c.commit.parent})):[];}
  // Versions that can be reached from "from" but not from "to".
  async ahead(from,to){
    if(!from||from===to)return [];const seen=new Set();for(const c of await this.log(to,1e5))seen.add(c.id);
    return (await this.log(from,1e5)).filter(c=>!seen.has(c.id));
  }

  async fetch(remote){
    if(remote.folder)return this.fetchFolder(remote.folder);
    const r=await this.net(remote,o=>git.fetch({...this.at,...o,url:remote.url,remote:'origin',ref:'main',singleBranch:true,tags:false,cache:this.cache}),true);
    if(!r?.fetchHead){
      const refs=await this.net(remote,o=>git.listServerRefs({...o,url:remote.url,protocolVersion:1}),true)||[],heads=refs.filter(x=>x.ref.startsWith('refs/heads/'));
      if(heads.length&&!heads.some(x=>x.ref===main))throw invalid('This repository has no branch named main');return null;
    }
    await this.setRef(remoteMain,r.fetchHead);return r.fetchHead;
  }
  async push(remote){
    const mine=await this.ref(main);if(remote.folder)await this.pushFolder(remote.folder,mine);
    else{const r=await this.net(remote,o=>git.push({...this.at,...o,url:remote.url,remote:'origin',ref:'main',remoteRef:main,cache:this.cache}));const bad=r?.error||Object.values(r?.refs||{}).find(x=>!x.ok)?.error;if(bad)throw invalid('The server refused the data: '+bad);}
    await this.setRef(remoteMain,mine);
  }
  async net(remote,run,optional){
    let asked=false;
    try{return await run({http:{request},onAuth:()=>{asked=true;return remote.login?{username:remote.login.user,password:remote.login.password}:{cancel:true};},onAuthFailure:()=>({cancel:true})});}
    catch(e){
      const code=e.data?.statusCode;
      if(e.code==='UserCanceledError'||code===401||asked&&code===403)throw Object.assign(invalid(remote.login?'The server did not accept this user name and password':'The server asks for a user name and password'),{signIn:true});
      if(code===403)throw invalid('You have no permission for this repository');
      if(code===404)throw invalid('There is no repository at this address, or you may not see it');
      if(optional&&(e.code==='NotFoundError'||e.code==='EmptyServerResponseError'||e.code==='NoRefspecError'))return null;
      if(e.code==='PushRejectedError')throw invalid('Someone sent changes in the meantime. Get them first');
      if(e.statusCode)throw e;
      if(e.cause||e.code==='HttpError'||e.name==='TypeError'||e.name==='TimeoutError')throw invalid('The server cannot be reached: '+(e.cause?.message||e.message));
      throw invalid('Git: '+e.message);
    }
  }

  // A shared folder holds a plain Git repository. New objects are copied under their own names, which never change, and the branch moves last.
  async fetchFolder(dir){
    folder(dir);const head=await new Repository(dir).ref(main);if(!head)return null;
    copyObjects(dir,this.dir);this.cache={};await this.setRef(remoteMain,head);return head;
  }
  async pushFolder(dir,mine){
    folder(dir);const lock=path.join(dir,'refs','heads','main.lock');fs.mkdirSync(path.dirname(lock),{recursive:true});let h;
    try{h=fs.openSync(lock,'wx');}catch(e){if(e.code!=='EEXIST')throw invalid('This folder cannot be written: '+e.message);if(Date.now()-fs.statSync(lock).mtimeMs<120000)throw invalid('Someone else is sending changes at this moment. Try again shortly');fs.rmSync(lock,{force:true});h=fs.openSync(lock,'wx');}
    try{
      const there=await new Repository(dir).ref(main);if(there&&there!==await this.ref(remoteMain))throw invalid('Someone sent changes in the meantime. Get them first');
      copyObjects(this.dir,dir);const file=path.join(dir,main),t=file+'.new';fs.writeFileSync(t,mine+'\n');fs.renameSync(t,file);
    }finally{fs.closeSync(h);fs.rmSync(lock,{force:true});}
  }
}
const isRepository=dir=>fs.existsSync(path.join(dir,'HEAD'))&&fs.existsSync(path.join(dir,'objects'));
function folder(dir){if(!fs.existsSync(dir))throw invalid('The folder '+dir+' cannot be reached');if(!isRepository(dir))throw invalid('There is no repository in this folder');}
export async function prepareFolder(dir){
  if(!path.isAbsolute(dir))throw invalid('Give the full path of the folder');
  if(fs.existsSync(path.join(dir,'.git')))throw invalid('This folder is the working copy of a repository. Choose an empty folder, or a repository without a working copy (bare)');
  if(!fs.existsSync(dir)){if(!fs.existsSync(path.dirname(dir)))throw invalid('The folder '+dir+' cannot be reached');}
  else if(isRepository(dir))return false;else if(fs.readdirSync(dir).some(f=>!/^(desktop\.ini|\.DS_Store|Thumbs\.db)$/i.test(f)))throw invalid('This folder holds other files. Choose an empty folder');
  await git.init({fs,gitdir:dir,dir,bare:true,defaultBranch:'main'});return true;
}
function copyObjects(from,to){
  const put=(a,b)=>{if(fs.existsSync(b))return;fs.mkdirSync(path.dirname(b),{recursive:true});const t=b+'.'+process.pid+'.tmp';fs.copyFileSync(a,t);fs.renameSync(t,b);},base=path.join(from,'objects');
  for(const d of fs.readdirSync(base)){
    if(d==='pack'){const names=fs.readdirSync(path.join(base,d)).filter(f=>/^pack-[0-9a-f]+\.(pack|idx)$/.test(f)).sort((a,b)=>b.endsWith('.pack')-a.endsWith('.pack'));for(const f of names)if(f.endsWith('.pack')||names.includes(f.replace('.idx','.pack')))put(path.join(base,d,f),path.join(to,'objects',d,f));}
    else if(/^[0-9a-f]{2}$/.test(d))for(const f of fs.readdirSync(path.join(base,d)))if(/^[0-9a-f]{38}$/.test(f))put(path.join(base,d,f),path.join(to,'objects',d,f));
  }
}
async function request({url,method='GET',headers={},body}){
  const parts=[];if(body)for await(const b of body)parts.push(b);
  const r=await fetch(url,{method,headers,body:parts.length?Buffer.concat(parts):undefined,redirect:method==='GET'?'follow':'error',signal:AbortSignal.timeout(600000)}),data=new Uint8Array(await r.arrayBuffer());
  return {url:r.url,method,statusCode:r.status,statusMessage:r.statusText,headers:Object.fromEntries(r.headers),body:(async function*(){yield data;})()};
}
