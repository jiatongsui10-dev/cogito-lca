import {zoteroSection} from './zotero.js';
import {build} from './paper.js';
import {L,E,call,button,field,select,toast,attempt,dialog,picker,attach,attachedUrl,mark as labelled} from './ui.js';
import {open,refresh,reloadTabs} from './app.js';
import {resultPage,epdPage} from './epd.js';
import {dynamicsPage} from './dynamics.js';
import {placeShape,regional} from './maps.js';
import {similarCategories} from './coverage.js';
import {section,refOf,text,long,numeric,formulaInput,refField,refButton,check,grid,head,removeButton,uncertaintyButton,parameterTable,sheetKeys} from './forms.js';

// Editors of the data sets that processes, flows and methods refer to.
export const blanks={
  UnitGroup:{units:[]},FlowProperty:{flowPropertyType:'PHYSICAL_QUANTITY'},Location:{code:''},Currency:{code:'',conversionFactor:1},
  DQSystem:{hasUncertainties:false,indicators:[]},ImpactMethod:{impactCategories:[]},ImpactCategory:{refUnit:'',impactFactors:[],parameters:[]},Result:{flowResults:[],impactResults:[]},Epd:{product:{amount:1},modules:[]},
  SdModel:{time:{start:0,stop:10,step:1,unit:'a'},variables:[],lca:{parameters:[],systems:[]}}
};
const star=(on,title,run)=>E('button',{type:'button',class:'star','aria-pressed':String(!!on),title,onclick:run},on?'★':'☆');
const cell=(...c)=>E('td',{},...c);
const input=(o,key,touch,label,props={})=>E('input',{value:o[key]??'','aria-label':label,'data-col':key,oninput:e=>{o[key]=e.target.value;touch();},...props});

