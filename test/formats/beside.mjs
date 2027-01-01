// Diagrams, notes and attached files go to openLCA's own places and come back. Usage, after "npm run converter": node test/formats/beside.mjs
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {startServer} from '../../src/server.mjs';import {readDiagram,writeDiagram} from '../../src/files/beside.mjs';
const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-beside-'))}),at='http://127.0.0.1:'+app.port;
const post=async(p,body,h={})=>{const r=await fetch(at+p,{method:'POST',headers:{'X-Key':app.secret,...h},body}),d=await r.json();if(!r.ok)throw Error(d.error);return d;},api=(m,a={})=>post('/api/'+m,JSON.stringify(a));
const wait=async id=>{for(;;){const j=await api('file.view',{id});if(j.state==='failed')throw Error(j.error);if(j.state==='done')return j;await new Promise(f=>setTimeout(f,150));}};
const out=async(format,files)=>{const {id}=await api('file.export',{format,files});await wait(id);return Buffer.from(await(await fetch(at+'/download?id='+id)).arrayBuffer());};
const open=async(data,name,more={})=>{const j=await api('file.start');await post('/file?id='+j.id,data,{'X-Name':name});await api('file.open',{id:j.id,...more});return (await wait(j.id)).result;};
const get=async(type,id)=>(await api('get',{type,id}));
try{
  // openLCA's numbers: the reference process is somewhere, a box without a place and one of another system are ignored, boxes never cover each other.
  const sys={refProcess:{'@id':'r'},processes:['r','a','b','c'].map(id=>({'@id':id}))},d=readDiagram({nodes:[{id:'r',x:900,y:300},{id:'a',x:600,y:300},{id:'b',x:600,y:340},{id:'c',x:2147483647,y:2147483647},{id:'z',x:1,y:1}],'sticky-notes':[{title:'T',content:'C',x:900,y:200}]},sys);
  assert.deepEqual(d.nodes.r,[0,0]);assert.deepEqual(d.shown,['r','a','b']);assert(d.nodes.b[1]-d.nodes.a[1]>=65);assert.equal(d.notes[0].text,'T\nC');assert.equal(readDiagram({},sys),null);assert.equal(readDiagram({nodes:'x'},sys),null);assert.equal(writeDiagram({}),null);
  await api('db.create',{name:'a',content:'demo'});const s=(await api('list',{type:'ProductSystem'}))[0],o=(await get('ProductSystem',s.id)).object,others=(await api('list',{type:'Process'})).map(p=>p.id).filter(id=>id!==o.refProcess['@id']);
  o.layout={nodes:{[others[0]]:[-400,120],[others[1]]:[-400,-90]},notes:[{id:'n',x:30,y:-200,text:'Check 检查\nthe yield'}]};await api('save',{object:o});
  const paper=(await api('save',{object:{'@type':'Source',name:'Paper'}})).object,pdf=Buffer.from('%PDF-1.4 锂\n');await post('/attach?id='+paper['@id'],pdf,{'X-Name':encodeURIComponent('锂 study.pdf')});
  assert.deepEqual(await api('file.attached'),{count:1,size:pdf.length});
  for(const format of ['zolca','jsonld']){
    const data=await out(format,true),zip=await JSZip.loadAsync(data),base=format==='zolca'?'_olca_/':'bin/';
    assert.deepEqual(await zip.file(base+'sources/'+paper['@id']+'/锂 study.pdf').async('nodebuffer'),pdf);const plan=JSON.parse(await zip.file(base+'product_systems/'+s.id+'/layout.json').async('string'));assert.equal(plan.nodes.length,3);assert.equal(plan['sticky-notes'][0].title,'Check 检查');
    const less=await JSZip.loadAsync(await out(format));assert.equal(Object.keys(less.files).some(n=>n.includes('study.pdf')),false);
    await api('db.open',{name:'a'});const r=await open(data,'back-'+format+(format==='zolca'?'.zolca':'.zip'));assert.equal(r.files,1);assert.equal(r.diagrams,1);assert.deepEqual(r.problems,[]);
    const back=await get('Source',paper['@id']);assert.equal(back.file.name,'锂 study.pdf');assert.equal(back.file.size,pdf.length);assert.equal(back.object.externalFile,'锂 study.pdf');
    const l=(await get('ProductSystem',s.id)).object.layout;assert.deepEqual(l.nodes[o.refProcess['@id']],[0,0]);assert.deepEqual(l.nodes[others[0]],[-400,120]);assert.equal(l.notes[0].text,'Check 检查\nthe yield');
    await api('db.open',{name:'a'});
  }
  // A source that names a file which is not there is reported. An import that keeps what is here changes no diagram and no file.
  const data=await out('zolca',true);await api('detach',{id:paper['@id']});await api('save',{object:{...(await get('Source',paper['@id'])).object,externalFile:'lost.pdf'}});
  const r=await open(await out('zolca',false),'lost.zolca');assert.match(r.problems[0][0],/Paper, lost\.pdf/);
  await api('db.open',{name:'a'});const before=JSON.stringify((await get('ProductSystem',s.id)).object);const k=await open(data,'again.zolca',{into:true,mode:'keep'});assert.equal(k.diagrams,0);assert.equal(JSON.stringify((await get('ProductSystem',s.id)).object),before);assert.equal((await get('Source',paper['@id'])).file.size,pdf.length);
  // EcoSpold 1 with the names and units of another list: the amounts follow the factor of the mapping.
  const flow=(await api('list',{type:'Flow'})).find(f=>f.name==='Carbon dioxide, fossil'),line=[flow.id,'11111111-1111-3111-8111-111111111111','1000',flow.name,'','','CO2 of the list','air/low population','','','','','','','kg','','g'].join(';');
  const spold=async flowMap=>{const {id}=await api('file.export',{format:'ecospold1',flowMap});const j=await wait(id),z=await JSZip.loadAsync(Buffer.from(await(await fetch(at+'/download?id='+id)).arrayBuffer()));return {mapped:j.result.mapped,xml:(await Promise.all(Object.values(z.files).filter(f=>f.name.endsWith('.xml')).map(f=>f.async('string')))).join('\n')};};
  // The emission of a process grows with the factor, and the impact factor per unit of flow shrinks with it.
  const amounts=(xml,n)=>[...xml.matchAll(new RegExp('<exchange number="(\\d+)"[^>]*name="'+n+'"[^>]*meanValue="([^"]+)"( uncertaintyType="0"/>)?','g'))].map(m=>[+m[2],!!m[3]]),plain=await spold(),named=await spold(line);
  assert.equal(plain.mapped,undefined);assert.equal(named.mapped.used,1);assert.ok(!named.xml.includes('Carbon dioxide, fossil"')&&named.xml.includes('CO2 of the list'));const was=amounts(plain.xml,'Carbon dioxide, fossil'),now=amounts(named.xml,'CO2 of the list');assert.equal(now.length,9);was.forEach(([v,factor],i)=>assert.ok(Math.abs(now[i][0]/v/(factor?.001:1000)-1)<1e-9));
  await assert.rejects(spold('no mapping'),/no flow mapping/);
  console.log('Diagrams, notes and attached files are kept both ways');
}finally{app.close();}
