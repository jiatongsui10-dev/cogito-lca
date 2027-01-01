import {parentPort,workerData} from 'node:worker_threads';
import {Store} from './store.mjs';
import {Engine} from './engine.mjs';
import {processes,grouped,sankey,quality,social} from './analysis.mjs';
import {resultWorkbook,matrices,dataSet} from './export.mjs';
import {epdOf} from './epd.mjs';
import {complete,inspect} from './model.mjs';
import {open} from './dynamics.mjs';
import {run} from './projects.mjs';
import {balance} from './balance.mjs';
import {coverage,similar,factorsBeside} from './coverage.mjs';
import {freezing} from './frozen.mjs';

const answer=(id,work)=>{try{parentPort.postMessage({id,...work()});}catch(e){if(!e.statusCode)console.error(e);parentPort.postMessage({id,error:e.message,known:!!e.statusCode});}};
if(workerData.copy)answer(0,()=>{
  const s=new Store(workerData.database);try{s.db.prepare('VACUUM INTO ?').run(workerData.copy);}finally{s.close();}return {result:{}};
});
else{
  const store=new Store(workerData.database),engine=new Engine(store);
  const own=Object.fromEntries(['calculate','contributions','tree','graph','groups','sensitivity','parameters'].map(k=>[k,a=>engine[k](a)]));
  const can={...own,processes:a=>processes(engine,a),grouped:a=>grouped(engine,a),sankey:a=>sankey(engine,a),quality:a=>quality(engine,a),social:a=>social(engine,a),coverage:a=>coverage(engine,a),similar:a=>similar(engine,a),beside:a=>factorsBeside(engine,a),
    complete:a=>complete(engine,a.object,a.options),inspect:id=>inspect(engine,id),open:a=>open(store,engine,a.system,a.method),
    total(a){const r=engine.calculate(a);engine.results.delete(r.id);return r;},balance:a=>balance(engine,a),project:a=>run(store,engine,a),epd:a=>epdOf(engine,a),dataSet:a=>dataSet(engine,a),freeze:a=>freezing(engine,a.setup,a.name),
    async export(a){const s=engine.state(a.result);return {name:s.name+(a.format==='xlsx'?'.xlsx':' matrices.zip'),data:(await (a.format==='xlsx'?resultWorkbook:matrices)(engine,{result:a.result})).toString('base64')};}};
  parentPort.on('message',async({id,method,args,revision,touched,all})=>{
    if(method==='compact')return answer(id,()=>{store.db.exec('VACUUM');store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');return {result:{}};});
    try{
      // What this answer reads must not change while it is being made, and must be what the app knew when it asked.
      store.db.exec('BEGIN');const same=store.revision===revision;
      if(all)engine.fresh(true);else if(touched.length){for(const k of touched)store.touched.add(k);engine.revision=null;engine.fresh();}
      if(!same)return parentPort.postMessage({id,again:true});
      parentPort.postMessage({id,result:await can[method](args)});
    }catch(e){if(!e.statusCode)console.error(e);parentPort.postMessage({id,error:e.message,known:!!e.statusCode});}
    finally{store.db.exec('COMMIT');}
  });
}
