import {createServer} from 'node:http';
import JSZip from 'jszip';
import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Store,newId} from './core/store.mjs';
import {Engine} from './core/engine.mjs';
import {seed,demo} from './core/sample.mjs';
import {cases} from './core/cases.mjs';
import {plan,check,review,settle} from './core/operations.mjs';
import {globalScope} from './core/checks.mjs';
import {withNames,units,copyOf,folderMoves,currencyMoves,sharedProperties,allocationFactors,matchFlows} from './core/manage.mjs';
import {importObjects} from './core/exchange-zip.mjs';
import {automatic,settle as keepLinks} from './core/links.mjs';
import {Runs} from './core/runs.mjs';
import {trial} from './core/trial.mjs';
import {rangeSheets} from './core/range.mjs';
import {Desk,copyFile} from './core/desk.mjs';
import {nodes,inputs,suppliers} from './core/model.mjs';
import {record,compare,sheets,systemFacts} from './core/projects.mjs';
import {workbook} from './files/workbook.mjs';
import {overview} from './files/study.mjs';
import {fetchReference} from './files/reference.mjs';
import {replaceFlows,replaceSupplier,supplied,parameters,renameParameter,readMapping,writeMapping,proposeMapping,removeUnused,find} from './core/bulk.mjs';
import {compareStores,takeOver,differences} from './core/compare.mjs';
import {Team} from './team/team.mjs';
import {sourceFolders,planMigration,migrate,compareVersions} from './core/migrate.mjs';
import {invalid} from './core/errors.mjs';
import {Zotero,source as zoteroSource,doi as zoteroDoi,describe as zoteroItem,digest as zoteroDigest} from './bridge/zotero.mjs';
import {remoteList,remoteFetch,references} from './bridge/import-ipc.mjs';
import {openLca} from './bridge/openlca.mjs';
import {Assistant} from './ai/assistant.mjs';
import {callTool} from './ai/tools.mjs';
import {Connections} from './bridge/connections.mjs';
import {Log} from './core/log.mjs';
import {epdTable,epdProblems,epdSheets,massOf} from './core/epd.mjs';
import {readFlowSheet,flowSheetWrites,oneClick} from './core/industry.mjs';
import {readOpenEpd,openEpdWrites,pairsFor,exportTable,toOpenEpd,indicators,methods as openEpdMethods} from './core/openepd.mjs';
import {Shapes,readMap,properties,factors,drawing,geometry,readPlaces} from './core/geo.mjs';
import {problems,links as dynamicLinks,renameVariable,resultSheets} from './core/dynamics.mjs';
import {readXmile,writeXmile} from './core/xmile.mjs';
import {parse as parseFormula} from './core/formula.mjs';
import {keepFrozen,frozen,stale} from './core/frozen.mjs';
import {settle as settleStudy} from './core/optimise.mjs';
import {suggestion,checkComposition} from './core/balance.mjs';
import {Backups,explain} from './core/backup.mjs';
import {Consoles} from './core/console.mjs';
import {Scripts} from './bridge/scripts.mjs';
import {Jobs} from './files/jobs.mjs';
import {readSheet} from './files/sheet.mjs';
import {readPaper,readerFile,readable} from './files/paper.mjs';
import {judged,amended,shared} from './ai/evidence.mjs';
import {Soda,servers} from './bridge/soda.mjs';
import {lookUp} from './bridge/pubchem.mjs';

const web=fileURLToPath(new URL('../web/',import.meta.url));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
// Refused while a file is being read into the open database.
const changes=['save','dynamics.create','map.places','remove','copy','folder.move','currency.reference','flows.create','attach','detach','operations','undo','scenario.save','scenario.remove','result.save','epd.create','olca.copy','ai.accept','paper.share','zotero.add','zotero.follow','optimise.vary','optimise.keep','optimise.adopt','db.open','db.create','db.allowAi','db.rename','db.remove','db.compact','bulk.flows','bulk.supplier','bulk.rename','bulk.unused','migrate.run','compare.take','team.merge','team.commit','team.restore','hsc.create','openepd.create','soda.fetch'];
const software=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
const labels={ecospold1:'ecoSpold 1',ecospold2:'ecoSpold 2',ilcd:'ILCD',simapro:'SimaPro',excel:'Excel',jsonld:'openLCA',library:'openLCA library'};
const editable=['Flow','Process','ProductSystem','ImpactCategory','ImpactMethod','Parameter','UnitGroup','FlowProperty','Source','Actor','Location','Currency','DQSystem','SocialIndicator','Project','Result','Epd','SdModel'];
const nextVersion=v=>{const p=/^(\d+)\.(\d+)\.(\d+)$/.exec(v||'');return p?p[1]+'.'+p[2]+'.'+String(+p[3]+1).padStart(3,'0'):'01.00.001';};

