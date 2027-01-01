import {randomUUID} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {invalid} from './errors.mjs';

// Long calculations next to the app: a Monte Carlo simulation or a parameter range. One at a time; the last few results stay.
export class Runs{
  constructor(){this.all=new Map();}
  start(kind,database,args){
    if(this.busy)throw invalid('Wait until the current simulation has finished, or stop it');
    const id=randomUUID(),run={id,kind,state:'running',done:0,total:0},worker=run.worker=new Worker(new URL('./runs-worker.mjs',import.meta.url),{workerData:{kind,database,args}});
    this.all.set(id,run);while(this.all.size>4)this.all.delete(this.all.keys().next().value);
    const end=(state,more)=>{if(run.state==='running')Object.assign(run,{state,...more});};
    worker.on('message',m=>{if(m.result)end('done',{result:m.result});else if(m.error)end('failed',{error:m.error});else Object.assign(run,m);});
    worker.on('error',e=>end('failed',{error:'Unexpected error: '+e.message}));worker.on('exit',()=>end('failed',{error:'Cancelled'}));
    return {id};
  }
  get busy(){return [...this.all.values()].some(r=>r.state==='running');}
  need(id){const r=this.all.get(id);if(!r)throw invalid('This simulation is no longer in memory. Run it again.');return r;}
  // Every single value stays here until it is exported.
  view(id){const r=this.need(id);return {state:r.state,done:r.done,total:r.total,error:r.error,result:r.result&&(r.kind==='uncertainty'?{...r.result,rows:r.result.rows.map(({values,...x})=>x)}:r.result)};}
  // A stopped simulation keeps the runs it has.
  stop(id){const r=this.need(id);if(r.state==='running')r.worker.postMessage('stop');}
  close(){return Promise.all([...this.all.values()].filter(r=>r.state==='running').map(r=>r.worker.terminate()));}
}
