import {randomUUID} from 'node:crypto';
import {createReadStream,createWriteStream,existsSync,mkdirSync,rmSync,statSync} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Worker} from 'node:worker_threads';
import path from 'node:path';
import {invalid} from '../core/errors.mjs';

const formats={jsonld:'.zip',zolca:'.zolca',library:'-library.zip',ecospold1:'-ecospold1.zip',ilcd:'-ilcd.zip',simapro:'-simapro.zip',excel:'-excel.zip',study:'-study.zip'};
const remove=p=>rmSync(p,{recursive:true,force:true,maxRetries:5,retryDelay:200});

// Long file work, one at a time: receive the files, convert them, then show or save the result.
export class Jobs{
  constructor(dir){this.dir=path.join(dir,'temp');try{remove(this.dir);}catch(e){console.error(e.message);}this.job=null;}
  get writing(){const j=this.job;return j?.state==='running'&&!j.fresh&&!j.format?j:null;}
  get current(){const j=this.job;return j?.state==='running'?{id:j.id,names:j.format?[j.name]:j.names,into:!j.fresh&&!j.format,format:j.format}:null;}
  need(id){if(!this.job||this.job.id!==id)throw invalid('This import has ended');return this.job;}
  start(){
    if(this.job&&['receiving','running'].includes(this.job.state)){
      // A window that was reloaded while sending files leaves nothing behind.
      if(this.job.state==='running'||Date.now()-this.job.touched<5000)throw invalid('Wait until the current import or export has finished');
    }
    this.clear();
    const id=randomUUID(),folder=path.join(this.dir,id);mkdirSync(path.join(folder,'in'),{recursive:true});mkdirSync(path.join(folder,'work'));
    this.job={id,folder,state:'receiving',touched:Date.now(),stage:'receive',done:0,total:0,names:[]};return this.job;
  }
  async receive(id,name,req){
    const job=this.need(id);if(job.state!=='receiving')throw invalid('This import has already started');
    name=path.basename(String(name).replace(/\\/g,'/')).replace(/[<>:"|?*\x00-\x1f]/g,'_').slice(-120).replace(/[. ]+$/,'')||'file';
    const to=path.join(job.folder,'in',String(job.names.length).padStart(5,'0'));job.names.push(name);mkdirSync(to);
    // The name on disk is plain, so that every system and Java can read it. Messages show the real one.
    const plain=name.replace(/[^\x20-\x7e]/g,'_');if(plain!==name)(job.plain??=new Map()).set(plain,name);
    req.on('data',()=>{job.touched=Date.now();});
    try{await pipeline(req,createWriteStream(path.join(to,plain)));}
    catch(e){if(this.job===job)this.clear();throw invalid(e.code==='ENOSPC'?'There is not enough free disk space':'The file could not be copied: '+e.message);}
  }
  run(job,data,done){
    job.state='running';job.stage='start';
    const worker=job.worker=new Worker(new URL('./worker.mjs',import.meta.url),{workerData:{folder:job.folder,...data}});
    const end=(state,fields)=>{
      if(job.state!=='running')return;
      try{if(state==='done')fields=done(fields)??fields;}catch(e){state='failed';fields={error:e.message};}
      Object.assign(job,fields,{state});
      if(!job.file)try{remove(job.folder);}catch(e){console.error(e.message);}
    };
    worker.on('message',m=>{if(m.result)job.outcome=m.result;else if(m.error)job.failure=[...job.plain||[]].reduce((text,[plain,name])=>text.replaceAll(plain,name),m.error);else Object.assign(job,m);});
    worker.on('error',e=>{job.failure='Unexpected error: '+e.message;});
    // Only after the worker has let go of the database file can it be renamed on Windows.
    worker.on('exit',()=>job.outcome?end('done',{result:job.outcome}):end('failed',{error:job.failure||'Cancelled'}));
  }
  cancel(id){const job=this.need(id);if(job.state==='running')job.worker.postMessage('cancel');else this.clear();}
  view(id){const j=this.need(id);return {state:j.state,stage:j.stage,done:j.done,total:j.total,found:j.found,version:j.version,error:j.error,result:j.result};}
  export(database,name,format,more={}){
    if(!Object.hasOwn(formats,format))throw invalid('Unknown format');
    const job=this.start();job.format=format;job.name=name+formats[format];
    const file=path.join(job.folder,'result'+path.extname(formats[format]));
    this.run(job,{database,format,result:path.basename(file),...more},({result})=>{job.file=file;return {result:{size:statSync(file).size,open:result?.open||[],left:result?.left}};});return {id:job.id};
  }
  download(id,res){
    const job=this.need(id);if(!job.file||!existsSync(job.file))throw invalid('This export has ended');
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':statSync(job.file).size,'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(job.name)});
    createReadStream(job.file).on('error',()=>res.destroy()).pipe(res);
  }
  clear(){const j=this.job;this.job=null;if(j){j.worker?.postMessage('cancel');try{remove(j.folder);}catch(e){console.error(e.message);}}}
}
