// Passes the research cases on from this installation to another one and recalculates them there.
// node test/handover.mjs <folder of the other installation>, for example an unpacked copy of the repository after "npm ci --omit=dev"
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {client} from './formats/client.mjs';
const here=fileURLToPath(new URL('..',import.meta.url)),there=path.resolve(process.argv[2]||here),folder=mkdtempSync(path.join(tmpdir(),'handover-'));let bad=0;
// Each program runs on its own, with an empty home folder and nothing but the paths of the system.
async function program(root,name){
  const home=mkdtempSync(path.join(folder,name+'-')),p=spawn(process.execPath,['--no-warnings','src/main.mjs'],{cwd:root,env:{PATH:'/usr/bin:/bin',HOME:home,USERPROFILE:home,...(process.platform==='win32'&&{SystemRoot:process.env.SystemRoot,TEMP:home,TMP:home}),COGITO_LCA_DATA:path.join(home,'data')},stdio:['ignore','pipe','inherit']});
  process.on('exit',()=>p.kill());
  const url=new URL(await new Promise((ok,no)=>{let t='';p.stdout.on('data',d=>{t+=d;const m=/http:\/\/\S+/.exec(t);if(m)ok(m[0]);});p.on('exit',c=>no(Error(name+' stopped with '+c)));}));
  return {...client({port:url.port,secret:url.searchParams.get('key')||url.hash.replace(/^#(key=)?/,'')}),port:url.port,close:()=>p.kill()};
}
const tell=(what,r)=>{if(!r.same)bad++;const all=r.rows.filter(x=>x.difference!=null);console.log((r.same?'PASS ':'FAIL ')+what+': '+all.length+' values, largest relative difference '+all.reduce((m,x)=>Math.max(m,x.difference),0));for(const x of r.rows.filter(x=>x.code).slice(0,5))console.log('  ',JSON.stringify(x));};
const a=await program(here,'first'),b=await program(there,'second');
await a.api('db.create',{name:'Cases',content:'cases'});const projects=await a.api('list',{type:'Project'}),recorded=[];
for(const {id} of projects){const {object}=await a.api('get',{type:'Project',id});object.recorded=await a.api('project.record',{result:await a.api('project.run',{object})});recorded.push((await a.api('save',{object,lastChange:object.lastChange||''})).object);}
const recalculate=async(what,p)=>{const {object}=await b.api('get',{type:'Project',id:p['@id']});tell(what+', '+p.name,await b.api('project.compare',{recorded:p.recorded,result:await b.api('project.run',{object})}));return object;};
for(const p of recorded){
  const {id}=await a.api('project.package',{id:p['@id'],leave:[]});await a.wait(id);const file=path.join(folder,p['@id']+'.zip');writeFileSync(file,Buffer.from(await (await fetch('http://127.0.0.1:'+a.port+'/download?id='+id)).arrayBuffer()));
  await b.send([file]);const got=await recalculate('study package',p);if(!got.recorded){bad++;console.log('FAIL the recorded result is missing');}
}
for(const [format,ending] of [['jsonld','zip'],['zolca','zolca']]){
  const file=path.join(folder,'all-'+format+'.'+ending);writeFileSync(file,await a.take(format));await b.send([file]);
  for(const p of recorded)await recalculate('whole database as '+format,p);
}
a.close();b.close();process.exit(bad?1:0);
