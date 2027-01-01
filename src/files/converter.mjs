import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {invalid} from '../core/errors.mjs';

// The converter is a separate Java program with its own runtime: see converter/. In the installed app it lies in resources/converter.
const root=fileURLToPath(new URL('../../',import.meta.url));
export function converter(){
  return (process.env.COGITO_CONVERTER?[process.env.COGITO_CONVERTER]:[path.join(root,'../converter'),path.join(root,'converter/dist',process.platform)]).find(d=>existsSync(path.join(d,'lib/convert.jar')))||null;
}
export function convert(folder,args,line,started=()=>{}){
  const home=converter();
  if(!home)throw invalid('The file converter is missing. Install Cogito LCA again, or run "node converter/build.mjs" when you work with the source code.');
  // Paths relative to the work folder stay readable for Java, whatever letters the user name holds.
  const lib=path.relative(folder,path.join(home,'lib'))||'.';
  const env={...process.env};for(const k of ['JAVA_TOOL_OPTIONS','_JAVA_OPTIONS','JDK_JAVA_OPTIONS','CLASSPATH'])delete env[k];
  if(process.platform!=='win32')env.LC_ALL='C.UTF-8';
  const child=spawn(path.join(home,'java/bin',process.platform==='win32'?'java.exe':'java'),
    ['-XX:MaxRAMPercentage=50','-Dfile.encoding=UTF-8','-Djava.awt.headless=true','-cp',path.join(lib,'*'),'Convert',...args],{cwd:folder,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
  started(child);
  let ended=false,failed='',log='';
  child.stderr.on('data',d=>{log=(log+d).slice(-4000);});child.stdin.on('error',()=>{});
  return new Promise((resolve,reject)=>{
    child.once('error',e=>reject(invalid('The file converter could not start: '+e.message)));
    const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
    lines.on('line',text=>{
      if(failed)return;
      try{const o=JSON.parse(text);if(o.error)failed=o.error;else if(o.end)ended=true;else line(o,text);}
      catch(e){failed=e.message;child.kill();}
    });
    let code;const finish=()=>{if(code===undefined||!lines.closed)return;ended&&!failed?resolve():reject(invalid(failed||'The file converter stopped unexpectedly'+(log.trim()?': '+log.trim().split('\n').at(-1):'')));};
    lines.once('close',()=>{lines.closed=true;finish();});child.once('close',c=>{code=c;finish();});
  });
}
