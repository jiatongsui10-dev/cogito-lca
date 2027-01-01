import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {invalid} from './errors.mjs';
import {scope} from './formula.mjs';
import {newId} from './store.mjs';

// Maps in GeoJSON and KML: shapes of places, and impact factors for places from the numbers of a map. Follows org.openlca.geo of openLCA.
const program=fileURLToPath(new URL('./geo-shapes.mjs',import.meta.url));
const kinds=new Set(['Point','MultiPoint','LineString','MultiLineString','Polygon','MultiPolygon','GeometryCollection']);
const depth={Point:0,MultiPoint:1,LineString:1,MultiLineString:2,Polygon:2,MultiPolygon:3};
const position=p=>Array.isArray(p)&&p.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1]);
const nested=(c,n)=>n?Array.isArray(c)&&c.every(x=>nested(x,n-1)):position(c);

export function geometry(g){
  if(!g||typeof g!=='object'||!kinds.has(g.type))return null;
  if(g.type!=='GeometryCollection'){
    if(!nested(g.coordinates,depth[g.type])||!g.coordinates.length)return null;
    const cut=(c,n)=>n?c.map(x=>cut(x,n-1)):[c[0],c[1]];return {type:g.type,coordinates:cut(g.coordinates,depth[g.type])};
  }
  const parts=(g.geometries||[]).map(geometry).filter(Boolean);if(!parts.length)return null;if(parts.length===1)return parts[0];
  // Shapes of one kind become one shape, as in openLCA.
  for(const k of ['Point','LineString','Polygon'])if(parts.every(p=>p.type===k||p.type==='Multi'+k))return {type:'Multi'+k,coordinates:parts.flatMap(p=>p.type===k?[p.coordinates]:p.coordinates)};
  return {type:'GeometryCollection',geometries:parts};
}
const simple=o=>Object.fromEntries(Object.entries(o||{}).filter(([,v])=>['string','number','boolean'].includes(typeof v)));
function fromJson(o){
  if(o?.type==='FeatureCollection')return (o.features||[]).map(f=>({geometry:geometry(f?.geometry),properties:simple(f?.properties)}));
  if(o?.type==='Feature')return [{geometry:geometry(o.geometry),properties:simple(o.properties)}];
  const g=geometry(o);return g?[{geometry:g,properties:{}}]:[];
}

