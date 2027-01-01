// Tests the tests: puts one deliberate fault at a time into a copy of the program and demands that the tests notice.
// A fault that nothing notices is a place where a real mistake could hide. Usage: node test/accept/mutants.mjs
import {cpSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';import {spawn,spawnSync} from 'node:child_process';import {availableParallelism,tmpdir} from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../..',import.meta.url)),engine='src/core/engine.mjs',solver='src/core/solver.mjs';
// What goes wrong, where, and the text that is changed. The text must stand in the file exactly once.
const faults=[
  ['the sign of resources is turned',engine,"==='INPUT'?-value:value","==='INPUT'?value:value"],
  ['a unit is converted the wrong way round',engine,'return u.conversionFactor/(p.conversionFactor||1);','return (p.conversionFactor||1)/u.conversionFactor;'],
  ['a second emission of the same flow replaces the first',engine,'if(at)at.value+=value;','if(at)at.value=value;'],
  ['a second input of the same product replaces the first',engine,'col.set(i,(col.get(i)||0)+credit*part)','col.set(i,credit*part)'],
  ['a credit counts as a burden',engine,'credit=x.e.isAvoidedProduct?-1:1;','credit=1;'],
  ['allocation is ignored',engine,'return ()=>own;','return ()=>1;'],
  ['income counts as costs',engine,'costs[j]+=sold?-c:c;','costs[j]+=c;'],
  ['a factor for one place is ignored',engine,'(category.regional?f.places?.get(x.loc):undefined)??f.any','f.any'],
  ['the mean of a log-normal value is shifted',engine,'Math.exp(s*normal()-s*s/2)','Math.exp(s*normal())'],
  ['a triangular value is drawn from the wrong side',engine,'b-Math.sqrt((1-r)*(b-a)*(b-c))','b-Math.sqrt((1-r)*(b-a)*(c-a))'],
  ['the spread of a simulation is too small',engine,'(a-m)**2,0)/(n-1))','(a-m)**2,0)/(2*n))'],
  ['samples of a failed formula count as valid',engine,"all||(rows[i].k===undefined?unpaid:issues[rows[i].k].length)?'partial':'valid'","false?'partial':'valid'"],
  ['random() ignores the seed',engine,"const dice=random||(()=>","const dice=(()=>"],
  ['a lost supplier is not reported',engine,"new Set(['missing-flow','provider-gone',","new Set(['missing-flow',"],
  ['a misspelled parameter is not reported',engine,"if(context?o?.parameters?.some(p=>p.name?.toLowerCase()===key):globals.known(key))continue;","continue;"],
  ['a change by another program is not seen',engine,'if(all||store.revision!==this.revision+store.bumps)','if(all)'],
  ['a loop that needs more than it makes gets a result',engine,'if(loop)throw invalid','if(false)throw invalid'],
  ['rows are mixed up when a system is solved',solver,'s=d[p[i]];for','s=d[i];for'],
  ['rows are mixed up in the contributions',solver,'x[p[i]]=y[i]','x[i]=y[i]'],
  ['a power of a power is read from the wrong side','src/core/formula.mjs',"case '^':return a**b;","case '^':return b**a;"],
];
const tests=['core','results','trust','uncertainty','silent','laws','cases'].map(n=>'test/'+n+'.test.mjs');
const work=mkdtempSync(path.join(tmpdir(),'cogito-mutants-'));let missed=0;
function copy(n){
  const to=path.join(work,String(n));for(const d of ['src','web','test'])cpSync(path.join(root,d),path.join(to,d),{recursive:true});cpSync(path.join(root,'package.json'),path.join(to,'package.json'));
  for(const d of ['node_modules','converter'])symlinkSync(path.join(root,d),path.join(to,d),'junction');return to;
}
// Ends at the first test that fails.
const noticed=dir=>new Promise((done,fail)=>{
  const p=spawn(process.execPath,['--no-warnings','--test','--test-reporter=tap','--test-concurrency=2',...tests],{cwd:dir,detached:process.platform!=='win32'});let text='',by='';
  p.stdout.on('data',d=>{text+=d;const m=!by&&text.match(/^\s*not ok \d+ - (.*)$/m);if(m){by=m[1];try{process.platform==='win32'?spawnSync('taskkill',['/PID',String(p.pid),'/T','/F']):process.kill(-p.pid,'SIGKILL');}catch{}}});p.on('error',fail);
  p.on('close',code=>by||code===0?done(by):fail(Error('The tests broke off without naming one: '+text.slice(-500))));
});
try{
  const clean=await noticed(copy('clean'));if(clean)throw Error('The tests fail without a fault: '+clean);
  const queue=faults.map((f,i)=>[i,...f]);
  await Promise.all(Array.from({length:Math.max(1,Math.min(6,availableParallelism()/2|0))},async()=>{
    for(let f;f=queue.shift();){
      const [i,what,file,find,put]=f,source=readFileSync(path.join(root,file),'utf8'),n=source.split(find).length-1;
      if(n!==1){missed++;console.log('OUTDATED  '+what+': its text stands '+n+' times in '+file);continue;}
      const dir=copy(i);writeFileSync(path.join(dir,file),source.replace(find,()=>put));const by=await noticed(dir);rmSync(dir,{recursive:true,force:true,maxRetries:5});
      if(!by)missed++;console.log((by?'noticed   ':'MISSED    ')+what+(by?' — '+by:''));
    }
  }));
  console.log(faults.length-missed+' of '+faults.length+' deliberate faults were noticed');
}finally{rmSync(work,{recursive:true,force:true,maxRetries:5});}
process.exitCode=missed?1:0;
