import {plan} from './operations.mjs';
import {seed} from './sample.mjs';
import {shares} from './balance.mjs';

// Three research cases for learning and testing. The chain of steps is typical, every number is invented. Only the GWP100 factors are real (IPCC AR6, WG1 Table 7.15).
const made='All numbers are invented. ';
const row=(flow,amount,unit,more={})=>({flow,amount,unit,source:'estimate',...more}),inp=(flow,amount,unit,more)=>row(flow,amount,unit,{input:true,...more});
const formula=(flow,text,unit,more)=>row(flow,1,unit,{formula:text,...more}),take=(flow,text,unit,more)=>formula(flow,text,unit,{input:true,...more});
const flow=(key,name,flowType,category,property='Mass',description)=>({op:'create_flow',key,name,flowType,category:(flowType==='elementary'?'Elementary flows/':'')+category,property,...(description&&{description})});
const param=(name,value,description)=>({name,value,description,source:'estimate'});
const process=(key,name,category,location,reference,exchanges,parameters=[],description='')=>({op:'create_process',key,name,category,location,reference,exchanges,parameters,description:made+description});
const salts={ni:['Nickel sulfate hexahydrate','NiSO4·6H2O','Ni'],co:['Cobalt sulfate heptahydrate','CoSO4·7H2O','Co'],mn:['Manganese sulfate monohydrate','MnSO4·H2O','Mn'],li:['Lithium carbonate, 99.5%','Li2CO3','Li']};
const share=k=>+shares(salts[k][1])[salts[k][2]].toFixed(5);
// What is known about the feed, the brine and the ore. The balances below follow from it.
const mass={li:.04,ni:.2,co:.08,mn:.08},recovery={li:.88,ni:.96,co:.95,mn:.9},residue=.42,effluent=12,lost=.0012;
const brine={li:.0008,yield:.5,conc:.06,salts:20,potash:1.4},plant={yield:.85,liquor:25},ore={grade:.012,yield:.75,conc:.06},works={yield:.88,residue:1.15};
const oxide=2*6.94/(2*6.94+15.999),pure=share('li')*.995,concOf=p=>pure/(ore.conc*oxide)/p;

