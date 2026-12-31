import {Worker} from 'node:worker_threads';
import path from 'node:path';
import fs from 'node:fs';
import {invalid} from './errors.mjs';

// What the database library reports, in words a person can act on.
export function explain(e,name){
  const text={5:'Another program is using this database. Close it there and try again',6:'Another program is using this database. Close it there and try again',8:'The database file cannot be written. Check the rights of its folder',10:'The database file cannot be read or written. Check the drive',
    11:'Database "'+name+'" is damaged. Its backups are under Database, Manage, Backups',13:'There is not enough free disk space. Nothing was changed',14:'The database file cannot be opened. Check the rights of its folder',26:'Database "'+name+'" is damaged. Its backups are under Database, Manage, Backups'}[e?.errcode&255];
  return text?Object.assign(invalid(text),{damaged:[11,26].includes(e.errcode&255)}):e;
}

const large=5e8,day=20*3600e3,kinds=['daily','import','own'];
// Backups of a database are files of their own next to the databases. The daily ones and those before an import replace each other, your own ones stay.
export class Backups{
  constructor(dir,{file,log=()=>{}}){this.dir=path.join(dir,'backups');this.file=file;this.log=log;this.running=null;this.sweep();}
  folder(name){return path.join(this.dir,name);}
  // Copies that were broken off by a crash.
  sweep(){try{for(const d of fs.readdirSync(this.dir))for(const f of fs.readdirSync(this.folder(d)))if(f.endsWith('.part')||f.endsWith('.part-journal'))fs.rmSync(path.join(this.folder(d),f),{force:true});}catch(e){if(e.code!=='ENOENT')this.log('warning','program','Backups: '+e.message);}}
  list(name){
    let files=[];try{files=fs.readdirSync(this.folder(name));}catch{}
    return files.map(f=>{const m=/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})_(\d+)_(\w+)\.sqlite$/.exec(f);return m&&kinds.includes(m[9])?{file:f,at:`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.${m[7]}Z`,revision:+m[8],kind:m[9],size:fs.statSync(path.join(this.folder(name),f)).size}:null;}).filter(Boolean).sort((a,b)=>b.at.localeCompare(a.at));
  }
  names(){try{return fs.readdirSync(this.dir).filter(n=>this.list(n).length);}catch{return [];}}
  find(name,file){const b=this.list(name).find(b=>b.file===file);if(!b)throw invalid('This backup no longer exists');return path.join(this.folder(name),b.file);}
  size(name){return ['','-wal'].reduce((a,e)=>{try{return a+fs.statSync(this.file(name)+e).size;}catch{return a;}},0);}
  free(name){if(this.running===name)throw invalid('Wait until the backup has finished');}
  async make(name,revision,kind='own'){
    if(this.running)throw invalid('Wait until the backup has finished');
    const folder=this.folder(name),size=this.size(name);fs.mkdirSync(folder,{recursive:true});
    let room=Infinity;try{const s=fs.statfsSync(folder);room=s.bavail*s.bsize;}catch{}
    if(room<size*1.2+5e7)throw invalid('There is not enough free disk space for a backup');
    const file=new Date().toISOString().replace(/[-:.Z]/g,'')+'_'+(revision||0)+'_'+kind+'.sqlite';this.running=name;
    try{
      const r=await new Promise(done=>{const w=this.worker=new Worker(new URL('./backup-worker.mjs',import.meta.url),{workerData:{from:this.file(name),to:path.join(folder,file)}});let said;w.on('message',m=>{said=m;});w.on('error',e=>{said={error:e.message};});w.on('exit',()=>done(said||{error:'Cancelled'}));});
      if(r.error)throw r.disk?invalid('There is not enough free disk space for a backup'):r.code?explain({errcode:r.code,message:r.error},name):invalid('The backup did not work: '+r.error);
      if(kind!=='own'){const keep=kind==='import'?2:size>large?2:7;for(const b of this.list(name).filter(b=>b.kind===kind).slice(keep))fs.rmSync(path.join(folder,b.file),{force:true});}
      return {file,size:r.size};
    }finally{this.running=null;this.worker=null;}
  }
  // Once a day, if something was edited since the last copy. A database that was only imported has its file already.
  due(name,store){
    if(this.running||!store.db.prepare('SELECT 1 FROM batches LIMIT 1').get()&&!store.db.prepare('SELECT 1 FROM scenarios LIMIT 1').get())return false;
    const last=this.list(name)[0];return !last||last.revision!==store.revision&&Date.now()-Date.parse(last.at)>day;
  }
  rename(from,to){if(fs.existsSync(this.folder(from))){fs.rmSync(this.folder(to),{recursive:true,force:true});fs.renameSync(this.folder(from),this.folder(to));}}
  remove(name,file){if(file)fs.rmSync(this.find(name,file),{force:true});else fs.rmSync(this.folder(name),{recursive:true,force:true,maxRetries:3});}
  small(name){return this.size(name)<=large;}
  close(){return this.worker?.terminate();}
}
