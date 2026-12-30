// Opens the files made by Formats.java in the app and compares every total with openLCA's: node test/formats/compare.mjs <folder> [format …]
import {mkdtempSync,readFileSync,existsSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../../src/server.mjs';
import {Store} from '../../src/core/store.mjs';
import {Engine} from '../../src/core/engine.mjs';
import {client} from './client.mjs';
import {check,report} from '../parity/check.mjs';
const [dir,...only]=process.argv.slice(2);
export const files={zolca:'sample.zolca',jsonld:'data.zip',ecospold1:'ecospold1.zip',ecospold2:'ecospold2.zip',ilcd:'ilcd.zip',simapro:'simapro.zip',excel:'excel.zip'};
const home=mkdtempSync(path.join(tmpdir(),'lca-formats-')),app=await startServer({dir:home}),{send}=client(app);
let failed=0,formats=0;
for(const [format,name] of Object.entries(files)){
  if(only.length&&!only.includes(format)||!existsSync(path.join(dir,name)))continue;
  const {result,found}=await send([path.join(dir,name)]);
  const s=new Store(path.join(home,'databases',result.database+'.sqlite')),e=new Engine(s),warnings=new Map(),wants=new Map();
  const ours=[],theirs=[];formats++;
  if(!s.counts().ImpactMethod){
    // This format holds processes only: use the method of the original.
    const {readPackage,importObjects}=await import('../../src/core/exchange-zip.mjs');
    importObjects(s,(await readPackage(readFileSync(path.join(dir,'data.zip')))).objects.filter(o=>/^Impact/.test(o['@type'])));e.fresh();
  }
  for(const line of readFileSync(path.join(dir,(format==='jsonld'?'zolca':format)+'.tsv'),'utf8').split('\n').filter(Boolean)){const [p,m,i,v,size]=line.split('\t');const k=p+'\t'+m;if(!wants.has(k))wants.set(k,[]);wants.get(k).push([i,+v,+size]);}
  for(const [k,list] of wants){
    const [id,method]=k.split('\t'),r=e.calculate({target:{type:'Process',id},method:s.get('ImpactMethod',method)?method:s.list('ImpactMethod')[0].id,allocation:'DEFAULT'});
    r.warnings.forEach(w=>warnings.set(w.code,(warnings.get(w.code)||0)+1));
    for(const [i,want] of list)theirs.push([k+' '+i,want]);
    for(const i of r.impacts)ours.push([k+' '+i.id,i.amount]);
  }
  const seen=check(ours,theirs),tsv=path.join(dir,(format==='jsonld'?'zolca':format)+'.tsv');if(!seen.ok)failed++;
  console.log(report(dir,'check-'+format,seen,[path.join(dir,name),tsv])+'\n   ('+found+') '+JSON.stringify(s.counts())+' '+JSON.stringify([...warnings])+' problems '+JSON.stringify(result.problems));
  s.close();
}
if(!formats){failed++;console.log('FAIL: no file to compare in '+dir);}
app.close();process.exitCode=failed?1:0;
