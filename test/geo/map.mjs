// Calculates factors for random places from a random map, here and with openLCA (Geo.java):
// node test/geo/map.mjs <folder> [seed] [GeoJSON file with places], java Geo <folder>, node test/geo/map.mjs <folder> check
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {Store} from '../../src/core/store.mjs';
import {seed} from '../../src/core/sample.mjs';
import {writePackage} from '../../src/core/exchange-zip.mjs';
import {readMap,readPlaces,properties,factors,Shapes} from '../../src/core/geo.mjs';
const [dir,start,file]=process.argv.slice(2);
if(start==='check'){
  const read=n=>new Map(readFileSync(dir+'/'+n,'utf8').split('\n').filter(Boolean).map(l=>{const i=l.lastIndexOf('\t');return [l.slice(0,i),+l.slice(i+1)];})),a=read('ours.tsv'),b=read('theirs.tsv');let worst=0,bad=0;
  // openLCA leaves out what it cannot intersect. Places where that happened are counted, not compared.
  const skip=new Set(JSON.parse(readFileSync(dir+'/mended.json')));let left=0;
  for(const k of new Set([...a.keys(),...b.keys()])){if(skip.has(k.split('\t')[1])){left++;continue;}const x=a.get(k),y=b.get(k),d=Math.abs(x-y)/Math.max(1e-12,Math.abs(y));if(!(d<1e-6)){if(bad++<10)console.log(k,x,y);}else worst=Math.max(worst,d);}
  console.log((b.size-left)+' factors compared, '+left+' of places with faulty shapes left out, '+bad+' differ, largest difference '+worst.toExponential(1));process.exitCode=bad||!b.size?1:0;
}else{
  mkdirSync(dir,{recursive:true});let q=+(start||5);const rnd=()=>(q=q*16807%2147483647)/2147483647,at=(a,b)=>a+rnd()*(b-a);
  // Stars never cross themselves. Some get a hole.
  const star=(x,y,r)=>{const n=5+Math.floor(rnd()*30),ring=k=>{const c=Array.from({length:n},(_,i)=>{const a=2*Math.PI*i/n,s=r*k*at(.5,1);return [x+s*Math.cos(a),y+s*Math.sin(a)];});return [...c,c[0]];};return rnd()<.3?[ring(1),ring(.4).reverse()]:[ring(1)];};
  const shape=(x,y,r)=>{const k=rnd();return k<.6?{type:'Polygon',coordinates:star(x,y,r)}:k<.8?{type:'MultiPolygon',coordinates:[star(x,y,r),star(x+3*r,y,r)]}:k<.9?{type:'LineString',coordinates:Array.from({length:6},()=>[x+at(-r,r),y+at(-r,r)])}:{type:'Point',coordinates:[x,y]};};
  const features=Array.from({length:150},(_,i)=>({type:'Feature',geometry:shape(at(-150,150),at(-65,65),at(2,14)),properties:{'Water-Stress':at(0,100),...(i%4&&{pop:Math.round(at(1,1e6))}),name:'f'+i}}));
  const store=new Store(':memory:');seed(store);
  const places=file?readMap(readFileSync(file,'utf8')).features.map((f,i)=>({...f,properties:{uuid:'place-'+i,name:f.properties.NAME??f.properties.name,code:f.properties.ADM0_A3??f.properties.code}})):Array.from({length:80},(_,i)=>({geometry:shape(at(-150,150),at(-65,65),at(1,20)),properties:{uuid:'place-'+i,name:'place '+i,code:'P'+i}}));
  const r=readPlaces(store,places,'both');store.commit('x','person',r.writes);
  const flow=store.list('Flow')[0]||(()=>{const p=store.all('FlowProperty')[0],o={'@type':'Flow','@id':'fl',name:'water',flowType:'ELEMENTARY_FLOW',flowProperties:[{flowProperty:{'@type':'FlowProperty','@id':p['@id'],name:p.name},isRefFlowProperty:true,conversionFactor:1}]};store.commit('x','person',[{type:'Flow',id:'fl',object:o}]);return {id:'fl'};})();
  const map=readMap(JSON.stringify({type:'FeatureCollection',features})),props=properties(map.features),shapes=new Shapes(),lines=[],here=store.all('Location').filter(l=>l.geometry),formula='2 * water_stress + ln(pop)';
  const s=await shapes.run({task:'shares',features:map.features.map(f=>f.geometry),places:here.map(l=>({id:l['@id'],geometry:l.geometry}))});
  for(const aggregation of ['WEIGHTED_AVERAGE','AVERAGE','MINIMUM','MAXIMUM'])for(const f of factors(map.features,props.map(p=>({...p,aggregation})),[{flow:flow.id,formula}],s.places).factors)lines.push(aggregation+'\t'+(f.place||'')+'\t'+f.value);
  writeFileSync(dir+'/data.zip',await writePackage(store));writeFileSync(dir+'/ours.tsv',lines.join('\n'));
  const bad=new Set([...s.mended,...s.broken]);writeFileSync(dir+'/mended.json',JSON.stringify([...s.faulty.map(f=>f[0]),...s.places.filter(p=>p.hits.some(h=>bad.has(h[0]))).map(p=>p.place)]));
  writeFileSync(dir+'/setup.json',JSON.stringify({setup:{properties:props,bindings:[{flow:{'@type':'Flow','@id':flow.id},formula}]},features:{type:'FeatureCollection',features}}));
  console.log(lines.length+' factors, '+s.places.filter(p=>p.hits.length).length+' of '+s.places.length+' places meet the map, '+s.broken.length+' unusable shapes, faulty places '+JSON.stringify(s.faulty.map(([p,ok])=>[store.get('Location',p).name,ok])));
}
