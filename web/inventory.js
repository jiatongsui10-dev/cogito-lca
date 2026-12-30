import {L,E,call,sheet,button,field,select,number,attempt,picker,dialog,flowTypes,two,csv,save} from './ui.js';
import {refOf,refField} from './forms.js';

// Turns a pasted table, a CSV file or an Excel sheet into inputs and outputs. Nothing is guessed silently: every row shows the flow
// and the unit it was matched with, and an amount in a foreign unit needs a factor, which is kept with the original value.
const columns=[['name',['Flow','流'],/^(flow|name|product|material|substance|item|exchange|流|名称|物料|物质|物料名称|产品|项目|流名称)/i],['amount',['Amount','数量'],/^(amount|value|quantity|qty|mass|数量|用量|数值|值|消耗)/i],['unit',['Unit','单位'],/^(unit|uom|单位)/i],
  ['side',['Input or output','输入或输出'],/^(side|direction|type|in\/?out|input|方向|类型|输入|投入产出)/i],['category',['Folder','分类'],/^(category|compartment|folder|分类|类别|环境介质|介质)/i],['provider',['Provider','供应过程'],/^(provider|supplier|供应)/i],
  ['note',['Note','备注'],/^(note|comment|description|remark|备注|说明|描述)/i],['source',['Source','来源'],/^(source|reference|literature|来源|文献|出处)/i],['page',['Page','页码'],/^(page|页)/i],['table',['Table or figure','表或图'],/^(table|figure|表|图)/i]];