export const records={
  Result(page,o,touch,_,tab){resultPage(page,o,touch,tab);},
  Epd(page,o,touch,_,tab){epdPage(page,o,touch,tab);},
  SdModel(page,o,touch,_,tab){dynamicsPage(page,o,touch,tab);},
  UnitGroup(page,o,touch){
    const box=E('div',{});sheetKeys(box);
    const main=u=>{const by=u.conversionFactor;if(!(by>0))return;for(const x of o.units){x.conversionFactor=x===u?1:+(x.conversionFactor/by).toPrecision(15);delete x.isRefUnit;}u.isRefUnit=true;touch();paint();};
    const paint=()=>{
      const ref=o.units.find(u=>u.isRefUnit)?.name||'';
      box.replaceChildren(head(L('Units','单位'),o.units.length,button(labelled('plus',L('Unit','单位')),()=>{o.units.push({'@type':'Unit','@id':crypto.randomUUID(),name:'',conversionFactor:1,...(!o.units.length&&{isRefUnit:true})});touch();paint();box.querySelector('tbody tr:last-child input')?.focus();},'small')),
        grid(['',L('Name','名称'),L('1 unit in '+(ref||'the reference unit'),'1 单位等于多少 '+(ref||'参考单位')),L('Synonyms, separated by ;','同义词，用 ; 分隔'),L('Description','说明'),''],o.units.map(u=>E('tr',{class:u.isRefUnit?'ref':''},
          cell(star(u.isRefUnit,L('Reference unit','参考单位'),()=>main(u))),cell(input(u,'name',touch,L('Name','名称'))),
          cell(numeric(u,'conversionFactor',touch,{disabled:!!u.isRefUnit,'data-col':'factor','aria-label':L('Conversion factor of ','换算系数：')+u.name})),
          cell(E('input',{value:(u.synonyms||[]).join('; '),'aria-label':L('Synonyms','同义词'),oninput:e=>{const s=e.target.value.split(/[;；]/).map(x=>x.trim()).filter(Boolean);if(s.length)u.synonyms=s;else delete u.synonyms;touch();}})),
          cell(input(u,'description',touch,L('Description','说明'))),cell(u.isRefUnit?null:removeButton(u.name,()=>{o.units.splice(o.units.indexOf(u),1);touch();paint();})))),'starred')||'');
    };paint();
    page.append(...(o['@id']?[E('div','grid2',refField(L('Default flow property','默认流属性'),o,'defaultFlowProperty','FlowProperty',touch))]:[]),box);
  },
  FlowProperty(page,o,touch){
    page.append(E('div','grid2',field(L('Type','类型'),select([['PHYSICAL_QUANTITY',L('Physical','物理量')],['ECONOMIC_QUANTITY',L('Economic','经济量')]],o.flowPropertyType||'PHYSICAL_QUANTITY',e=>{o.flowPropertyType=e.target.value;touch();})),
      refField(L('Unit group','单位组'),o,'unitGroup','UnitGroup',touch,{clear:false})));
    if(o.unitGroup)page.append(E('p',{},button(L('Open the unit group','打开单位组'),()=>open('UnitGroup',o.unitGroup['@id'],o.unitGroup.name),'link')));
  },
  Source(page,o,touch,{file},tab){
    page.append(long(L('Reference','文献条目'),o,'textReference',touch),E('div','grid2',field(L('Year','年份'),numeric(o,'year',touch)),text(L('Link or DOI','链接或 DOI'),o,'url',touch)));
    const link=/^https?:\/\//i.test(o.url||'')?o.url:/^10\.\d{4,}\//.test(o.url||'')?'https://doi.org/'+o.url:'';
    if(link)page.append(E('p',{},E('a',{href:link,target:'_blank',rel:'noreferrer'},link)));
    page.append(E('h3',{},L('Attached file','附件')));
    if(!o['@id']){page.append(E('p','note',L('Save the source before attaching a file.','请先保存来源，再添加附件。')));return;}
    const choose=E('input',{type:'file',hidden:true,onchange:attempt(async()=>{const f=choose.files[0];if(!f)return;await attach(o['@id'],f);const kept=tab.dirty;tab.kept.file={name:f.name,size:f.size,readable:/\.(pdf|txt|md|csv|tsv|xlsx)$/i.test(f.name)};toast(L('File attached','已添加附件'));paint(tab.kept.file);if(!kept)tab.load();})}),box=E('div','row');
    const paint=f=>box.replaceChildren(...[...(f?[E('a',{class:'btn',href:attachedUrl(o['@id']),download:f.name},f.name),E('span','unit',Math.ceil(f.size/1024).toLocaleString()+' kB'),f.readable&&button(L('Read','阅读'),()=>open('paper',o['@id'],o.name)),f.readable&&button(L('Build a model…','建立模型…'),()=>build(o['@id'],o.name)),button(L('Remove file','移除附件'),attempt(async()=>{await call('detach',{id:o['@id']});tab.kept.file=null;paint(null);}))]:[]),button(f?L('Replace…','替换…'):L('Attach a file…','添加附件…'),()=>choose.click()),choose].filter(Boolean));
    paint(file);page.append(box,zoteroSection(o,file,tab),E('p','note',L('A .zolca or JSON-LD export asks whether to include attached files. Other formats leave them out.'+(o.externalFile?' openLCA names this file: '+o.externalFile:''),'导出 .zolca 或 JSON-LD 时会询问是否包含附件，其他格式不含附件。'+(o.externalFile?' openLCA 中的文件名：'+o.externalFile:''))));
  },
  Actor(page,o,touch){
    page.append(E('div','grid2',text(L('E-mail','电子邮箱'),o,'email',touch),text(L('Website','网站'),o,'website',touch),text(L('Telephone','电话'),o,'telephone',touch),text(L('Fax','传真'),o,'telefax',touch),
      text(L('Address','地址'),o,'address',touch),text(L('Postal code','邮编'),o,'zipCode',touch),text(L('City','城市'),o,'city',touch),text(L('Country','国家'),o,'country',touch)));
  },
  Location(page,o,touch){
    page.append(E('div','grid3',text(L('Code','代码'),o,'code',touch,{placeholder:'CN'}),field(L('Latitude','纬度'),numeric(o,'latitude',touch)),field(L('Longitude','经度'),numeric(o,'longitude',touch))));
    page.append(placeShape(o,touch));
  },
  Currency(page,o,touch){
    const own=!o.refCurrency||o.refCurrency['@id']===o['@id'];
    page.append(E('div','grid2',text(L('Code','代码'),o,'code',touch,{placeholder:'EUR'}),field(o['@id']&&!own?L('Worth of 1 unit in '+o.refCurrency.name,'1 单位折合 '+o.refCurrency.name):L('Conversion factor to the reference currency','对参考货币的换算系数'),numeric(o,'conversionFactor',touch,{disabled:!!o['@id']&&own}))));
    if(o['@id'])page.append(own?E('p','note',L('This is the reference currency.','这是参考货币。')):button(L('Use as reference currency','设为参考货币'),attempt(async()=>{
      await call('currency.reference',{id:o['@id']});toast(L('All currencies were converted','所有货币均已换算'));await refresh();reloadTabs();})));
  },
  SocialIndicator(page,o,touch){
    const unit=select([]),fill=attempt(async()=>{
      const list=o.activityQuantity?(await call('quantities')).find(q=>q.id===o.activityQuantity['@id'])?.units||[]:[];
      unit.replaceChildren(...list.map(u=>E('option',{value:u.id},u.name)));unit.disabled=!list.length;
      if(list.length&&!list.some(u=>u.id===o.activityUnit?.['@id'])){const u=list.find(u=>u.reference)||list[0];o.activityUnit={'@type':'Unit','@id':u.id,name:u.name};}
      unit.value=o.activityUnit?.['@id']||'';unit.onchange=()=>{const u=list.find(u=>u.id===unit.value);o.activityUnit={'@type':'Unit','@id':u.id,name:u.name};touch();};
    });fill();
    page.append(E('div','grid2',text(L('Activity variable','活动变量'),o,'activityVariable',touch,{placeholder:L('Worker hours','工时')}),text(L('Unit of measurement','计量单位'),o,'unitOfMeasurement',touch),
      refField(L('Quantity of the activity variable','活动变量的量'),o,'activityQuantity','FlowProperty',touch,{after:x=>{delete o.activityUnit;if(!x)delete o.activityQuantity;fill();}}),field(L('Unit of the activity variable','活动变量的单位'),unit)),long(L('Evaluation scheme','评价方案'),o,'evaluationScheme',touch));
  },
  DQSystem(page,o,touch){
    const box=E('div',{}),count=()=>o.indicators[0]?.scores.length||5;
    const paint=()=>{
      const n=o.indicators.length?count():0;
      box.replaceChildren(head(L('Indicators','指标'),o.indicators.length,
        n>0&&button(labelled('plus',L('Score','等级')),()=>{for(const x of o.indicators)x.scores.push({position:n+1,label:String(n+1),description:'',uncertainty:1});touch();paint();},'small'),
        n>1&&button(L('Remove last score','移除最后一级'),()=>{for(const x of o.indicators)x.scores.pop();touch();paint();},'small'),
        button(labelled('plus',L('Indicator','指标')),()=>{const k=o.indicators.length?count():5;o.indicators.push({name:'',position:o.indicators.length+1,scores:Array.from({length:k},(_,i)=>({position:i+1,label:o.indicators[0]?.scores[i].label||String(i+1),description:'',uncertainty:1}))});touch();paint();},'small')),
        E('div','matrix',o.indicators.length?E('table',{},E('thead',{},E('tr',{},E('th',{},L('Indicator','指标')),o.indicators[0].scores.map((s,i)=>E('th',{},E('input',{value:s.label??'','aria-label':L('Label of score ','等级名称 ')+(i+1),oninput:e=>{for(const x of o.indicators)x.scores[i].label=e.target.value;touch();}}))),E('th',{},''))),
          E('tbody',{},o.indicators.map(x=>E('tr',{},cell(E('textarea',{value:x.name,'aria-label':L('Indicator','指标'),oninput:e=>{x.name=e.target.value.replace(/\n/g,' ');touch();}})),
            x.scores.map(s=>cell(E('textarea',{value:s.description||'','aria-label':x.name+' '+s.position,oninput:e=>{s.description=e.target.value;touch();}}),o.hasUncertainties?numeric(s,'uncertainty',touch,{'aria-label':L('Uncertainty factor ','不确定性系数 ')+x.name+' '+s.position}):null)),
            cell(removeButton(x.name,()=>{o.indicators.splice(o.indicators.indexOf(x),1);o.indicators.forEach((y,i)=>{y.position=i+1;});touch();paint();})))))):E('p','note',L('Each indicator is judged on the same scale, for example 1 to 5.','各指标使用同一等级，例如 1 到 5。'))));
    };
    o.indicators??=[];o.indicators.sort((a,b)=>a.position-b.position);for(const x of o.indicators){x.scores??=[];x.scores.sort((a,b)=>a.position-b.position);}
    page.append(E('div','grid2',refField(L('Source','来源'),o,'source','Source',touch),check(L('Scores have uncertainty factors','等级带有不确定性系数'),o,'hasUncertainties',()=>{touch();paint();})),box);paint();
  },
  ImpactMethod(page,o,touch){
    o.impactCategories??=[];
    const box=E('div',{}),sets=E('div',{});let chosen=0;
    const make=()=>{
      const draft={name:'',refUnit:''},d=dialog(L('New impact category','新建影响类别'),[text(L('Name','名称'),draft,'name',()=>{}),text(L('Reference unit','参考单位'),draft,'refUnit',()=>{},{placeholder:'kg CO2 eq'})],[button(L('Create','创建'),attempt(async()=>{
        const r=await call('save',{object:{'@type':'ImpactCategory',...draft,category:o.name||'',impactFactors:[],parameters:[]}});
        o.impactCategories.push({'@type':'ImpactCategory','@id':r.id,name:r.object.name,refUnit:r.object.refUnit});d.close();touch();paint();refresh();}),'primary')]);
    };
    const paint=()=>{
      box.replaceChildren(head(L('Impact categories','影响类别'),o.impactCategories.length,button(labelled('plus',L('Add existing','添加已有')),()=>picker('ImpactCategory',L('Impact category','影响类别'),r=>{if(!o.impactCategories.some(c=>c['@id']===r.id))o.impactCategories.push({...refOf('ImpactCategory',r),refUnit:r.unit});touch();paint();}),'small'),button(labelled('plus',L('New category','新建类别')),make,'small')),
        grid([L('Name','名称'),L('Unit','单位'),''],o.impactCategories.map(c=>E('tr',{},cell(button(c.name,()=>open('ImpactCategory',c['@id'],c.name),'link')),cell(c.refUnit||''),cell(removeButton(c.name,()=>{o.impactCategories.splice(o.impactCategories.indexOf(c),1);touch();paint();})))),'plain')||'');
      const list=o.nwSets||[],s=list[chosen=Math.min(chosen,Math.max(0,list.length-1))];
      const factor=c=>s.factors.find(f=>f.impactCategory?.['@id']===c['@id'])||{impactCategory:refOf('ImpactCategory',c)};
      sets.replaceChildren(head(L('Normalisation and weighting','归一化与加权'),list.length,button(labelled('plus',L('Set','方案')),()=>{(o.nwSets??=[]).push({'@type':'NwSet','@id':crypto.randomUUID(),name:L('Set ','方案 ')+(list.length+1),weightedScoreUnit:'',factors:[]});chosen=o.nwSets.length-1;touch();paint();},'small'),s&&button(L('Remove set','移除方案'),()=>{o.nwSets.splice(chosen,1);if(!o.nwSets.length)delete o.nwSets;touch();paint();},'small')),
        ...(s?[E('div','grid3',list.length>1?field(L('Show','显示'),select(list.map((x,i)=>[i,x.name]),chosen,e=>{chosen=+e.target.value;paint();})):null,text(L('Name','名称'),s,'name',touch),text(L('Unit of the weighted score','加权总分的单位'),s,'weightedScoreUnit',touch)),
          grid([L('Impact category','影响类别'),L('Normalisation (divides)','归一化（除以）'),L('Weighting (multiplies)','加权（乘以）')],o.impactCategories.map(c=>{const f=factor(c),keep=()=>{if(!s.factors.includes(f))s.factors.push(f);touch();};
            return E('tr',{},cell(c.name),...['normalisationFactor','weightingFactor'].map(k=>cell(numeric(f,k,keep,{'data-col':k,'aria-label':c.name+' '+(k[0]==='n'?L('normalisation','归一化'):L('weighting','加权'))}))));}),'plain')]:[]));
    };
    for(const s of o.nwSets||[])s.factors??=[];
    paint();sheetKeys(sets);
    page.append(E('div','grid2',text(L('Code','代码'),o,'code',touch),refField(L('Source','来源'),o,'source','Source',touch)),box,sets);
    attempt(async()=>{const rows=new Map((await call('list',{type:'ImpactCategory'})).map(r=>[r.id,r.unit]));for(const c of o.impactCategories)c.refUnit??=rows.get(c['@id']);paint();})();
  },
  ImpactCategory(page,o,touch,{places={}},tab){
    o.impactFactors??=[];
    const box=E('div',{}),list=E('div',{}),units=new Map();let query='',shown=200;sheetKeys(box);
    const search=E('input',{type:'search',placeholder:L('Search flows','搜索流'),oninput:e=>{query=e.target.value.toLowerCase();shown=200;paint();}}),count=E('small',{});
    const row=f=>{
      // Units are fetched when a row is touched: a category may hold ten thousand factors.
      const unit=E('select',{'aria-label':L('Unit','单位')},E('option',{},f.unit?.name||'—'));
      const load=attempt(async()=>{
        if(unit.dataset.ready)return;unit.dataset.ready='1';const id=f.flow['@id'];if(!units.has(id))units.set(id,call('units',{flow:id}));
        const all=await units.get(id);unit.replaceChildren(...all.map((u,i)=>E('option',{value:i},u.unit.name)));
        let i=all.findIndex(u=>u.unit['@id']===f.unit?.['@id']&&u.flowProperty['@id']===(f.flowProperty?.['@id']??u.flowProperty['@id']));if(i<0)i=all.findIndex(u=>u.reference);
        if(!f.unit&&all[i]){f.unit=all[i].unit;f.flowProperty=all[i].flowProperty;}
        unit.value=i;unit.onchange=()=>{f.unit=all[+unit.value].unit;f.flowProperty=all[+unit.value].flowProperty;touch();};
      });
      unit.onpointerenter=load;unit.onfocus=load;if(!f.unit)load();
      return E('tr',{},cell(button(f.flow.name,()=>open('Flow',f.flow['@id'],f.flow.name),'link'),E('small',{},places[f.flow['@id']]||'')),
        cell(formulaInput(f,'value','formula',touch,{'data-col':'value','aria-label':L('Factor of ','因子：')+f.flow.name})),cell(unit),cell(refButton(f,'location','Location',L('Location','地点'),touch,{empty:L('Everywhere','不限')})),
        cell(uncertaintyButton(f,()=>f.value,touch,f.flow.name)),cell(removeButton(f.flow.name,()=>{o.impactFactors.splice(o.impactFactors.indexOf(f),1);touch();paint();})));
    };
    const paint=()=>{
      const rows=query?o.impactFactors.filter(f=>(f.flow.name+' '+(places[f.flow['@id']]||'')+' '+(f.location?.name||'')).toLowerCase().includes(query)):o.impactFactors;
      count.textContent=rows.length===o.impactFactors.length?rows.length.toLocaleString():rows.length.toLocaleString()+' / '+o.impactFactors.length.toLocaleString();
      list.replaceChildren(grid([L('Flow','流'),L('Factor or formula','因子或公式'),L('Per unit','每单位'),L('Location','地点'),L('Uncertainty','不确定性'),''],rows.slice(0,shown).map(row),'factors')||'',rows.length>shown?button(L('Show more','显示更多'),()=>{shown+=200;paint();},'small'):'');
    };paint();
    box.append(E('div','group-head',E('h3',{},L('Impact factors','特征化因子'),count),E('span','row',search,button(labelled('plus',L('Factor','因子')),()=>picker('Flow',L('Flow','流'),r=>{places[r.id]=r.category;o.impactFactors.unshift({'@type':'ImpactFactor',flow:{...refOf('Flow',r),flowType:r.flowType},value:0});query=search.value='';touch();paint();list.querySelector('tbody input')?.select();}),'small'))),list);
    page.append(E('div','grid2',text(L('Reference unit','参考单位'),o,'refUnit',touch,{placeholder:'kg CO2 eq'}),text(L('Code','代码'),o,'code',touch),
      field(L('Direction','方向'),select([['',L('Not given: decided by the flow','未指定：由流决定')],['OUTPUT',L('Outputs to nature count as positive','向自然的输出为正')],['INPUT',L('Inputs from nature count as positive','来自自然的输入为正')]],o.direction||'',e=>{if(e.target.value)o.direction=e.target.value;else delete o.direction;touch();})),
      refField(L('Source','来源'),o,'source','Source',touch)),box,parameterTable(o,'IMPACT_SCOPE',touch,touch),
      o['@id']?section(tab,'similar',L('Similar categories','相似的类别'),'',()=>similarCategories(o,open)):'',
      section(tab,'regional',L('Factors for places from a map','根据地图计算地点因子'),'',()=>regional(o,touch,paint,places,tab.regional??={})));
  }
};