const entity={lt:'<',gt:'>',amp:'&',quot:'"',apos:"'"};
const plain=s=>s.replace(/&(#x?[\da-f]+|\w+);/gi,(m,e)=>e[0]==='#'?String.fromCodePoint(e[1]==='x'||e[1]==='X'?parseInt(e.slice(2),16):+e.slice(1)):entity[e]??m);
// A small reader for the tags of KML that hold places, names and values.
function fromKml(text){
  const root={name:'',children:[],text:''},stack=[root],tag=/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<(\/?)([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  for(const m of text.matchAll(tag)){
    const at=stack.at(-1);
    if(m[1]!==undefined)at.text+=m[1];else if(m[6]!==undefined)at.text+=plain(m[6]);
    else if(m[3]){
      if(m[2]){if(stack.length>1)stack.pop();continue;}
      const node={name:m[3].replace(/^.*:/,''),children:[],text:'',attribute:plain(/\bname\s*=\s*["']([^"']*)/.exec(m[4])?.[1]||'')};at.children.push(node);if(!m[5])stack.push(node);
    }
  }
  const all=(n,name,list=[])=>{for(const c of n.children){if(c.name===name)list.push(c);else all(c,name,list);}return list;},one=(n,name)=>n.children.find(c=>c.name===name);
  const points=n=>(all(n,'coordinates')[0]?.text||'').trim().split(/\s+/).filter(Boolean).map(p=>p.split(',').map(Number)),ring=(n,name)=>n.children.filter(c=>c.name===name).flatMap(c=>all(c,'LinearRing')).map(points);
  const shape=n=>n.name==='Point'?{type:'Point',coordinates:points(n)[0]}:n.name==='LineString'||n.name==='LinearRing'?{type:'LineString',coordinates:points(n)}
    :n.name==='Polygon'?{type:'Polygon',coordinates:[...ring(n,'outerBoundaryIs').slice(0,1),...ring(n,'innerBoundaryIs')]}:n.name==='MultiGeometry'?{type:'GeometryCollection',geometries:n.children.map(shape).filter(Boolean)}:null;
  return all(root,'Placemark').map(p=>{
    const properties={},value=(k,v)=>{v=v.trim();if(k&&v)properties[k]=/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(v)?+v:v;};
    for(const d of all(p,'Data'))value(d.attribute,one(d,'value')?.text||'');for(const d of all(p,'SimpleData'))value(d.attribute,d.text);
    const name=one(p,'name')?.text.trim();if(name)properties.name=name;
    return {geometry:geometry(p.children.map(shape).find(Boolean)),properties};
  });
}

// Reads a map, or a setup that openLCA saved: {setup:{properties,bindings},features}.
export function readMap(text){
  text=String(text||'').replace(/^\uFEFF/,'');let features,setup=null;
  if(/^\s*</.test(text)){if(!/<(\w+:)?kml\b/i.test(text))throw invalid('This is not a map in GeoJSON or KML');features=fromKml(text);}
  else{
    let o;try{o=JSON.parse(text);}catch{throw invalid('This is not a map in GeoJSON or KML');}
    if(o?.setup&&o.features){setup=o.setup;o=o.features;}features=fromJson(o);
  }
  if(!features.some(f=>f.geometry))throw invalid('This file holds no shapes');
  return {features,setup};
}

// Every property with numbers can be used in formulas. Its average is the value for places that the map does not reach.
export const identifier=name=>{const s=name.replace(/[^\p{L}\p{N}_]/gu,'_').toLowerCase();return /^\p{N}/u.test(s)?'_'+s:s;};
export function properties(features){
  const by=new Map();
  for(const f of features)for(const [name,v] of Object.entries(f.properties)){
    if(typeof v!=='number')continue;const id=identifier(name),p=by.get(id);
    if(!p)by.set(id,{name,identifier:id,min:v,max:v,sum:v,n:1});else{p.min=Math.min(p.min,v);p.max=Math.max(p.max,v);p.sum+=v;p.n++;}
  }
  return [...by.values()].map(({sum,n,...p})=>({...p,defaultValue:sum/n,aggregation:'WEIGHTED_AVERAGE'})).sort((a,b)=>a.name.localeCompare(b.name));
}
function combine(property,values,shares){
  if(!values.length)return property.defaultValue;
  if(property.aggregation==='MINIMUM')return values.reduce((a,b)=>Math.min(a,b));if(property.aggregation==='MAXIMUM')return values.reduce((a,b)=>Math.max(a,b));
  if(property.aggregation==='AVERAGE')return values.reduce((a,b)=>a+b,0)/values.length;
  let sum=0,all=0;values.forEach((v,i)=>{sum+=v*shares[i];all+=shares[i];});return all?sum/all:0;
}
// shares: for each place [[feature, share], …]. Returns one factor per flow without a place and one per flow and place.
export function factors(features,properties,flows,shares){
  const at=values=>scope(properties.map((p,i)=>({name:p.identifier,isInputParameter:true,value:values[i]})),scope([])),evaluate=(s,f)=>{const v=s.evaluate(f.formula);if(!Number.isFinite(v))throw invalid('The formula "'+f.formula+'" gives no number');return v;};
  const plain=at(properties.map(p=>p.defaultValue)),problems=new Map(),list=[],wrong=(f,e)=>{if(!e.statusCode)throw e;const k=e.message;problems.set(k,(problems.get(k)||0)+1);};
  for(const f of flows)try{list.push({flow:f.flow,value:evaluate(plain,f)});}catch(e){if(!/gives no number|by zero/.test(e.message))throw e;wrong(f,e);}
  const places=shares.map(({place,hits})=>{
    const values=properties.map(p=>{const v=[],s=[];for(const [i,share] of hits){const x=features[i].properties[p.name];if(typeof x==='number'){v.push(x);s.push(share);}}return combine(p,v,s);}),here=at(values);
    for(const f of flows)try{list.push({flow:f.flow,place,value:evaluate(here,f)});}catch(e){wrong(f,e);}
    return {place,hits:hits.length,values};
  });
  return {factors:list,places,problems:[...problems]};
}

// Fewer points for drawing. A step of 0.1 degrees is less than a pixel on a map of the world.
export function outline(g,step=.1){
  const line=c=>{const out=[];let last;for(const [i,p] of c.entries()){const q=[Math.round(p[0]/step)*step,Math.round(p[1]/step)*step];if(!last||q[0]!==last[0]||q[1]!==last[1]||(i===c.length-1&&out.length<2)){out.push([+q[0].toFixed(4),+q[1].toFixed(4)]);last=q;}}return out;};
  const T={Point:c=>[c],MultiPoint:c=>c},poly=c=>c.map(r=>line(r)).filter((r,i)=>i===0||r.length>3);
  if(T[g.type])return {points:T[g.type](g.coordinates).map(p=>[p[0],p[1]]),lines:[],rings:[]};
  if(g.type==='GeometryCollection')return g.geometries.map(x=>outline(x,step)).reduce((a,b)=>({points:a.points.concat(b.points),lines:a.lines.concat(b.lines),rings:a.rings.concat(b.rings)}));
  if(/LineString$/.test(g.type))return {points:[],rings:[],lines:(g.type==='LineString'?[g.coordinates]:g.coordinates).map(c=>line(c))};
  return {points:[],lines:[],rings:(g.type==='Polygon'?[g.coordinates]:g.coordinates).flatMap(poly)};
}
export const bounds=g=>{let b=[Infinity,Infinity,-Infinity,-Infinity];const go=c=>{if(typeof c[0]==='number'){b=[Math.min(b[0],c[0]),Math.min(b[1],c[1]),Math.max(b[2],c[0]),Math.max(b[3],c[1])];}else c.forEach(go);};if(g.type==='GeometryCollection')g.geometries.forEach(x=>{const y=bounds(x);b=[Math.min(b[0],y[0]),Math.min(b[1],y[1]),Math.max(b[2],y[2]),Math.max(b[3],y[3])];});else go(g.coordinates);return b;};

// All shapes of a map, drawn as finely as the part of the world they cover needs.
export function drawing(list){
  const b=list.reduce((a,x)=>{const y=bounds(x.geometry);return [Math.min(a[0],y[0]),Math.min(a[1],y[1]),Math.max(a[2],y[2]),Math.max(a[3],y[3])];},[Infinity,Infinity,-Infinity,-Infinity]),step=Math.max(1e-4,Math.max(b[2]-b[0],b[3]-b[1])/1200);
  return {bounds:b,shapes:list.map(({geometry:g,...x})=>({...x,...outline(g,step)}))};
}

// Places from a map. The fields and the order of matching are those of openLCA.
const field=(p,names)=>{for(const n of names){const v=p[n];if(typeof v==='string'&&v.trim())return v.trim();}return null;};
export function readPlaces(store,features,mode='new'){
  if(!['new','update','both'].includes(mode))throw invalid('Unknown way to add places');
  const by=[new Map(),new Map(),new Map()],add=(i,k,o)=>{k=String(k||'').trim().toLowerCase();if(k)by[i].set(k,o);},index=o=>{add(0,o['@id'],o);add(1,o.code,o);add(2,o.name,o);},writes=[],seen=new Set();
  for(const o of store.all('Location'))index(o);
  const r={added:0,updated:0,kept:0,skipped:0};
  for(const {geometry:g,properties:p} of features){
    if(!g){r.skipped++;continue;}
    let old=null;for(const n of ['uuid','refId','code','isotwolettercode','isothreelettercode','name','shortname']){const v=p[n];if(typeof v!=='string'||!v.trim())continue;for(const m of by)if(old=m.get(v.trim().toLowerCase()))break;if(old)break;}
    const where=Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)?{latitude:p.latitude,longitude:p.longitude}:{};
    if(old){
      // A place that has a shape keeps it.
      if(mode==='new'||old.geometry||seen.has(old['@id'])){r.kept++;continue;}
      const o={...old,geometry:g,...where};seen.add(o['@id']);writes.push({type:'Location',id:o['@id'],object:o});r.updated++;continue;
    }
    const code=field(p,['code','isotwolettercode','isothreelettercode','shortname']),name=field(p,['name','shortname'])||code;
    if(!name||mode==='update'){r.skipped++;continue;}
    const folder=field(p,['collection','category']),b=bounds(g),o={'@type':'Location','@id':field(p,['uuid','refId'])||newId(),name,...(code&&{code}),...(folder&&{category:folder[0].toUpperCase()+folder.slice(1)}),version:'01.00.000',latitude:(b[1]+b[3])/2,longitude:(b[0]+b[2])/2,...where,geometry:g};
    index(o);seen.add(o['@id']);writes.push({type:'Location',id:o['@id'],object:o});r.added++;
  }
  return {...r,writes};
}

// The geometry itself runs in a process of its own, so the window stays free and a long calculation can be stopped.
export class Shapes{
  run(task){
    if(this.child)throw invalid('Wait until the current map calculation has finished, or stop it');
    return new Promise((resolve,reject)=>{
      const child=this.child=spawn(process.execPath,['--no-warnings','--max-old-space-size=4096',program],{env:{...process.env,...(process.versions.electron&&{ELECTRON_RUN_AS_NODE:'1'})},stdio:['pipe','pipe','pipe'],windowsHide:true}),out=[];let error='';
      this.progress={done:0,total:task.places?.length||task.features.length};const end=()=>{if(this.child===child)this.child=this.progress=null;};
      child.stdout.on('data',d=>out.push(d));child.stdin.on('error',()=>{});
      child.stderr.setEncoding('utf8').on('data',d=>{const n=[...d.matchAll(/^#(\d+)$/gm)].at(-1);if(n&&this.child===child)this.progress.done=+n[1];else if(!n)error=(error+d).slice(-2000);});
      child.on('error',e=>{end();reject(e);});
      child.on('close',()=>{end();try{resolve(JSON.parse(Buffer.concat(out).toString()));}catch{reject(invalid(child.killed?'Stopped':'The map calculation failed: '+(error.trim().split('\n').find(l=>/Error/.test(l))||'no answer')));}});
      child.stdin.end(JSON.stringify(task));
    });
  }
  stop(){this.child?.kill('SIGKILL');}
}
