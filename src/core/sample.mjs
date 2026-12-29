import {readFileSync} from 'node:fs';
import {plan} from './operations.mjs';

export function seed(store){
  store.transaction(()=>{for(const o of JSON.parse(readFileSync(new URL('./reference.json',import.meta.url),'utf8')))store.write(o);store.bump();});
}
// Invented numbers for learning the program. Only the GWP100 factors are real (IPCC AR6, WG1 Table 7.15).
const product=(key,name,property='Mass',category='Demo')=>({op:'create_flow',key,name,flowType:'product',property,category});
const elementary=(key,name,category,property='Mass')=>({op:'create_flow',key,name,flowType:'elementary',category:'Elementary flows/'+category,property});
const row=(flow,amount,unit,more={})=>({flow,amount,unit,source:'estimate',...more});
const inp=(flow,amount,unit,more)=>row(flow,amount,unit,{input:true,...more});
export function demo(store){
  seed(store);
  const ops=[
    elementary('co2','Carbon dioxide, fossil','Emission to air/unspecified'),
    elementary('ch4','Methane, fossil','Emission to air/unspecified'),
    elementary('n2o','Dinitrogen monoxide','Emission to air/unspecified'),
    elementary('water','Water, river','Resource/in water','Volume'),
    product('power','Electricity, medium voltage','Energy'),product('heat','Heat, natural gas','Energy'),
    product('truck','Transport, freight, lorry','Goods transport (mass*distance)'),
    product('acid','Sulfuric acid'),product('soda','Soda ash'),product('nickel','Nickel sulfate, battery grade'),product('lithium','Lithium carbonate, battery grade'),
    {op:'create_flow',key:'battery',name:'Spent NMC battery',flowType:'waste',category:'Demo'},
    {op:'create_flow',key:'effluent',name:'Process wastewater',flowType:'waste',property:'Volume',category:'Demo'},
    {op:'create_process',key:'p_power',name:'Electricity production, demo mix',category:'Demo/Energy',location:'CN',description:'Demo data. The numbers are invented.',
      reference:row('$power',1,'kWh'),exchanges:[inp('$power',.03,'kWh',{description:'Grid losses'}),row('$co2',.55,'kg'),row('$ch4',1.1,'g'),row('$n2o',9,'mg'),inp('$water',1.8,'l')]},
    {op:'create_process',key:'p_heat',name:'Heat production, gas boiler',category:'Demo/Energy',location:'CN',description:'Demo data. The numbers are invented.',
      reference:row('$heat',1,'MJ'),exchanges:[row('$co2',.062,'kg'),row('$ch4',.18,'g')]},
    {op:'create_process',key:'p_truck',name:'Lorry transport, 16–32 t',category:'Demo/Transport',location:'CN',description:'Demo data. The numbers are invented.',
      reference:row('$truck',1,'t*km'),exchanges:[row('$co2',.11,'kg'),row('$n2o',4,'mg')]},
    {op:'create_process',key:'p_acid',name:'Sulfuric acid production',category:'Demo/Chemicals',location:'CN',description:'Demo data. The numbers are invented.',
      reference:row('$acid',1,'kg'),exchanges:[inp('$power',.06,'kWh',{provider:'$p_power'}),row('$co2',.05,'kg'),inp('$water',12,'l')]},
    {op:'create_process',key:'p_soda',name:'Soda ash production',category:'Demo/Chemicals',location:'CN',description:'Demo data. The numbers are invented.',
      reference:row('$soda',1,'kg'),exchanges:[inp('$heat',9.5,'MJ',{provider:'$p_heat'}),inp('$power',.08,'kWh',{provider:'$p_power'}),row('$co2',.42,'kg')]},
    {op:'create_process',key:'p_nickel',name:'Nickel sulfate production, primary',category:'Demo/Metals',location:'CN',description:'Demo data. The numbers are invented.',
      reference:row('$nickel',1,'kg'),exchanges:[inp('$power',3.2,'kWh',{provider:'$p_power'}),inp('$heat',14,'MJ',{provider:'$p_heat'}),inp('$acid',.7,'kg',{provider:'$p_acid'}),row('$co2',1.3,'kg'),inp('$water',55,'l')]},
    {op:'create_process',key:'p_lithium',name:'Lithium carbonate production, primary',category:'Demo/Metals',location:'CN',description:'Demo data. The numbers are invented.',
      reference:row('$lithium',1,'kg'),exchanges:[inp('$soda',2.1,'kg',{provider:'$p_soda'}),inp('$heat',38,'MJ',{provider:'$p_heat'}),inp('$power',1.9,'kWh',{provider:'$p_power'}),row('$co2',2.4,'kg'),inp('$water',210,'l')]},
    {op:'create_process',key:'p_effluent',name:'Wastewater treatment',category:'Demo/Waste',location:'CN',description:'Demo data. The numbers are invented.',
      reference:row('$effluent',1,'m3'),exchanges:[inp('$power',.9,'kWh',{provider:'$p_power'}),row('$n2o',.4,'g')]},
    {op:'create_process',key:'p_recycle',name:'Hydrometallurgical battery recycling',category:'Demo/Recycling',location:'CN',
      description:'Demo data. The numbers are invented. Treats 1 kg of spent batteries and credits the recovered salts against primary production.',
      parameters:[{name:'power_use',value:1.9,description:'kWh per kg battery'},{name:'nickel_recovery',value:.95,description:'Share of nickel recovered'},{name:'lithium_recovery',value:.85,description:'Share of lithium recovered'},
        {name:'distance',value:300,description:'Collection distance in km'}],
      reference:row('$battery',1,'kg'),exchanges:[
        inp('$power',1.9,'kWh',{formula:'power_use',provider:'$p_power'}),inp('$heat',6.5,'MJ',{provider:'$p_heat'}),inp('$acid',1.15,'kg',{provider:'$p_acid'}),inp('$soda',.38,'kg',{provider:'$p_soda'}),
        inp('$truck',.3,'t*km',{formula:'distance / 1000',provider:'$p_truck'}),inp('$water',6,'l'),row('$co2',.21,'kg'),row('$effluent',6,'l',{provider:'$p_effluent'}),
        row('$nickel',.5,'kg',{formula:'0.526 * nickel_recovery',avoided:true,provider:'$p_nickel'}),row('$lithium',.2,'kg',{formula:'0.21 * lithium_recovery',avoided:true,provider:'$p_lithium'})]},
    {op:'create_system',key:'sys',name:'Battery recycling, 1 kg treated',process:'$p_recycle',category:'Demo',description:'Demo system with invented numbers.'}
  ];
  const {writes}=plan(store,ops);
  const by=n=>writes.find(w=>w.object.name===n).object;
  const factor=(flow,value,unit,property)=>{const f=by(flow),p=f.flowProperties[0].flowProperty,g=store.get('UnitGroup',store.get('FlowProperty',p['@id']).unitGroup['@id']),u=g.units.find(u=>u.name===unit);
    return {flow:{'@type':'Flow','@id':f['@id'],name:f.name,flowType:f.flowType},flowProperty:p,unit:{'@type':'Unit','@id':u['@id'],name:u.name},value};};
  for(const w of writes)if(w.type==='Process')for(const e of w.object.exchanges)if(!e.isQuantitativeReference&&!e.amountFormula&&e.amount>0)
    e.uncertainty={distributionType:'LOG_NORMAL_DISTRIBUTION',geomMean:e.amount,geomSd:1.1};
  const category=(id,name,refUnit,impactFactors)=>({'@type':'ImpactCategory','@id':id,name,refUnit,version:'01.00.000',category:'Demo indicators',impactFactors});
  const gwp=category('demo-gwp100','Climate change, GWP100','kg CO2 eq',[factor('Carbon dioxide, fossil',1,'kg'),factor('Methane, fossil',29.8,'kg'),factor('Dinitrogen monoxide',273,'kg')]);
  const water=category('demo-water','Water withdrawal','m3',[factor('Water, river',1,'m3')]);
  const method={'@type':'ImpactMethod','@id':'demo-indicators',name:'Demo indicators (IPCC AR6 GWP100, water)',version:'01.00.000',category:'Demo',
    description:'GWP100 factors from IPCC AR6 WG1 Table 7.15. Water withdrawal is a plain sum of withdrawn volume.',impactCategories:[gwp,water].map(c=>({'@type':'ImpactCategory','@id':c['@id'],name:c.name,refUnit:c.refUnit}))};
  store.transaction(()=>{for(const o of [...writes.map(w=>w.object),gwp,water,method])store.write(o);store.bump();});
  store.meta('demo','1');
}