export function cases(store){
  seed(store);
  const paper={'@type':'Source','@id':'case-notes',name:'Invented plant notes',version:'01.00.000',category:'Research cases',textReference:'Made up for the research cases of Cogito LCA. It shows how a value keeps its page, its original unit and its conversion.'};
  const ops=[
    flow('co2','Carbon dioxide, fossil','elementary','Emission to air/unspecified'),flow('ch4','Methane, fossil','elementary','Emission to air/unspecified'),flow('n2o','Dinitrogen monoxide','elementary','Emission to air/unspecified'),
    flow('vapour','Water vapour','elementary','Emission to air/unspecified','Mass','Water that evaporates, from wet material and from brine. It is not fresh water, so it has its own indicator.'),
    flow('river','Water, river','elementary','Resource/in water','Volume'),flow('ground','Water, ground','elementary','Resource/in water','Volume'),
    flow('raw_brine','Brine, lithium-bearing','elementary','Resource/in water'),flow('ore','Spodumene ore','elementary','Resource/in ground'),
    flow('power','Electricity, medium voltage','product','Energy','Energy'),flow('heat','Heat, natural gas','product','Energy','Energy'),
    flow('lorry','Transport, lorry','product','Transport','Goods transport (mass*distance)'),flow('ship','Transport, bulk ship','product','Transport','Goods transport (mass*distance)'),
    flow('soda','Soda ash','product','Chemicals'),flow('lime','Quicklime','product','Chemicals'),flow('acid','Sulfuric acid','product','Chemicals'),flow('caustic','Sodium hydroxide','product','Chemicals'),flow('peroxide','Hydrogen peroxide','product','Chemicals'),
    flow('sewage','Process wastewater','waste','Waste','Volume'),
    process('p_power','Electricity, grid mix','Background/Energy','CN',row('$power',1,'kWh'),[inp('$power',.04,'kWh',{description:'Grid losses'}),formula('$co2','grid_co2','kg'),row('$ch4',1,'g'),row('$n2o',8,'mg'),inp('$river',1.5,'l')],[],'The CO2 per kWh is the global parameter grid_co2.'),
    process('p_heat','Heat, gas boiler','Background/Energy','CN',row('$heat',1,'MJ'),[row('$co2',.062,'kg'),row('$ch4',.18,'g')]),
    process('p_diesel','Diesel, at the refinery','Background/Energy','CN',row('case-diesel',1,'kg'),[row('$co2',.45,'kg'),row('$ch4',2.5,'g'),inp('$power',.05,'kWh')]),
    process('p_lorry','Transport, lorry 28 t','Background/Transport','CN',row('$lorry',1,'t*km'),[inp('case-diesel',.025,'l'),row('$co2',.0664,'kg')]),
    process('p_ship','Transport, bulk ship','Background/Transport','CN',row('$ship',1,'t*km'),[inp('case-diesel',.0015,'kg'),row('$co2',.0047,'kg')]),
    process('p_soda','Soda ash production','Background/Chemicals','CN',row('$soda',1,'kg'),[inp('$heat',9.5,'MJ'),inp('$power',.08,'kWh'),row('$co2',.42,'kg'),inp('$river',6,'l')]),
    process('p_lime','Quicklime production','Background/Chemicals','CN',row('$lime',1,'kg'),[inp('$heat',4.2,'MJ'),inp('$power',.03,'kWh'),row('$co2',.785,'kg')]),
    process('p_acid','Sulfuric acid production','Background/Chemicals','CN',row('$acid',1,'kg'),[inp('$power',.06,'kWh'),row('$co2',.05,'kg'),inp('$river',12,'l')]),
    process('p_caustic','Sodium hydroxide production','Background/Chemicals','CN',row('$caustic',1,'kg'),[inp('$power',2.4,'kWh'),inp('$heat',2,'MJ'),inp('$river',9,'l')]),
    process('p_peroxide','Hydrogen peroxide production','Background/Chemicals','CN',row('$peroxide',1,'kg'),[inp('$power',1.1,'kWh'),inp('$heat',14,'MJ'),row('$co2',.3,'kg')]),
    process('p_sewage','Wastewater treatment','Background/Waste','CN',row('$sewage',1,'m3'),[inp('$power',.9,'kWh'),row('$n2o',.4,'g')]),
    // Case 1. The feed arrives wet, its analysis is for the dry mass.
    flow('wet','Black mass, as received','waste','Black mass','Mass','8% moisture. The contents are given for the dry mass.'),flow('dry','Black mass, dry','waste','Black mass'),flow('cake','Leaching residue','waste','Black mass'),flow('liquor','Treated leaching wastewater','waste','Black mass','Volume'),
    ...Object.entries(salts).flatMap(([k,[name]])=>[flow(k,name,'product','Battery chemicals'),flow('r_'+k,'Recovered '+name.toLowerCase().replace(', 99.5%',''),'waste','Black mass','Mass','Leaves the plant to replace a primary salt. The process that takes it over holds the replacement ratio.')]),
    process('p_ni','Nickel sulfate, primary','Background/Battery chemicals','CN',row('$ni',1,'kg'),[inp('$power',2.6,'kWh'),inp('$heat',16,'MJ'),inp('$acid',.4,'kg'),row('$co2',1.9,'kg'),inp('$river',45,'l')]),
    process('p_co','Cobalt sulfate, primary','Background/Battery chemicals','CN',row('$co',1,'kg'),[inp('$power',4.1,'kWh'),inp('$heat',21,'MJ'),inp('$acid',.6,'kg'),row('$co2',2.2,'kg'),inp('$river',60,'l')]),
    process('p_mn','Manganese sulfate, primary','Background/Battery chemicals','CN',row('$mn',1,'kg'),[inp('$power',.5,'kWh'),inp('$heat',3,'MJ'),inp('$acid',.6,'kg'),row('$co2',.1,'kg'),inp('$river',8,'l')]),
    // Case 2. Ponds give a concentrate and potash, so they need an allocation.
    flow('conc','Lithium brine concentrate, 6% Li','product','Salt lake'),flow('potash','Potassium chloride','product','Salt lake'),flow('salts','Pond salts','waste','Salt lake'),flow('mother','Spent mother liquor','waste','Salt lake','Volume'),
    process('p_salts','Pond salts, stored on site','Salt lake','Salt lake region',row('$salts',1,'kg'),[inp('case-diesel',.15,'g')]),
    process('p_mother','Spent mother liquor, treatment','Salt lake','Salt lake region',row('$mother',1,'m3'),[inp('$power',2.2,'kWh')]),
    process('p_ponds','Brine pumping and solar ponds','Salt lake','Salt lake region',row('$conc',1,'kg'),[
      take('$raw_brine','brine','kg',{description:'Lithium in the concentrate divided by the content of the brine and the yield of the ponds'}),formula('$vapour','brine - 1 - potash - salts','kg',{description:'What is left of the brine'}),
      formula('$potash','potash','kg'),formula('$salts','salts','kg'),take('$power','0.0009 * brine','kWh'),inp('case-diesel',.03,'l'),inp('$lime',.08,'kg')],
      [param('li_brine',brine.li,'kg lithium per kg brine'),param('pond_yield',brine.yield,'Share of the lithium that reaches the concentrate'),param('potash',brine.potash,'kg potassium chloride per kg concentrate'),param('salts',brine.salts,'kg salts per kg concentrate'),{name:'brine',formula:brine.conc+' / (li_brine * pond_yield)',description:'kg brine per kg concentrate'}],
      'Allocated between the concentrate and potassium chloride by value (default) or by mass.'),
    process('p_brine','Lithium carbonate from brine, at the plant','Salt lake','Salt lake region',row('$li',1,'kg'),[
      take('$conc','purity * '+share('li')+' / '+brine.conc+' / plant_yield','kg'),inp('$soda',2.05,'kg'),inp('$lime',.12,'kg'),inp('$caustic',.05,'kg'),inp('$heat',9,'MJ'),inp('$power',1.1,'kWh'),
      inp('$ground',30,'l',{description:'Wash and process water. Evaporated brine is counted in the ponds.',evidence:{source_id:'case-notes',page:3,table:'2',quote:'Fresh water: 30 m³ per tonne of product',original:{amount:30,unit:'m3/t',factor:1,note:'m³ per tonne equals litres per kg'}}}),row('$mother',plant.liquor,'l')],
      [param('purity',.995,'Share of Li2CO3 in the product'),param('plant_yield',plant.yield,'Share of the lithium that reaches the product')],'Precipitation with soda ash, washing and drying.'),
    // Case 3. Ore grade, yields, distances and the units of ore, diesel and transport.
    flow('spod','Spodumene concentrate, 6% Li2O','product','Spodumene'),flow('tails','Tailings','waste','Spodumene'),flow('slag','Leached spodumene residue','waste','Spodumene'),flow('glauber','Sodium sulfate','product','Spodumene'),
    process('p_tails','Tailings storage','Spodumene','Mine region',row('$tails',1,'kg'),[inp('case-diesel',.2,'g'),inp('$power',.0004,'kWh')]),
    process('p_slag','Leached residue, landfill','Spodumene','Works region',row('$slag',1,'kg'),[inp('case-diesel',.4,'g')]),
    process('p_mine','Mining and concentration of spodumene','Spodumene','Mine region',row('$spod',1,'kg'),[
      take('$ore','ore','kg'),formula('$tails','ore - 1','kg'),take('case-diesel','0.0035 * ore','l'),take('$power','0.02 * ore','kWh'),take('$ground','0.9 * ore','l'),formula('$co2','0.0035 * ore * 0.84 * 3.16','kg',{description:'Diesel burnt in the mine: litres × kg per litre × kg CO2 per kg'})],
      [param('ore_grade',ore.grade,'kg Li2O per kg ore'),param('mine_yield',ore.yield,'Share of the lithium that reaches the concentrate'),{name:'ore',formula:ore.conc+' / (ore_grade * mine_yield)',description:'kg ore per kg concentrate'}]),
    process('p_spod','Lithium carbonate from spodumene, at the plant','Spodumene','Works region',row('$li',1,'kg'),[
      take('$spod','spodumene','kg'),take('$ship','spodumene * ship_km / 1000','t*km'),take('$lorry','spodumene * lorry_km / 1000','t*km'),inp('$acid',1.9,'kg'),inp('$soda',1.95,'kg'),inp('$lime',.35,'kg'),inp('$heat',44,'MJ',{description:'Calcination at 1,050 °C, acid roasting and drying'}),inp('$power',3.1,'kWh'),
      inp('$river',22,'l'),row('$glauber',2.1,'kg'),formula('$slag',works.residue+' * spodumene','kg')],
      [param('purity',.995,'Share of Li2CO3 in the product'),param('works_yield',works.yield,'Share of the lithium that reaches the product'),param('ship_km',7000,'km by ship'),param('lorry_km',300,'km by lorry'),
        {name:'spodumene',formula:'purity * '+share('li')+' / ('+ore.conc+' * '+oxide.toFixed(5)+') / works_yield',description:'kg concentrate per kg product. Li2O holds '+(oxide*100).toFixed(2)+'% lithium'}],'Calcination, acid roasting, leaching and precipitation. Allocated between lithium carbonate and sodium sulfate by value.'),
    // Both routes end with the same product at the same gate.
    flow('gate','Lithium carbonate, 99.5%, at the cathode plant','product','Battery chemicals'),
    process('p_gate_brine','Lithium carbonate, brine route, delivered','Salt lake','CN',row('$gate',1,'kg'),[inp('$li',1,'kg',{provider:'$p_brine'}),take('$lorry','km / 1000','t*km')],[param('km',2100,'km by lorry')]),
    process('p_gate_spod','Lithium carbonate, spodumene route, delivered','Spodumene','CN',row('$gate',1,'kg'),[inp('$li',1,'kg',{provider:'$p_spod'}),take('$lorry','km / 1000','t*km')],[param('km',400,'km by lorry')]),
    ...Object.entries(salts).map(([k,[name]])=>process('t_'+k,'Replaced '+name.toLowerCase()+', primary','Black mass','CN',row('$r_'+k,1,'kg'),[inp('$power',.05,'kWh',{description:'Final cleaning'}),formula('$'+k,'ratio','kg',{avoided:true,provider:k==='li'?'$p_spod':'$p_'+k})],[param('ratio',k==='li'?.85:.95,'kg primary salt that 1 kg of recovered salt replaces')],'Holds the credit of the recovery.')),
    process('p_leach','Hydrometallurgical treatment of black mass','Black mass','CN',row('$dry',1,'kg'),[
      inp('$acid',1.55,'kg'),inp('$peroxide',.32,'kg'),inp('$caustic',.48,'kg'),inp('$soda',.3,'kg'),inp('$heat',4,'MJ'),inp('$power',1.2,'kWh'),inp('$river',10,'l'),
      ...Object.keys(salts).map(k=>formula('$r_'+k,mass[k]+' * rec_'+k+' / '+share(k),'kg',{provider:'$t_'+k,description:'Metal in the dry feed × recovery ÷ metal in the salt'})),
      row('$cake',residue,'kg'),row('$liquor',effluent,'l')],Object.keys(salts).map(k=>param('rec_'+k,recovery[k],'Share of '+salts[k][2]+' recovered')),
      'Treats 1 kg of dry black mass. The residue is described for the recoveries given here.'),
    process('p_cake','Leaching residue, landfill for hazardous waste','Black mass','CN',row('$cake',1,'kg'),[inp('$lime',.05,'kg'),inp('case-diesel',1.1,'g')]),
    process('p_liquor','Leaching wastewater, treatment','Black mass','CN',row('$liquor',1,'m3'),[inp('$power',3.5,'kWh'),inp('$lime',.8,'kg')]),
    process('p_dry','Black mass, collection and drying','Black mass','CN',row('$wet',1,'kg'),[formula('$dry','1 - moisture','kg',{description:'From here on everything counts per kg of dry mass'}),formula('$vapour','moisture','kg'),take('$heat','3.2 * moisture','MJ'),take('$lorry','km / 1000','t*km',{description:'The water travels too'})],
      [param('moisture',.08,'kg water per kg as received'),param('km',250,'km by lorry')]),
    {op:'create_system',key:'s1',name:'Treatment of 1 kg black mass, as received',process:'$p_dry',category:'Research cases',description:made+'The function is the treatment of waste. Its results are not comparable per kg with the production of lithium carbonate.'},
    {op:'create_system',key:'s2',name:'1 kg lithium carbonate, salt lake',process:'$p_gate_brine',category:'Research cases',description:made+'99.5% purity, delivered to the cathode plant.'},
    {op:'create_system',key:'s3',name:'1 kg lithium carbonate, spodumene',process:'$p_gate_spod',category:'Research cases',description:made+'99.5% purity, delivered to the cathode plant.'}
  ];
  store.transaction(()=>{
    store.write(paper);
    store.write({'@type':'Parameter','@id':'case-grid',name:'grid_co2',version:'01.00.000',description:made+'kg CO2 per kWh of the grid mix.',parameterScope:'GLOBAL_SCOPE',isInputParameter:true,value:.56,uncertainty:{distributionType:'UNIFORM_DISTRIBUTION',minimum:.5,maximum:.62}});
    const measure=n=>{const p=store.all('FlowProperty').find(p=>p.name===n);return {'@type':'FlowProperty','@id':p['@id'],name:n};};
    const diesel={'@type':'Flow','@id':'case-diesel',name:'Diesel',version:'01.00.000',flowType:'PRODUCT_FLOW',category:'Energy',description:'Has a mass and a volume: 0.84 kg per litre. Amounts in litres are converted.',
      flowProperties:[{flowProperty:measure('Mass'),isRefFlowProperty:true,conversionFactor:1},{flowProperty:measure('Volume'),conversionFactor:1/840}]};store.write(diesel);
    const list=plan(store,ops).writes.map(w=>w.object);for(const o of [...list,diesel,...describe(store,[...list,diesel])])store.write(o);store.bump();
  });
  store.meta('demo','1');
}
// Everything the steps above cannot say: contents, allocation, uncertainty, the method, the element balances and the two projects.
function describe(store,list){
  const by=(type,name)=>{const o=list.find(o=>o['@type']===type&&o.name===name);if(!o)throw Error('Missing '+name);return o;},ref=o=>({'@type':o['@type'],'@id':o['@id'],name:o.name});
  const F=n=>by('Flow',n),P=n=>by('Process',n),S=n=>by('ProductSystem',n);
  const percent=o=>Object.entries(o).map(([element,v])=>({element,value:+(v*100).toPrecision(6),unit:'%'}));
  const feed={Li:mass.li,Ni:mass.ni,Co:mass.co,Mn:mass.mn},left={Li:(mass.li*(1-recovery.li)-lost)/residue,Ni:mass.ni*(1-recovery.ni)/residue,Co:mass.co*(1-recovery.co)/residue,Mn:mass.mn*(1-recovery.mn)/residue};
  const conc=concOf(works.yield),mined=ore.conc/(ore.grade*ore.yield);
  const contents={
    'Black mass, as received':{moisture:8,basis:'dry',others:'none',contents:percent(feed)},'Black mass, dry':{others:'none',contents:percent(feed)},'Leaching residue':{others:'none',contents:percent(left)},
    'Treated leaching wastewater':{density:1000,others:'none',contents:[{element:'Li',value:lost/effluent*1000,unit:'g/L'}]},
    'Brine, lithium-bearing':{others:'none',contents:percent({Li:brine.li})},'Lithium brine concentrate, 6% Li':{others:'none',contents:percent({Li:brine.conc})},'Pond salts':{others:'none',contents:percent({Li:brine.conc*(1/brine.yield-1)/brine.salts})},
    'Spent mother liquor':{density:1000,others:'none',contents:[{element:'Li',value:+(pure*(1/plant.yield-1)/plant.liquor*1000).toPrecision(6),unit:'g/L'}]},
    'Spodumene ore':{others:'none',contents:percent({Li:ore.grade*oxide})},'Spodumene concentrate, 6% Li2O':{others:'none',contents:percent({Li:ore.conc*oxide})},'Tailings':{others:'none',contents:percent({Li:ore.conc*oxide*(1/ore.yield-1)/(mined-1)})},
    'Leached spodumene residue':{others:'none',contents:percent({Li:pure*(1/works.yield-1)/(works.residue*conc)})},'Diesel':{others:'none',contents:[]},'Lithium carbonate, 99.5%, at the cathode plant':{formula:'Li2CO3',purity:99.5}
  };
  for(const [k,[name,formula]] of Object.entries(salts)){contents[name]={formula,...(k==='li'&&{purity:99.5})};contents['Recovered '+name.toLowerCase().replace(', 99.5%','')]={formula};}
  for(const [name,formula] of Object.entries({'Carbon dioxide, fossil':'CO2','Methane, fossil':'CH4','Dinitrogen monoxide':'N2O','Water vapour':'H2O','Soda ash':'Na2CO3','Quicklime':'CaO','Sulfuric acid':'H2SO4','Sodium hydroxide':'NaOH','Hydrogen peroxide':'H2O2','Potassium chloride':'KCl','Sodium sulfate':'Na2SO4'}))contents[name]={formula};
  for(const name of ['Water, river','Water, ground'])contents[name]={formula:'H2O',density:1000};
  for(const [name,c] of Object.entries(contents))F(name).composition=c;
  const suppliers=new Map();for(const p of list)if(p['@type']==='Process'){const e=p.exchanges.find(e=>e.isQuantitativeReference);suppliers.set(e.flow['@id'],[...suppliers.get(e.flow['@id'])||[],p]);}
  for(const p of list)if(p['@type']==='Process')for(const e of p.exchanges){
    const own=suppliers.get(e.flow['@id']);
    if(!e.isQuantitativeReference&&!e.defaultProvider&&own?.length===1&&e.isInput===(e.flow.flowType==='PRODUCT_FLOW'))e.defaultProvider=ref(own[0]);
    if(!e.isQuantitativeReference&&!e.amountFormula)e.uncertainty={distributionType:'LOG_NORMAL_DISTRIBUTION',geomMean:e.amount,geomSd:1.1};
  }
  const vary=(name,key,minimum,maximum)=>P(name).parameters.find(p=>p.name===key).uncertainty={distributionType:'UNIFORM_DISTRIBUTION',minimum,maximum};
  vary('Mining and concentration of spodumene','ore_grade',.009,.015);vary('Brine pumping and solar ponds','pond_yield',.4,.6);vary('Black mass, collection and drying','moisture',.05,.12);
  const split=(name,shares)=>{const p=P(name);p.defaultAllocationMethod='ECONOMIC_ALLOCATION';p.allocationFactors=Object.entries(shares).flatMap(([type,all])=>all.map(([flow,value])=>({allocationType:type+'_ALLOCATION',product:ref(F(flow)),value})));};
  split('Brine pumping and solar ponds',{ECONOMIC:[['Lithium brine concentrate, 6% Li',.9],['Potassium chloride',.1]],PHYSICAL:[['Lithium brine concentrate, 6% Li',1/(1+brine.potash)],['Potassium chloride',brine.potash/(1+brine.potash)]]});
  split('Lithium carbonate from spodumene, at the plant',{ECONOMIC:[['Lithium carbonate, 99.5%',.965],['Sodium sulfate',.035]],PHYSICAL:[['Lithium carbonate, 99.5%',1/3.1],['Sodium sulfate',2.1/3.1]]});

  const place=n=>ref(by('Location',n)),factor=(flow,value,unit,more)=>{const f=F(flow),g=store.get('UnitGroup',store.get('FlowProperty',f.flowProperties[0].flowProperty['@id']).unitGroup['@id']),u=g.units.find(u=>u.name===unit);
    return {flow:{...ref(f),flowType:f.flowType},flowProperty:f.flowProperties[0].flowProperty,unit:{'@type':'Unit','@id':u['@id'],name:u.name},value,...more};};
  const category=(id,name,refUnit,description,impactFactors)=>({'@type':'ImpactCategory','@id':id,name,refUnit,version:'01.00.000',category:'Research cases',description,impactFactors}),fresh=['Water, river','Water, ground'];
  const categories=[
    category('case-gwp','Climate change, GWP100','kg CO2 eq','GWP100 from IPCC AR6 WG1, Table 7.15.',[factor('Carbon dioxide, fossil',1,'kg'),factor('Methane, fossil',29.8,'kg'),factor('Dinitrogen monoxide',273,'kg')]),
    category('case-water','Fresh water withdrawal','m3','River and ground water taken from nature. Brine is not fresh water and does not count here.',fresh.map(f=>factor(f,1,'m3'))),
    category('case-scarcity','Water scarcity, regional','m3 world eq','Fresh water weighted by place. The weights are invented: 1 without a place, 2 in CN, 45 in the salt lake region, 15 in the mine region, 3 in the works region. Turn on regionalised calculation to use them.',
      fresh.flatMap(f=>[factor(f,1,'m3'),...Object.entries({'CN':2,'Salt lake region':45,'Mine region':15,'Works region':3}).map(([n,v])=>factor(f,v,'m3',{location:place(n)}))])),
    category('case-brine','Water evaporated','m3','Water vapour from ponds and drying, one tonne as one cubic metre. It shows what a definition of water use that leaves out brine would hide.',[factor('Water vapour',.001,'kg')])
  ];
  const method={'@type':'ImpactMethod','@id':'case-method',name:'Research case indicators',version:'01.00.000',category:'Research cases',description:'Climate change with real factors. The three water indicators use different definitions, and the regional weights are invented.',impactCategories:categories.map(c=>({...ref(c),refUnit:c.refUnit}))};
  const chain=(name,elements,processes)=>{S(name).balance={elements,relative:1,absolute:0,processes:processes.map(n=>ref(P(n)))};};
  chain('Treatment of 1 kg black mass, as received',['Li','Ni','Co','Mn'],['Black mass, collection and drying','Hydrometallurgical treatment of black mass']);
  S('Treatment of 1 kg black mass, as received').balance.recovery={to:Object.values(salts).map(([n])=>F('Recovered '+n.toLowerCase().replace(', 99.5%',''))['@id'])};
  chain('1 kg lithium carbonate, salt lake',['Li'],['Brine pumping and solar ponds','Lithium carbonate from brine, at the plant','Lithium carbonate, brine route, delivered']);
  chain('1 kg lithium carbonate, spodumene',['Li'],['Mining and concentration of spodumene','Lithium carbonate from spodumene, at the plant','Lithium carbonate, spodumene route, delivered']);
  const variant=system=>(name,changes=[],more={})=>{const s=S(system);return {name,productSystem:ref(s),amount:s.targetAmount,unit:s.targetUnit,flowProperty:s.targetFlowProperty,allocationMethod:'USE_DEFAULT_ALLOCATION',...more,
    parameterRedefs:changes.map(([p,n,value])=>({name:n,value,...(p&&{context:ref(P(p))})}))};};
  const project=(id,name,description,variants)=>({'@type':'Project','@id':id,name,version:'01.00.000',category:'Research cases',description:made+description,impactMethod:ref(method),isWithRegionalization:true,variants});
  const b=variant('Treatment of 1 kg black mass, as received'),l=variant('1 kg lithium carbonate, salt lake'),o=variant('1 kg lithium carbonate, spodumene'),mine='Mining and concentration of spodumene';
  const treat='Hydrometallurgical treatment of black mass',each=v=>Object.values(salts).map(([n])=>['Replaced '+n.toLowerCase()+', primary','ratio',v]);
  return [...categories,method,
    project('case-black-mass','Black mass, treatment of 1 kg','How moisture, recovery and the replacement ratio change the result.',[b('Base case'),b('Moisture 20%',[['Black mass, collection and drying','moisture',.2]]),b('Lithium recovery 60%',[[treat,'rec_li',.6]]),b('Half the credit',each(.5)),b('No credit',each(0))]),
    project('case-routes','Lithium carbonate, two routes','Same purity, same gate, same method. Black mass is left out on purpose: its function is the treatment of waste.',[l('Salt lake'),l('Salt lake, by mass',[],{allocationMethod:'PHYSICAL_ALLOCATION'}),l('Salt lake, pond yield 40%',[['Brine pumping and solar ponds','pond_yield',.4]]),
      o('Spodumene'),o('Spodumene, ore grade 0.9%',[[mine,'ore_grade',.009]]),o('Spodumene, clean power',[[null,'grid_co2',.05]])])];
}
