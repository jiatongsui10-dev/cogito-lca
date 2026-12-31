import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';import {fileURLToPath} from 'node:url';
import http from 'node:http';
import {execFileSync,spawn} from 'node:child_process';
import {Store} from '../src/core/store.mjs';
import {order} from '../src/core/exchange-zip.mjs';
import {demo} from '../src/core/sample.mjs';
import {combine,differences,same,compareStores,takeOver} from '../src/core/compare.mjs';
import {Team,encode,decode} from '../src/team/team.mjs';

const ref=(type,id,name=id)=>({'@type':type,'@id':id,name});
const ex=(n,flow,amount,x={})=>({internalId:n,flow:ref('Flow',flow),amount,isInput:true,...x});
const process=(...exchanges)=>({'@type':'Process','@id':'p',name:'P',description:'d',exchanges});

test('changes of two people are combined field by field',()=>{
  const base=process(ex(1,'a',1),ex(2,'b',2)),mine=process(ex(1,'a',5),ex(2,'b',2)),theirs={...process(ex(2,'b',3),ex(1,'a',1),ex(3,'c',4)),description:'new'};
  const r=combine(base,mine,theirs);assert.deepEqual(r.open,[]);assert.deepEqual(r.object.exchanges.map(e=>[e.flow['@id'],e.amount]),[['a',5],['b',3],['c',4]]);assert.equal(r.object.description,'new');
  // Both changed the same amount: listed, and decided by choice.
  const both=combine(base,mine,process(ex(1,'a',7),ex(2,'b',2)));assert.equal(both.open.length,1);assert.deepEqual([both.open[0].id,both.open[0].base,both.open[0].mine,both.open[0].theirs],['exchanges/#1/amount','1','5','7']);
  assert.equal(combine(base,mine,process(ex(1,'a',7),ex(2,'b',2)),()=>'theirs').object.exchanges[0].amount,7);
  // One deleted a row, the other changed it. A row deleted by one side only disappears.
  assert.equal(combine(base,mine,process(ex(2,'b',2))).open.length,1);assert.equal(combine(base,process(ex(1,'a',1)),base).object.exchanges.length,1);
  // Without a common version every difference is a question.
  assert.equal(combine(null,mine,theirs).open.length,differences(mine,theirs).length);
});
test('the order of rows, new names of references and empty fields are no differences',()=>{
  const a=process(ex(1,'a',1),ex(2,'b',2)),b={...process(ex(2,'b',2,{description:'',isAvoidedProduct:false}),ex(1,'a',1,{flow:ref('Flow','a','Renamed')})),lastChange:'2020',version:'2',tags:[]};
  assert.ok(same(a,b));assert.deepEqual(differences(a,b),[]);assert.deepEqual(differences(a,process(ex(1,'a',1))).map(d=>[d.id,d.b]),[['exchanges/#2','']]);
});
test('folder names of a repository',()=>{for(const s of ['a/b','C: x?/ü*','.hid/end.','a.b/%'])assert.equal(decode(encode(s)),s);assert.equal(encode('a: b/.x'),'a%3A b/%2Ex');});

