import {L,E,call,button,field,select,toast,attempt,dialog,picker,save,number} from './ui.js';
import {open,refresh} from './app.js';

// openEPD files: every value comes in, and going out the person sees which category becomes which indicator.
export const addOpenEpd=()=>{const f=E('input',{type:'file',accept:'.json',onchange:attempt(async()=>{if(f.files[0])await openEpd(f.files[0]);})});f.click();};
const heads=list=>E('thead',{},E('tr',{},...list.map(([t,c])=>E('th',c||'',t))));
export async function openEpd(file){
  const text=await file.text(),r=await call('openepd.read',{text}),targets={},pairs={},body=E('div',{});
  for(const s of r.sets){targets[s.method]=s.target;pairs[s.method]=s.pairs;}
  const paint=()=>body.replaceChildren(...r.sets.flatMap(s=>{
    const scopes=[...new Set(s.rows.flatMap(x=>Object.keys(x.values)))].sort();
    return [E('div','grid2',field(s.method,select([['',L('New impact method from this file','根据此文件新建影响评价方法')],...r.methods.map(m=>[m.id,m.name])],targets[s.method],attempt(async e=>{targets[s.method]=e.target.value;pairs[s.method]=await call('openepd.pairs',{text,set:s.method,method:e.target.value});paint();})),L('Impact method in this database','当前数据库中的影响评价方法'))),
      E('div','scroll',E('table','',heads([[L('Indicator','指标')],[L('Category in this database','当前数据库中的类别')],...scopes.map(x=>[x,'num'])]),E('tbody',{},...s.rows.map(x=>{const p=pairs[s.method][x.code];return E('tr',{},E('td',{},x.name,E('small','block',x.code+' · '+x.unit)),
        E('td',{},targets[s.method]?button(p?.name||L('New category','新建类别'),()=>picker('ImpactCategory',x.name,c=>{pairs[s.method]={...pairs[s.method],[x.code]:{id:c.id,name:c.name}};paint();}),'link'):L('New category','新建类别')),...scopes.map(k=>E('td','num',x.values[k]===undefined?'':number(x.values[k]))));}))))];
  }));
  paint();
  const d=dialog(r.name,[E('p',{},[number(r.declared.amount)+' '+r.declared.unit,r.maker,r.until&&L('valid until ','有效期至 ')+r.until].filter(Boolean).join(' · ')),r.here&&E('p','finding error',L('This declaration is already in the database.','该声明已在数据库中。')),E('p','note',L('Indicators without a matching category get a new one, so no value is lost.','没有对应类别的指标会新建类别，不会丢失数值。')),body],
    [button(L('Cancel','取消'),()=>d.close()),button(L('Add the EPD','添加 EPD'),attempt(async()=>{const x=await call('openepd.create',{text,targets,pairs});d.close();await refresh();open('Epd',x.id,x.name);}),'primary',{disabled:r.here})]);d.classList.add('wide');
}
export async function writeOpenEpd(o){
  const {table,methods,indicators}=await call('openepd.table',{id:o['@id']}),of=new Map(indicators.map(i=>[i.code,i]));if(!table.length)throw Error(L('This EPD has no modules with results','该 EPD 没有带结果的模块'));
  const d=dialog(L('Write as openEPD','导出为 openEPD'),[E('p','note',L('Check the pairs. Categories without an indicator are left out. Phosphorus is converted to phosphate, as the format asks.','请核对对应关系。未对应指标的类别不会导出。按格式要求，磷会换算为磷酸盐。')),
    ...table.flatMap(s=>[field(L('Method of ','方法：')+(s.name||'—'),select(methods.map(m=>[m,m]),s.method,e=>{s.method=e.target.value;})),
      E('div','scroll',E('table','',heads([[L('Impact category','影响类别')],[L('openEPD indicator','openEPD 指标')]]),E('tbody',{},...s.rows.map(r=>E('tr',{},E('td',{},r.name,E('small','block',r.unit)),E('td',{},select([['',L('Leave out','不导出')],...r.codes.map(c=>[c,c+' · '+of.get(c).name])],r.code,e=>{r.code=e.target.value;})))))))])],
    [button(L('Cancel','取消'),()=>d.close()),button(L('Save the file','保存文件'),attempt(async()=>{
      const r=await call('openepd.write',{id:o['@id'],table});save(o.name.replace(/[<>:"/\\|?*]/g,' ')+'.openepd.json',new Blob([JSON.stringify(r.doc,null,1)],{type:'application/json'}));d.close();
      toast(r.left.length?L('Saved. Left out: ','已保存。未导出：')+r.left.join(', '):L('Saved','已保存'));}),'primary')]);d.classList.add('wide');
}
