import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {invalid} from './errors.mjs';

// One database is one SQLite file. Objects keep the openLCA JSON-LD form, so import and export lose nothing.
export const folders={UnitGroup:'unit_groups',FlowProperty:'flow_properties',Flow:'flows',Process:'processes',ProductSystem:'product_systems',
  ImpactMethod:'lcia_methods',ImpactCategory:'lcia_categories',Parameter:'parameters',Location:'locations',Source:'sources',Actor:'actors',
  Currency:'currencies',DQSystem:'dq_systems',SocialIndicator:'social_indicators',Project:'projects',Result:'results',Epd:'epds'};
// Kept in the database like the others. openLCA has them as files next to its database, not in its packages.
export const beside={SdModel:'sd_models'};
// Raised when a database can no longer be read by older versions of the program.
export const format=1;
// The texts stand apart from the keys. Up to 0.18.0 they stood in the tree of the keys (WITHOUT ROWID). SQLite then reads every text it meets
// on the way to another object, and a product system with half a million links holds 300 MB. Both kinds of files can be read and written.
const layout=name=>`CREATE TABLE ${name}(type TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,category TEXT NOT NULL DEFAULT '',extra TEXT NOT NULL DEFAULT '',json TEXT NOT NULL,PRIMARY KEY(type,id));`;
const indexes='CREATE INDEX IF NOT EXISTS by_name ON objects(type,name,id);CREATE INDEX IF NOT EXISTS by_category ON objects(type,category,name,id,extra);';
export const newId=()=>randomUUID();
export const ref=(o,type=o['@type'])=>({'@type':type,'@id':o['@id'],name:o.name});

// Products a process can supply: product outputs and waste inputs that are not credits.
export function supplies(process,typeOf){
  const list=new Set();
  for(const e of process.exchanges||[]){
    const id=e.flow?.['@id'],type=typeOf(id)||e.flow?.flowType;
    if(!id||e.isAvoidedProduct)continue;
    if(type==='PRODUCT_FLOW'&&!e.isInput||type==='WASTE_FLOW'&&e.isInput)list.add(id);
  }
  return [...list];
}

