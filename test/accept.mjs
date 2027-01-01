// The acceptance of the whole program. It answers one question: can results of exactly this state of the program be trusted?
//   node test/accept.mjs [--quick] [--window] [--database=<file.sqlite>] [--limit=<minutes>] [--out=<folder>]
// --quick     leaves out the comparison with openLCA's library and the deliberate faults. It can never end with VERIFIED.
// --window    also runs the tests in a browser. They need Playwright.
// --database  also calculates a real database. Only a copy is opened, and the original must stay the same byte for byte.
// --limit     stops a single step that takes longer, and counts it as failed. Without it: 30 minutes.
// VERIFIED: everything that is required ran and passed. NOT VERIFIED: something failed. INCONCLUSIVE: nothing failed, but something required did not run.
// The record lies in acceptance/. Without a record for the present state no installer is built (test/accept/lock.cjs).
import {createHash} from 'node:crypto';import {spawn,spawnSync} from 'node:child_process';
import {copyFileSync,createReadStream,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {homedir,tmpdir,platform,release,cpus} from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {fingerprint,file} from './accept/record.mjs';
const args=process.argv.slice(2),has=n=>args.includes('--'+n),value=n=>args.find(a=>a.startsWith('--'+n+'='))?.slice(n.length+3),unknown=args.find(a=>!/^--(quick|window|(database|out)=.+|limit=\d+(\.\d+)?)$/.test(a));
if(unknown){console.error('Unknown option '+unknown);process.exit(64);}
const root=fileURLToPath(new URL('..',import.meta.url)),work=mkdtempSync(path.join(tmpdir(),'cogito-accept-')),home=path.join(work,'home'),out=path.resolve(value('out')||path.join(root,'acceptance/last')),logs=path.join(out,'logs');
rmSync(logs,{recursive:true,force:true});mkdirSync(logs,{recursive:true});mkdirSync(home);
// Nothing that runs here may find the data of the person at this computer: every program gets an empty home and data folder.
const env={...process.env,COGITO_LCA_DATA:path.join(work,'data'),HOME:home,USERPROFILE:home,APPDATA:path.join(home,'roaming'),LOCALAPPDATA:path.join(home,'local'),XDG_CONFIG_HOME:path.join(home,'config'),XDG_DATA_HOME:path.join(home,'share')};
delete env._JAVA_OPTIONS;delete env.JAVA_TOOL_OPTIONS;delete env.NODE_OPTIONS;
const limit=+(value('limit')||30);
const run=(log,cmd,list,use=env)=>new Promise(done=>{
  const p=spawn(cmd,list,{cwd:root,env:use});let text='';for(const s of [p.stdout,p.stderr])s.on('data',d=>text+=d);
  const end=code=>{clearTimeout(alarm);writeFileSync(path.join(logs,log+'.log'),text.replaceAll(work,'<temporary>').replaceAll(homedir(),'~'),{flag:'a'});done({code,text});};
  // A program that never ends must not keep the answer back: it is stopped and counts as failed.
  const alarm=setTimeout(()=>{
    p.removeAllListeners('close');for(const s of [p.stdout,p.stderr])s.destroy();p.unref();text+='\nStopped: it took longer than '+limit+' minutes\n';
    if(platform()==='win32')spawnSync('taskkill',['/PID',p.pid,'/T','/F']);else p.kill();end(-1);
  },limit*6e4);
  p.on('error',e=>{text+=e.message;end(-1);});p.on('close',end);
}),node=(log,...list)=>run(log,process.execPath,['--no-warnings',...list]);

// The own data of the person: the folder of the program without a window, and the one of the desktop program.
const own=[process.env.COGITO_LCA_DATA,path.join(homedir(),'.cogito-lca'),...['cogito-lca','Cogito LCA'].map(n=>path.join(process.env.APPDATA||(platform()==='darwin'?path.join(homedir(),'Library/Application Support'):process.env.XDG_CONFIG_HOME||path.join(homedir(),'.config')),n,'data'))].filter(d=>d&&existsSync(d));
const sum=f=>new Promise((done,fail)=>{const h=createHash('sha256');createReadStream(f).on('data',d=>h.update(d)).on('error',fail).on('end',()=>done(h.digest('hex')));});
async function state(places){
  const found=new Map(),walk=async f=>{let s;try{s=statSync(f);}catch{return;}if(s.isDirectory())for(const n of readdirSync(f).sort())await walk(path.join(f,n));else found.set(f,s.size+' '+await sum(f).catch(e=>e.code));};
  for(const p of places)await walk(p);return found;
}
const changed=(a,b)=>[...new Set([...a.keys(),...b.keys()])].filter(k=>a.get(k)!==b.get(k)).length;

const passed=detail=>({result:'passed',detail}),failed=detail=>({result:'failed',detail}),missing=detail=>({result:'not run',detail});
const last=(text,pattern)=>text.split('\n').filter(l=>pattern.test(l)).at(-1)?.trim()||'';
// A test that was skipped did not run. Only what is listed here may be absent, and the report names it.
const optional=/olca-ipc is not installed/;
async function suite(log,...files){
  const {code,text}=await node(log,'--test','--test-reporter=tap',...files),n=k=>+(text.match(new RegExp('^# '+k+' (\\d+)','m'))?.[1]??NaN),bad=[...text.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map(m=>m[1]),left=[...text.matchAll(/^\s*ok \d+ - (.*?) # SKIP ?(.*)$/gm)],hard=left.filter(m=>!optional.test(m[2]));
  const detail=n('pass')+' of '+n('tests')+' tests passed'+(left.length?'. Left out: '+left.map(m=>m[1].replaceAll('\\','')+' ('+(m[2]||'no reason given')+')').join('; '):'');
  if(code||n('fail')||!(n('pass')>0))return failed((/Stopped: it took/.test(text)?'Stopped after '+limit+' minutes. ':'')+detail+(bad.length?'. Failed: '+bad.join('; '):'. See the log'));
  return hard.length?missing(detail):passed(detail);
}
// Every comparison makes random models here, calculates them in both programs and compares all values.
const cache=path.join(root,'converter/cache'),jdk=existsSync(cache)&&readdirSync(cache).filter(n=>/^jdk_x64_.*_\d+$/.test(n)).flatMap(n=>readdirSync(path.join(cache,n)).map(x=>path.join(cache,n,x,'bin'))).find(b=>existsSync(path.join(b,platform()==='win32'?'java.exe':'java')));
async function openLCA(){
  if(!jdk||!existsSync(path.join(cache,'lib')))return missing('openLCA\'s library is not here. Get it with: node converter/build.mjs');
  const classes=path.join(work,'classes'),libs=path.join(cache,'lib','*'),p=f=>path.join('test/parity',f),sources=readdirSync(path.join(root,'test/parity')).filter(f=>f.endsWith('.java')).map(p);mkdirSync(classes);
  const c=await run('openlca-compile',path.join(jdk,'javac'),['-proc:none','-nowarn','-d',classes,'-cp',libs,...sources]);if(c.code)return failed('The comparison programs cannot be built');
  const java=(log,main,...l)=>run(log,path.join(jdk,'java'),['-cp',classes+path.delimiter+libs,main,...l]),systems=seed=>[['systems '+seed,d=>[()=>node('openlca-systems-'+seed,p('systems.mjs'),d,seed),()=>java('openlca-systems-'+seed,'Systems',d),()=>node('openlca-systems-'+seed,p('check.mjs'),d)]]],make=seed=>[['networks '+seed,d=>[()=>node('openlca-networks-'+seed,p('make.mjs'),d,seed),()=>java('openlca-networks-'+seed,'Parity',d),()=>node('openlca-networks-'+seed,p('check.mjs'),d)]]];
  const jobs=[['details',d=>[()=>node('openlca-details',p('systems.mjs'),d,'4','details'),()=>java('openlca-details','Details',d),()=>node('openlca-details',p('check.mjs'),d)]],
    ['simulation',d=>[()=>node('openlca-simulation',p('systems.mjs'),d,'6','mc'),()=>java('openlca-simulation','Simulation',d)]],...systems('1'),...systems('2'),...systems('3'),...make('11'),...make('12'),
    ['links',d=>[()=>node('openlca-links',p('links.mjs'),d,'5'),()=>java('openlca-links','Links',d),()=>node('openlca-links',p('links.mjs'),d,'check')]],
    ['cases',d=>[()=>node('openlca-cases',p('cases.mjs'),d),()=>java('openlca-cases','Systems',d,'case-method'),()=>node('openlca-cases',p('check.mjs'),d)]],
    ['100 models',d=>[()=>node('openlca-hundred',p('hundred.mjs'),d),()=>java('openlca-hundred','Hundred',d),()=>node('openlca-hundred',p('hundred.mjs'),d,'check')]]];
  const notes=[],bad=[],queue=[...jobs];
  await Promise.all([0,1,2].map(async()=>{for(let j;j=queue.shift();){
    const [name,steps]=j,d=path.join(work,'openlca',name.replaceAll(' ','-'));mkdirSync(d,{recursive:true});let r;for(const s of steps(d)){r=await s();if(r.code)break;}
    (r.code?bad:notes).push(name+': '+(last(r.text,/PASS|FAIL|differ|same/)||last(r.text,/\d/)||'no output'));rmSync(d,{recursive:true,force:true,maxRetries:5});
  }}));
  return bad.length?failed('Differences in '+bad.sort().join('; ')):passed(jobs.length+' comparisons, each without a difference. '+notes.sort().join('; '));
}
async function mutants(){const {code,text}=await node('deliberate-faults','test/accept/mutants.mjs'),l=last(text,/deliberate faults were noticed/);return code?failed(l||'The check broke off. See the log'):passed(l);}
async function windows(){
  // On Windows, Edge and Chrome refuse to start when the folders of the user are moved. The tours start the service with folders of their own,
  // and the data folder of the program stays a temporary one.
  const use=platform()==='win32'?{...process.env,COGITO_LCA_DATA:env.COGITO_LCA_DATA}:env,list=['silent','results','trust','epd','projects','layout','check'],bad=[];let gone=false;
  for(const n of list){const to=path.join(out,'window');mkdirSync(to,{recursive:true});const r=await run('window-'+n,process.execPath,['--no-warnings','test/ui-'+n+'.mjs',to],use);if(/Cannot find module 'playwright'/.test(r.text)){gone=true;break;}if(r.code)bad.push(n);}
  return gone?missing('Playwright is not installed'):bad.length?failed('Failed: '+bad.join(', ')):passed(list.length+' tours through the window');
}
async function database(from){
  if(!existsSync(from))return failed('There is no such file');
  const files=['','-wal','-journal'].map(x=>realpathSync(from)+x).filter(existsSync),before=await state(files),copy=path.join(work,'copy.sqlite');
  for(const f of files)copyFileSync(f,copy+f.slice(files[0].length));
  const r=await node('database','test/accept/database.mjs',copy);if(changed(before,await state(files)))return failed('The original changed while its copy was checked. Close the program that uses it and repeat');
  const l=last(r.text,/./);return (r.code===2?missing:r.code?failed:passed)(l+'. The original is unchanged');
}
const quick=has('quick'),db=value('database'),gates=[
  ['tests','All tests of the program',true,()=>suite('tests',...readdirSync(path.join(root,'test')).filter(f=>f.endsWith('.test.mjs')).map(f=>'test/'+f))],
  ['openlca','Same results as openLCA\'s own library (olca-core 2.7.1) on random models',true,quick?null:openLCA],
  ['faults','The tests notice deliberate faults in the calculation',true,quick?null:mutants],
  ['window','The program in a browser',false,has('window')?windows:null],
  ['database','A real database, on a copy',false,db?()=>database(db):null],
];
const started=new Date(),source=fingerprint(root),before=await state(own),rows=[];let report;
try{
  for(const [id,what,required,job] of gates){
    const t=Date.now(),r=job?await job().catch(e=>failed(e.message)):missing(quick&&required?'Left out by --quick':'Not asked for');
    rows.push({id,what,required:required||!!job,...r,seconds:Math.round((Date.now()-t)/1000)});console.log(r.result.toUpperCase().padEnd(8)+' '+what+(job?' ('+rows.at(-1).seconds+' s)':'')+'\n         '+r.detail);
  }
  const n=changed(before,await state(own));rows.push({id:'own-data',what:'The data of the person at this computer is untouched',required:true,...(n?failed(n+' files changed. If Cogito LCA was open, close it and repeat'):passed(own.length?before.size+' files compared before and after':'There is no data of Cogito LCA on this computer')),seconds:0});
  rows.push({id:'same-source',what:'The program did not change during the acceptance',required:true,...(fingerprint(root)===source?passed(source.slice(0,16)):failed('Files were edited meanwhile')),seconds:0});
  for(const r of rows.slice(-2))console.log(r.result.toUpperCase().padEnd(8)+' '+r.what+'\n         '+r.detail);
  const verdict=rows.some(r=>r.result==='failed')?'NOT VERIFIED':rows.some(r=>r.required&&r.result!=='passed')?'INCONCLUSIVE':'VERIFIED',version=JSON.parse(readFileSync(path.join(root,'package.json'),'utf8')).version;
  report={verdict,version,source,at:started.toISOString(),seconds:Math.round((Date.now()-started)/1000),system:platform()+' '+release()+', Node '+process.version+', '+cpus().length+' processors',gates:rows};
  writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,1));
  writeFileSync(path.join(out,'report.md'),'# '+verdict+'\n\nCogito LCA '+version+', source '+source.slice(0,16)+', '+report.at+', '+report.system+', '+report.seconds+' s\n\n| Check | Result | Required | Evidence |\n|---|---|---|---|\n'+rows.map(r=>'| '+[r.what,r.result,r.required?'yes':'no',r.detail.replaceAll('|','\\|')].join(' | ')+' |').join('\n')+'\n\nThe full output of every check is in `logs/`.\n');
  const f=file(root,source);mkdirSync(path.dirname(f),{recursive:true});
  // A shorter run does not take away what a full one has shown for the same state. A failure does.
  if(verdict!=='INCONCLUSIVE'||!existsSync(f))writeFileSync(f,JSON.stringify(report,null,1));
  console.log('\n'+verdict+' — '+path.join(out,'report.md'));
}finally{rmSync(work,{recursive:true,force:true,maxRetries:5});}
process.exitCode={VERIFIED:0,'NOT VERIFIED':1}[report?.verdict]??2;
