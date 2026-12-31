import {parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';

// Copies a database that may be in use, reads the copy again and only then gives it its name. A copy that was broken off never looks like a backup.
const {from,to}=workerData,part=to+'.part',count=db=>db.prepare('SELECT COUNT(*) AS n FROM objects').get().n;
try{
  fs.rmSync(part,{force:true});
  const source=new DatabaseSync(from,{readOnly:true});let before;
  try{source.exec('PRAGMA busy_timeout=10000;BEGIN');before=count(source);source.exec('COMMIT');source.prepare('VACUUM INTO ?').run(part);}finally{source.close();}
  const copy=new DatabaseSync(part,{readOnly:true});
  try{const r=copy.prepare('PRAGMA quick_check(1)').get(),text=Object.values(r)[0];if(text!=='ok')throw Error(text);if(before&&!count(copy))throw Error('the copy is empty');}finally{copy.close();}
  const f=fs.openSync(part,'r+');try{fs.fsyncSync(f);}finally{fs.closeSync(f);}
  fs.renameSync(part,to);parentPort.postMessage({size:fs.statSync(to).size});
}catch(e){try{fs.rmSync(part,{force:true});}catch{}parentPort.postMessage({error:e.message,code:e.errcode&255,disk:e.code==='ENOSPC'});}
