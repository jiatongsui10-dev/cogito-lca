import {parentPort,receiveMessageOnPort,workerData as job} from 'node:worker_threads';
import {Store} from './store.mjs';
import {Engine} from './engine.mjs';
import {validate} from './validate.mjs';
import {simulate} from './dynamics.mjs';
import {optimise} from './optimise.mjs';
const store=new Store(job.database);let told=0;
const progress=(done,total)=>{
  if(Date.now()-told<250&&done<total)return true;told=Date.now();
  parentPort.postMessage({done,total});return receiveMessageOnPort(parentPort)?.message!=='stop';
};
try{
  const engine=new Engine(store);
  parentPort.postMessage({result:job.kind==='optimise'?optimise(engine,job.args,{progress}):job.kind==='validate'?validate(store,{progress}):job.kind==='dynamics'?simulate(store,engine,job.args.object,{progress}):job.kind==='uncertainty'?engine.uncertainty(job.args,{limit:Infinity,progress,raw:true}):engine.range(job.args,{progress})});
}catch(e){if(!e.statusCode)console.error(e);parentPort.postMessage({error:e.statusCode?e.message:'Unexpected error: '+e.message});}
finally{store.close();parentPort.close();}
