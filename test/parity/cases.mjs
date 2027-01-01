// Compares the three research cases with olca-core: every variant of their projects, every allocation, with and without places.
// 1. node test/parity/cases.mjs <folder>   2. java -cp <classes and libraries> Systems <folder> case-method   3. node test/parity/check.mjs <folder>
import {writeFileSync,mkdirSync} from 'node:fs';
import {Store} from '../../src/core/store.mjs';
import {Engine,allocations} from '../../src/core/engine.mjs';
import {cases} from '../../src/core/cases.mjs';
import {writePackage} from '../../src/core/exchange-zip.mjs';
const dir=process.argv[2],s=new Store(':memory:'),lines=[];mkdirSync(dir,{recursive:true});cases(s);
// Each variant becomes a system of its own, with the changes of the variant as its parameters.
for(const p of s.all('Project'))for(const v of p.variants)s.write({...s.get('ProductSystem',v.productSystem['@id']),'@id':p['@id']+'-'+p.variants.indexOf(v),name:v.name,parameterSets:[{name:'set',isBaseline:true,parameters:v.parameterRedefs}]});
s.bump();const e=new Engine(s);
for(const o of s.all('ProductSystem').filter(o=>o.parameterSets))for(const allocation of allocations.filter(a=>a!=='CAUSAL'))for(const regionalized of [false,true]){
  const r=e.calculate({target:{type:'ProductSystem',id:o['@id']},method:'case-method',allocation,regionalized}),key=[o['@id'],allocation,regionalized];
  for(const i of r.impacts)lines.push([...key,'impact',i.id,i.amount].join('\t'));
  for(const f of r.inventory)lines.push([...key,'flow',f.id,f.input?-f.amount:f.amount].join('\t'));
}
writeFileSync(dir+'/data.zip',await writePackage(s));writeFileSync(dir+'/ours.tsv',lines.join('\n'));console.log(lines.length+' values');