async function pair(t,address){
  const dir=mkdtempSync(path.join(tmpdir(),'lca-team-')),made=[];t.after(()=>{for(const s of made)s.close();rmSync(dir,{recursive:true,force:true});});
  const person=async(name,fill)=>{const s=new Store(path.join(dir,name+'.sqlite'));made.push(s);fill?.(s);const team=new Team(s,path.join(dir,'repositories'));await team.connect({address:address||path.join(dir,'shared'),name,email:name.toLowerCase()+'@example.org'});
    const edit=(type,id,change)=>{const o=s.need(type,id);change(o);s.commit('Edit','person',[{type,id,object:o}]);},send=async message=>{const c=await team.commit({items:await team.status(),message});await team.push();return c;},get=async choices=>{await team.fetch();return team.merge({choices});};
    return {s,team,edit,send,get,names:async()=>(await team.status()).map(r=>r.state+' '+r.name)};};
  return {dir,person,made};
}
async function work(t,address,shared){
  const {dir,person}=await pair(t,address),git=(...a)=>execFileSync('git',['--git-dir',shared||path.join(dir,'shared'),...a],{encoding:'utf8'});
  const ann=await person('Ann',demo),n=(await ann.team.status()).length;assert.ok(n>30);
  const source={'@type':'Source','@id':'src',name:'Paper',category:'Papers: 2024'};ann.s.commit('x','person',[{type:'Source',id:'src',object:source}]);ann.s.attach('src',{name:'a: b.pdf',data:Buffer.from('content')});ann.s.bump();
  await ann.send('First version');assert.deepEqual(await ann.names(),[]);assert.equal(git('log','--format=%an %s','main').trim(),'Ann First version');git('fsck','--strict','--full');
  assert.ok(git('ls-tree','-r','--name-only','main').includes('SOURCE/Papers%3A 2024/src_bin/a%3A b.pdf'));assert.equal(git('ls-tree','-r','--name-only','main').trim().split('\n').length,n+3);
  // A second person gets everything, with the file, and nothing counts as changed.
  const ben=await person('Ben');const first=await ben.get();assert.equal(first.count,n+1);assert.deepEqual(first.missing,[]);assert.deepEqual(await ben.names(),[]);assert.equal(Buffer.from(ben.s.attached('src',true).data).toString(),'content');
  const flows=ann.s.list('Flow'),procs=ann.s.list('Process').map(p=>p.id),[p1,p2]=procs;
  // Different fields of one process, and one new, one moved and one deleted data set.
  ann.edit('Process',p1,o=>{o.exchanges[0].amount=12;o.category='New/Place';});ann.s.commit('x','person',[{type:'Actor',id:'who',object:{'@type':'Actor','@id':'who',name:'Who'}},{type:'Source',id:'src',object:null}]);await ann.send('Ann edits');
  ben.edit('Process',p1,o=>{o.description='Ben was here';});await ben.team.commit({items:await ben.team.status(),message:'Ben edits'});ben.edit('Process',p2,o=>{o.description='not saved yet';});
  await assert.rejects(ben.team.push(),/in the meantime/);
  const got=await ben.get();assert.equal(got.count,3);const p=ben.s.get('Process',p1);assert.equal(p.exchanges[0].amount,12);assert.equal(p.description,'Ben was here');assert.equal(p.category,'New/Place');assert.equal(ben.s.get('Source','src'),null);assert.ok(ben.s.get('Actor','who'));
  assert.deepEqual(await ben.names(),['changed '+ben.s.get('Process',p2).name]);await ben.team.push();git('fsck','--strict','--full');assert.equal(git('log','-1','--format=%P','main').trim().split(' ').length,2);
  await ann.get();assert.equal(ann.s.get('Process',p1).description,'Ben was here');assert.notEqual(ann.s.get('Process',p2).description,'not saved yet');
  // The same field: nothing is written until someone decides.
  await ben.send('Ben saves the rest');ann.edit('Process',p2,o=>{o.description='Ann says';o.name='Other name';});await ann.team.fetch();const plan=await ann.team.incoming();
  assert.equal(plan.conflicts.length,1);assert.deepEqual(plan.conflicts[0].fields.map(f=>[f.id,f.mine,f.theirs]),[['description','Ann says','not saved yet']]);await assert.rejects(ann.team.merge({}),/Decide first/);
  await ann.team.merge({choices:{['Process|'+p2]:{fields:{description:'theirs'}}}});assert.equal(ann.s.get('Process',p2).description,'not saved yet');assert.equal(ann.s.get('Process',p2).name,'Other name');
  assert.deepEqual(await ann.names(),['changed Other name']);await ann.send('Name');
  // Deleted there, still needed here.
  await ben.get();const used=flows.find(f=>ben.s.usedBy('Flow',f.id).length);
  ben.s.commit('x','person',[{type:'Actor',id:'who',object:null}]);await ben.send('Without Who');ann.edit('Process',p1,o=>{o.processDocumentation={...o.processDocumentation,dataGenerator:ref('Actor','who','Who')};});await ann.team.commit({items:await ann.team.status(),message:'Uses Who'});
  await ann.team.fetch();assert.deepEqual((await ann.team.incoming()).kept.map(k=>k.name),['Who']);await ann.team.merge({});assert.ok(ann.s.get('Actor','who'));await ann.team.push();const back=await ben.get();assert.deepEqual(back.missing,[]);assert.ok(ben.s.get('Actor','who'));
  assert.ok(used);assert.deepEqual(await ann.names(),[]);assert.deepEqual(await ben.names(),[]);assert.equal(compareStores(ann.s,ben.s).rows.length,0);
  // Look at a version, and go back to it.
  const log=await ann.team.history();assert.ok(log.every(c=>c.state==='shared'));const old=log.at(-1);assert.equal(old.message,'First version');
  const v=await ann.team.version(log.find(c=>c.message==='Ann edits').id);assert.deepEqual(v.rows.map(r=>r.state).sort(),['changed','deleted','new']);
  await ann.team.restore({commit:old.id});assert.equal(ann.s.get('Process',p1).description===p.description,false);assert.ok(ann.s.attached('src'));assert.ok(!ann.s.get('Actor','who'));await ann.team.restore({});assert.deepEqual(await ann.names(),[]);assert.equal(ann.s.get('Process',p1).description,'Ben was here');
  git('fsck','--strict','--full');return {ann,ben,git};
}
test('two people share a folder',async t=>{const {ann}=await work(t);ann.team.disconnect();assert.equal((await ann.team.overview()).connected,false);});

