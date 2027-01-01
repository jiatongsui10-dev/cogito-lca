import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startServer} from '../src/server.mjs';
import {readMap,properties,factors} from '../src/core/geo.mjs';

const square=(x,y,s)=>({type:'Polygon',coordinates:[[[x,y],[x+s,y],[x+s,y+s],[x,y+s],[x,y]]]});
const feature=(geometry,properties)=>({type:'Feature',geometry,properties}),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' ≠ '+b);
async function setup(t){
  const app=await startServer({dir:mkdtempSync(path.join(tmpdir(),'lca-geo-'))});t.after(()=>app.close());
  const post=async(p,body,headers={})=>{const r=await fetch('http://127.0.0.1:'+app.port+p,{method:'POST',headers:{'X-Key':app.secret,...headers},body}),d=await r.json();if(!r.ok)throw Error(d.error);return d;};
  const api=(m,a={})=>post('/api/'+m,JSON.stringify(a)),map=(o,name='map.geojson')=>post('/map',typeof o==='string'?o:JSON.stringify(o),{'X-Name':name});await api('db.create',{name:'d',content:'demo'});
  return {api,map};
}

test('KML: names, values, holes and several shapes in one place',()=>{
  const ring=(...p)=>'<LinearRing><coordinates>'+p.map(x=>x.join(',')+',0').join(' ')+'</coordinates></LinearRing>',poly=(o,i='')=>'<Polygon><outerBoundaryIs>'+o+'</outerBoundaryIs>'+i+'</Polygon>';
  const o=ring([0,0],[9,0],[9,9],[0,0]),hole='<innerBoundaryIs>'+ring([4,1],[5,1],[5,2],[4,1])+'</innerBoundaryIs>',kml=body=>'<?xml version="1.0"?><!-- <Placemark/> --><kml xmlns="http://www.opengis.net/kml/2.2"><Document>'+body+'</Document></kml>';
  const [a,b]=readMap(kml('<Placemark><name><![CDATA[A & B]]></name><ExtendedData><Data name="cf"><value> 3.5 </value></Data><SchemaData><SimpleData name="code">0A</SimpleData></SchemaData></ExtendedData>'+poly(o,hole+hole)+'</Placemark><Placemark><name>C &lt; D</name><MultiGeometry>'+poly(o)+poly(o)+'</MultiGeometry></Placemark>')).features;
  assert.deepEqual(a.properties,{cf:3.5,code:'0A',name:'A & B'});assert.equal(a.geometry.coordinates.length,3);assert.equal(b.properties.name,'C < D');assert.equal(b.geometry.type,'MultiPolygon');
  for(const bad of ['','{}','<html></html>','[1]','{"type":"Point","coordinates":["x"]}'])assert.throws(()=>readMap(bad),/not a map|no shapes/);
});

test('numbers of a map become parameters, and shapes are combined as chosen',()=>{
  const list=[{geometry:1,properties:{'CF 1':2,'水':1}},{geometry:1,properties:{'CF 1':6}}],p=properties(list),run=way=>factors(list,p.map(x=>({...x,aggregation:way})),[{flow:'f',formula:'cf_1 * 10 + 水'}],[{place:'a',hits:[[0,1],[1,.25]]},{place:'b',hits:[]}]).factors.map(f=>f.value);
  assert.deepEqual(p.map(x=>[x.identifier,x.min,x.max,x.defaultValue]),[['cf_1',2,6,4],['水',1,1,1]]);
  assert.deepEqual(run('WEIGHTED_AVERAGE'),[41,29,41]);assert.deepEqual(run('AVERAGE'),[41,41,41]);assert.deepEqual(run('MINIMUM'),[41,21,41]);assert.deepEqual(run('MAXIMUM'),[41,61,41]);
  assert.throws(()=>factors(list,p,[{flow:'f',formula:'nothing_here'}],[]),/Unknown parameter/);
});

