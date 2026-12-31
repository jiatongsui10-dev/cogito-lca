// Shares a database with every kind of data between this program and openLCA's own team code (olca-git 2.7.1, JGit), in both directions.
// Usage: node test/team/olca.mjs <new folder> <class path with OpenLca, olca-git, olca-core and jgit>
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
import {Store} from '../../src/core/store.mjs';import {readPackage} from '../../src/core/exchange-zip.mjs';import {differences,same,canonical} from '../../src/core/compare.mjs';import {Team} from '../../src/team/team.mjs';
const [dir,classes]=process.argv.slice(2),at=n=>path.join(path.resolve(dir),n);fs.mkdirSync(dir,{recursive:true});assert.equal(fs.readdirSync(dir).length,0,'Give an empty folder');fs.mkdirSync(at('olca'));
const java=(...a)=>{const t=execFileSync('java',['-cp',classes,'OpenLca',at('shared'),at('olca'),...a],{encoding:'utf8',maxBuffer:1e8});console.log(t.trim().replace(/^/gm,'  openLCA: '));return t;},git=(...a)=>execFileSync('git',['--git-dir',at('shared'),...a],{encoding:'utf8'});
execFileSync('node',['--no-warnings',path.join(import.meta.dirname,'../formats/roundtrip.mjs'),at('data')]);
const s=new Store(path.join(at('data'),'databases/a.sqlite')),team=new Team(s,at('repositories'));
const doc=s.list('Source')[0];s.attach(doc.id,{name:'paper 1.pdf',data:Buffer.from('%PDF')});s.bump();
await team.connect({address:at('shared'),name:'Cora',email:'cora@example.org'});await team.commit({items:await team.status(),message:'From Cogito LCA'});await team.push();git('fsck','--strict','--full');
// Everything must be the same in openLCA. Fields that only this program has are left out of the comparison, and the source of an impact method, which openLCA 2.7.1 loses.
const own=new Set(['linking','overrides','cutoffs','layout','evidence','reasons','refUnit','lastInternalId']),strip=v=>Array.isArray(v)?v.map(strip):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([k])=>!own.has(k)).map(([k,x])=>[k,strip(x)])):v;
async function compare(){
  const objects=(await readPackage(fs.readFileSync(at('olca/db.zip')))).objects.filter(o=>o['@type']!=='Parameter'||o.parameterScope==='GLOBAL_SCOPE'),there=new Map(objects.map(o=>[o['@type']+'|'+o['@id'],o]));let equal=0;const bad=[];
  for(const t of Object.keys(s.counts()))for(const o of s.all(t)){const k=t+'|'+o['@id'],x=there.get(k);there.delete(k);const d=x?differences(strip(o),strip(x)).filter(f=>t!=='ImpactMethod'||f.id!=='source'):[{id:'missing'}];if(d.length)bad.push([t+' '+o.name,d.map(f=>f.id+': '+f.a+' -> '+f.b)]);else equal++;}
  for(const o of there.values())bad.push(['only in openLCA: '+o['@type']+' '+o.name]);console.log(equal+' data sets equal, '+bad.length+' differ');for(const b of bad)console.log(' ',JSON.stringify(b));return bad;
}
assert.match(java('get'),/merge SUCCESS\n.*unsaved 0/s);const first=await compare();
// openLCA changes a process, moves a flow and adds an actor. At the same time the process gets another change here.
const sys=s.get('ProductSystem',s.list('ProductSystem')[0].id),p=s.get('Process',sys.refProcess['@id']),flow=s.list('Flow').find(f=>s.usedBy('Flow',f.id).length),before=p.exchanges.find(e=>e.internalId===1).amount;
assert.match(java('edit',p['@id'],flow.id),/push OK/);p.name='Named here';s.commit('Edit','person',[{type:'Process',id:p['@id'],object:p}]);await team.commit({items:await team.status(),message:'Name'});
await team.fetch();const plan=await team.incoming();assert.deepEqual(plan.conflicts,[]);await team.merge({});const q=s.get('Process',p['@id']);assert.equal(q.name,'Named here');assert.equal(q.description,'Edited in openLCA');assert.equal(q.exchanges.find(e=>e.internalId===1).amount,before*2);assert.equal(s.get('Flow',flow.id).category,'Moved');assert.equal(s.list('Actor').find(a=>a.name==='Olga').category,'People: x/y');
assert.equal(canonical(q.exchanges.map(e=>e.evidence||0)),canonical(p.exchanges.map(e=>e.evidence||0)));console.log('unsaved here:',(await team.status()).map(r=>r.type+' '+r.name));
await team.push();git('fsck','--strict','--full');assert.match(java('get'),/merge SUCCESS\n.*unsaved 0/s);const last=await compare();assert.equal(git('log','--format=%an','main').trim().split('\n').length,4);
s.close();process.exitCode=first.length||last.length?1:0;
