// The steps of a parameter range as an Excel workbook: what was set, every step with its inputs, totals and state, and what was wrong.
const words={valid:'complete',partial:'incomplete',failed:'failed',unavailable:'not available'};
export const problemOf=p=>[p.category,p.flow,p.text||p.code,(p.where||[]).map(w=>w.name).join(', ')].filter(Boolean).join(' | ');
export function rangeSheets(r,{name,setup={}}){
  const label=p=>p.name+(p.process?' ('+p.process+')':''),state=x=>x.error?'failed':Object.values(x.status||{}).some(s=>s!=='valid')?'incomplete':'complete';
  return [
    {name:'Settings',widths:[34,22,22,22,22],rows:[['Parameter range',name],['Product',setup.target?.name||setup.target?.id||''],['Impact method',setup.methodName||''],['Amount',setup.amount??'as stored'],['Allocation',setup.allocation||'DEFAULT'],['Regionalised',setup.regionalized?'yes':'no'],['Steps',r.steps],['Parameters change',r.combine?'in every combination':'together'],['Calculated',r.at||''],['Version of the database',r.revision??''],['Steps done',r.rows.length+' of '+r.count],[],
      ['Parameter','Value in the model','First value','Last value'],...r.parameters.map(p=>[label(p),p.now,p.from,p.to]),...(Object.keys(setup.parameters||{}).length?[[],['Other values set for this calculation'],...Object.entries(setup.parameters).filter(([k])=>!r.parameters.some(p=>p.key===k)).map(([k,v])=>[k.split('::').at(-1),v])]:[])]},
    {name:'Steps',widths:[8,...r.parameters.map(()=>20),...r.series.map(()=>22),14,60],rows:[['Step',...r.parameters.map(label),...r.series.map(s=>s.name+' ('+s.unit+')'),'State','Incomplete results'],
      ...r.rows.map((x,i)=>[i+1,...r.parameters.map(p=>x.parameters[p.key]),...r.series.map(s=>x.values[s.id]??''),state(x),r.series.filter(s=>x.status?.[s.id]&&x.status[s.id]!=='valid').map(s=>s.name+': '+(words[x.status[s.id]]||x.status[s.id])).join('; ')])]},
    {name:'Problems',widths:[8,90],rows:[['Step','What is missing or failed'],...r.rows.flatMap((x,i)=>[...(x.error?[[i+1,x.error]]:[]),...(x.problems||[]).map(p=>[i+1,problemOf(p)])])]}
  ];
}