test('places come from a map, and factors for them from another one',async t=>{
  const {api,map}=await setup(t),old=(await api('list',{type:'Location'}))[0],before=(await api('get',{type:'Location',id:old.id})).object;
  const places=await map({type:'FeatureCollection',features:[feature(square(5,0,10),{name:'Between',code:'BT'}),feature(square(100,40,2),{name:'Far away',code:'FA'}),feature({type:'Polygon',coordinates:[[[0,0],[8,0],[8,8],[4,-.02],[0,8],[0,0]]]},{name:'Crossed',code:'CR'}),feature(square(0,0,1),{name:before.name}),feature(square(1,1,1),{x:1}),feature(null,{name:'n'})]});
  assert.deepEqual(await api('map.places',{id:places.id,mode:'new'}),{added:3,updated:0,kept:1,skipped:2});
  const r=await api('map.places',{id:places.id,mode:'both',write:true});assert.equal(r.updated,1);assert.equal((await api('get',{type:'Location',id:old.id})).object.geometry.type,'Polygon');
  const rows=await api('list',{type:'Location'}),id=n=>rows.find(x=>x.name===n).id;near((await api('get',{type:'Location',id:id('Between')})).object.longitude,10);
  assert.equal((await api('map.places',{id:places.id,mode:'both'})).added,0);
  const m=await map({type:'FeatureCollection',features:[feature(square(0,0,10),{cf:2,name:'w'}),feature(square(10,0,10),{cf:4})]}),flow=(await api('list',{type:'Flow'})).find(f=>f.flowType==='ELEMENTARY_FLOW'),flows=[{flow:flow.id,name:flow.name,formula:'2*cf'}];
  assert.equal(m.shapes,2);const get=places=>api('map.factors',{id:m.id,properties:m.properties,flows,places}),v=await get([id('Between'),id('Far away'),id('Crossed')]),of=n=>v.factors.find(f=>f.location?.name===n).value;
  assert.equal(v.factors.find(f=>!f.location).value,6);near(of('Between'),6);assert.equal(of('Far away'),6);assert.equal(v.places.find(p=>p.name==='Far away').hits,0);
  // An outline that crosses itself is redrawn. openLCA would give this place the default value.
  assert.equal(of('Crossed'),4);assert.deepEqual(v.faulty,[{name:'Crossed',ok:true}]);assert.ok(v.factors[0].unit['@id']&&v.factors[0].flowProperty['@id']);
  assert.equal((await api('map.factors',{id:m.id,properties:m.properties,flows,places:'missing',used:[id('Between')]})).places.some(p=>p.name==='Between'),false);
  await assert.rejects(api('map.factors',{id:m.id,properties:m.properties,flows:[{...flows[0],formula:'2*zz'}],places:'missing'}),/Unknown parameter/);await assert.rejects(get(['none']),/has a shape/);
  // Taken over into a category, the factors count in a regionalised calculation, and undoing removes the places again.
  const c=(await api('list',{type:'ImpactCategory'}))[0],o=(await api('get',{type:'ImpactCategory',id:c.id})).object;o.impactFactors=v.factors;const saved=await api('save',{object:o,lastChange:o.lastChange||''});assert.equal(saved.object.impactFactors.length,4);
  const again=await map((await api('map.setup',{id:m.id,properties:m.properties.map(p=>({...p,aggregation:'MAXIMUM',defaultValue:9})),flows:[...flows,{flow:'gone',name:'g',formula:'1'}]})).text);
  assert.deepEqual([again.properties[0].aggregation,again.properties[0].defaultValue,again.flows[0].formula,again.lost],['MAXIMUM',9,'2*cf',1]);
});

test('faulty shapes are found and repaired',async t=>{
  const {api,map}=await setup(t),m=await map({type:'FeatureCollection',features:[feature(square(0,0,5),{}),feature({type:'Polygon',coordinates:[[[0,0],[10,10],[10,0],[0,10],[0,0]]]},{})]});
  assert.deepEqual((await api('map.check',{id:m.id})).shapes.Polygon,{valid:1,invalid:1});assert.equal((await api('map.repair',{id:m.id})).repaired,1);assert.deepEqual((await api('map.check',{id:m.id})).shapes.Polygon,{valid:2,invalid:0});
  const d=await api('map.drawing',{id:m.id});assert.deepEqual(d.bounds,[0,0,10,10]);assert.equal((await api('map.draw',{geometry:square(1,1,1)})).shapes[0].rings[0].length,5);await assert.rejects(api('map.draw',{geometry:{type:'x'}}),/not a shape/);
});
