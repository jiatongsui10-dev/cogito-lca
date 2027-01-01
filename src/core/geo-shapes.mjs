// Reads {task,features,places} from stdin and writes the answer to stdout. Areas are measured in the equal-area projection of Mollweide.
// Geometry by jsts, the JavaScript version of the library that openLCA uses (JTS).
import 'jsts/org/locationtech/jts/monkey.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
const parts=[];for await(const c of process.stdin)parts.push(c);
const {task,features,places=[]}=JSON.parse(Buffer.concat(parts).toString()),reader=new GeoJSONReader(new GeometryFactory()),writer=new GeoJSONWriter();
const limit=(v,m)=>Math.max(-m,Math.min(m,v))*Math.PI/180,root=Math.SQRT2;
function theta(lat){
  let t=lat;const goal=Math.PI*Math.sin(lat);
  for(let i=0;i<1000;i++){const d=2+2*Math.cos(2*t);if(d===0)return lat;const next=t-(2*t+Math.sin(2*t)-goal)/d;if(Math.abs(t-next)<1e-12)return next;t=next;}
  return t;
}
const project=c=>typeof c[0]==='number'?(t=>[2*root*limit(c[0],180)*Math.cos(t)/Math.PI,root*Math.sin(t)])(theta(limit(c[1],90))):c.map(project);
const flat=g=>g.type==='GeometryCollection'?g.geometries.flatMap(flat):[{type:g.type,coordinates:project(g.coordinates)}];
const read=g=>{try{return reader.read(g);}catch{return null;}};
// An outline that crosses or touches itself makes the overlay fail, and openLCA then leaves the shape out without a word. Here it is
// redrawn first. If more than 1 % of its area would be lost by that, the shape is reported instead of being used.
const valid=s=>{try{return new IsValidOp(s).isValid();}catch{return false;}};
function mend(s){
  if(!/Polygon$/.test(s.getGeometryType()))return null;
  try{let all=null;for(let n=0;n<s.getNumGeometries();n++){const b=s.getGeometryN(n).buffer(0);all=all?all.union(b):b;}return Math.abs(all.getArea()-s.getArea())<=.01*s.getArea()?all:null;}catch{return null;}
}
const size=[g=>g.getNumGeometries(),g=>g.getLength(),g=>g.getArea()];
let last=0;const tell=i=>{const now=Date.now();if(now-last>200){last=now;process.stderr.write('#'+i+'\n');}};
let answer;
if(task==='shares'){
  const wrap=s=>({s,box:s.getEnvelopeInternal()}),map=features.map((g,i)=>({i,parts:g?flat(g).map(read).filter(Boolean).map(wrap):[]}));
  const broken=new Set(),mended=new Set(),faulty=new Map(),fixed=x=>{if(x.ok===undefined)x.ok=valid(x.s);if(!x.ok&&!('better' in x))x.better=mend(x.s);return x.ok?x.s:x.better;};
  answer={places:places.map(({id,geometry},n)=>{
    tell(n);const own=flat(geometry).map(read).filter(Boolean).map(wrap),found=[];let top=0;
    for(const m of map){
      const sum=[0,0,0],add=x=>{if(x.isEmpty())return;const d=x.getDimension();top=Math.max(top,d);sum[d]+=size[d](x);};
      for(const a of m.parts)for(const b of own)if(a.box.intersects(b.box))try{add(a.s.intersection(b.s));}catch{
        const p=fixed(a),q=fixed(b);if(!b.ok)faulty.set(id,!!q);if(!a.ok)(p?mended:broken).add(m.i);
        if(p&&q)try{add(p.intersection(q));}catch{broken.add(m.i);}
      }
      if(sum.some(Boolean))found.push([m.i,sum]);
    }
    const hits=found.map(([i,s])=>[i,s[top]]).filter(h=>h[1]>0),max=Math.max(...hits.map(h=>h[1]));return {place:id,hits:hits.map(([i,v])=>[i,v/max])};
  }),broken:[...broken],mended:[...mended],faulty:[...faulty]};
}else if(task==='check'){
  const by={};features.forEach((g,i)=>{tell(i);const k=g?.type||'',c=by[k]??={valid:0,invalid:0},s=g&&read(g);c[s&&valid(s)?'valid':'invalid']++;});answer={shapes:by};
}else if(task==='repair'){
  // A width of 0 around a crossed outline makes a clean one.
  let repaired=0;answer={features:features.map((g,i)=>{
    tell(i);const s=g&&read(g);if(!s)return g;if(valid(s))return g;
    if(!/Polygon$/.test(g.type))return g;
    const list=[];for(let n=0;n<s.getNumGeometries();n++)try{const b=s.getGeometryN(n).buffer(0);if(!b.isEmpty())list.push(writer.write(b));}catch{}
    const all=list.flatMap(p=>p.type==='Polygon'?[p.coordinates]:p.coordinates);if(!all.length)return g;repaired++;return all.length===1?{type:'Polygon',coordinates:all[0]}:{type:'MultiPolygon',coordinates:all};
  }),repaired};
}
process.stdout.write(JSON.stringify(answer));
