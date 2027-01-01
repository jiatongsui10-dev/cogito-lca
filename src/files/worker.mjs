import {parentPort,workerData as job} from 'node:worker_threads';
import {closeSync,writeFileSync,openSync,readFileSync,readdirSync,statSync,writeSync,copyFileSync,rmSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import JSZip from 'jszip';
import {Store} from '../core/store.mjs';
import {order,received,readPackage,importObjects,writePackage} from '../core/exchange-zip.mjs';
import {uncertaintyFaults} from '../core/checks.mjs';
import {withLinks} from '../core/links.mjs';
import {withEvidence} from '../core/manage.mjs';
import {writeStudy} from './study.mjs';
import {readXmile} from '../core/xmile.mjs';
import {besides,takeBeside,fileName} from './beside.mjs';
import {converter,convert} from './converter.mjs';

// Runs next to the app, so that the window stays usable while millions of rows are read or written.
let child;parentPort.on('message',m=>{if(m==='cancel'){child?.kill();process.exit(9);}});
const say=o=>parentPort.postMessage(o);
const tell=o=>{if(o.stage)say({stage:o.stage,done:o.done,total:o.total});else if(o.found)say({found:o.found,version:o.version});};

async function isStudy(){
  const files=readdirSync(path.join(job.folder,'in'),{recursive:true,withFileTypes:true}).filter(f=>f.isFile()),file=files[0]&&path.join(files[0].parentPath,files[0].name);if(files.length!==1||!/\.zip$/i.test(file)||statSync(file).size>3e8)return false;
  const data=readFileSync(file);if(!data.includes('study.json'))return false;
  try{return !!(await JSZip.loadAsync(data)).file('study.json');}catch{return false;}
}
async function read(){
  const store=new Store(job.database),result={added:0,updated:0,kept:0,problems:[]},found={files:[],layouts:[]},taken=new Set();
  // A new database is thrown away if anything goes wrong; an existing one is changed in one step or not at all.
  // Newer versions of Node refuse to switch the journal off and would go on with WAL, which writes everything twice. In memory it stays small,
  // because a new file has no old pages to keep.
  store.db.exec(job.fresh?'PRAGMA journal_mode=MEMORY;PRAGMA synchronous=OFF;PRAGMA cache_size=-200000':'PRAGMA busy_timeout=5000;PRAGMA cache_size=-100000');
  // The data come in as they are, but what an editor would refuse is named.
  let faults=0;const named=[],unsure=o=>{for(const f of uncertaintyFaults(o)){if(f.reason!=='unknown'&&++faults<=5)named.push((o.name||o['@id'])+', '+f.at+': '+f.field+' = '+f.value);}};
  store.bulk=new Map();const head='{"object":';
  store.db.exec('BEGIN IMMEDIATE');
  try{
    // A study keeps fields that openLCA's reader would drop, such as the recorded result and reasons for cut-offs.
    const own=await isStudy();
    if(converter()&&!own){
      copyFileSync(new URL('../core/reference.json',import.meta.url),path.join(job.folder,'units.json'));
      await convert(job.folder,['read','in','work','units.json'],(o,text)=>{
        if(o.problem)return result.problems.push([o.problem,o.count]);
        if(o.library){(result.libraries??=[]).push(o.library);return;}
        if(o.attached){found.files.push({id:o.attached,name:o.name,path:o.path});return;}
        if(o.layout){found.layouts.push({id:o.layout,data:o.data});return;}
        if(o.dynamics){try{o={object:{...readXmile(o.xmile,o.name).object,'@id':o.dynamics}};text='';}catch(e){if(!e.statusCode)throw e;return result.problems.push(['A system dynamics model could not be read: '+o.name,1]);}}
        if(!o.object)return tell(o);
        const exists=!job.fresh&&store.q.get.get(o.object['@type'],o.object['@id']);
        if(exists&&job.mode!=='replace'){result.kept++;return;}
        // The text is kept as it came. Writing it again from the object would take longer than reading it.
        const object=received(o.object);if(text.includes('distributionType'))unsure(object);store.write(object,object===o.object&&text.startsWith(head)?text.slice(head.length,-1):undefined);store.touched.clear();if(object['@type']==='Source'||object['@type']==='ProductSystem')taken.add(object['@type']+object['@id']);result[exists?'updated':'added']++;
      },c=>{child=c;});
      const {files,diagrams,problems}=takeBeside(store,found,{folder:job.folder,touched:(type,id)=>taken.has(type+id)});Object.assign(result,{files,diagrams});result.problems.push(...problems);
    }else{
      // Without the converter, openLCA 2 packages still work.
      for(const f of readdirSync(path.join(job.folder,'in'),{recursive:true,withFileTypes:true}).filter(f=>f.isFile())){
        const {objects}=await readPackage(readFileSync(path.join(f.parentPath,f.name)));for(const o of objects)unsure(o);say({found:'jsonld'});
        store.db.exec('COMMIT');const r=importObjects(store,objects,job.mode);for(const k of ['added','updated','kept'])result[k]+=r[k];store.db.exec('BEGIN IMMEDIATE');
      }
    }
    if(result.libraries){const at=new Date().toISOString(),known=JSON.parse(store.meta('libraries')||'[]');store.meta('libraries',JSON.stringify([...known.filter(k=>!result.libraries.some(l=>l.name===k.name)),...result.libraries.map(l=>({...l,at}))]));}
    if(faults)result.problems.push(['Distributions with impossible values, which have no effect in a simulation. "Check" lists them all. For example: '+named.join('; '),faults]);
    store.db.prepare('INSERT INTO batches(at,label,actor) VALUES(?,?,?)').run(new Date().toISOString(),'Import: '+result.added+' added, '+result.updated+' updated','import');
    store.bump();say({stage:'finish',done:0,total:0});store.db.exec('COMMIT');
    if(job.fresh)store.db.exec('PRAGMA journal_mode=WAL;ANALYZE');
  }catch(e){try{store.db.exec('ROLLBACK');}catch{}store.close();throw e;}
  store.close();return result;
}

async function write(){
  if(job.format==='study'){const store=new Store(job.database);try{const {data,left}=await writeStudy(store,job.study);writeFileSync(path.join(job.folder,job.result),data);return {left};}finally{store.close();}}
  if(job.format==='jsonld'&&!converter()){const store=new Store(job.database);try{writeFileSync(path.join(job.folder,job.result),await writePackage(store));}finally{store.close();}return {};}
  const model=new Store(job.database),{complete,open}=withLinks(model);
  // openLCA finds the file of a source by this name.
  const named=job.files?o=>{const f=model.attached(o['@id']);return f?{...o,externalFile:fileName(f.name)}:o;}:o=>o;
  const db=new DatabaseSync(job.database,{readOnly:true}),file=path.join(job.folder,'objects.ndjson'),out=openSync(file,'w');db.exec('PRAGMA busy_timeout=5000');
  db.exec('BEGIN');
  try{
    let n=0,total=db.prepare('SELECT COUNT(*) AS n FROM objects').get().n;
    for(const type of order)for(const row of db.prepare('SELECT json FROM objects WHERE type=? ORDER BY id').iterate(type)){writeSync(out,(type==='ProductSystem'?JSON.stringify(complete(JSON.parse(row.json))):type==='Source'&&job.files?JSON.stringify(named(JSON.parse(row.json))):type==='Process'&&row.json.includes('"evidence":')?JSON.stringify(withEvidence(JSON.parse(row.json))):row.json)+'\n');if(++n%500===0)say({stage:'collect',done:n,total});}
  }finally{closeSync(out);db.close();model.close();}
  if(['zolca','jsonld'].includes(job.format)){const s=new Store(job.database);try{besides(s,job.folder,{format:job.format,files:job.files,complete:withLinks(s).complete});}finally{s.close();}}
  let mapped;if(job.format==='ecospold1'&&job.flowMap)writeFileSync(path.join(job.folder,'flows.csv'),job.flowMap);
  await convert(job.folder,['write','objects.ndjson','work',job.result,job.format,path.basename(job.database,'.sqlite')],o=>{if(o.mapped!==undefined)mapped={used:o.mapped,of:o.of};else tell(o);},c=>{child=c;});
  rmSync(file,{force:true});return {open,mapped};
}
try{const result=await(job.format?write():read());say({result});}
catch(e){if(!e.statusCode)console.error(e);say({error:e.statusCode?e.message:'Unexpected error: '+e.message});}
parentPort.close();