const known=(unit,name)=>{const n=s=>String(s).normalize('NFKC').replace(/\s/g,'').replace('·','*'),v=n(name);return n(unit.name)===v||(unit.synonyms||[]).some(s=>n(s)===v);};
const sameUnit=(list,name,of=x=>x)=>list.find(u=>known(of(u),name))||list.find(u=>known({name:of(u).name.toLowerCase(),synonyms:(of(u).synonyms||[]).map(s=>s.toLowerCase())},String(name).toLowerCase())&&!/^[mM][gGjJwW]/.test(name));
export function readNumber(v,comma){
  if(typeof v==='number')return v;
  let s=String(v??'').normalize('NFKC').replace(/[\s'’]/g,'').replace(/−/g,'-');if(!s)return NaN;
  s=comma?s.replace(/\./g,'').replace(',','.'):s.replace(/,(?=\d{3}(\D|$))/g,'');
  s=s.replace(/[x×*]10\^?(-?\d+)$/i,'e$1');return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)?Number(s):NaN;
}
const side=v=>{const s=String(v??'').trim().toLowerCase();return /^(credit|avoided|抵扣|替代)/.test(s)?'credit':/^(out|output|emission|product|waste|输出|产出|排放|产品|o$)/.test(s)?'out':/^(in|input|resource|输入|投入|消耗|原料|i$)/.test(s)?'in':'';};

export function inventoryWizard({data,process,unitsOf,add}){
  let sheets=[],at=0,header=true,comma=false,fallback='in',map={},rows=[],quantities=[];const proof={};
  const body=E('div',{}),foot=E('footer',{}),d=dialog(L('Inventory from a table','从表格导入清单'),body);d.classList.add('wide');d.append(foot);
  const steps=(...b)=>foot.replaceChildren(...b.filter(Boolean));
  const take=list=>{
    sheets=list;at=0;const n=sheets.findIndex(s=>s.rows.filter(r=>r.length>1).length>1);if(n>0)at=n;guess();columnsStep();
  };
  const usable=()=>sheets[at].rows.filter(r=>r.some(c=>c!==''));
  function guess(){
    const all=usable(),first=all[0]||[];map={};
    header=first.length>0&&!first.some(c=>typeof c==='number'||c!==''&&Number.isFinite(readNumber(c)));
    if(header)for(const [key,,test] of columns){const i=first.findIndex((c,i)=>test.test(String(c))&&!Object.values(map).includes(i));if(i>=0)map[key]=i;}
    const rest=all.slice(header?1:0),numeric=i=>rest.length&&rest.filter(r=>Number.isFinite(readNumber(r[i]))||Number.isFinite(readNumber(r[i],true))).length>rest.length*.6;
    const width=Math.max(0,...all.map(r=>r.length));
    for(let i=0;i<width;i++){if(Object.values(map).includes(i))continue;if(map.amount===undefined&&numeric(i))map.amount=i;else if(map.name===undefined&&!numeric(i))map.name=i;else if(map.unit===undefined&&map.amount===i-1&&!numeric(i))map.unit=i;}
    const amounts=rest.map(r=>r[map.amount]).filter(v=>typeof v==='string');
    comma=amounts.some(v=>/^-?\d+,\d+$/.test(v)&&!/^-?\d{1,3}(,\d{3})+$/.test(v)||/\.\d{3},\d/.test(v))&&!amounts.some(v=>/\d\.\d/.test(v)&&!/,\d*$/.test(v));
  }
  function start(){
    const area=E('textarea',{rows:9,placeholder:L('Copy cells in Excel and paste them here','在 Excel 中复制单元格，粘贴到此处')}),file=E('input',{type:'file',hidden:true,accept:'.xlsx,.xlsm,.csv,.tsv,.txt',onchange:attempt(async()=>{if(file.files[0])take(await sheet(file.files[0]));})});
    body.replaceChildren(E('p','note',L('A table with one row per input or output: at least a name and an amount, better also a unit and whether it is an input or an output.','每行一个输入或输出：至少包含名称和数量，最好还有单位，并注明是输入还是输出。')),area,E('div','row',button(L('Choose an Excel or CSV file…','选择 Excel 或 CSV 文件…'),()=>file.click()),button(L('Save an empty template','保存空白模板'),()=>save('inventory.csv',csv([['Side','Flow','Amount','Unit','Category','Provider','Note','Source','Page','Table'],['input','Electricity, medium voltage',1.9,'kWh','','','','','','']]))),file));
    steps(button(L('Continue','继续'),attempt(async()=>{if(!area.value.trim())throw Error(L('Paste a table or choose a file','请粘贴表格或选择文件'));take(await sheet(new Blob([area.value])));}),'primary'));area.focus();
  }
  function columnsStep(){
    const all=usable(),width=Math.max(0,...all.map(r=>r.length)),first=all[0]||[],label=i=>header&&first[i]!==undefined&&first[i]!==''?String(first[i]):L('Column ','第 ')+(i+1)+L('',' 列');
    const choice=E('div','grid3',columns.map(([key,t])=>field(two(t),select([['','—'],...Array.from({length:width},(_,i)=>[i,label(i)])],map[key]??'',e=>{if(e.target.value==='')delete map[key];else map[key]=+e.target.value;columnsStep();}))));
    const sample=all.slice(header?1:0,(header?1:0)+5);
    body.replaceChildren(E('div','grid3',sheets.length>1?field(L('Sheet','工作表'),select(sheets.map((s,i)=>[i,s.name]),at,e=>{at=+e.target.value;guess();columnsStep();})):null,
        field(L('Decimal sign','小数点'),select([['.',L('Point, 1.5','点，1.5')],[',',L('Comma, 1,5','逗号，1,5')]],comma?',':'.',e=>{comma=e.target.value===',';columnsStep();})),
        map.side===undefined?field(L('All rows are','所有行为'),select([['in',L('Inputs','输入')],['out',L('Outputs','输出')]],fallback,e=>{fallback=e.target.value;})):field(L('If a row does not say','未注明的行视为'),select([['in',L('Input','输入')],['out',L('Output','输出')]],fallback,e=>{fallback=e.target.value;}))),
      E('label','check',E('input',{type:'checkbox',checked:header,onchange:e=>{header=e.target.checked;columnsStep();}}),E('span',{},L('The first row holds the headings','首行为表头'))),
      E('h3',{},L('Which column holds what','各列的内容')),choice,refField(L('Source of all rows, if the same','所有行的共同来源'),proof,'source','Source',()=>{}),
      E('h3',{},L('First rows as they will be read','前几行的读取结果')),E('div','matrix',E('table',{},E('thead',{},E('tr',{},columns.filter(c=>map[c[0]]!==undefined).map(c=>E('th',{},two(c[1]))))),E('tbody',{},sample.map(r=>E('tr',{},columns.filter(c=>map[c[0]]!==undefined).map(([k])=>{
        const v=r[map[k]]??'';if(k!=='amount')return E('td',{},String(v));const n=readNumber(v,comma);return E('td',Number.isFinite(n)?'num':'num bad',Number.isFinite(n)?String(n):L('no number: ','非数值：')+v);})))))));
    steps(button(L('Back','返回'),start),button(L('Match with the database','与数据库匹配'),match,'primary',{disabled:map.name===undefined||map.amount===undefined}));
  }
  const match=attempt(async()=>{
    const get=(r,k)=>map[k]===undefined?'':String(r[map[k]]??'').trim(),all=usable().slice(header?1:0);
    const read=all.map(r=>({use:true,name:get(r,'name'),raw:r[map.amount],amount:readNumber(r[map.amount],comma),unit:get(r,'unit'),side:side(get(r,'side'))||fallback,category:get(r,'category'),provider:get(r,'provider'),note:get(r,'note'),source:get(r,'source'),page:get(r,'page'),table:get(r,'table')})).filter(r=>r.name||Number.isFinite(r.amount));
    if(!read.length)throw Error(L('The table has no rows','表格中没有数据行'));
    const [found,q,sources]=await Promise.all([call('flows.match',{rows:read.map(r=>({name:r.name,category:r.category,input:r.side==='in'}))}),call('quantities'),call('list',{type:'Source'})]);
    quantities=q;rows=read;const byName=new Map(sources.map(s=>[s.name.toLowerCase(),s]));
    rows.forEach((r,i)=>{r.options=found[i].options;r.flow=found[i].flow;if(!Number.isFinite(r.amount))r.use=false;const s=byName.get(r.source.toLowerCase());if(s)r.origin=refOf('Source',s);});
    await Promise.all(rows.map(fit));review();
  });
  // Finds the unit of a row among the units of its flow. Without a match the person gives a factor.
  async function fit(r){
    r.units=r.flow?await unitsOf(r.flow.id):[];delete r.chosen;r.factor=1;r.foreign=false;
    if(!r.flow)return;
    const main=r.units.find(u=>u.reference)||r.units[0],hit=r.unit?sameUnit(r.units,r.unit,u=>({name:u.unit.name,synonyms:u.synonyms})):main;
    r.chosen=hit||main;r.foreign=!hit;if(!hit)r.factor=null;
  }
  const propertyFor=unit=>quantities.map(q=>({q,u:sameUnit(q.units,unit)})).filter(x=>x.u).sort((a,b)=>(b.q.name==='Mass')-(a.q.name==='Mass')||(b.q.name==='Energy')-(a.q.name==='Energy'))[0]?.q;
  const ready=r=>r.flow&&Number.isFinite(r.amount)&&r.chosen&&(!r.foreign||r.factor>0);
  function review(){
    const missing=rows.filter(r=>r.use&&!r.flow),count=E('span','unit'),go=button('',finish,'primary');
    const tell=()=>{const use=rows.filter(r=>r.use),open=use.filter(r=>!ready(r)).length;count.textContent=open?L(open+' rows still need a choice','还有 '+open+' 行需要处理'):'';go.textContent=L('Add '+use.length+' rows','添加 '+use.length+' 行');go.disabled=!use.length||open>0;};
    const line=r=>{
      const tr=E('tr',{class:r.use?'':'faded'}),draw=()=>{
        // The same name means the same flow, unless a row already has one.
        const take=attempt(async f=>{for(const x of rows.filter(x=>x===r||!x.flow&&x.name===r.name&&x.side===r.side)){x.flow=f;await fit(x);}review();});
        const all=()=>picker('Flow',L('Flow for ','对应的流：')+r.name,take);
        const flow=button(r.flow?.name||L('Choose a flow…','选择流…'),()=>r.options.length?picker('Flow',L('Flow for ','对应的流：')+r.name,f=>f.id?take(f):all(),{rows:[...r.options,{id:'',name:L('Search the whole database…','搜索整个数据库…')}]}):all(),'pickfield'+(r.flow?'':' bad'));
        tr.replaceChildren(E('td',{},E('input',{type:'checkbox',checked:r.use,'aria-label':L('Use ','采用 ')+r.name,onchange:e=>{r.use=e.target.checked;tr.className=r.use?'':'faded';tell();}})),
          E('td',{},r.name,E('small',{},[r.category,r.note].filter(Boolean).join(' · '))),E('td',{},select([['in',L('Input','输入')],['out',L('Output','输出')],['credit',L('Credit','抵扣')]],r.side,e=>{r.side=e.target.value;})),
          E('td',Number.isFinite(r.amount)?'num':'num bad',Number.isFinite(r.amount)?number(r.amount)+' '+r.unit:L('no number: ','非数值：')+(r.raw??'')),
          E('td',{},flow,r.flow&&E('small',{},[two(flowTypes[r.flow.flowType]),r.flow.category?.split('/').slice(-2).join(' / ')].filter(Boolean).join(' · '))),
          E('td',{},r.flow?r.foreign?E('span','convert','1 '+r.unit+' =',E('input',{inputMode:'decimal',value:r.factor??'','aria-label':L('Factor for ','换算系数：')+r.name,class:r.factor>0?'':'bad',oninput:e=>{const n=readNumber(e.target.value,false);r.factor=n>0?n:null;e.target.className=r.factor?'':'bad';tell();}}),
            select(r.units.map((u,i)=>[i,u.unit.name]),r.units.indexOf(r.chosen),e=>{r.chosen=r.units[+e.target.value];}),E('input',{value:r.reason||'',placeholder:L('Why, e.g. density','依据，如密度'),'aria-label':L('Reason for the factor','换算依据'),oninput:e=>{r.reason=e.target.value;}})):r.chosen.unit.name+(r.unit?'':L(' (assumed)','（默认）')):null));
      };draw();return tr;
    };
    body.replaceChildren(E('p','note',L('Check the flow of each row. Rows without a matching flow can be linked to a similar one or get a new flow.','请核对每行对应的流。没有匹配的行可选择相近的流，或新建流。')),
      E('div','matrix',E('table','review',E('thead',{},E('tr',{},['',L('In the table','表格中'),L('Side','方向'),L('Amount','数量'),L('Flow in the database','数据库中的流'),L('Unit','单位')].map(t=>E('th',{},t)))),E('tbody',{},rows.map(line)))));
    tell();steps(button(L('Back','返回'),columnsStep),missing.length?button(L('Create '+new Set(missing.map(r=>r.name)).size+' missing flows…','新建缺少的 '+new Set(missing.map(r=>r.name)).size+' 个流…'),()=>create(missing)):null,count,go);
  }
  function create(missing){
    const names=[...new Map(missing.map(r=>[r.name,r])).values()].map(r=>({name:r.name,type:'PRODUCT_FLOW',property:(propertyFor(r.unit)||quantities.find(q=>q.name==='Mass')||quantities[0])?.id})),folder=E('input',{value:process.category||'','aria-label':L('Folder','分类')});
    const x=dialog(L('New flows','新建流'),[field(L('Folder','分类'),folder),E('div','matrix',E('table',{},E('tbody',{},names.map(n=>E('tr',{},E('td',{},n.name),E('td',{},select(Object.entries(flowTypes).map(([k,t])=>[k,two(t)]),n.type,e=>{n.type=e.target.value;},{'aria-label':L('Type of ','类型：')+n.name})),E('td',{},select(quantities.map(q=>[q.id,q.name]),n.property,e=>{n.property=e.target.value;},{'aria-label':L('Property of ','流属性：')+n.name}))))))) ],
      [button(L('Cancel','取消'),()=>x.close()),button(L('Create','创建'),attempt(async()=>{
        const {ids}=await call('flows.create',{label:'Create '+names.length+' flows from a table',flows:names.map(n=>({name:n.name,category:folder.value.trim(),flowType:n.type,flowProperties:[{flowProperty:{'@type':'FlowProperty','@id':n.property,name:quantities.find(q=>q.id===n.property)?.name},isRefFlowProperty:true,conversionFactor:1}]}))});
        const by=new Map(names.map((n,i)=>[n.name,{id:ids[i],name:n.name,flowType:n.type,category:folder.value.trim()}]));
        for(const r of missing){r.flow=by.get(r.name);await fit(r);}x.close();review();}),'primary')]);
  }
  const finish=attempt(async()=>{
    const use=rows.filter(r=>r.use&&ready(r)),suppliers=new Map();
    for(const r of use)if(r.provider&&r.flow.flowType!=='ELEMENTARY_FLOW'&&!suppliers.has(r.flow.id))suppliers.set(r.flow.id,await call('providers',{flow:r.flow.id}));
    add(use.map(r=>{
      const e={isInput:r.side==='in',amount:r.foreign?+(r.amount*r.factor).toPrecision(15):r.amount,flow:{...refOf('Flow',r.flow),flowType:r.flow.flowType},unit:r.chosen.unit,flowProperty:r.chosen.flowProperty,place:r.flow.category};
      if(r.side==='credit'&&r.flow.flowType!=='ELEMENTARY_FLOW'){e.isAvoidedProduct=true;e.isInput=r.flow.flowType==='PRODUCT_FLOW';}
      const p=suppliers.get(r.flow.id)?.find(p=>p.name.toLowerCase()===r.provider.toLowerCase()||p.id===r.provider);if(p)e.defaultProvider=refOf('Process',p);
      if(r.note)e.description=r.note;
      const source=r.origin||(r.source?{name:r.source}:proof.source),v={...(source&&{source}),...(r.page&&{page:r.page}),...(r.table&&{table:r.table}),...(r.foreign&&{original:{amount:r.amount,unit:r.unit,factor:r.factor,...(r.reason&&{note:r.reason})}})};
      if(Object.keys(v).length)e.evidence=v;return e;}));
    d.close();
  });
  if(data)attempt(async()=>take(await sheet(new Blob([data]))))();else start();
}
