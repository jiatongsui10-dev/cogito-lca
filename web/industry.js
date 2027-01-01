import {L,E,call,sheet,button,field,select,toast,attempt,dialog,picker,save,number} from './ui.js';
import {open,refresh} from './app.js';

// Flow sheets of HSC Sim come in, tables for One Click LCA go out. Both can use a flow mapping file of openLCA.
const choose=(accept,run)=>{const f=E('input',{type:'file',accept,onchange:attempt(async()=>{if(f.files[0])await run(f.files[0]);})});f.click();};
const mappingButton=run=>button(L('Use a mapping file','使用映射文件'),()=>choose('.csv,.txt',async f=>{const [t]=await sheet(f);await run(await call('mapping.read',{rows:t.rows}),f.name);}),'small');
const bytes=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));

export const addFlowSheet=()=>choose('.json',flowSheet);
export async function flowSheet(file){
  const text=await file.text();let r=await call('hsc.read',{text});
  const name=E('input',{value:r.name||file.name.replace(/\.json$/i,''),maxLength:255}),body=E('div',{});
  const paint=()=>body.replaceChildren(E('div','scroll',E('table',{},E('thead',{},E('tr',{},...['',L('Stream','物流'),L('Per hour','每小时'),L('Flow in this database','当前数据库中的流'),L('Main product','主产品')].map((t,i)=>E('th',i===2?'num':'',t)))),
    E('tbody',{},...r.streams.map(s=>E('tr',{},E('td',{},s.isInput?L('In','输入'):L('Out','输出')),E('td',{},s.name,s.type&&E('small','block',s.type)),E('td','num',number(s.amount*(s.factor??1))+(s.factor===undefined?' '+s.unit:'')),
      E('td',{},button(s.flowName||L('New flow','新建流'),()=>picker('Flow',L('Flow for ','对应的流：')+s.name,f=>{Object.assign(s,{flow:f.id,flowName:f.name});for(const k of ['factor','property','flowUnit','provider'])delete s[k];paint();}),'link'),
        s.flow&&button('×',()=>{s.flow=s.flowName='';for(const k of ['factor','property','flowUnit','provider'])delete s[k];paint();},'icon',{'aria-label':L('Use a new flow for ','新建流：')+s.name})),
      E('td',{},!s.isInput&&E('input',{type:'radio',name:'hsc-main',checked:s.main,'aria-label':L('Main product: ','主产品：')+s.name,onchange:()=>{r.streams.forEach(x=>{x.main=x===s;});}}))))))));
  paint();
  const d=dialog(L('Flow sheet ','流程图：')+file.name,[E('p','note',L('Becomes one process with the amounts of one hour of operation.','生成一个过程，数量为运行一小时的量。')+(r.skipped?L(' '+r.skipped+' streams without a name or a number are left out.',' 已略去 '+r.skipped+' 条没有名称或数值的物流。'):'')),
    field(L('Name','名称'),name),body,E('div','row',mappingButton(async list=>{const kept=r.streams;r=await call('hsc.read',{text,mapping:list});r.streams.forEach((s,i)=>{s.main=kept[i].main;if(!s.flow&&kept[i].flow)Object.assign(s,{flow:kept[i].flow,flowName:kept[i].flowName});});paint();toast(L(r.streams.filter(s=>s.flow).length+' of '+r.streams.length+' streams have a flow','已有 '+r.streams.filter(s=>s.flow).length+' / '+r.streams.length+' 条物流对应到流'));}))],
    [button(L('Cancel','取消'),()=>d.close()),button(L('Create the process','创建过程'),attempt(async()=>{const x=await call('hsc.create',{name:name.value,streams:r.streams});d.close();await refresh();open('Process',x.id,x.name);}),'primary')]);
  d.classList.add('wide');
}

export function oneClick(o,dirty){
  let mapping=[];const used=E('small',{},L('Without a mapping, openLCA IDs stand in the place of EPD numbers, and One Click LCA asks for a match.','没有映射时，EPD 编号处填写 openLCA ID，One Click LCA 会要求匹配。')),scope=select([['one',L('This process','此过程')],['folder',L('All processes in its folder','同一文件夹中的所有过程')]]);
  const d=dialog(L('Table for One Click LCA','One Click LCA 表格'),[field(L('Processes','过程'),scope),E('div','row',mappingButton((list,name)=>{mapping=list;used.textContent=name+' · '+list.length;}),used),dirty&&E('p','note',L('Unsaved changes are not in the table.','表格不包含未保存的修改。'))],
    [button(L('Cancel','取消'),()=>d.close()),button(L('Export','导出'),attempt(async()=>{
      const ids=scope.value==='one'?[o['@id']]:(await call('list',{type:'Process'})).filter(p=>(p.category||'')===(o.category||'')).map(p=>p.id),r=await call('oneclick',{ids,mapping}),n=r.left.emissions+r.left.products+r.left.transport;
      save(('OneClickLCA '+(ids.length===1?o.name:o.category||'processes')).replace(/[<>:"/\\|?*]/g,'_')+(ids.length===1?'.xlsx':'.zip'),new Blob([bytes(r.data)]));d.close();
      toast(L(r.rows+' rows exported. Left out, because the table has no place for them: '+r.left.emissions+' emissions and resources, '+r.left.products+' by-products, '+r.left.transport+' transports.','已导出 '+r.rows+' 行。表格无法容纳而略去：'+r.left.emissions+' 条排放与资源，'+r.left.products+' 个副产品，'+r.left.transport+' 项运输。'));
    }),'primary')]);
}
