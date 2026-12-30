import {spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {invalid} from '../core/errors.mjs';

// Python scripts of the user, stored as files next to the databases and run with the Python that is installed on this computer.
// They reach the open database through the connection for scripts, exactly like scripts that run outside.
const helper=path.dirname(fileURLToPath(new URL('./python/cogito_lca.py',import.meta.url)));
export class Scripts{
  constructor(dir,note=()=>{}){this.dir=path.join(dir,'scripts');this.note=note;this.runs=new Map();}
  file(name){
    name=String(name||'').normalize('NFC').trim().replace(/\.py$/i,'');
    if(!name||name.length>80||/[<>:"/\\|?*\x00-\x1f]/.test(name)||/^\.|[. ]$/.test(name)||/^(con|prn|aux|nul|com\d|lpt\d|cogito_lca|olca_ipc|olca_schema)$/i.test(name))throw invalid('Choose a name without \\ / : * ? " < > |');
    return path.join(this.dir,name+'.py');
  }
  list(){
    if(!fs.existsSync(this.dir))return {folder:this.dir,scripts:[]};
    return {folder:this.dir,scripts:fs.readdirSync(this.dir).filter(f=>f.endsWith('.py')).sort((a,b)=>a.localeCompare(b)).map(f=>({name:f.slice(0,-3),text:fs.readFileSync(path.join(this.dir,f),'utf8')}))};
  }
  save(name,text,old){
    const to=this.file(name),from=old&&this.file(old);if(typeof text!=='string'||text.length>2e6)throw invalid('This script is too long');
    if(to!==from&&fs.existsSync(to)&&!(from&&to.toLowerCase()===from.toLowerCase()))throw invalid('A script with this name already exists');
    fs.mkdirSync(this.dir,{recursive:true});if(from&&from!==to&&fs.existsSync(from))fs.renameSync(from,to);
    fs.writeFileSync(to,text);return {name:path.basename(to,'.py')};
  }
  remove(name){fs.rmSync(this.file(name),{force:true});return {};}
  python(chosen){
    for(const [command,...args] of chosen?[[chosen]]:process.platform==='win32'?[['py','-3'],['python'],['python3']]:[['python3'],['python']]){
      const r=spawnSync(command,[...args,'-c','import sys;print(sys.version_info[0])'],{encoding:'utf8',windowsHide:true,timeout:15000});
      if(r.status===0&&r.stdout.trim()==='3')return [command,...args];
    }
    throw invalid('Python 3 was not found on this computer. Install it from python.org');
  }
  run(name,{port,python}){
    if(!port)throw invalid('Switch on the connection for scripts first');
    const file=this.file(name);if(!fs.existsSync(file))throw invalid('Save the script first');
    if([...this.runs.values()].some(r=>r.state==='running'))throw invalid('Wait until the current script has finished, or stop it');
    const [command,...args]=this.python(python),id=randomUUID(),run={id,name,state:'running',text:'',started:Date.now()};
    const env={...process.env,COGITO_LCA_PORT:String(port),PYTHONIOENCODING:'utf-8',PYTHONUNBUFFERED:'1',PYTHONPATH:[helper,process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),PYTHONDONTWRITEBYTECODE:'1',NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1'};
    const child=run.child=spawn(command,[...args,file],{cwd:this.dir,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    const add=d=>{run.text=(run.text+d);if(run.text.length>500000)run.text='…\n'+run.text.slice(-400000);};
    child.stdout.setEncoding('utf8').on('data',add);child.stderr.setEncoding('utf8').on('data',add);
    const end=(state,why)=>{if(run.state!=='running')return;run.state=state;run.ms=Date.now()-run.started;delete run.child;this.note(state==='failed'?'warning':'info','script','Script "'+name+'" '+(why||state),run.ms);};
    child.on('error',e=>{add(e.message);end('failed');});child.on('close',code=>end(code?'failed':'done',code?'ended with code '+code:''));
    this.runs.set(id,run);while(this.runs.size>10)this.runs.delete(this.runs.keys().next().value);
    return this.view(id);
  }
  view(id){const r=this.runs.get(id);if(!r)throw invalid('This run is no longer in memory');const {child,...rest}=r;return rest;}
  stop(id){const r=this.runs.get(id);if(r?.state==='running'){const {child}=r;r.text+='\nStopped';r.state='stopped';r.ms=Date.now()-r.started;delete r.child;child.kill('SIGKILL');}return this.view(id);}
  close(){for(const r of this.runs.values())r.child?.kill('SIGKILL');}
}