export class Store{
  constructor(file){
    this.file=file;this.touched=new Set();this.bumps=0;this.desk=null;
    this.db=new DatabaseSync(file);
    try{this.prepare();}catch(e){try{this.db.close();}catch{}throw e;}
  }
  prepare(){
    // First of all, because the calculation of a database that was just left may still be closing the same file.
    this.db.exec('PRAGMA busy_timeout=5000');
    const made=this.db.prepare('PRAGMA user_version').get().user_version;
    if(made>format)throw invalid('This database was made by a newer version of Cogito LCA. Update the program to open it');
    // A change counts as saved only when it is on the disk, so a power cut takes back nothing that was confirmed.
    this.db.exec(`PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA foreign_keys=ON;PRAGMA mmap_size=8000000000;PRAGMA journal_size_limit=67108864;
      ${layout('IF NOT EXISTS objects')}
      ${indexes}
      CREATE TABLE IF NOT EXISTS providers(flow TEXT NOT NULL,process TEXT NOT NULL,PRIMARY KEY(flow,process)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS by_process ON providers(process);
      CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY,at TEXT NOT NULL,label TEXT NOT NULL,actor TEXT NOT NULL,undone INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS changes(batch INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,type TEXT NOT NULL,id TEXT NOT NULL,before TEXT,after TEXT);
      CREATE INDEX IF NOT EXISTS by_batch ON changes(batch);
      CREATE TABLE IF NOT EXISTS scenarios(id TEXT PRIMARY KEY,at TEXT NOT NULL,name TEXT NOT NULL,json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS files(source TEXT PRIMARY KEY,name TEXT NOT NULL,size INTEGER NOT NULL,data BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);
    const q=sql=>this.db.prepare(sql);
    this.q={
      get:q('SELECT json FROM objects WHERE type=? AND id=?'),
      put:q('INSERT INTO objects(type,id,name,category,extra,json) VALUES(?,?,?,?,?,?) ON CONFLICT(type,id) DO UPDATE SET name=excluded.name,category=excluded.category,extra=excluded.extra,json=excluded.json'),
      del:q('DELETE FROM objects WHERE type=? AND id=?'),
      clear:q('DELETE FROM providers WHERE process=?'),
      provide:q('INSERT OR IGNORE INTO providers(flow,process) VALUES(?,?)'),
      providers:q("SELECT p.process AS id,o.name,o.extra FROM providers p CROSS JOIN objects o ON o.type='Process' AND o.id=p.process WHERE p.flow=? ORDER BY o.name,o.id"),
      kind:q("SELECT extra FROM objects WHERE type='Flow' AND id=?")
    };
    if(made<format)this.db.exec('PRAGMA user_version='+format);
    if(!this.meta('created'))this.meta('created',new Date().toISOString());
  }
  // Brings a database of 0.18.0 or earlier into the present layout. It copies every object, so this happens only when the database is compacted.
  // Small steps keep the journal short, because SQLite searches all of it for every page. If it breaks off, the old table still holds everything.
  renew(){
    if(!/WITHOUT ROWID/i.test(this.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='objects'").get().sql))return false;
    this.db.exec('DROP TABLE IF EXISTS fresh_objects;'+layout('fresh_objects'));
    const keys=this.db.prepare('SELECT type,id FROM objects ORDER BY type,id').all(),copy=this.db.prepare('INSERT INTO fresh_objects SELECT type,id,name,category,extra,json FROM objects WHERE type=? AND id=?'),pages=this.db.prepare('PRAGMA page_count');
    try{
      for(let i=0;i<keys.length;)this.transaction(()=>{const from=pages.get().page_count;while(i<keys.length&&pages.get().page_count-from<2e4){const k=keys[i++];copy.run(k.type,k.id);}});
      this.transaction(()=>this.db.exec('DROP TABLE objects;ALTER TABLE fresh_objects RENAME TO objects;'+indexes));
    }catch(e){try{this.db.exec('DROP TABLE IF EXISTS fresh_objects');}catch{/* A full disk. The next attempt removes it. */}throw e;}
    return true;
  }
  close(){this.db.close();}
  meta(key,value){
    if(value===undefined)return this.db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value;
    this.db.prepare('INSERT INTO meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,String(value));
    return value;
  }
  get revision(){return +(this.meta('revision')||0);}
  // Counts its own changes, so that the engine can tell when another program has changed the database as well.
  bump(){this.meta('revision',this.revision+1);this.bumps++;if(this.desk)this.desk.bumps++;}
  get(type,id){const row=typeof id==='string'&&this.q.get.get(type,id);return row?JSON.parse(row.json):null;}
  need(type,id){
    const o=typeof id==='string'&&this.get(type,id);
    if(!o)throw invalid(type+' '+(id||'?')+' is not in this database');
    return o;
  }
  all(type){return this.db.prepare('SELECT json FROM objects WHERE type=? ORDER BY id').all(type).map(r=>JSON.parse(r.json));}
  each(type){return this.db.prepare('SELECT json FROM objects WHERE type=? ORDER BY id').iterate(type);}
  // During an import the kinds of flows are kept, because every exchange asks for one.
  flowType(id){
    if(!this.bulk)return this.readFlowType(id);
    let t=this.bulk.get(id);if(t===undefined)this.bulk.set(id,t=this.readFlowType(id)||null);return t||undefined;
  }
  readFlowType(id){const row=this.q.kind.get(id);return row?JSON.parse(row.extra||'{}').flowType:undefined;}
  processType(id){const row=this.db.prepare("SELECT extra FROM objects WHERE type='Process' AND id=?").get(id);return row?JSON.parse(row.extra||'{}').processType:undefined;}
  providers(flow){return this.q.providers.all(flow).map(r=>({id:r.id,name:r.name,...JSON.parse(r.extra||'{}')}));}
  // The document behind a source, such as a paper. It stays in the database file.
  attach(id,file){
    if(!file){this.db.prepare('DELETE FROM files WHERE source=?').run(id);return;}
    this.db.prepare('INSERT INTO files VALUES(?,?,?,?) ON CONFLICT(source) DO UPDATE SET name=excluded.name,size=excluded.size,data=excluded.data').run(id,file.name,file.data.length,file.data);
  }
  attached(id,data=false){return this.db.prepare('SELECT name,size'+(data?',data':'')+' FROM files WHERE source=?').get(id)||null;}
  counts(){return Object.fromEntries(this.db.prepare('SELECT type,COUNT(*) AS n FROM objects GROUP BY type').all().map(r=>[r.type,r.n]));}
  list(type,{query='',limit=100000,offset=0}={}){
    const words=query.trim().split(/\s+/).filter(Boolean).slice(0,8);
    const where=words.map(()=>"AND (name LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\' OR extra LIKE ? ESCAPE '\\' OR id LIKE ? ESCAPE '\\')").join(' ');
    const args=words.flatMap(w=>{const p='%'+w.replace(/[\\%_]/g,'\\$&')+'%';return [p,p,p,p];});
    return this.db.prepare(`SELECT id,name,category,extra FROM objects WHERE type=? ${where} ORDER BY category,name LIMIT ? OFFSET ?`)
      .all(type,...args,limit,offset).map(r=>({id:r.id,name:r.name,category:r.category,...JSON.parse(r.extra||'{}')}));
  }
  count(type,query){return query?.trim()?this.list(type,{query}).length:this.counts()[type]||0;}
  extra(o){
    const pick={};
    if(o['@type']==='Flow'){
      pick.flowType=o.flowType;
      const p=o.flowProperties?.find(p=>p.isRefFlowProperty)||o.flowProperties?.[0];
      const unit=p&&this.referenceUnit(p.flowProperty?.['@id']);
      if(unit)pick.unit=unit.name;
    }
    if(o['@type']==='ImpactCategory')pick.unit=o.refUnit;
    if(o['@type']==='Location')pick.code=o.code;
    if(o['@type']==='Parameter'){pick.value=o.value;pick.formula=o.formula;}
    if(o['@type']==='Process'&&o.processType)pick.processType=o.processType;
    if(o.location){const l=this.get('Location',o.location['@id']);const code=l?.code||l?.name||o.location.code||o.location.name;if(code)pick.location=code;}
    return pick;
  }
  referenceUnit(property){
    const p=property&&this.get('FlowProperty',property),g=p&&this.get('UnitGroup',p.unitGroup?.['@id']);
    return g?.units?.find(u=>u.isRefUnit)||null;
  }
  // Writes one object without history. Everything a person or the assistant edits goes through commit().
  write(o,text){
    const type=o?.['@type'],id=o?.['@id'];
    if(!folders[type]&&!beside[type]||typeof id!=='string'||!id||id.length>128||!/^[\w.:-]+$/.test(id))throw invalid('Object has no valid type or ID');
    this.touch(type+'|'+id);
    this.q.put.run(type,id,String(o.name||id),typeof o.category==='string'?o.category:'',JSON.stringify(this.extra(o)),text||JSON.stringify(o));
    if(type==='Flow')this.bulk?.set(id,o.flowType||null);
    if(type==='Process'){
      this.q.clear.run(id);
      for(const flow of supplies(o,f=>this.flowType(f)))this.q.provide.run(flow,id);
    }
  }
  touch(key){this.touched.add(key);this.desk?.touched.add(key);}
  erase(type,id){this.touch(type+'|'+id);this.q.del.run(type,id);if(type==='Process')this.q.clear.run(id);}
  // Everything fn reads stays as it was at the start, also while the app or an import saves next to it.
  steady(fn){
    this.db.exec('BEGIN');
    try{this.revision;return fn();}finally{this.db.exec('COMMIT');}
  }
  transaction(fn){
    this.db.exec('BEGIN IMMEDIATE');
    try{const value=fn();this.db.exec('COMMIT');return value;}
    catch(e){try{this.db.exec('ROLLBACK');}catch{/* A full disk has ended the transaction already. */}throw e;}
  }
  // writes: [{type,id,object|null}]. One confirmed action is one batch, and one undo step.
  commit(label,actor,writes,{dated=true}={}){
    if(!writes.length)throw invalid('Nothing to save');
    return this.transaction(()=>{
      const batch=+this.db.prepare('INSERT INTO batches(at,label,actor) VALUES(?,?,?)').run(new Date().toISOString(),label,actor).lastInsertRowid;
      const log=this.db.prepare('INSERT INTO changes VALUES(?,?,?,?,?)');
      for(const {type,id,object} of writes){
        const before=this.q.get.get(type,id)?.json??null;
        if(object){if(dated)object.lastChange=new Date().toISOString();this.write(object);}
        else this.erase(type,id);
        log.run(batch,type,id,before,object?JSON.stringify(object):null);
        this.relabel(type,id,before);
      }
      this.bump();
      return batch;
    });
  }
  // Lists show the unit of a flow and the code of a place. They follow when a reference unit or a code changes.
  relabel(type,id,before){
    const old=before&&JSON.parse(before),now=old&&this.get(type,id);
    if(!now)return;
    const main=o=>o.units?.find(u=>u.isRefUnit)?.name,like=(t,v)=>[...this.holding(v,t)];
    const update=rows=>{for(const r of rows){const o=JSON.parse(r.json);this.db.prepare('UPDATE objects SET extra=? WHERE type=? AND id=?').run(JSON.stringify(this.extra(o)),o['@type'],r.id);}};
    if(type==='UnitGroup'&&main(old)!==main(now))for(const p of like('FlowProperty',id))update(like('Flow',p.id));
    if(type==='Location'&&(old.code!==now.code||old.name!==now.name))update(like('Process',id));
  }
  // Completes an object of a batch that was just written, so both count as one change.
  amend(batch,o){this.transaction(()=>{this.write(o);this.db.prepare('UPDATE changes SET after=? WHERE batch=? AND type=? AND id=?').run(JSON.stringify(o),batch,o['@type'],o['@id']);this.bump();});}
  history(limit=100){
    return this.db.prepare('SELECT b.id,b.at,b.label,b.actor,b.undone,COUNT(c.id) AS objects FROM batches b LEFT JOIN changes c ON c.batch=b.id GROUP BY b.id ORDER BY b.id DESC LIMIT ?').all(limit);
  }
  undo(batch){
    return this.transaction(()=>{
      const b=this.db.prepare('SELECT * FROM batches WHERE id=?').get(batch);
      if(!b||b.undone)throw invalid('This change was already undone');
      const list=this.db.prepare('SELECT rowid,* FROM changes WHERE batch=? ORDER BY rowid DESC').all(batch);
      if(!list.length)throw invalid('An import cannot be undone. Use a separate database for trial imports.');
      for(const c of list)if((this.q.get.get(c.type,c.id)?.json??null)!==c.after)
        throw invalid('This object was changed again later. Undo the later change first.');
      for(const c of list)if(c.before)this.write(JSON.parse(c.before));else{this.unused(c.type,c.id,list);this.erase(c.type,c.id);}
      for(const c of list)this.relabel(c.type,c.id,c.after);
      this.db.prepare('UPDATE batches SET undone=1 WHERE id=?').run(batch);
      this.bump();
      return b.label;
    });
  }
  // Everything that names an ID. Looking through the texts here takes a quarter of the time SQLite needs for it.
  *holding(id,type){
    const text='"'+id+'"',q='SELECT type,id,name,json FROM objects';
    for(const r of type?this.db.prepare(q+' WHERE type=?').iterate(type):this.db.prepare(q).iterate())if(r.json.includes(text))yield r;
  }
  usedBy(type,id,limit=20){
    const found=[];
    for(const r of this.holding(id))if(r.id!==id||r.type!==type){found.push({type:r.type,id:r.id,name:r.name});if(found.length>=limit)break;}
    return found;
  }
  unused(type,id,within=[]){
    const users=this.usedBy(type,id,200).filter(u=>!within.some(c=>c.type===u.type&&c.id===u.id));
    if(users.length)throw invalid('Still used by '+users.slice(0,3).map(u=>u.name).join(', ')+(users.length>3?' and '+(users.length<200?'':'at least ')+(users.length-3)+' more':''));
  }
}
