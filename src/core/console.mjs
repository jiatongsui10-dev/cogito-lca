import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {invalid} from './errors.mjs';
import {scope} from './formula.mjs';

const program=fileURLToPath(new URL('./console-sql.mjs',import.meta.url));
// Questions in SQL run in a process of their own, on a connection that can only read. So a long one can be stopped and nothing can be broken.
export class Consoles{
  sql(file,text){
    text=String(text||'').trim().replace(/;\s*$/,'');
    if(!text)throw invalid('Write a query first');
    if(text.length>50000)throw invalid('This query is too long');
    if(!/^(select|with|values|explain)\b/i.test(text.replace(/^(\s|--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)+/,'')))throw invalid('Only queries that read are possible here: SELECT or WITH');
    if(this.child)throw invalid('Wait until the current query has finished, or stop it');
    return new Promise((resolve,reject)=>{
      const child=this.child=spawn(process.execPath,['--no-warnings',program],{env:{...process.env,...(process.versions.electron&&{ELECTRON_RUN_AS_NODE:'1'})},stdio:['pipe','pipe','pipe'],windowsHide:true});
      const out=[];let error='',late=false;const timer=setTimeout(()=>{late=true;child.kill('SIGKILL');},300000);
      const end=()=>{clearTimeout(timer);if(this.child===child)this.child=null;};
      child.stdout.on('data',d=>out.push(d));child.stderr.setEncoding('utf8').on('data',d=>{error=(error+d).slice(-2000);});child.stdin.on('error',()=>{});
      child.on('error',e=>{end();reject(e);});
      child.on('close',()=>{
        end();let r;try{r=JSON.parse(Buffer.concat(out).toString());}catch{return reject(invalid(late?'The query took longer than 5 minutes and was stopped':child.killed?'Stopped':'The query failed: '+(error.trim().split('\n').at(-1)||'no answer')));}
        if(r.error)reject(invalid(r.error));else resolve(r);
      });
      child.stdin.end(JSON.stringify({file,text}));
    });
  }
  stop(){this.child?.kill('SIGKILL');}
  // One line after the other. "x = 2 * 3" keeps a value for the lines below, and every global parameter is known.
  formula(globals,text){
    const own=[],rows=[];
    for(const line of String(text||'').split('\n').slice(0,500)){
      const source=line.replace(/#.*$/,'').trim();if(!source){rows.push(null);continue;}
      const m=/^([\p{L}_$][\p{L}\p{N}_$]*)\s*=(?!=)\s*(.+)$/u.exec(source);
      try{
        const value=scope(own,globals).evaluate(m?m[2]:source);
        if(m){const at=own.findIndex(p=>p.name.toLowerCase()===m[1].toLowerCase());if(at>=0)own.splice(at,1);own.push({name:m[1],isInputParameter:true,value});}
        rows.push({...(m&&{name:m[1]}),value});
      }catch(e){if(!e.statusCode)throw e;rows.push({error:e.message});}
    }
    return {rows};
  }
}
