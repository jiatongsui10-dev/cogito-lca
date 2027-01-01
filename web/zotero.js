import {L,E,call,button,select,toast,attempt,dialog,fill,mark as labelled} from './ui.js';
import {open,refresh,reloadTabs} from './app.js';

// Sources from the Zotero on this computer. The app only reads there.
const address=(kind,z,key,page)=>'zotero://'+kind+'/'+(z.library==='user'?'library':z.library)+'/items/'+key+(page?'?page='+page:'');
export const pageLink=(z,page)=>z?.attachment?E('a',{class:'btn small',href:address('open-pdf',z,z.attachment,page),target:'_blank',rel:'noreferrer'},L('Open in Zotero','在 Zotero 中打开')):null;

// Chooses items. With a source, a single item is linked to it.
export const fromZotero=attempt(async(source)=>{
  const {libraries}=await call('zotero.libraries'),chosen=new Map(),q=E('input',{type:'search',placeholder:L('Search title, author, year','搜索标题、作者、年份')}),list=E('div','pick-list');let library='user',timer,seq=0;
  const go=button('',attempt(async()=>{
    go.disabled=true;go.textContent=L('Working…','处理中…');
    try{const r=await call('zotero.add',{library,items:[...chosen.keys()],...(source&&{source})}),n=k=>r.results.filter(x=>x.state===k).length,bare=r.results.filter(x=>!x.file).length;d.close();await refresh();reloadTabs();
      toast(source?L('Linked to Zotero','已关联 Zotero'):[n('added')&&L(n('added')+' added','新增 '+n('added')),n('linked')&&L(n('linked')+' linked','关联 '+n('linked')),n('known')&&L(n('known')+' already here','已存在 '+n('known')),bare&&L(bare+' without a file','无附件 '+bare)].filter(Boolean).join(', '));
      if(r.results.length===1&&!source)open('Source',r.results[0].id,r.results[0].name);
    }finally{paint();}
  }),'primary'),paint=()=>{go.textContent=source?L('Link','关联'):L('Add '+chosen.size,'添加 '+chosen.size+' 项');go.disabled=!chosen.size;};
  const load=attempt(async()=>{
    const n=++seq,{rows}=await call('zotero.search',{library,query:q.value});if(n!==seq)return;
    fill(list,rows.length?rows.map(r=>E('label','check',E('input',{type:source?'radio':'checkbox',name:'zotero',checked:chosen.has(r.key),onchange:e=>{if(source)chosen.clear();e.target.checked?chosen.set(r.key,r):chosen.delete(r.key);paint();}}),E('span',{},r.title,E('small',{},[r.by,r.year,r.source&&L('already here','已存在')].filter(Boolean).join(' · ')))))
      :E('p','empty',L('Nothing found','未找到')));});
  q.oninput=()=>{clearTimeout(timer);timer=setTimeout(load,250);};paint();
  const d=dialog(source?L('Link to an item in Zotero','关联 Zotero 条目'):L('Sources from Zotero','从 Zotero 添加来源'),[E('div','row',libraries.length>1&&select(libraries.map(l=>[l.id,l.name||L('My library','我的文库')]),library,e=>{library=e.target.value;chosen.clear();paint();load();},{'aria-label':L('Library','文库')}),q),list,
    E('p','note',L('A copy of the PDF is kept in this database. Zotero itself is not changed.','PDF 的副本将保存在此数据库中，不会更改 Zotero。'))],[button(L('Cancel','取消'),()=>d.close()),go]);
  await load();q.focus();
});
const words={same:['The item and its file are where they were.','条目及附件位置未变。'],changed:['The file in Zotero has changed. The copy here is still the one your evidence was taken from.','Zotero 中的文件已更改。此处的副本仍是取证时所用的文件。'],'new-file':['Zotero has a file for this item that is not linked yet.','Zotero 中有尚未关联的附件。'],moved:['The file has moved in Zotero. It was found again by its content.','文件在 Zotero 中已移动，已按内容重新找到。'],
  'file-gone':['The item is still there, but its file is not. The copy here stays.','条目仍在，但附件已不在。此处的副本保留。'],gone:['The item is no longer in Zotero. The copy here stays.','该条目已不在 Zotero 中。此处的副本保留。']};
export function zoteroSection(o,file,tab){
  const z=o.zotero,out=E('div',{});if(!z)return E('div','row',button(L('Link to Zotero…','关联 Zotero…'),()=>fromZotero(o['@id']),'small'));
  const follow=(replace)=>attempt(async()=>{await call('zotero.follow',{id:o['@id'],file:replace});await refresh();toast(L('Saved','已保存'));tab.load();});
  return E('div','zotero',E('div','row',E('a',{class:'btn small',href:address('select',z,z.item),target:'_blank',rel:'noreferrer'},L('Show in Zotero','在 Zotero 中显示')),pageLink(z),button(labelled('search',L('Check the link','检查关联')),attempt(async()=>{
    const r=await call('zotero.check',{id:o['@id']});fill(out,E('p','finding '+(r.state==='same'?'note':'warning'),L(...words[r.state])+(r.found?' '+r.found.name:'')),r.found&&!tab.dirty&&E('div','row',r.state==='moved'?button(L('Use the new place','采用新位置'),follow(false),'small'):button(file?L('Replace the copy here','替换此处的副本'):L('Take over the file','取用该文件'),follow(true),'small')));
  }),'small')),out);
}
