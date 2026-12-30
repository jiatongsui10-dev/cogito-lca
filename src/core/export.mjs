import JSZip from 'jszip';
import {randomUUID} from 'node:crypto';
import {invalid} from './errors.mjs';
import {processes,grouped,normalised,social} from './analysis.mjs';

const escape=v=>String(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const column=n=>{let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
// An Excel workbook from [{name,rows,widths}]. Text stays text, so no cell can start a formula.
export async function workbook(sheets){
  const zip=new JSZip(),names=new Set(),xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const list=sheets.map(s=>{let n=s.name.replace(/[\\/?*:[\]]/g,' ').slice(0,31),i=2;while(names.has(n.toLowerCase()))n=s.name.slice(0,27)+' '+i++;names.add(n.toLowerCase());return {...s,name:n};});
  zip.file('[Content_Types].xml',xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+list.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>');
  zip.file('_rels/.rels',xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml',xml+'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+list.map((s,i)=>'<sheet name="'+escape(s.name).replace(/"/g,'&quot;')+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels',xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+list.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(list.length+1)+'" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>');
  zip.file('xl/styles.xml',xml+'<styleSheet xmlns="'+main+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  list.forEach((s,i)=>{
    if(s.rows.length>1048576)throw invalid('This table has too many rows for Excel');
    const body=s.rows.map((r,y)=>'<row r="'+(y+1)+'">'+r.map((v,x)=>{
      if(v===null||v===undefined||v==='')return '';
      const at=' r="'+column(x)+(y+1)+'"'+(y===(s.head??0)?' s="1"':'');
      return typeof v==='number'?Number.isFinite(v)?'<c'+at+'><v>'+v+'</v></c>':'':'<c'+at+' t="inlineStr"><is><t xml:space="preserve">'+escape(v).slice(0,32767)+'</t></is></c>';
    }).join('')+'</row>').join('');
    zip.file('xl/worksheets/sheet'+(i+1)+'.xml',xml+'<worksheet xmlns="'+main+'"><cols>'+(s.widths||[40,18,18,18,18,18]).map((w,k)=>'<col min="'+(k+1)+'" max="'+(k+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+body+'</sheetData></worksheet>');
  });
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}

const issues=i=>(i.issues||[]).map(x=>[x.code,x.flow?.name,x.places.join('/'),x.processes.map(p=>p.name).join('/')].filter(Boolean).join(' | ')).join('; ');
// The whole result: settings, totals, inventory, and direct and upstream values of the processes.
export async function resultWorkbook(engine,{result}){
  const s=engine.state(result),r=s.summary,top=q=>processes(engine,{result,category:q,limit:s.x.length>5000?1000:5000});
  const sheets=[{name:'Calculation',rows:[['Setting','Value'],['Target',r.target.name],['Product',r.product],['Amount',r.amount],['Unit',r.unit],['Impact method',r.method?.name||'none'],['Method version',r.method?.version||''],['Allocation',r.allocation],['Regionalised',r.regionalized?'yes':'no'],['Parameter set',r.parameterSet||'baseline'],...Object.entries(r.parameters).map(([k,v])=>['Parameter '+k,v]),['Processes',r.check.processes],['Links',r.check.links],['Status',r.status],['Calculated',r.at],[],['Warning','Code','Times'],...r.warnings.map(w=>[w.text,w.code,w.count])],widths:[60,60,12]}];
  if(r.impacts.length)sheets.push({name:'Impacts',rows:[['Impact category','Amount','Unit','Status','Missing in this total','ID'],...r.impacts.map(i=>[i.name,i.amount,i.unit,i.status,issues(i),i.id])]});
  if(r.nw)sheets.push({name:'Weighted',rows:[['Impact category','Normalised','Weighted','Unit'],...r.nw.rows.map(x=>[x.name,x.normalised,x.weighted,r.nw.unit]),...(r.nw.score===null?[]:[['Single score',null,r.nw.score,r.nw.unit]])]});
  sheets.push({name:'Inventory',rows:[['Flow','Category','Direction','Amount','Unit','Type','Has factor','ID'],...r.inventory.map(f=>[f.name,f.category,f.input?'input':'output',f.amount,f.unit,f.type,f.characterized?'yes':'no',f.id])]});
  for(const i of [...r.impacts.filter(i=>i.amount!==null).slice(0,40),...(r.costs?[{id:'cost:net',name:'Costs'}]:[])]){
    const t=top(i.id);sheets.push({name:i.name,rows:[['Process','Place','Total requirement','Unit','Direct','With supply chain','Unit of the result'],...t.rows.map(x=>[x.name,x.location,x.need,x.productUnit,x.direct,x.upstream,t.unit]),...(t.count>t.rows.length?[['The '+(t.count-t.rows.length)+' smaller processes are left out']]:[])]});
  }
  const places=[];for(const i of r.impacts.filter(i=>i.amount!==null))for(const x of grouped(engine,{result,category:i.id,by:'location'}).rows)places.push([i.name,x.label||'no place',x.amount,i.unit]);
  if(places.length)sheets.push({name:'By place',rows:[['Impact category','Place','Amount','Unit'],...places]});
  const people=social(engine,{result});if(people.rows.length)sheets.push({name:'Social',rows:[['Indicator','Risk level','Activity','Unit'],...people.rows.flatMap(o=>Object.entries(o.levels).map(([k,v])=>[o.name,k,v,o.unit]))]});
  return workbook(sheets);
}

const csv=rows=>rows.map(r=>r.map(v=>{let s=String(v??'');if(typeof v==='string'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return /[",\n\r]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;}).join(',')).join('\r\n');
// NumPy and MatLab (version 4) files of a matrix given as [row, column, value], stored column by column.
export function npy(n,m,cells){
  let head="{'descr': '<f8', 'fortran_order': True, 'shape': ("+n+', '+m+'), }';head+=' '.repeat(63-(10+head.length)%64)+'\n';
  const out=Buffer.alloc(10+head.length+n*m*8);out.write('\x93NUMPY\x01\x00','latin1');out.writeUInt16LE(head.length,8);out.write(head,10,'latin1');
  for(const [i,j,v] of cells)out.writeDoubleLE(v,10+head.length+(j*n+i)*8);return out;
}
export function mat(name,n,m,cells){
  const head=Buffer.alloc(20+name.length+1),body=Buffer.alloc((cells.length+1)*24);
  // Sparse: rows of (row, column, value), and the size in the last one.
  [2,cells.length+1,3,0,name.length+1].forEach((v,i)=>head.writeInt32LE(v,i*4));head.write(name,20,'latin1');
  [...cells.map(([i,j,v])=>[i+1,j+1,v]),[n,m,0]].forEach((r,y)=>r.forEach((v,x)=>body.writeDoubleLE(v,(x*(cells.length+1)+y)*8)));return Buffer.concat([head,body]);
}
// Technology, intervention and impact matrices with their indices. The technology matrix is scaled to one unit of each product.
export async function matrices(engine,{result}){
  const s=engine.state(result),n=s.x.length,rows=new Map(),A=[],B=[],C=[],zip=new JSZip();
  s.columns.forEach((c,j)=>{A.push([j,j,1-(c.get(j)||0)]);for(const [i,v] of c)if(i!==j&&v)A.push([i,j,-v]);});
  s.bio.forEach((list,j)=>{for(const x of list){const key=x.flow+'|'+(s.regional?x.loc:'');if(!rows.has(key))rows.set(key,{...x,i:rows.size,cells:new Map()});const c=rows.get(key).cells;c.set(j,(c.get(j)||0)+x.value);}});
  for(const r of rows.values()){for(const [j,v] of r.cells)if(v)B.push([r.i,j,v]);s.categories.forEach((c,k)=>{const v=engine.impactOf(c,{...r,value:1},s.direction);if(v)C.push([k,r.i,v]);});}
  const all=[['A',n,n,A],['B',rows.size,n,B],...(s.categories.length?[['C',s.categories.length,rows.size,C]]:[]),['f',n,1,[[0,0,s.demand]]],['x',n,1,[...s.x].map((v,i)=>[i,0,v])],['costs',1,n,s.costs.map((v,j)=>[0,j,v]).filter(c=>c[2])]];
  const large=[];
  for(const [name,h,w,cells] of all){
    zip.file(name+'.csv','row,column,value\r\n'+cells.map(c=>c.join(',')).join('\r\n'));zip.file(name+'.mat',mat(name,h,w,cells));
    if(h*w<=12e6)zip.file(name+'.npy',npy(h,w,cells));else large.push(name);
  }
  zip.file('index_products.csv',csv([['index','process ID','process','place','product ID','product','unit'],...s.nodes.map((t,j)=>{const f=engine.object('Flow',t.flow);return [j,t.process,t.name,t.location,t.flow,f?.name,engine.unitName(f)];})]));
  zip.file('index_flows.csv',csv([['index','flow ID','flow','category','place','unit','direction'],...[...rows.values()].map(r=>{const f=engine.object('Flow',r.flow);return [r.i,r.flow,f.name,f.category||'',s.regional?engine.object('Location',r.loc)?.name||'':'',engine.unitName(f),r.input?'input':'output'];})]));
  if(s.categories.length)zip.file('index_impacts.csv',csv([['index','category ID','category','unit'],...s.categories.map((c,k)=>[k,c.id,c.name,c.unit])]));
  zip.file('README.txt','A technology matrix, B interventions, C impact factors, f demand, x total requirements, costs direct costs.\nA * x = f, inventory g = B * x, impacts h = C * g.\nEach column of A and B is for one unit of its product. Inputs are negative.\nCSV and .mat files (MatLab version 4) hold only the cells that are not 0. CSV indices start at 0. The .npy files are full matrices.\n'+(large.length?'Too large for a full matrix, so without .npy: '+large.join(', ')+'\n':''));
  if(n<=250&&rows.size<=2000){
    const full=(h,w,cells,left,head)=>{const out=[['',...head],...left.map(l=>[l,...new Array(w).fill(0)])];for(const [i,j,v] of cells)out[i+1][j+1]=v;return out;},p=s.nodes.map(t=>t.name),f=[...rows.values()].map(r=>engine.object('Flow',r.flow).name);
    zip.file('matrices.xlsx',await workbook([{name:'A',rows:full(n,n,A,p,p)},{name:'B',rows:full(rows.size,n,B,f,p)},...(s.categories.length?[{name:'C',rows:full(s.categories.length,rows.size,C,s.categories.map(c=>c.name),f)}]:[])]));
  }
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}

// The result as data that other models can use: a process with the whole inventory, or an openLCA result with its impacts too.
export function dataSet(engine,{result,name,kind}){
  const s=engine.state(result),ref=(type,id)=>{const o=engine.object(type,id);return o?{'@type':type,'@id':id,name:o.name}:undefined;},text=String(name||'').trim().slice(0,255);
  if(!text)throw invalid('A name is required');if(!['Process','Result'].includes(kind))throw invalid('Choose a process or a result');
  const quantity=f=>{const p=f.flowProperties?.find(x=>x.isRefFlowProperty)||f.flowProperties?.[0],property=engine.store.get('FlowProperty',p?.flowProperty?.['@id']),unit=property&&engine.store.referenceUnit(property['@id']);return {flowProperty:ref('FlowProperty',property?.['@id']),unit:unit&&{'@type':'Unit','@id':unit['@id'],name:unit.name}};};
  const sums=new Map();
  s.bio.forEach((list,j)=>{for(const x of list){const key=x.flow+'|'+(s.regional?x.loc:''),o=sums.get(key)||{flow:x.flow,loc:s.regional?x.loc:'',value:0};o.value+=x.value*s.x[j];sums.set(key,o);}});
  const main=engine.store.need('Flow',s.reference['@id']),flows=[...sums.values()].filter(o=>o.value).map(o=>{const input=s.direction.get(o.flow)==='INPUT';return {flow:ref('Flow',o.flow),isInput:input,amount:input?-o.value:o.value,...quantity(engine.store.get('Flow',o.flow)),...(o.loc&&{location:ref('Location',o.loc)})};});
  const first={flow:ref('Flow',main['@id']),isInput:main.flowType==='WASTE_FLOW',amount:Math.abs(s.demand),...quantity(main)},id=randomUUID(),root=engine.store.get('Process',s.root['@id']);
  if(kind==='Result')return {'@type':'Result','@id':id,name:text,version:'01.00.000',category:'',...(s.system&&{productSystem:ref('ProductSystem',s.system['@id'])}),...(s.method&&{impactMethod:ref('ImpactMethod',s.method)}),
    flowResults:[{...first,isRefFlow:true},...flows],impactResults:s.categories.filter(c=>!s.dead.has(c.id)).map((c,k)=>({indicator:ref('ImpactCategory',c.id),amount:s.intensity[s.categories.indexOf(c)].reduce((a,g,j)=>a+g*s.x[j],0)}))};
  return {'@type':'Process','@id':id,name:text,version:'01.00.000',category:root?.category||'',description:'Result of "'+s.name+'", calculated with Cogito LCA. It holds the inventory of the whole supply chain.',processType:'LCI_RESULT',defaultAllocationMethod:'NO_ALLOCATION',...(root?.location&&{location:root.location}),parameters:[],
    exchanges:[{...first,isQuantitativeReference:true},...flows].map((e,i)=>({...e,internalId:i+1})),lastInternalId:flows.length+1};
}
