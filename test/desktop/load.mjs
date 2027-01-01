// Works with a large database in the service process of the desktop app and keeps a crash dump if that process ends by itself:
// npx electron test/desktop/load.mjs <folder> <database> [check|calculate] [times]. `node test/scale.mjs <folder>` makes a database named big.
// Each time is a new process. The dumps stay in <folder>/crashes and are sent nowhere; they can hold data of the database. The exit code is the number of failures.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
if(process.type==='browser'){
  const {app,crashReporter,utilityProcess}=await import('electron'),at=process.argv.findIndex(a=>a.endsWith('load.mjs')),[dir,name,kind='check',times='10']=process.argv.slice(at+1);
  if(!dir||!name)throw Error('Name a folder and a database');
  const crashes=path.resolve(dir,'crashes');app.setPath('crashDumps',crashes);crashReporter.start({uploadToServer:false});
  app.whenReady().then(async()=>{
    let bad=0;console.log('Electron '+process.versions.electron+', '+kind+', crash dumps in '+crashes);
    for(let i=1;i<=+times;i++){
      const from=Date.now(),said=[],code=await new Promise(done=>{
        const child=utilityProcess.fork(fileURLToPath(import.meta.url),[path.resolve(dir),name,kind]);
        child.on('message',m=>said.push(m));child.on('error',(type,where)=>said.push(type+' at '+where));child.once('exit',done);
      });
      const ok=code===0&&said.at(-1)==='done';if(!ok)bad++;
      console.log((ok?'PASS ':'FAIL ')+i+': '+((Date.now()-from)/1000).toFixed(1)+' s'+(ok?'':', code '+code+' (0x'+(code>>>0).toString(16)+'), last: '+(said.join('; ')||'nothing')));
    }
    console.log(bad+' of '+times+' failed');app.exit(Math.min(bad,100));
  }).catch(e=>{console.error(e);app.exit(101);});
}else{
  // LOAD_FLAGS holds V8 flags to compare, such as "--no-concurrent-recompilation --single-threaded-gc".
  if(process.env.LOAD_FLAGS){const {setFlagsFromString}=await import('node:v8');for(const f of process.env.LOAD_FLAGS.split(' '))setFlagsFromString(f);}
  const [dir,name,kind]=process.argv.slice(2),say=m=>process.parentPort.postMessage(m);
  try{
    const {startServer}=await import('../../src/server.mjs'),s=await startServer({dir});
    const api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+s.port+'/api/'+m,{method:'POST',headers:{'X-Key':s.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(m+': '+d.error);return d;};
    await api('db.open',{name});say('opened');
    if(kind==='calculate'){
      const first=async type=>{const [x]=await api('list',{type});return x&&{type,id:x.id};},target=await first('ProductSystem')||await first('Process'),[method]=await api('list',{type:'ImpactMethod'});
      for(let i=0;i<3;i++)await api('calculate',{target,method:method.id});
    }else{
      const {id}=await api('runs.start',{kind:'validate',args:{}});let r;
      while((r=await api('runs.view',{id})).state==='running')await new Promise(f=>setTimeout(f,200));
      if(r.state!=='done')throw Error(r.error||r.state);
    }
    say('done');setTimeout(()=>process.exit(0),200);
  }catch(e){say(e.message);setTimeout(()=>process.exit(1),200);}
}
