import {L,E,button,field,select,dialog,fill,two} from './ui.js';
import {grid,removeButton,section} from './forms.js';

// Analysis groups of a product system. The modules of EN 15804 are a standard. The others are suggestions of this program for lithium work and can be renamed freely.
export const colors=['#4477aa','#ee6677','#228833','#ccbb44','#66ccee','#aa3377','#999933','#882255','#44aa99','#cc6677','#117733','#88ccee','#ddaa33','#555555'];
const supply=[['Energy supply','能源供应'],['Reagents','试剂'],['Waste and residues','废物与残渣']];
export const templates=[
  {id:'en15804',standard:true,name:['EN 15804: modules A1 to D','EN 15804：模块 A1 至 D'],note:['The names are the modules of the standard. Which process belongs to which module follows from the standard and the product category rules, not from this program.','名称为标准规定的模块。各过程归属哪个模块由标准和产品类别规则决定，而非本程序。'],
    groups:[['A1','Raw materials','原材料'],['A2','Transport to the plant','运输至工厂'],['A3','Manufacturing','制造'],['A4','Transport to the site','运输至现场'],['A5','Installation','安装'],['B1','Use','使用'],['B2','Maintenance','维护'],['B3','Repair','维修'],['B4','Replacement','更换'],['B5','Refurbishment','翻新'],['B6','Operational energy','运行能耗'],['B7','Operational water','运行水耗'],['C1','Demolition','拆除'],['C2','Transport to disposal','运输至处置'],['C3','Waste processing','废物处理'],['C4','Disposal','处置'],['D','Benefits beyond the system','系统边界外的收益']].map(([k,en,zh])=>({name:[k,k],hint:[en,zh]}))},
  {id:'a123',standard:true,name:['EN 15804: cradle to gate in one module','EN 15804：从摇篮到大门合为一个模块'],note:['A1 to A3 may be declared as one module.','A1 至 A3 可合并申报。'],groups:[['A1A2A3','Product stage','生产阶段'],['C1','Demolition','拆除'],['C2','Transport to disposal','运输至处置'],['C3','Waste processing','废物处理'],['C4','Disposal','处置'],['D','Benefits beyond the system','系统边界外的收益']].map(([k,en,zh])=>({name:[k,k],hint:[en,zh]}))},
  {id:'brine',name:['Lithium from salt lakes','盐湖提锂'],groups:[['Brine extraction','卤水开采'],['Evaporation ponds','蒸发池'],['Adsorption or membranes','吸附或膜分离'],['Removal of impurities','除杂'],['Precipitation','沉锂'],['Drying and packing','干燥包装'],...supply].map(name=>({name}))},
  {id:'ore',name:['Lithium from ore','矿石提锂'],groups:[['Mining','采矿'],['Concentration of the ore','选矿'],['Calcination','焙烧转型'],['Acid roasting and leaching','酸化焙烧与浸出'],['Removal of impurities','除杂'],['Precipitation','沉锂'],['Drying and packing','干燥包装'],...supply].map(name=>({name}))},
  {id:'recycling',name:['Battery recycling','电池回收'],groups:[['Collection and transport','收集与运输'],['Discharge and dismantling','放电与拆解'],['Crushing and sorting','破碎分选'],['Thermal treatment','热处理'],['Leaching','浸出'],['Separation and extraction','分离萃取'],['Precipitation and crystallisation','沉淀结晶'],...supply,['Credits for recovered products','回收产品抵扣']].map(name=>({name}))}
];
export function groupSection(o,model,edit,tab){
  return section(tab,'groups',L('Analysis groups','分析组'),(o.analysisGroups||[]).length||'',()=>{
    const box=E('div',{}),list=()=>o.analysisGroups||[],of=id=>list().find(g=>g.processes?.some(p=>p['@id']===id))?.name||'';
    const set=(id,name)=>edit(()=>{const info=model().info.get(id);o.analysisGroups=list().map(g=>({...g,processes:[...(g.processes||[]).filter(p=>p['@id']!==id),...(g.name===name?[{'@type':info?.type||'Process','@id':id,name:info?.name||o.processes?.find(p=>p['@id']===id)?.name}]:[])]}));});
    const start=()=>{
      const note=E('p','note'),names=E('div',{}),choice=select(templates.map(t=>[t.id,(t.standard?'':L('Suggestion: ','建议模板：'))+two(t.name)]),templates[0].id,()=>show()),on=new Set();
      const show=()=>{const t=templates.find(t=>t.id===choice.value);on.clear();note.textContent=t.standard?two(t.note):L('A suggestion of this program, not a standard. Every group can be renamed or removed.','本程序的建议模板，并非标准。各组均可重命名或移除。');
        fill(names,E('div','checks',t.groups.map(g=>{const n=two(g.name),have=list().some(x=>x.name===n);if(!have)on.add(n);return E('label','check',E('input',{type:'checkbox',checked:!have,disabled:have,onchange:e=>{on[e.target.checked?'add':'delete'](n);}}),E('span',{},n,g.hint&&E('small',{},' '+two(g.hint)),have&&E('small',{},' '+L('already there','已有'))));})));};
      show();const d=dialog(L('Groups from a template','从模板添加分析组'),[field(L('Template','模板'),choice),note,names],[button(L('Cancel','取消'),()=>d.close()),button(L('Add the groups','添加分析组'),()=>{const add=[...on];d.close();if(add.length)edit(()=>{const n=list().length;o.analysisGroups=[...list(),...add.map((name,i)=>({name,color:colors[(n+i)%colors.length],processes:[]}))];});paint();},'primary')]);
    };
    const assign=()=>{
      // A system with fixed links names its processes. Otherwise the ones on the diagram are offered.
      const info=model().info,root=o.refProcess?.['@id'],all=(o.processes?.length>1?o.processes.map(p=>p['@id']):[...info.keys()]).filter(id=>id!==root).map(id=>({id,name:info.get(id)?.name||o.processes?.find(p=>p['@id']===id)?.name||id,location:info.get(id)?.location||''}));
      const find=E('input',{type:'search',placeholder:L('Search processes','搜索过程'),oninput:()=>show()}),out=E('div','scroll short'),left=E('p','note');
      const count=()=>{const n=all.filter(p=>!of(p.id)).length;left.textContent=L(n+' of '+all.length+' processes have no group. They count for the group that they supply.',all.length+' 个过程中有 '+n+' 个未分组，计入其所供应的组。');};
      const show=()=>{const words=find.value.toLowerCase().split(/\s+/).filter(Boolean),rows=all.filter(p=>words.every(w=>p.name.toLowerCase().includes(w))).sort((a,b)=>!!of(a.id)-!!of(b.id)||a.name.localeCompare(b.name));count();
        fill(out,grid([L('Process','过程'),L('Analysis group','分析组')],rows.slice(0,300).map(p=>E('tr',{},E('td',{},p.name,p.location&&E('small',{},p.location)),E('td',{},select([['',L('None','无')],...list().map(g=>[g.name,g.name])],of(p.id),e=>{set(p.id,e.target.value);count();},{'aria-label':L('Group of ','分组：')+p.name})))),'plain assign')||E('p','empty',L('Nothing found','没有找到')),rows.length>300&&E('p','note',L('The first 300 are shown. Search for the others.','仅显示前 300 个，其余请搜索。')));};
      show();const d=dialog(L('Assign processes to groups','将过程分配到分析组'),[left,find,out],[button(L('Done','完成'),()=>d.close(),'primary')]);d.addEventListener('close',paint);
    };
    const change=(g,x)=>{edit(()=>{o.analysisGroups=list().map(y=>y===g?{...g,...x}:y);});paint();};
    const paint=()=>fill(box,E('div','row',button(L('From a template…','从模板添加…'),start,'small'),list().length>0&&button(L('Assign processes…','分配过程…'),assign,'small')),
      E('p','note',L('Results can be split by group. Choose a process in the diagram to add it, or assign several here. Everything a group needs belongs to it, up to the next group.','结果可按分析组拆分。在图中选中过程即可加入，也可在此批量分配。组内过程所需的上游均计入该组，直到遇到另一组。')),
      grid(['',L('Name','名称'),L('Processes','过程'),''],list().map(g=>E('tr',{},E('td',{},E('input',{type:'color',value:g.color||'#888888','aria-label':L('Colour of ','颜色：')+g.name,onchange:e=>change(g,{color:e.target.value})})),E('td',{},E('input',{value:g.name,'aria-label':L('Name','名称'),onchange:e=>change(g,{name:e.target.value.trim()})})),
        E('td',(g.processes||[]).length?'':'faded',(g.processes||[]).map(p=>p.name).join(', ')||L('empty','空')),E('td',{},removeButton(g.name,()=>{edit(()=>{o.analysisGroups=list().filter(x=>x!==g);});paint();})))),'groups')||E('p','note',L('No groups yet','暂无分析组')));
    paint();return box;
  });
}
