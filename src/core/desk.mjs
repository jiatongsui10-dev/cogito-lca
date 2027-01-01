import {Worker} from 'node:worker_threads';
import {invalid} from './errors.mjs';

const file=new URL('./desk-worker.mjs',import.meta.url),failed=m=>m.known?invalid(m.error):Error(m.error);
// Calculates next to the app, so that it can open and search data in the meantime. Results stay there, and questions are answered one after another.
export class Desk{
  constructor(store){this.store=store;this.touched=new Set();this.bumps=0;this.all=false;this.line=Promise.resolve();this.closed=false;}
  ask(method,args){const next=this.line.then(()=>this.send(method,args));this.line=next.catch(()=>{});return next;}
  // Everything was changed, or by someone else.
  renew(){this.all=true;}
  async send(method,args){
    for(let turn=0;turn<100;turn++){
      if(this.closed)throw invalid('The database was closed');
      const {touched,bumps,all}=this;this.touched=new Set();this.bumps=0;this.all=false;
      const m=await this.post({method,args,revision:this.store.revision,touched:[...touched],bumps,all});
      if(m.error!==undefined)throw failed(m);if(!m.again)return m.result;
    }
    throw invalid('The database is being changed. Try again in a moment');
  }
  post(message){
    return new Promise((done,fail)=>{
      if(!this.worker){
        const w=this.worker=new Worker(file,{workerData:{database:this.store.file}});
        w.on('message',m=>this.waiting?.done(m));w.on('error',e=>this.waiting?.fail(e));
        w.on('exit',()=>{if(this.worker===w)this.worker=null;this.waiting?.fail(this.closed?invalid('The database was closed'):Error('The calculation ended early'));});
      }
      const end=f=>x=>{this.waiting=null;f(x);};this.waiting={done:end(done),fail:end(fail)};this.worker.postMessage(message);
    });
  }
  // Resolves once the database file is free.
  close(){this.closed=true;return this.worker?.terminate()||Promise.resolve();}
}
export const copyFile=(database,copy)=>new Promise((done,fail)=>{
  const w=new Worker(file,{workerData:{database,copy}});let m;
  w.on('message',x=>{m=x;});w.on('error',fail);w.on('exit',()=>!m?fail(Error('Copying ended early')):m.error!==undefined?fail(failed(m)):done());
});