export async function startServer({dir,port=0,zoteroPort,secret}){
  const home=path.join(dir,'databases');fs.mkdirSync(home,{recursive:true});
  for(const f of fs.readdirSync(home))if(/\.part(-\w+)?$/.test(f))fs.rmSync(path.join(home,f),{force:true});
  const settingsFile=path.join(dir,'settings.json');
  let settings={};try{settings=JSON.parse(fs.readFileSync(settingsFile,'utf8'));}catch{}
  const saveSettings=next=>{settings={...settings,...next};const tmp=settingsFile+'.tmp';fs.writeFileSync(tmp,JSON.stringify(settings,null,1));fs.renameSync(tmp,settingsFile);};
  if(!/^[0-9a-f]{64}$/.test(secret||''))secret=randomBytes(32).toString('hex');
  let team=null,teamwork=0,line=Promise.resolve(),compared=null;const logins=new Map();
  const zotero=new Zotero(zoteroPort);
  let store=null,engine=null,desk=null,tidying='',name='',copying=null,address=0;
  const file=n=>path.join(home,n+'.sqlite');
  const valid=n=>{
    n=typeof n==='string'?n.normalize('NFC').trim():'';
    if(!n||n.length>80||/[<>:"/\\|?*\x00-\x1f]/.test(n)||/^\.|[. ]$/.test(n)||/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n))throw invalid('Choose a name without \\ / : * ? " < > |');
    return n;
  };
  const names=()=>fs.readdirSync(home).filter(f=>f.endsWith('.sqlite')).map(f=>f.slice(0,-7)).sort((a,b)=>a.localeCompare(b));
  // The database file must stay in place while it is copied or compacted.
  const idle=()=>{if(tidying)throw invalid('Wait until the database has been copied or compacted');};
  const tidy=async(kind,work)=>{idle();tidying=kind;try{return await work();}finally{tidying='';}};
  // Questions to the calculation next to the app. The answer counts only while the same database is open.
  const ask=async(method,args)=>{const at=db(),r=await desk.ask(method,args);if(store!==at)throw invalid('The database was closed');return r;};
  const renew=()=>{engine.fresh(true);desk.renew();};
  function open(n){
    if(!fs.existsSync(file(n)))throw invalid('Database "'+n+'" does not exist');
    if(copying)throw invalid('Wait until copying from openLCA has finished');
    if(jobs.writing)throw invalid('Wait until the import has finished');
    if(teamwork)throw invalid('Wait until the exchange with the repository has finished');
    assistant.stopAll();
    if(tidying==='compact')idle();connections.reset();let next;try{next=new Store(file(n));}catch(e){throw explain(e,n);}desk?.close();store?.close();store=next;desk=store.desk=new Desk(store);compared=null;team=new Team(store,path.join(dir,'repositories'),logins);engine=new Engine(store);name=n;saveSettings({database:n});
  }
  const backups=new Backups(dir,{file,log:(...x)=>log.add(...x)});
  const daily=async()=>{const n=name;if(settings.backups===false||!store||jobs.writing||teamwork)return;try{if(backups.due(n,store)){await backups.make(n,store.revision,'daily');}warned='';}catch(e){if(warned!==e.message)log.add('warning','program','Daily backup of '+n+': '+e.message);warned=e.message;}};
  let warned='',broken=null;
  const jobs=new Jobs(dir),runs=new Runs(),soda=new Soda();
  // The name of a file becomes the name of its database.
  function freeName(text){
    let base=String(text||'').replace(/\.(zolca|zip|7z|spold|xml|csv|xlsx)$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').replace(/^[. ]+/,'').slice(0,70).replace(/[. ]+$/,'')||'Imported data';
    if(/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base))base='Imported data';
    const taken=names().map(n=>n.toLowerCase());let n=base;for(let i=2;taken.includes(n.toLowerCase());i++)n=base+' '+i;return n;
  }
  const db=()=>{if(!store)throw invalid('Open or create a database first');return store;};
  const assistant=new Assistant({dir,port:()=>address,context:()=>{db();return {database:name};}});
  const log=new Log(),consoles=new Consoles();
  const connections=new Connections({software:'Cogito LCA '+software,aiAllowed:()=>store?.meta('ai')==='1',note:(from,text,ms,error)=>log.add(error?'warning':'info',from,text+(error?': '+error:''),ms),remember:connections=>saveSettings({connections}),
    context:()=>{db();if(jobs.writing)throw invalid('Wait until the import has finished');if(tidying==='compact')idle();return {store,engine,name};},changed(){engine.fresh();}});
  assistant.outside=()=>connections.run;
  const shapes=new Shapes(),maps=new Map();
  const map=id=>{const m=maps.get(id);if(!m)throw invalid('Open the map again');return m;};
  const scripts=new Scripts(dir,(...x)=>log.add(...x));
  // A copy is not connected to the repository of its original.
  const apart=part=>{const s=new Store(part);try{s.db.exec("DELETE FROM meta WHERE key='team';DROP TABLE IF EXISTS shared;DROP TABLE IF EXISTS withheld;PRAGMA wal_checkpoint(TRUNCATE);PRAGMA journal_mode=DELETE");}finally{s.close();}};
  // A new database gets its name when it is complete, so a crash leaves no half of one behind.
  function finished(n,make){
    const part=path.join(home,n+'.part'),clear=()=>{for(const x of ['','-wal','-shm','-journal'])fs.rmSync(part+x,{force:true});};
    try{clear();make(part);fs.renameSync(part,file(n));}catch(e){clear();throw e.code==='ENOSPC'?invalid('There is not enough free disk space'):explain(e,n);}
  }
  async function create({name:n,content='empty'}){
    n=valid(n);
    if(names().some(x=>x.toLowerCase()===n.toLowerCase()))throw invalid('A database with this name already exists');
    const list=content==='flows'?await fetchReference():null;if(fs.existsSync(file(n)))throw invalid('A database with this name already exists');
    finished(n,part=>{const s=new Store(part);try{if(list)importObjects(s,list);else if(content!=='nothing')({demo,cases}[content]||seed)(s);s.db.exec('PRAGMA wal_checkpoint(TRUNCATE);PRAGMA journal_mode=DELETE');}finally{s.close();}});
    open(n);
  }
  const known=n=>{n=valid(n);if(!fs.existsSync(file(n)))throw invalid('Database "'+n+'" does not exist');return n;};
  const vacant=(n,except)=>{n=valid(n);if(names().some(x=>x.toLowerCase()===n.toLowerCase()&&x!==except))throw invalid('A database with this name already exists');return n;};
  const label=(n,folder)=>{const all={...settings.folders};if(folder)all[n]=folder;else delete all[n];saveSettings({folders:all});};
  // Closes the open database, so that its file can be renamed or deleted.
  async function letGo(){idle();connections.reset();if(copying)throw invalid('Wait until copying from openLCA has finished');if(jobs.current)throw invalid('Wait until the current import or export has finished');if(teamwork)throw invalid('Wait until the exchange with the repository has finished');backups.free(name);assistant.stopAll();const ended=[runs.close(),desk?.close()];store?.close();store=engine=desk=team=compared=null;name='';await Promise.all(ended);}
  // Steps with the repository wait for each other, and the database stays open until they are done.
  const teaming=run=>{db();teamwork++;const next=line.then(run,run);line=next.catch(()=>{});return next.finally(()=>{teamwork--;});};
  // Another database is read next to the open one, without changing it.
  const beside=(n,run)=>{n=known(n);if(n===name)throw invalid('Choose another database than the open one');const s=new Store(file(n));try{return run(s);}finally{s.close();}};
  const state=()=>({database:name,databases:names(),counts:store?.counts()||{},revision:store?.revision||0,demo:store?.meta('demo')==='1',aiAllowed:store?.meta('ai')==='1',connection:connections.server?{...connections.options,waiting:(connections.run?.proposals||[]).filter(p=>p.state==='open').length}:null,
    broken,backingUp:!!backups.running,language:settings.language||'',theme:settings.theme||'',columns:settings.columns||{},recent:settings.recent?.[name]||[],engine:settings.engine||'',claudePath:settings.claudePath||'',codexPath:settings.codexPath||'',model:settings.model||{},copying:copying&&{done:copying.done,known:copying.known,error:copying.error},job:jobs.current});
  const api={
    state,
    settings(a){
      const next={};
      for(const k of ['language','theme','engine','claudePath','codexPath'])if(typeof a[k]==='string'&&a[k].length<1000)next[k]=a[k];
      if(a.model&&typeof a.model==='object')next.model=Object.fromEntries(Object.entries(a.model).filter(([k,v])=>['claude','codex'].includes(k)&&typeof v==='string'&&v.length<100));
      // Which columns stand open, and what was calculated last in the open database. The address of the window changes at every start, so the browser cannot keep them.
      if(a.columns&&typeof a.columns==='object')next.columns={...settings.columns,...Object.fromEntries(Object.entries(a.columns).filter(([k,v])=>['side','tree'].includes(k)&&typeof v==='boolean'))};
      if(name&&['ProductSystem','Process'].includes(a.recent?.type)&&typeof a.recent.id==='string'&&a.recent.id.length<200)
        next.recent={...settings.recent,[name]:[{type:a.recent.type,id:a.recent.id},...(settings.recent?.[name]||[]).filter(r=>r.id!==a.recent.id)].slice(0,8)};
      saveSettings(next);return state();
    },
    async 'db.create'(a){await create(a);return state();},
    'db.details':()=>names().map(n=>{const s=fs.statSync(file(n));return {name:n,size:s.size,changed:s.mtime.toISOString(),folder:settings.folders?.[n]||'',open:n===name,...(n===name&&{libraries:JSON.parse(store.meta('libraries')||'[]')})};}),
    'db.copy':a=>tidy('copy',async()=>{
      const from=known(a.name),to=vacant(a.to),part=file(to)+'.part';fs.rmSync(part,{force:true});
      try{await copyFile(file(from),part);apart(part);if(fs.existsSync(file(to)))vacant(to);fs.renameSync(part,file(to));}
      catch(e){for(const x of ['','-wal','-shm'])fs.rmSync(part+x,{force:true});throw explain(e,from);}
      label(to,settings.folders?.[from]);return state();
    }),
    async 'db.rename'(a){
      const from=known(a.name),to=vacant(a.to,from),current=from===name;idle();if(current)await letGo();
      try{for(const e of ['','-wal','-shm'])if(fs.existsSync(file(from)+e))fs.renameSync(file(from)+e,file(to)+e);}catch(e){if(current)open(from);throw invalid('The database file is in use: '+e.message);}
      backups.rename(from,to);label(to,settings.folders?.[from]);label(from,'');{const {[from]:moved,...recent}=settings.recent||{};if(moved)saveSettings({recent:{...recent,[to]:moved}});}if(current)open(to);return state();
    },
    async 'db.remove'(a){
      const n=known(a.name);idle();if(n===name){await letGo();saveSettings({database:''});}
      try{const s=new Store(file(n));try{new Team(s,path.join(dir,'repositories')).disconnect();}finally{s.close();}}catch{}
      for(const e of ['-wal','-shm',''])fs.rmSync(file(n)+e,{force:true,maxRetries:3});backups.remove(n);label(n,'');if(broken?.name===n)broken=null;return state();
    },
    'db.compact':a=>tidy('compact',async()=>{
      if(a.name===name&&runs.busy)throw invalid('Wait until the current simulation has finished, or stop it');
      const n=known(a.name),before=fs.statSync(file(n)).size;if(teamwork||copying&&!copying.error||jobs.current)throw invalid('Wait until the current import or export has finished');
      // The compacted data are written beside the old ones, twice, and a third time for a database of 0.18.0 or earlier.
      let room=Infinity;try{const s=fs.statfsSync(home);room=s.bavail*s.bsize;}catch{}
      if(room<before*3+5e7)throw invalid('There is not enough free disk space to compact this database. It needs three times its size');
      const d=n===name?desk:new Desk({file:file(n),revision:0});try{await d.ask('compact');}finally{if(d!==desk)await d.close();}return {before,after:fs.statSync(file(n)).size};
    }),
    'db.folder'(a){label(known(a.name),String(a.folder||'').trim().slice(0,80));return state();},
    'db.open':a=>{open(valid(a.name));broken=null;return state();},
    'backups.list'(a){return {daily:settings.backups!==false,running:backups.running,rows:backups.list(known(a.name))};},
    async 'backups.make'(a){const n=known(a.name),s=n===name?store:null;return backups.make(n,s?.revision,'own');},
    // A backup never replaces the database: it opens as one of its own.
    'backups.restore'(a){
      const from=backups.find(valid(a.name),a.file),to=vacant(a.to);
      finished(to,part=>{fs.copyFileSync(from,part);apart(part);});
      open(to);broken=null;return state();
    },
    'backups.remove'(a){backups.free(a.name);if(!a.file)throw invalid('This backup no longer exists');backups.remove(valid(a.name),a.file);return {};},
    'backups.daily'(a){saveSettings({backups:!!a.on});return state();},
    'db.allowAi':a=>{db().meta('ai',a.allow?'1':'0');if(!a.allow)assistant.stopAll();return state();},
    list:a=>db().list(a.type,{query:a.query||'',limit:Math.min(a.limit||5000,100000),offset:a.offset||0}),
    get(a){
      const o=withNames(db(),db().need(a.type,a.id));
      if(a.type==='Source'){const file=store.attached(a.id);return {object:o,file:file&&{...file,readable:readable(file.name)}};}
      // Elementary flows with the same name differ only in their folder.
      const places=list=>{const q=store.db.prepare("SELECT category FROM objects WHERE type='Flow' AND id=?");return Object.fromEntries((list||[]).filter(e=>e.flow?.['@id']).map(e=>[e.flow['@id'],q.get(e.flow['@id'])?.category||'']));};
      if(a.type==='ImpactCategory')return {object:o,places:places(o.impactFactors)};
      if(a.type==='Process')return {object:o,places:places(o.exchanges),review:review(store,o),flows:Object.fromEntries((o.exchanges||[]).map(e=>[e.flow?.['@id'],store.flowType(e.flow?.['@id'])||null]))};
      return {object:o,...(a.type==='Flow'&&{providers:store.providers(a.id).slice(0,500),usedBy:store.usedBy('Flow',a.id,50).filter(u=>u.type!=='ProductSystem')})};
    },
    providers:a=>db().providers(a.flow),
    units:a=>units(db(),a.flow),
    preview(a){const o=structuredClone(a.object);settle(o,globalScope(db()));return {amounts:Object.fromEntries((o.exchanges||[]).map(e=>[e.internalId,e.amount])),shares:(o.allocationFactors||[]).map(f=>f.value),parameters:Object.fromEntries((o.parameters||[]).map(p=>[p.name,p.value]))};},
    save(a){
      const o=a.object,type=o?.['@type'];db();
      if(!editable.includes(type))throw invalid('This object cannot be edited here');
      const isNew=!o['@id'];if(isNew){o['@id']=newId();o.version??='01.00.000';}
      const old=store.get(type,o['@id']);
      if(!isNew&&!old)throw invalid('This object was deleted in the meantime');
      if(old&&a.lastChange!==undefined&&(old.lastChange||'')!==a.lastChange)throw invalid('This object was changed elsewhere in the meantime. Reopen it before saving.');
      if(old&&(o.version||'')===(old.version||''))o.version=nextVersion(old.version);
      check(store,o);
      const batch=store.commit((isNew?'Create ':'Edit ')+o.name,'person',[{type,id:o['@id'],object:o}]);
      return {id:o['@id'],batch,choices:keepLinks(store,engine,batch,[o])[0],object:o};
    },
    remove(a){
      const o=db().need(a.type,a.id);
      if(!editable.includes(a.type))throw invalid('This object cannot be deleted here');
      store.unused(a.type,a.id);
      return {batch:store.commit('Delete '+o.name,'person',[{type:a.type,id:a.id,object:null}])};
    },
    folders:a=>db().db.prepare("SELECT DISTINCT category FROM objects WHERE type=? AND category<>'' ORDER BY category LIMIT 5000").all(a.type).map(r=>r.category),
    quantities:()=>db().all('FlowProperty').map(p=>({id:p['@id'],name:p.name,units:(store.get('UnitGroup',p.unitGroup?.['@id'])?.units||[]).map(u=>({id:u['@id'],name:u.name,synonyms:u.synonyms||[],reference:!!u.isRefUnit}))})),
    find:a=>find(db(),a.query),
    'bulk.flows':a=>{const r=replaceFlows(db(),a);if(a.write)renew();return r;},
    'bulk.supplied':a=>supplied(db(),a.id),
    'bulk.supplier':a=>{const r=replaceSupplier(db(),a);if(a.write)renew();return r;},
    'bulk.rename':a=>{const r=renameParameter(db(),a);if(a.write)renew();return r;},
    'bulk.unused':a=>removeUnused(db(),a.ids||[]),
    'parameters.all':()=>{const list=[];for(const p of parameters(db())){list.push(p);if(list.length>=50000)break;}return list;},
    'table'(a){
      const rows=db().list(a.type,{limit:200000});if(a.type!=='Flow')return rows;
      const more=new Map();for(const r of store.each('Flow')){const f=JSON.parse(r.json);if(f.cas||f.formula)more.set(f['@id'],{cas:f.cas,formula:f.formula});}return rows.map(r=>({...r,...more.get(r.id)}));
    },
    async 'table.excel'(a){return {data:(await workbook([{name:String(a.name||'Table'),rows:a.rows}])).toString('base64')};},
    'mapping.read':a=>readMapping(db(),a.rows),
    'mapping.write':a=>({text:writeMapping(db(),a.list)}),
    'mapping.propose':a=>proposeMapping(db(),a),
    'migrate.source':a=>{db();return beside(a.name,sourceFolders);},
    'migrate.plan':a=>{db();return beside(a.name,s=>planMigration(s,store,a));},
    'migrate.run':a=>{db();return beside(a.name,s=>{const r=migrate(s,store,engine,a);renew();return r;});},
    'migrate.compare':a=>{db();engine.fresh();return beside(a.name,s=>compareVersions(s,store,engine,a));},
    // Two databases next to each other. The list is made once and kept until one of them changes.
    'compare.start':a=>{db();return beside(a.name,s=>{const r=compareStores(store,s),counts={};for(const x of r.rows)(counts[x.type]??={here:0,there:0,different:0})[x.state]++;compared={name:a.name,rows:r.rows,mark:store.revision+'|'+s.revision};return {equal:r.equal,counts};});},
    'compare.rows'(a){
      if(!compared||compared.name!==a.name)throw invalid('Compare the databases again');
      const words=String(a.query||'').toLowerCase().split(/\s+/).filter(Boolean),list=compared.rows.filter(r=>r.type===a.type&&(!a.state||r.state===a.state)&&words.every(w=>(r.name+' '+r.category).toLowerCase().includes(w)));
      return {count:list.length,rows:a.all?list.map(({type,id})=>({type,id})):list.slice(a.offset||0,(a.offset||0)+200)};
    },
    'compare.fields':a=>{db();return beside(a.name,s=>{const x=store.get(a.type,a.id),y=s.get(a.type,a.id);return {before:!!x,after:!!y,rows:x&&y?differences(x,y).slice(0,500):[]};});},
    'compare.take':a=>{db();return beside(a.name,s=>{
      if(compared?.name!==a.name||compared.mark!==store.revision+'|'+s.revision)throw invalid('One of the databases was changed. Compare them again');
      const r=takeOver(store,s,a.items),batch=store.commit('Take over from '+a.name,'person',r.writes);for(const [id,f] of r.files)store.attach(id,f);return {batch,count:r.writes.length,extra:r.extra,gone:r.gone};});},
    'team.view':()=>teaming(()=>team.overview()),
    'team.connect':a=>teaming(()=>team.connect(a)),
    'team.disconnect':()=>teaming(()=>{team.disconnect();return {};}),
    'team.signIn':a=>teaming(()=>{team.signIn(a);return {};}),
    'team.person':a=>teaming(()=>{team.person(a);return {};}),
    'team.fetch':()=>teaming(()=>team.fetch()),
    'team.status':()=>teaming(async()=>({rows:(await team.status()).slice(0,100000)})),
    'team.withhold':a=>teaming(async()=>{await team.withhold(a.items,a.on);return {};}),
    'team.needs':a=>teaming(async()=>({rows:await team.needs(a.items)})),
    'team.commit':a=>teaming(()=>team.commit(a)),
    'team.incoming':a=>teaming(async()=>{const {writes,files,resolved,all,...p}=await team.incoming(a.choices||{});return {...p,count:writes.length,writes:undefined,changes:p.changes.slice(0,2000),changed:all?all.length:p.changes.length,combined:p.combined.slice(0,2000)};}),
    'team.merge':a=>teaming(async()=>{const r=await team.merge(a);return {...r,missing:r.missing.slice(0,200),lacking:r.missing.length};}),
    'team.push':()=>teaming(()=>team.push()),
    'team.history':()=>teaming(async()=>({versions:await team.history()})),
    'team.version':a=>teaming(()=>team.version(a.id)),
    'team.fields':a=>teaming(()=>team.fields(a)),
    'team.restore':a=>teaming(async()=>{const r=await team.restore(a);return {...r,missing:r.missing.slice(0,200)};}),
    // A shared database starts as an empty one that is connected.
    async 'team.open'(a){const n=vacant(a.database);if(!String(a.name||'').trim())throw invalid('Give the name that others will see');await create({name:n,content:'nothing'});try{await teaming(()=>team.connect(a));}catch(e){await api['db.remove']({name:n});throw e;}return state();},
    'epd.view':a=>({...epdTable(db(),a.object),mass:massOf(store,a.object.product),problems:epdProblems(store,a.object)}),
    async 'epd.excel'(a){const o=db().need('Epd',a.id);return {data:(await workbook(epdSheets(store,o))).toString('base64')};},
    async 'epd.create'(a){const {epd,results}=await ask('epd',a);return {batch:store.commit('Create EPD '+epd.name,'person',[...results,epd].map(o=>({type:o['@type'],id:o['@id'],object:o}))),id:epd['@id'],name:epd.name};},
    'optimise.view'(a){
      const o=db().need(a.type,a.id),root=engine.target(a).process,kept=store.meta('optimum:'+a.id);
      return {study:o.optimisation,lastChange:o.lastChange||'',result:kept?JSON.parse(kept):null,currencies:store.all('Currency').map(c=>({id:c['@id'],code:c.code||c.name})),process:{id:root['@id'],name:root.name},
        inputs:(root.exchanges||[]).filter(e=>e.isInput&&!e.isQuantitativeReference).map(e=>({id:e.internalId,name:e.flow?.name,amount:e.amount,unit:e.unit?.name,formula:e.amountFormula||''}))};
    },
    // An amount becomes a parameter with the same value, so an optimisation or a scenario can change it.
    'optimise.vary'(a){
      const p=db().need('Process',a.process),taken=new Set([...(p.parameters||[]),...store.all('Parameter').filter(x=>x.parameterScope!=='PROCESS_SCOPE')].map(x=>x.name.toLowerCase())),made=[];p.parameters??=[];
      for(const id of a.items||[]){
        const e=p.exchanges?.find(e=>e.internalId===id);if(!e)throw invalid('This exchange no longer exists');if(e.amountFormula?.trim())continue;
        let base=String(e.flow?.name||'').replace(/[^\p{L}\p{N}]+/gu,'_').replace(/^[_\p{N}]+|_+$/gu,'').slice(0,40).replace(/_+$/,'').toLowerCase()||'amount',name,i=1;const free=n=>{if(taken.has(n))return false;try{return parseFormula(n).id===n;}catch{return false;}};
        do name=i===1?base:base+'_'+i;while(!free(name)&&++i<1000);
        taken.add(name);p.parameters.push({'@type':'Parameter','@id':newId(),name,parameterScope:'PROCESS_SCOPE',isInputParameter:true,value:e.amount,description:(e.flow?.name||'')+(e.unit?.name?', '+e.unit.name:'')});e.amountFormula=name;made.push({key:p['@id']+'::'+name,name,process:p.name,value:e.amount});
      }
      if(!made.length)throw invalid('Choose at least one amount without a formula');
      p.version=nextVersion(p.version);check(store,p);return {batch:store.commit('Amounts as parameters: '+p.name,'person',[{type:'Process',id:p['@id'],object:p}]),made};
    },
    'optimise.keep'(a){const o=db().need(a.type,a.id),r=runs.need(a.run);if(r.kind!=='optimise'||!r.result)throw invalid('This simulation is no longer in memory. Run it again.');store.meta('optimum:'+o['@id'],JSON.stringify(r.result));return {};},
    // A solution becomes a scenario of its own, calculated again now. In a product system it can also become a parameter set. The baseline stays.
    async 'optimise.adopt'(a){
      const n=String(a.name||'').trim().slice(0,200);if(!n)throw invalid('Give the scenario a name');
      const kept=JSON.parse(db().meta('optimum:'+a.id)||'null');if(!kept||kept.id!==a.result)throw invalid('This result was replaced by a newer one');
      const point=kept.points[a.point];if(!point)throw invalid('This solution does not exist');
      const x=a.x&&(point.others||[])[a.x-1]||point.x,setup={...kept.setup,parameters:{...kept.setup.parameters,...x}},r=await ask('total',setup);
      const change=point.impacts.map(i=>{const v=r.impacts.find(c=>c.id===i.id)?.amount;return {name:r.impacts.find(c=>c.id===i.id)?.name||i.id,before:i.amount,now:v??null};}).filter(c=>!(Math.abs(c.now-c.before)<=1e-6*Math.max(Math.abs(c.now),Math.abs(c.before))));
      if(change.length&&!a.anyway)return {changed:change.slice(0,20)};
      let batch=null;
      if(a.set&&kept.setup.target.type==='ProductSystem'){
        const s=store.need('ProductSystem',kept.setup.target.id),sets=s.parameterSets??=[];if(sets.some(q=>q.name===n))throw invalid('Parameter set "'+n+'" is listed twice');if(!sets.length)sets.push({name:'Baseline',isBaseline:true,parameters:[]});
        const from=sets.find(q=>q.name===kept.setup.target.set)||sets.find(q=>q.isBaseline)||sets[0],same=(q,key)=>((q.context?.['@id']?q.context['@id']+'::':'')+q.name).toLowerCase()===key.toLowerCase();
        sets.push({name:n,description:'Solution of an optimisation, '+kept.at.slice(0,10),isBaseline:false,parameters:[...structuredClone(from.parameters||[]).filter(q=>!Object.keys(setup.parameters).some(k=>same(q,k))),...Object.entries(setup.parameters).map(([k,value])=>{const i=k.indexOf('::'),p=i<0?null:store.get('Process',k.slice(0,i));return {name:i<0?k:k.slice(i+2),value,...(p&&{context:{'@type':'Process','@id':p['@id'],name:p.name}})};})]});
        s.version=nextVersion(s.version);check(store,s);batch=store.commit('Parameter set '+n,'person',[{type:'ProductSystem',id:s['@id'],object:s}]);
      }
      return {...await api['scenario.save']({setup,name:n}),batch};
    },
    'balance.run':a=>ask('balance',a),
    // Compositions are written on the flows, so every balance uses the same ones.
    'balance.flows'(a){
      const writes=(a.items||[]).map(x=>{const f=db().need('Flow',x.id);if(x.suggested)f.composition=suggestion(f)||f.composition;else if(x.composition)f.composition=x.composition;else delete f.composition;checkComposition(f);f.version=nextVersion(f.version);return {type:'Flow',id:x.id,object:f};});
      if(!writes.length)throw invalid('Choose at least one flow');
      return {batch:store.commit(writes.length===1?'Composition of '+writes[0].object.name:'Composition of '+writes.length+' flows','person',writes)};
    },
    'hsc.read':a=>readFlowSheet(db(),a.text,a.mapping),
    'hsc.create'(a){const {process,flows}=flowSheetWrites(db(),a),o=process;return {batch:store.commit('Import flow sheet '+o.name,'person',[...flows,{type:'Process',id:o['@id'],object:o}]),id:o['@id'],name:o.name,flows:flows.filter(f=>f.type==='Flow').length};},
    'openepd.read':a=>readOpenEpd(db(),a.text),
    'openepd.pairs'(a){const r=readOpenEpd(db(),a.text),s=r.sets.find(s=>s.method===a.set);if(!s)throw invalid('This declaration holds no results');return a.method?pairsFor(store,s,a.method):{};},
    'openepd.create'(a){const {epd,writes}=openEpdWrites(db(),a);return {batch:store.commit('Import EPD '+epd.name,'person',writes),id:epd['@id'],name:epd.name};},
    'openepd.table':a=>({table:exportTable(db(),store.need('Epd',a.id)),methods:openEpdMethods,indicators:indicators.map(({code,name,units})=>({code,name,units}))}),
    'openepd.write'(a){const e=db().need('Epd',a.id);return toOpenEpd(store,e,a.table);},
    async 'oneclick'(a){
      if(!Array.isArray(a.ids)||!a.ids.length||a.ids.length>500)throw invalid('Choose between 1 and 500 processes');
      const zip=new JSZip(),total={rows:0,unmapped:0,left:{emissions:0,products:0,transport:0}};let one;
      for(const id of a.ids){const p=db().need('Process',id),r=oneClick(store,p,a.mapping);one=await workbook(r.sheets);zip.file(('OneClickLCA '+p.name+' ('+id+').xlsx').replace(/[/\\:*?"<>|]/g,'_'),one);total.rows+=r.rows;total.unmapped+=r.unmapped;for(const k in r.left)total.left[k]+=r.left[k];}
      return {...total,data:(a.ids.length===1?one:await zip.generateAsync({type:'nodebuffer'})).toString('base64')};
    },
    'map.shape':a=>{const f=map(a.id).features[a.index];if(!f?.geometry)throw invalid('This file holds no shapes');return {geometry:f.geometry};},
    'map.drawing':a=>drawing(map(a.id).features.filter(f=>f.geometry).map(f=>({geometry:f.geometry,name:String(f.properties.name??f.properties.NAME??f.properties.code??''),...(a.property&&typeof f.properties[a.property]==='number'&&{value:f.properties[a.property]})}))),
    'map.draw':a=>{const g=geometry(a.geometry);if(!g)throw invalid('This is not a shape in GeoJSON');return {...drawing([{geometry:g}]),geometry:g};},
    'map.check':a=>shapes.run({task:'check',features:map(a.id).features.map(f=>f.geometry)}),
    async 'map.repair'(a){const m=map(a.id),r=await shapes.run({task:'repair',features:m.features.map(f=>f.geometry)});m.features=m.features.map((f,i)=>({...f,geometry:r.features[i]}));return {repaired:r.repaired};},
    'map.progress':()=>shapes.progress||{},
    'map.stop':()=>{shapes.stop();return {};},
    async 'map.factors'(a){
      const m=map(a.id),s=db(),only=a.places==='missing'?null:new Set(a.places),used=new Set(a.used||[]);if(!a.flows?.length)throw invalid('Add at least one flow');
      const list=s.all('Location').filter(l=>only?only.has(l['@id']):l.geometry&&!used.has(l['@id'])),with_=list.filter(l=>l.geometry);
      if(!with_.length)throw invalid(only?'None of the chosen places has a shape':'Every place with a shape has factors already');
      factors(m.features,a.properties,a.flows,[]);
      const r=await shapes.run({task:'shares',features:m.features.map(f=>f.geometry),places:with_.map(l=>({id:l['@id'],geometry:l.geometry}))}),f=factors(m.features,a.properties,a.flows,r.places),by=new Map(with_.map(l=>[l['@id'],l]));
      const flows=new Map(a.flows.map(x=>{const u=units(s,x.flow).find(u=>u.reference);return [x.flow,{flow:{'@type':'Flow','@id':x.flow,name:x.name,flowType:s.flowType(x.flow)},...(u&&{unit:u.unit,flowProperty:u.flowProperty})}];}));
      return {broken:r.broken.length,mended:r.mended.length,faulty:r.faulty.map(([p,ok])=>({name:by.get(p).name,ok})),problems:f.problems,without:list.length-with_.length,places:f.places.map(p=>({...p,name:by.get(p.place).name,code:by.get(p.place).code||''})),
        factors:f.factors.map(x=>({'@type':'ImpactFactor',...flows.get(x.flow),value:x.value,...(x.place&&{location:{'@type':'Location','@id':x.place,name:by.get(x.place).name}})})),drawing:drawing(with_.map(l=>({geometry:l.geometry,place:l['@id'],name:l.name})))};
    },
    'map.setup':a=>({text:JSON.stringify({setup:{properties:a.properties.map(({name,identifier,min,max,defaultValue,aggregation})=>({name,identifier,min,max,defaultValue,aggregation})),bindings:a.flows.map(f=>({flow:{'@type':'Flow','@id':f.flow,name:f.name},formula:f.formula}))},
      features:{type:'FeatureCollection',features:map(a.id).features.map(f=>({type:'Feature',...(f.geometry&&{geometry:f.geometry}),properties:f.properties}))}})}),
    'map.places'(a){
      const {writes,...r}=readPlaces(db(),map(a.id).features,a.mode);if(!a.write||!writes.length)return r;
      return {...r,batch:store.commit('Places from '+String(a.name||'a map').slice(0,100),'person',writes)};
    },
    usage:a=>db().usedBy(a.type,a.id,200),
    copy(a){
      if(!editable.includes(a.type))throw invalid('This object cannot be copied here');
      const o=copyOf(db(),a.type,a.id),batch=store.commit('Copy '+store.need(a.type,a.id).name,'person',[{type:a.type,id:o['@id'],object:o}]);keepLinks(store,engine,batch,[o]);return {id:o['@id'],name:o.name,batch};
    },
    'model.nodes':a=>{db();return nodes(engine,a.ids);},
    'model.inputs':a=>{db();return inputs(engine,a.ids);},
    'model.suppliers':a=>{db();engine.fresh();return suppliers(engine,a.flow,a.system);},
    'model.complete':a=>ask('complete',a),
    'model.inspect':a=>ask('inspect',a.id),
    'dynamics.read':a=>readXmile(a.text,String(a.name||'')),
    'dynamics.write':a=>({text:writeXmile(a.object)}),
    // openLCA keeps the ID in the file. A second copy gets an ID and a name of its own.
    'dynamics.create'(a){
      const o=a.object;db();if(o?.['@type']!=='SdModel')throw invalid('This object cannot be edited here');
      if(!o['@id'])o['@id']=newId();else if(store.get('SdModel',o['@id'])){o['@id']=newId();o.name=(o.name+' (copy)').slice(0,255);}
      o.version='01.00.000';check(store,o);store.commit('Import '+o.name,'person',[{type:'SdModel',id:o['@id'],object:o}]);return {id:o['@id'],name:o.name};
    },
    'dynamics.check':a=>({problems:problems(db(),a.object),links:dynamicLinks(a.object)}),
    'dynamics.rename':a=>({object:renameVariable(a.object,a.from,a.to)}),
    'dynamics.parameters':a=>ask('open',a),
    async 'dynamics.excel'(a){const r=runs.need(a.id).result;if(!r)throw invalid('This simulation is no longer in memory. Run it again.');return {data:(await workbook(resultSheets(r))).toString('base64')};},
    'project.system':a=>{db();return systemFacts(engine,a.id);},
    'project.run':a=>ask('project',a.object),
    'project.record':a=>record(a.result,'Cogito LCA '+software),
    'project.compare':a=>compare(a.recorded,a.result),
    async 'project.excel'(a){return {data:(await workbook(sheets(a.result))).toString('base64')};},
    'project.contents':a=>overview(db(),a.id),
    'project.package'(a){const p=db().need('Project',a.id);return jobs.export(store.file,p.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').slice(0,80),'study',{study:{id:a.id,leave:a.leave||[],software}});},
    sets:a=>{db();return engine.sets(a.id);},
    'folder.move'(a){const w=folderMoves(db(),a.type,a.from,a.to);return {count:w.length,batch:store.commit('Move folder '+a.from+' to '+(a.to||'/'),'person',w)};},
    'currency.reference'(a){const w=currencyMoves(db(),a.id);return {batch:store.commit('Reference currency '+store.need('Currency',a.id).name,'person',w)};},
    'allocation.options':a=>sharedProperties(db(),a.object),
    'allocation.calculate'(a){settle(a.object,globalScope(db()));return allocationFactors(store,a.object,a);},
    'flows.match':a=>matchFlows(db(),a.rows),
    // New flows of an imported table are one step in the history.
    'flows.create'(a){
      if(!Array.isArray(a.flows)||!a.flows.length||a.flows.length>5000)throw invalid('Choose the flows to create');
      const writes=a.flows.map(f=>{const o=check(db(),{...f,'@type':'Flow','@id':newId(),version:'01.00.000'});return {type:'Flow',id:o['@id'],object:o};});
      return {batch:store.commit(String(a.label||'Create flows').slice(0,200),'person',writes),ids:writes.map(w=>w.id)};
    },
    // Leaves this computer: only the name or number typed by the user is sent.
    'pubchem':a=>lookUp(a.query),
    'zotero.libraries':async()=>({libraries:await zotero.libraries()}),
    async 'zotero.search'(a){
      const rows=await zotero.search(a.library,a.query),known=new Map(db().all('Source').filter(s=>s.zotero).map(s=>[s.zotero.library+'|'+s.zotero.item,s['@id']]));
      return {rows:rows.map(r=>({...r,source:known.get((a.library||'user')+'|'+r.key)}))};
    },
    // Items become sources with a copy of their file. An item that is already here is not added a second time.
    async 'zotero.add'(a){
      const library=a.library||'user',list=[];if(!Array.isArray(a.items)||!a.items.length||a.items.length>100)throw invalid('Choose 1 to 100 items');const s=db();
      for(const k of a.items){const data=await zotero.item(library,k);if(!data)continue;const f=await zotero.best(library,data);list.push({data,file:f&&await zotero.read(library,f.key).then(r=>r&&{...r,key:f.key})});}
      if(db()!==s)throw invalid('The database was changed in the meantime');
      const all=s.all('Source'),writes=[],files=[],results=[];
      for(const {data,file} of list){
        const d=zoteroDoi(data),same=all.find(o=>o.zotero?.library===library&&o.zotero.item===data.key),old=a.source?s.need('Source',a.source):same||d&&all.find(o=>!o.zotero&&(o.url||'').toLowerCase().endsWith(d));
        const link={library,item:data.key,title:zoteroItem(data).title.slice(0,300),...(d&&{doi:d}),...(file&&{attachment:file.key,sha256:file.sha256})},now=zoteroSource(data);
        const kept=old&&s.attached(old['@id'],true),fits=kept&&file&&zoteroDigest(kept.data)===file.sha256;
        // A file that is already attached stays. It is the one the evidence was taken from.
        if(kept&&!fits){delete link.attachment;delete link.sha256;}
        const o=old?{...now,...Object.fromEntries(Object.entries(old).filter(([,v])=>v!==''&&v!==null&&v!==undefined)),zotero:link}:{'@type':'Source','@id':newId(),version:'01.00.000',...now,zotero:link};
        results.push({id:o['@id'],name:o.name,state:same&&!a.source?'known':old?'linked':'added',file:!!(file||kept)});
        if(!same||a.source){if(old)o.version=nextVersion(o.version);writes.push({type:'Source',id:o['@id'],object:check(s,o)});}
        if(file&&!kept)files.push([o['@id'],file]);
      }
      const batch=writes.length?s.commit(writes.length===1?'From Zotero: '+writes[0].object.name:writes.length+' sources from Zotero','person',writes):null;for(const [id,f] of files)s.attach(id,{name:f.name.slice(-200),data:f.data});
      return {batch,results};
    },
    async 'zotero.check'(a){const o=db().need('Source',a.id);if(!o.zotero)throw invalid('This source is not linked to Zotero');return zotero.check(o.zotero);},
    // Accepts the place that a check has found. With "file" the copy in this database is replaced by the changed one.
    async 'zotero.follow'(a){
      const s=db(),r=await zotero.check(s.need('Source',a.id).zotero||{}),o=s.need('Source',a.id);if(!r.found)throw invalid('Nothing new was found in Zotero');
      const f=await zotero.read(r.found.library,r.found.attachment);if(!f)throw invalid('This file cannot be read');if(db()!==s)throw invalid('The database was changed in the meantime');
      if(['changed','new-file'].includes(r.state)&&s.attached(a.id)&&!a.file)throw invalid('The file in Zotero differs from the copy here');
      o.zotero={...o.zotero,library:r.found.library,item:r.found.item,attachment:r.found.attachment,sha256:f.sha256};o.version=nextVersion(o.version);const batch=s.commit('Zotero link of '+o.name,'person',[{type:'Source',id:a.id,object:check(s,o)}]);
      if(a.file||!s.attached(a.id)){s.attach(a.id,{name:f.name.slice(-200),data:f.data});}
      return {batch};
    },
    detach:a=>{db().attach(a.id,null);return {};},
    operations(a){const p=plan(db(),a.operations),batch=store.commit(String(a.label||p.steps[0].title).slice(0,200),'person',p.writes),choices=keepLinks(store,engine,batch,p.writes.map(w=>w.object).filter(Boolean));return {batch,choices,ids:p.writes.map(w=>({type:w.type,id:w.id,name:w.object.name}))};},
    'soda.servers':()=>servers,
    'soda.search':a=>soda.search(a),
    'soda.stocks':a=>soda.stocks(a.url,a.lang),
    'soda.login':a=>soda.login(a),
    // Data sets from a server come in like a chosen file.
    'soda.fetch'(a){
      db();if(copying)throw invalid('Wait until copying from openLCA has finished');
      const job=jobs.start(),stop=new AbortController(),folder=path.join(job.folder,'in/00000');fs.mkdirSync(folder);job.stage='download';job.names.push(String(a.name||'soda4LCA').slice(0,200));
      const alive=setInterval(()=>{job.touched=Date.now();if(jobs.job!==job)stop.abort();},500);
      soda.fetch(a,folder,{signal:stop.signal,progress:(done,total)=>Object.assign(job,{done,total})}).then(()=>{if(jobs.job===job)api['file.open']({id:job.id,into:true,mode:a.mode});})
        .catch(e=>{if(jobs.job===job)Object.assign(job,{state:'failed',error:e.message});}).finally(()=>clearInterval(alive));
      return {id:job.id};
    },
    'file.start':()=>({id:jobs.start().id}),
    // Files become a database of their own, or are added to the open one.
    async 'file.open'(a){
      const job=jobs.need(a.id);if(!job.names.length)throw invalid('Choose a file');if(job.state!=='receiving')throw invalid('This import has already started');
      if(a.into){
        const target=db();if(copying)throw invalid('Wait until copying from openLCA has finished');
        // An import cannot be undone step by step, so the state before it is kept.
        if(settings.backups!==false&&backups.small(name)&&store.db.prepare('SELECT 1 FROM batches LIMIT 1').get()){job.stage='backup';await backups.make(name,store.revision,'import').catch(e=>log.add('warning','program','Backup before the import: '+e.message));if(store!==target||jobs.job!==job||job.state!=='receiving')throw invalid('This import has ended');}
        jobs.run(job,{database:target.file,mode:a.mode==='replace'?'replace':'keep'},()=>{if(store===target)renew();});
      }else{
        const temporary=path.join(job.folder,'new.sqlite');job.fresh=true;
        jobs.run(job,{database:temporary,fresh:true},result=>{const n=freeName(job.names.length>1?(labels[job.found]||'Imported')+' data':job.names[0]);fs.renameSync(temporary,file(n));open(n);return {result:{...result.result,database:n}};});
      }
      return {};
    },
    'file.inspect':a=>jobs.inspect(a.id),
    'file.view':a=>jobs.view(a.id),
    'file.cancel':a=>{jobs.cancel(a.id);return {};},
    'file.export':a=>{db();return jobs.export(store.file,name,a.format,{files:!!a.files,flowMap:typeof a.flowMap==='string'&&a.flowMap.trim()?a.flowMap:undefined});},
    'file.attached':()=>({...db().db.prepare('SELECT COUNT(*) AS count,COALESCE(SUM(size),0) AS size FROM files').get()}),
    history:()=>db().history(),
    undo:a=>({label:db().undo(a.batch)}),
    calculate:a=>ask('calculate',a),
    contributions:a=>ask('contributions',a),
    tree:a=>ask('tree',a),
    graph:a=>ask('graph',a),
    processes:a=>ask('processes',a),
    grouped:a=>ask('grouped',a),
    groups:a=>ask('groups',a),
    sankey:a=>ask('sankey',a),
    quality:a=>ask('quality',a),
    social:a=>ask('social',a),
    coverage:a=>ask('coverage',a),
    'category.similar':a=>ask('similar',a),
    'category.beside':a=>ask('beside',a),
    'result.export'(a){if(!['xlsx','matrices'].includes(a.format))throw invalid('Unknown format');return ask('export',a);},
    async 'result.save'(a){const o=await ask('dataSet',a);return {batch:store.commit('Save result '+o.name,'person',[{type:o['@type'],id:o['@id'],object:o}]),id:o['@id'],type:o['@type'],name:o.name};},
    // Simulations and parameter ranges run next to the app.
    'runs.start':a=>{db();if(a.kind==='optimise')settleStudy(a.args.study);if(!['uncertainty','range','validate','optimise','dynamics'].includes(a.kind))throw invalid('Unknown simulation');return runs.start(a.kind,file(name),a.args);},
    'runs.view':a=>runs.view(a.id),
    'runs.stop':a=>{runs.stop(a.id);return {};},
    async 'range.excel'(a){const r=runs.need(a.id).result;if(!r?.steps)throw invalid('This simulation is no longer in memory. Run it again.');const t=db().get(a.setup?.target?.type,a.setup?.target?.id);return {data:(await workbook(rangeSheets(r,{name:String(a.name||''),setup:{...a.setup,target:{...a.setup?.target,name:t?.name},methodName:a.setup?.method&&store.get('ImpactMethod',a.setup.method)?.name}}))).toString('base64')};},
    'runs.export'(a){const r=runs.need(a.id).result;if(!r?.rows[0]?.values)throw invalid('This simulation is no longer in memory. Run it again.');
      // A run that failed has no values. One that used stored values has them and says why.
      const marks=new Map(r.marks.map(([n,status,at])=>[n,[status,at.map(k=>{const p=r.problems[k];return [p.category,p.flow,p.text||p.code,p.where.map(x=>x.name).join('/')].filter(Boolean).join(' | ');}).join('; ')]]));
      return {rows:[['Run','Status',...r.rows.map(x=>x.name+(x.process?', '+x.process+' ('+x.part+')':'')+' ('+x.unit+')'),'Problems'],...r.rows[0].values.map((_,i)=>{const [status,why]=marks.get(i+1)||['valid',''];return [i+1,status,...r.rows.map(x=>x.values[i]??''),why];})]};},
    parameters:a=>ask('parameters',a.target),trial,
    'calculate.options'(a){
      const s=db(),method=a.method&&s.get('ImpactMethod',a.method);
      return {sets:a.target?.type==='ProductSystem'?engine.sets(a.target.id).filter(x=>x.name):[],nw:(method&&method.nwSets||[]).map(x=>({id:x['@id'],name:x.name}))};
    },
    sensitivity:a=>ask('sensitivity',a),
    uncertainty:a=>db().steady(()=>engine.uncertainty(a)),
    'scenario.list':()=>db().db.prepare('SELECT id,at,name,json FROM scenarios ORDER BY at').all().map(r=>({id:r.id,at:r.at,name:r.name,...JSON.parse(r.json)})),
    async 'scenario.save'(a){return {id:keepFrozen(db(),await ask('freeze',a))};},
    'scenario.stale'(a){if(!Array.isArray(a.pairs)||!a.pairs.length||a.pairs.length>50)throw invalid('Choose an older and a newer result');return stale(a.text,a.pairs.map(p=>({from:frozen(db(),p.from),to:frozen(db(),p.to)})));},
    'scenario.remove':a=>{db().db.prepare('DELETE FROM scenarios WHERE id=?').run(a.id);return {};},
    'olca.list':a=>remoteList(a.port),
    async 'olca.copy'(a){
      const target=db(),e=engine;if(copying&&!copying.error)throw invalid('A copy is already running');
      const job=copying={done:0,known:0};
      try{
        const objects=await remoteFetch(a.port,a.roots,(done,known)=>{job.done=done;job.known=known;});
        const result=importObjects(target,objects,a.mode);e.fresh();return result;
      }finally{copying=null;}
    },
    // Runs the same product system in openLCA. The settings are listed for both sides, with null for what the other side does not tell.
    async 'olca.compare'(a){
      const s=db(),target={type:'ProductSystem',id:a.system},setup=engine.setup({...a,target}),system=s.need('ProductSystem',a.system),method=s.need('ImpactMethod',a.method);
      const at={port:a.port,system:a.system,method:a.method},there=await openLca({...at,mode:'describe'});
      if(!there.system)throw invalid('This product system is not in the database that is open in openLCA');
      if(!there.method)throw invalid('This impact method is not in the database that is open in openLCA');
      const goal=engine.target(target),automaticLinks=automatic(system);
      const own=automaticLinks?null:{processes:system.processes?.length||0,links:system.processLinks?.length||0};
      const impacts=await openLca({...at,mode:'calculate',amount:a.amount,setup,ids:true});
      const row=(key,ours,theirs)=>({key,ours:ours??null,theirs:theirs??null});
      return {impacts,settings:[row('system-version',system.version,there.system.version),row('process',goal.process['@id'],there.system.process),row('product',goal.flow,there.system.flow),
        row('processes',own?.processes,there.system.processes),row('links',own?.links??'auto',there.system.links),row('method-version',method.version,there.method.version),row('categories',method.impactCategories?.length||0,there.method.categories),
        // These are sent along with the request. openLCA does not confirm them.
        {key:'amount',ours:a.amount,sent:true},{key:'allocation',ours:a.allocation||'DEFAULT',sent:true},{key:'regionalized',ours:!!a.regionalized,sent:true},{key:'parameters',ours:setup.parameters.length,sent:true},row('database',name||null,null)]};
    },
    'connections.view':()=>({...connections.view(),bridge:{command:process.execPath,script:fileURLToPath(new URL('./ai/mcp.mjs',import.meta.url)),electron:!!process.versions.electron}}),
    'connections.start':a=>connections.start(a),
    'connections.stop':()=>connections.stop(),
    'log':a=>log.list(a.after||0),
    'log.clear'(){log.clear();return {};},
    'console.sql':a=>{db();return consoles.sql(store.file,a.text);},
    'console.stop'(){consoles.stop();return {};},
    'console.formula':a=>consoles.formula(globalScope(db()),a.text),
    'scripts.list':()=>scripts.list(),
    'scripts.save':a=>scripts.save(a.name,a.text,a.old),
    'scripts.remove':a=>scripts.remove(a.name),
    'scripts.run':a=>scripts.run(a.name,{port:connections.server?connections.options.port:0,python:settings.pythonPath}),
    'scripts.view':a=>scripts.view(a.id),
    'scripts.stop':a=>scripts.stop(a.id),
    'ai.engines':a=>assistant.detect(settings,a.refresh===true),
    'ai.start'(a){
      if(db().meta('ai')!=='1')throw invalid('Allow the assistant to read this database first');
      return {id:assistant.start({...a,model:settings.model?.[a.engine]||'',settings})};
    },
    'ai.view':a=>assistant.view(a.id),
    'ai.stop':a=>{assistant.stop(a.id);return {};},
    // What the assistant may read of a paper, page by page. Nothing is shared before a person says so.
    async 'paper.view'(a){const p=await readPaper(db(),a.id);return {name:p.name,digest:p.digest,pages:p.pages.map(({page,label,text})=>({page,label,length:text.length})),shared:shared(store,a.id),pdf:/\.pdf$/i.test(p.name),zotero:store.get('Source',a.id)?.zotero};},
    async 'paper.page'(a){const p=(await readPaper(db(),a.id)).pages.find(p=>p.page===a.page);if(!p)throw invalid('This page does not exist');return p;},
    async 'paper.share'(a){
      const p=await readPaper(db(),a.id),last=p.pages.length,from=Math.round(a.from||1),to=Math.round(a.to||last);if(!a.off&&!(from>=1&&from<=to&&to<=last))throw invalid('Choose pages from 1 to '+last);
      store.meta('paper:'+a.id,a.off?'':from+'-'+to);return {};
    },
    'ai.rows':a=>judged(db(),assistant.proposal(a.id).proposal),
    async 'ai.amend'(a){
      const {run,proposal:p}=assistant.proposal(a.id);if(p.state!=='open')throw invalid('This proposal was already answered');if(run.database!==name)throw invalid('This proposal belongs to the database "'+run.database+'"');
      const operations=amended(p.operations,a.changes||{});p.plan=plan(store,operations);p.steps=p.plan.steps;p.operations=operations;run.notify?.();return judged(store,p);
    },
    'ai.accept'(a){
      const {run,proposal:p}=assistant.proposal(a.id);
      if(p.state!=='open')throw invalid('This proposal was already answered');
      if(run.database!==name)throw invalid('This proposal belongs to the database "'+run.database+'"');
      for(const {key,json} of p.plan.base){
        const at=key.indexOf('|'),now=store.q.get.get(key.slice(0,at),key.slice(at+1))?.json;
        if(now!==json)throw invalid('The model changed after this proposal was made. Ask the assistant to update it.');
      }
      for(const w of p.plan.writes){
        if(w.type==='Parameter')check(store,w.object);
        for(const [type,id] of references(w.object))if(!(type===w.type&&id===w.id)&&!p.plan.writes.some(x=>x.type===type&&x.id===id)&&!(w.object.parameters||[]).some(x=>x['@id']===id)&&!store.q.get.get(type,id))
          throw invalid('Something this proposal uses is no longer in the database. Ask the assistant to update it.');
      }
      p.batch=store.commit(p.title,'assistant',p.plan.writes);keepLinks(store,engine,p.batch,p.plan.writes.map(w=>w.object).filter(Boolean));p.state='accepted';
      p.saved=p.plan.writes.map(w=>({type:w.type,id:w.id,name:w.object.name}));run.notify();
      return {batch:p.batch,saved:p.saved};
    },
    'ai.dismiss'(a){const {proposal:p}=assistant.proposal(a.id);if(p.state==='open')p.state='dismissed';return {};}
  };
  const same=(a,b)=>typeof a==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
  async function body(req,limit){
    const parts=[];let size=0;
    for await(const c of req){size+=c.length;if(size>limit)throw invalid('This file is too large');parts.push(c);}
    return Buffer.concat(parts);
  }
  const server=createServer(async(req,res)=>{
    const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    try{
      // Only this computer, and only pages this server delivered: other sites cannot name the host or know the key.
      if(req.headers.host!=='127.0.0.1:'+address)return send(403,{error:'Forbidden'});
      const url=new URL(req.url,'http://127.0.0.1');
      if(req.method==='POST'&&url.pathname==='/tool'){
        const run=assistant.byToken(req.headers['x-run']);
        if(!run||run.state!=='running'||run.database!==name)return send(403,{error:'This conversation has ended'});
        const {name:tool,args}=JSON.parse(await body(req,5e6));
        return send(200,await callTool({store:db(),engine,run},tool,args));
      }
      if(req.method==='POST'){
        if(!same(req.headers['x-key'],secret))return send(403,{error:'Reload the window'});
        if(url.pathname==='/file'){await jobs.receive(url.searchParams.get('id'),decodeURIComponent(req.headers['x-name']||''),req);return send(200,{});}
        if(url.pathname==='/sheet')return send(200,await readSheet(await body(req,5e7),decodeURIComponent(req.headers['x-name']||'')));
        if(url.pathname==='/attach'){
          if(jobs.writing)throw invalid('Wait until the import has finished');if(tidying==='compact')idle();
          const id=url.searchParams.get('id');db().need('Source',id);const data=await body(req,1e8);
          db().attach(id,{name:path.basename(decodeURIComponent(req.headers['x-name']||'file').replace(/\\/g,'/')).slice(-200),data});return send(200,{});
        }
        if(url.pathname==='/map'){
          const m=readMap((await body(req,3e8)).toString()),id=newId(),title=decodeURIComponent(req.headers['x-name']||'');for(const k of [...maps.keys()].slice(0,-3))maps.delete(k);maps.set(id,m);
          const given=new Map((m.setup?.properties||[]).map(p=>[p.name,p])),flows=[];let lost=0;
          for(const b of m.setup?.bindings||[]){const f=store&&b.flow?.['@id']&&store.get('Flow',b.flow['@id']);if(f)flows.push({flow:f['@id'],name:f.name,category:f.category||'',formula:String(b.formula||'1')});else lost++;}
          return send(200,{id,name:title,features:m.features.length,shapes:m.features.filter(f=>f.geometry).length,names:m.features.slice(0,2000).map((f,i)=>f.geometry?{index:i,name:String(f.properties.name??f.properties.NAME??f.properties.shortname??f.properties.code??'')}:null).filter(Boolean),
            properties:properties(m.features).map(p=>{const g=given.get(p.name);return g?{...p,...(typeof g.defaultValue==='number'&&{defaultValue:g.defaultValue}),...(['WEIGHTED_AVERAGE','AVERAGE','MINIMUM','MAXIMUM'].includes(g.aggregation)&&{aggregation:g.aggregation})}:p;}),flows,lost});
        }
        const method=url.pathname.slice(5);
        if(!url.pathname.startsWith('/api/')||!Object.hasOwn(api,method))return send(404,{error:'Not found'});
        if(jobs.writing&&changes.includes(method))throw invalid('Wait until the import has finished');if(tidying==='compact'&&(changes.includes(method)||['file.open','file.start'].includes(method)||method.startsWith('team.')))idle();
        return send(200,await api[method](JSON.parse((await body(req,5e7)).toString()||'{}'))??{});
      }
      if(req.method!=='GET')return send(405,{error:'Method not allowed'});
      if(url.pathname==='/download')return jobs.download(url.searchParams.get('id'),res);
      if(url.pathname==='/attached'){
        const f=same(url.searchParams.get('key'),secret)&&store?.attached(url.searchParams.get('id'),true);
        if(!f)return send(404,{error:'Not found'});
        // Always saved, never shown: an attached page must not run with the rights of this program.
        res.writeHead(200,{'Content-Type':'application/octet-stream','X-Content-Type-Options':'nosniff','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(f.name)});return res.end(f.data);
      }
      if(url.pathname.startsWith('/reader/')){
        const from=readerFile(url.pathname.slice(8)),data=from&&await readFile(from).catch(()=>null);if(!data)return send(404,{error:'Not found'});
        res.writeHead(200,{'Content-Type':from.endsWith('.mjs')?mime['.js']:'application/octet-stream','X-Content-Type-Options':'nosniff'});return res.end(data);
      }
      const asset=url.pathname==='/'?'index.html':url.pathname.slice(1);
      if(!/^[\w-]+\.(html|js|css|svg)$/.test(asset))return send(404,{error:'Not found'});
      let data=await readFile(path.join(web,asset)).catch(()=>null);
      if(!data)return send(404,{error:'Not found'});
      if(asset==='index.html'){
        // The key is only given to a window opened with the address printed at start.
        if(!same(url.searchParams.get('key'),secret)){res.writeHead(403,{'Content-Type':'text/plain; charset=utf-8'});return res.end('Open Cogito LCA from the app or with the full address shown in the terminal.');}
        data=data.toString().replace('__KEY__',secret);
      }
      res.writeHead(200,{'Content-Type':mime[path.extname(asset)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
      res.end(data);
    }catch(e){
      e=explain(e,name);
      if(!e.statusCode){console.error(e);log.add('error','program',String(e.stack||e.message));}
      if(!res.headersSent)send(e.statusCode||500,{error:e.statusCode?e.message:'Unexpected error: '+e.message,...(e.signIn&&{signIn:true})});else res.end();
    }
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  address=server.address().port;
  try{if(settings.database&&fs.existsSync(file(settings.database)))open(settings.database);}catch(e){broken={name:settings.database,error:e.message};console.error('Database:',e.message);log.add('error','program','Database: '+e.message);}
  const clock=setInterval(daily,10*60e3);clock.unref();setTimeout(daily,60e3).unref();
  if(settings.connections?.open)await connections.start(settings.connections).catch(e=>log.add('warning','program',e.message));
  return {url:'http://127.0.0.1:'+address+'/?key='+secret,port:address,secret,daily,close(){clearInterval(clock);jobs.clear();const ended=[backups.close(),runs.close(),desk?.close()];connections.stop(false);scripts.close();consoles.stop();shapes.stop();assistant.stopAll();server.closeAllConnections();server.close();store?.close();store=null;return Promise.all(ended);}};
}