test('a database that already holds the data asks only about real differences',async t=>{
  const {person}=await pair(t),ann=await person('Ann',demo);await ann.send('First');const ben=await person('Ben',s=>{for(const t of order)for(const o of ann.s.all(t))s.write(o);}),p=ben.s.list('Process')[0].id;
  assert.equal((await ben.team.status()).length,(await ann.team.entries(await ann.team.repo.ref('refs/heads/main'))).size);ben.edit('Process',p,o=>{o.description='x';});
  await ben.team.fetch();const plan=await ben.team.incoming();assert.equal(plan.conflicts.length,1);assert.equal(plan.writes.length,0);await ben.team.merge({choices:{['Process|'+p]:{keep:'mine'}}});assert.deepEqual((await ben.names()).length,1);
});
test('data sets left out, and what others would miss',async t=>{
  const {person}=await pair(t),ann=await person('Ann',demo),rows=await ann.team.status(),p=rows.find(r=>r.type==='Process');
  await ann.team.withhold(rows.filter(r=>r.type==='Flow'),true);const need=await ann.team.needs([p]);assert.ok(need.some(r=>r.type==='Flow'&&r.withheld));assert.ok(need.every(r=>r.type!=='Process'||r.id!==p.id));
  await ann.team.commit({items:[p],message:'One'});await ann.team.push();const ben=await person('Ben');const r=await ben.get();assert.equal(r.count,1);assert.ok(r.missing.length>0);
});
test('one database takes data sets from another, with what they need',t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'lca-take-')),a=new Store(path.join(dir,'a')),b=new Store(path.join(dir,'b'));t.after(()=>{a.close();b.close();rmSync(dir,{recursive:true,force:true});});demo(b);
  const all=compareStores(a,b);assert.equal(all.equal,0);assert.ok(all.rows.every(r=>r.state==='there'));const p=all.rows.find(r=>r.type==='Process'),r=takeOver(a,b,[p]);assert.ok(r.extra>3);a.commit('t','person',r.writes);
  const o=a.get('Process',p.id);o.description='mine';o.exchanges[0].amount=99;a.commit('e','person',[{type:'Process',id:p.id,object:o}]);const d=compareStores(a,b).rows.find(x=>x.state==='different');assert.equal(d.id,p.id);
  const f=differences(a.get('Process',p.id),b.get('Process',p.id)).find(x=>x.id.endsWith('/amount'));a.commit('t','person',takeOver(a,b,[{...d,fields:[f.id]}]).writes);const n=a.get('Process',p.id);assert.equal(n.description,'mine');assert.notEqual(n.exchanges[0].amount,99);
});
// Git's own server program behind a password, as a stand-in for the Collaboration Server, GitLab and others.
test('two people share a server',async t=>{
  const root=mkdtempSync(path.join(tmpdir(),'lca-git-')),shared=path.join(root,'team.git');execFileSync('git',['init','-q','--bare','-b','main',shared]);execFileSync('git',['--git-dir',shared,'config','http.receivepack','true']);execFileSync('git',['--git-dir',shared,'config','receive.fsckObjects','true']);
  const server=http.createServer((q,r)=>{
    if(q.headers.authorization!=='Basic '+Buffer.from('ann:s3cret').toString('base64')){r.writeHead(401,{'WWW-Authenticate':'Basic realm="x"'});return r.end();}
    const u=new URL(q.url,'http://x'),p=spawn('git',['http-backend'],{env:{PATH:globalThis.process.env.PATH,GIT_PROJECT_ROOT:root,GIT_HTTP_EXPORT_ALL:'1',PATH_INFO:u.pathname,QUERY_STRING:u.search.slice(1),REQUEST_METHOD:q.method,CONTENT_TYPE:q.headers['content-type']||'',REMOTE_USER:'ann',REMOTE_ADDR:'x',...(q.headers['content-encoding']&&{HTTP_CONTENT_ENCODING:q.headers['content-encoding']})}}),out=[];
    q.pipe(p.stdin);p.stdout.on('data',d=>out.push(d));p.on('close',()=>{const b=Buffer.concat(out),i=b.indexOf('\r\n\r\n'),h=Object.fromEntries(b.toString('latin1',0,i).split('\r\n').map(l=>l.split(/: (.*)/s))),s=+(h.Status||'200').slice(0,3);delete h.Status;r.writeHead(s,h);r.end(b.subarray(i+4));});
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.close();rmSync(root,{recursive:true,force:true});});const address='http://127.0.0.1:'+server.address().port;
  const connect=Team.prototype.connect;t.mock.method(Team.prototype,'connect',async function(a){const r=await connect.call(this,a);await assert.rejects(this.fetch(),e=>e.signIn&&/asks for/.test(e.message));this.signIn({user:'ann',password:'no'});await assert.rejects(this.fetch(),/did not accept/);this.signIn({user:'ann',password:'s3cret'});await this.fetch();return r;});
  const {ann}=await work(t,address+'/team.git',shared);assert.ok(!JSON.stringify(ann.team.link).includes('s3cret'));
  const other=new Team(ann.s,ann.team.dir);ann.team.disconnect();t.mock.restoreAll();await other.connect({address:address+'/none.git',name:'x'});other.signIn({user:'ann',password:'s3cret'});await assert.rejects(other.fetch(),/no repository/);
});
test('addresses that cannot be used',async t=>{
  const {dir,person,made}=await pair(t);await assert.rejects(person('A').then(p=>p.team.connect({address:'x',name:'y'})),/already connected/);const s=new Store(path.join(dir,'z')),team=new Team(s,path.join(dir,'q'));made.push(s);
  for(const [address,error] of [['https://a:b@x.org/r',/password/],['git@github.com:a/b',/https/],['relative/folder',/full path/],['/nowhere/at/all',/cannot be reached/],[path.dirname(fileURLToPath(import.meta.url)),/other files/]])await assert.rejects(team.connect({address,name:'n'}),error);
  await assert.rejects(team.connect({address:dir+'/n',name:' '}),/name/);
});
