// Makes a database of the size of a large background database and times the usual steps through the service.
// node test/scale.mjs <folder> [processes]. The folder is used again if it holds the database already.
import {existsSync,mkdirSync,statSync} from 'node:fs';import path from 'node:path';
import {Store} from '../src/core/store.mjs';import {seed} from '../src/core/sample.mjs';import {startServer} from '../src/server.mjs';
const dir=process.argv[2],size=+process.argv[3]||25000,file=path.join(dir,'databases','big.sqlite');if(!dir)throw Error('Name a folder');
let state=7;const random=()=>{state=state+0x6d2b79f5|0;let t=Math.imul(state^state>>>15,state|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
const id=(k,i)=>k+'0000000-0000-4000-8000-'+String(i).padStart(12,'0'),took=[],timed=async(name,run)=>{const t=performance.now(),r=await run();took.push([name,Math.round(performance.now()-t)]);console.log(String(took.at(-1)[1]).padStart(8)+' ms  '+name);return r;};
if(!existsSync(file)){
  mkdirSync(path.dirname(file),{recursive:true});const s=new Store(file);seed(s);s.db.exec('PRAGMA synchronous=OFF');
  const mass=s.list('FlowProperty').find(p=>p.name==='Mass').id,u=s.referenceUnit(mass),fp={'@type':'FlowProperty','@id':mass,name:'Mass'},unit={'@type':'Unit','@id':u['@id'],name:'kg'},products=Math.round(size*.6),elementary=4500;
  const word=['steel','copper','electricity','heat','transport','cement','nickel','lithium','wheat','plastic','paper','aluminium','glass','ammonia','diesel','timber'],act=['production','market for','treatment of','processing of','import of'],places=60;
  const flow=(k,i)=>({'@type':'Flow','@id':id(k,i),name:k==='a'?word[i%16]+', grade '+i:'Substance '+i,flowType:k==='a'?'PRODUCT_FLOW':'ELEMENTARY_FLOW'}),process=i=>({'@type':'Process','@id':id('c',i),name:act[i%5]+' '+word[(i%products)%16]+' '+i});
  await timed('make the database',()=>s.transaction(()=>{
    for(let i=0;i<places;i++)s.write({'@type':'Location','@id':id('d',i),name:'Place '+i,code:'P'+i});
    for(let i=0;i<products;i++)s.write({...flow('a',i),category:'Products/'+i%180,flowProperties:[{'@type':'FlowPropertyFactor',flowProperty:fp,conversionFactor:1,isRefFlowProperty:true}]});
    for(let i=0;i<elementary;i++)s.write({...flow('b',i),category:'Emissions/'+['air','water','soil','ground'][i%4],flowProperties:[{'@type':'FlowPropertyFactor',flowProperty:fp,conversionFactor:1,isRefFlowProperty:true}]});
    // A few hundred markets, such as electricity, supply nearly everything, so the whole network hangs together.
    for(let i=0;i<size;i++){
      const n=8+Math.floor(random()*24),m=10+Math.floor(random()*60),ex=[{internalId:1,isQuantitativeReference:true,isInput:false,amount:1,flow:flow('a',i%products)}];
      for(let k=0;k<n;k++){const p=Math.floor(size*(random()<.5?random()**4*.03:random()));ex.push({internalId:ex.length+1,isInput:true,amount:random()*1.5/n,flow:flow('a',p%products),defaultProvider:process(p)});}
      for(let k=0;k<m;k++){const f=Math.floor(elementary*random()**2);ex.push({internalId:ex.length+1,isInput:f%5===0,amount:random()**4,flow:flow('b',f)});}
      s.write({...process(i),category:'Sector '+i%21+'/Class '+i%400,processType:'LCI_RESULT',location:{'@type':'Location','@id':id('d',i%places),name:'Place '+i%places},processDocumentation:{technologyDescription:'Text about the technology. '.repeat(40)},
        exchanges:ex.map(e=>({'@type':'Exchange',...e,unit,flowProperty:fp,uncertainty:{distributionType:'LOG_NORMAL_DISTRIBUTION',geomMean:e.amount||1e-9,geomSd:1.2},dqEntry:'(1;2;3;4;5)',description:'Calculated from the plant data'}))});
    }
    const categories=[];
    for(let c=0;c<25;c++){const o={'@type':'ImpactCategory','@id':id('e',c),name:'Category '+c,refUnit:'pt',impactFactors:[]};for(let i=c;i<elementary;i+=1+c%4)o.impactFactors.push({'@type':'ImpactFactor',flow:flow('b',i),flowProperty:fp,unit,value:random()});s.write(o);categories.push({'@type':'ImpactCategory','@id':o['@id'],name:o.name});}
    s.write({'@type':'ImpactMethod','@id':id('f',1),name:'Method',impactCategories:categories});s.write({'@type':'ProductSystem','@id':id('9',1),name:'System',refProcess:process(size-1),targetAmount:1,linking:'auto',processLinks:[],processes:[]});s.bump();
  }));s.close();
}
const app=await startServer({dir}),api=async(m,a={})=>{const r=await fetch('http://127.0.0.1:'+app.port+'/api/'+m,{method:'POST',headers:{'X-Key':app.secret},body:JSON.stringify(a)}),d=await r.json();if(!r.ok)throw Error(m+': '+d.error);return d;};
const step=(name,m,a)=>timed(name,()=>api(m,a)).catch(e=>{console.log(name+' failed: '+e.message);return null;});
try{
  await step('open','db.open',{name:'big'});await step('list processes','list',{type:'Process'});await step('search two words','list',{type:'Process',query:'market lithium'});
  const target={type:'ProductSystem',id:id('9',1)},a={target,method:id('f',1)},r=await step('first calculation','calculate',a);
  if(r){console.log(r.check,r.warnings.map(w=>w.code+' '+w.count));
    await step('second calculation','calculate',a);const c={result:r.id,category:r.impacts[0].id};await step('contributions','contributions',{...c,limit:20});await step('tree','tree',{...c,path:[0]});await step('graph','graph',{...c,limit:24});}
  // Other questions while a calculation, a copy and a compacting run.
  for(const [name,m,x] of [['calculating','calculate',a],['copying','db.copy',{name:'big',to:'big copy'}],['compacting','db.compact',{name:'big'}]]){
    let busy=true,worst=0,asked=0;const work=step(name,m,x).finally(()=>{busy=false;});
    while(busy){const t=performance.now();await api('list',{type:'Process',query:'market lithium'});worst=Math.max(worst,performance.now()-t);asked++;await new Promise(f=>setTimeout(f,50));}
    await work;console.log('  search while '+name+': '+asked+' times, longest '+Math.round(worst)+' ms');
  }
  await step('delete the copy','db.remove',{name:'big copy'});
  await step('parameters','parameters',{target});await step('get a process','get',{type:'Process',id:id('c',5)});await step('check the system','model.inspect',{id:id('9',1)});
  const p=await api('get',{type:'Process',id:id('c',9)});p.object.exchanges[1].amount*=1.1;await step('save a process','save',{object:p.object});await step('calculation after a change','calculate',a);
  await step('where a flow is used','usage',{type:'Flow',id:id('b',9)});
  await step('open a flow','get',{type:'Flow',id:id('b',9)});
  if(process.argv[4])await step('monte carlo, 10 runs','uncertainty',{...a,category:id('e',0),runs:10});
}finally{app.close();}
console.log('database '+Math.round(statSync(file).size/1e6)+' MB, memory '+Math.round(process.memoryUsage().rss/1e6)+' MB');
