import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/core/store.mjs';
import {Engine} from '../src/core/engine.mjs';
import {cases} from '../src/core/cases.mjs';
import {run} from '../src/core/projects.mjs';
import {balance} from '../src/core/balance.mjs';

const store=new Store(':memory:');cases(store);const engine=new Engine(store);
const near=(a,b,what,e=2e-4)=>assert.ok(Math.abs(a-b)<=e*Math.abs(b),what+': '+a+' ≠ '+b);
const project=id=>Object.fromEntries(run(store,engine,store.get('Project',id)).variants.map(v=>[v.name,{...v,of:Object.fromEntries(v.impacts.map(i=>[i.id.slice(5),i.amount]))}]));
// The same models once more by hand: plain arithmetic per kg, MJ, kWh, t·km. Each line gives kg CO2 eq and litres of fresh water.
function hand({grid=.56,moisture=.08,ratio=.95,ratioLi=.85,recLi=.88,grade=.012,pond=.5,mass}={}){
  const add=(...l)=>l.reduce((a,[n,x])=>a.map((v,i)=>v+n*x[i]),[0,0]),own=(co2,ch4=0,n2o=0,water=0)=>[co2+29.8*ch4+273*n2o,water];
  const power=add([1/(1-.04),own(grid,.001,8e-6,1.5)]),heat=own(.062,.00018),diesel=add([1,own(.45,.0025)],[.05,power]),lorry=add([.025*.84,diesel],[1,own(.0664)]),ship=add([.0015,diesel],[1,own(.0047)]);
  const soda=add([9.5,heat],[.08,power],[1,own(.42,0,0,6)]),lime=add([4.2,heat],[.03,power],[1,own(.785)]),acid=add([.06,power],[1,own(.05,0,0,12)]),caustic=add([2.4,power],[2,heat],[1,own(0,0,0,9)]),peroxide=add([1.1,power],[14,heat],[1,own(.3)]),sewage=add([.9e-3,power],[1,own(0,0,.0004e-3)]);
  const li=2*6.94/(2*6.94+12.011+3*15.999),oxide=2*6.94/(2*6.94+15.999),share={ni:58.693/262.839,co:58.933/281.102,mn:54.938/169.011},metal=.995*li;
  const ore=.06/(grade*.75),tails=add([.0002,diesel],[.0004,power]);
  const spod=add([ore-1,tails],[.0035*ore*.84,diesel],[.02*ore,power],[1,own(.0035*ore*.84*3.16,0,0,.9*ore)]),conc=metal/(.06*oxide)/.88;
  const works=add([.965,add([conc,spod],[conc*7,ship],[conc*.3,lorry],[1.9,acid],[1.95,soda],[.35,lime],[44,heat],[3.1,power],[1.15*conc*.0004,diesel],[1,own(0,0,0,22)])]);
  const brine=.06/(.0008*pond),ponds=add([mass?1/2.4:.9,add([20*.00015,diesel],[.0009*brine,power],[.03*.84,diesel],[.08,lime])]);
  const plant=add([metal/.06/.85,ponds],[2.05,soda],[.12,lime],[.05,caustic],[9,heat],[1.1,power],[25*.0022,power],[1,own(0,0,0,30)]);
  const ni=add([2.6,power],[16,heat],[.4,acid],[1,own(1.9,0,0,45)]),co=add([4.1,power],[21,heat],[.6,acid],[1,own(2.2,0,0,60)]),mn=add([.5,power],[3,heat],[.6,acid],[1,own(.1,0,0,8)]);
  const kilos={ni:.2*.96/share.ni,co:.08*.95/share.co,mn:.08*.9/share.mn,li:.04*recLi/li};
  const leach=add([1.55,acid],[.32,peroxide],[.48,caustic],[.3,soda],[4,heat],[1.2,power],[1,own(0,0,0,10)],[.42*.05,lime],[.42*.0011,diesel],[.012*3.5,power],[.012*.8,lime],
    [Object.values(kilos).reduce((a,b)=>a+b)*.05,power],[-ratio*kilos.ni,ni],[-ratio*kilos.co,co],[-ratio*kilos.mn,mn],[-ratioLi*kilos.li,works]);
  return {mass:add([1-moisture,leach],[3.2*moisture,heat],[.25,lorry]),lake:add([1,plant],[2.1,lorry]),spod:add([1,works],[.4,lorry]),vapour:(brine-1-1.4-20)*metal/.06/.85*(mass?1/2.4:.9)};
}
test('every variant of the research cases matches a calculation by hand',()=>{
  const p={...project('case-black-mass'),...project('case-routes')};
  for(const [name,set,key] of [['Base case',{},'mass'],['Moisture 20%',{moisture:.2},'mass'],['Lithium recovery 60%',{recLi:.6},'mass'],['Half the credit',{ratio:.5,ratioLi:.5},'mass'],['No credit',{ratio:0,ratioLi:0},'mass'],
    ['Salt lake',{},'lake'],['Salt lake, by mass',{mass:true},'lake'],['Salt lake, pond yield 40%',{pond:.4},'lake'],['Spodumene',{},'spod'],['Spodumene, ore grade 0.9%',{grade:.009},'spod'],['Spodumene, clean power',{grid:.05},'spod']]){
    const h=hand(set),r=p[name];assert.equal(r.status,'valid',name);near(r.of.gwp,h[key][0],name+', climate');near(r.of.water*1000,h[key][1],name+', water');
    if(key==='lake')near(r.of.brine*1000,h.vapour,name+', evaporation');assert.deepEqual(r.warnings.filter(w=>w.code!=='no-factor'),[],name);
  }
  assert.equal(Object.keys(p).length,11);
});
test('the place of the water counts only with regionalised calculation',()=>{
  const s=store.list('ProductSystem',{query:'salt lake'})[0],at=regionalized=>Object.fromEntries(engine.calculate({target:{type:'ProductSystem',id:s.id},method:'case-method',regionalized}).impacts.map(i=>[i.id,i.amount]));
  const off=at(false),on=at(true);near(off['case-scarcity'],off['case-water'],'without places',1e-12);
  // 30 litres are taken at the lake with a weight of 45, the rest in CN with a weight of 2.
  near(on['case-scarcity'],.03*45+(off['case-water']-.03)*2,'with places',1e-9);near(on['case-gwp'],off['case-gwp'],'climate',1e-12);
});
test('the element balances of the cases close, and open when a recovery changes',()=>{
  const of=(query,parameters)=>{const s=store.list('ProductSystem',{query})[0];return balance(engine,{type:'ProductSystem',id:s.id,...(parameters&&{parameters})}).elements;};
  for(const q of ['black mass','salt lake','spodumene'])for(const e of of(q)){assert.equal(e.status,'closed',q+' '+e.element);assert.ok(Math.abs(e.relative)<1e-4);}
  const black=of('black mass');for(const [e,v] of [['Li',.88],['Ni',.96],['Co',.95],['Mn',.9]])near(black.find(x=>x.element===e).recovery,v,e);
  near(of('salt lake')[0].recovery,.5*.85,'lake');near(of('spodumene')[0].recovery,.75*.88,'spodumene');
  const leach=store.list('Process',{query:'Hydrometallurgical'})[0].id;assert.equal(of('black mass',{[leach+'::rec_ni']:.8}).find(e=>e.element==='Ni').status,'open');
});
