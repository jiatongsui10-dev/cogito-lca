import {L,E,say,call,send,openMap,attempt,dialog,button,select,field,toast,ask,downloadJob} from './ui.js';
import {flowSheet} from './industry.js';
import {openEpd} from './openepd.js';
import {openModel} from './dynamics.js';
import {placesFrom} from './maps.js';
import {app,refresh,dropTabs,reloadTabs,home,resetAssistant} from './app.js';

// Opening, adding and writing files of other LCA programs.
export const accept='.zolca,.zip,.7z,.spold,.xml,.csv,.xlsx';
export const readable=()=>L('openLCA (.zolca, JSON-LD), ecoSpold 1 and 2, ILCD, SimaPro CSV and Excel process files','openLCA（.zolca、JSON-LD）、ecoSpold 1 和 2、ILCD、SimaPro CSV 及 Excel 过程文件');
export const exportFormats=()=>[['zolca',L('openLCA database (.zolca)','openLCA 数据库（.zolca）')],['jsonld','openLCA JSON-LD (.zip)'],['library',L('openLCA library (.zip)','openLCA 库（.zip）')],['ilcd','ILCD (.zip)'],['ecospold1','ecoSpold 1 (.zip)'],['simapro','SimaPro CSV (.zip)'],['excel',L('Excel process files (.zip)','Excel 过程文件（.zip）')]];
const names={zolca:'openLCA',library:'openLCA library',jsonld:'openLCA JSON-LD',ecospold1:'ecoSpold 1',ecospold2:'ecoSpold 2',ilcd:'ILCD',simapro:'SimaPro CSV',excel:'Excel'};
const stages=()=>({backup:L('Backing up the database first','正在先备份数据库'),library:L('Reading the libraries','正在读取库'),receive:L('Copying the file','正在复制文件'),download:L('Loading from the server','正在从服务器加载'),start:L('Starting','正在启动'),read:L('Reading the file','正在读取文件'),unpack:L('Unpacking','正在解压'),open:L('Opening the openLCA database','正在打开 openLCA 数据库'),
  upgrade:L('Updating data from an older openLCA version','正在更新旧版 openLCA 数据'),import:L('Reading the data sets','正在读取数据集'),write:L('Saving the data','正在保存数据'),pack:L('Packing the file','正在打包文件'),collect:L('Collecting the data','正在收集数据'),finish:L('Finishing','即将完成')});
const pause=ms=>new Promise(r=>setTimeout(r,ms));

export function choose(then){
  const input=E('input',{type:'file',accept,multiple:true,onchange:()=>{if(input.files.length)then([...input.files]);}});input.click();
}
// Follows a job on the service until it ends. Returns null if the person cancels.
function progress(title){
  const text=E('p',{role:'status'}),count=E('small',{},' '),bar=E('div',{class:'bar',role:'progressbar'},E('i')),stop=button(L('Cancel','取消'),()=>{stop.disabled=true;state.cancelled=true;if(state.id)call('file.cancel',{id:state.id}).catch(()=>{});});
  const d=dialog(title,[text,bar,count],[stop]),state={id:null,cancelled:false};
  d.oncancel=e=>e.preventDefault();d.querySelector('header button').remove();
  const show=v=>{
    text.textContent=stages()[v.stage]||'';const known=v.total>0;
    bar.classList.toggle('unknown',!known);bar.firstChild.style.width=known?100*v.done/v.total+'%':'';
    if(known)bar.setAttribute('aria-valuenow',Math.round(100*v.done/v.total));else bar.removeAttribute('aria-valuenow');
    count.textContent=[names[v.found],known&&v.done.toLocaleString()+' / '+v.total.toLocaleString()].filter(Boolean).join(' · ')||' ';
  };
  return {state,show,close:()=>d.close(),async follow(){
    for(;;){
      const v=await call('file.view',{id:state.id});
      if(v.state==='failed'){if(state.cancelled)return null;throw Error(v.error);}
      if(v.state==='done')return v;
      show(v);await pause(300);
    }
  }};
}
const failed=(title,e)=>{const d=dialog(title,E('p',{},e.message),[button(L('Close','关闭'),()=>d.close(),'primary')]);};

export async function openFiles(files,{into=false,mode='keep'}={}){
  if(!into&&app.tabs.some(t=>t.dirty)&&!await ask(L('Unsaved changes','未保存的修改'),L('Open another database and lose unsaved changes?','打开其他数据库并放弃未保存的修改？'),L('Open','打开')))return;
  const title=files.length===1?files[0].name:L(files.length+' files',files.length+' 个文件'),p=progress(title);
  try{
    p.show({stage:'receive'});p.state.id=(await call('file.start')).id;
    for(const [i,f] of files.entries()){if(p.state.cancelled)break;p.show({stage:'receive',done:i,total:files.length>1?files.length:0});await send(p.state.id,f);}
    if(p.state.cancelled)return;
    await call('file.open',{id:p.state.id,into,mode});await finish(p,into);
  }catch(e){if(!p.state.cancelled)failed(L('The file could not be opened','无法打开文件'),e);}finally{p.close();}
}
// A window that was reloaded picks up the job that still runs.
export async function resume(job){
  const p=progress(job.names.join(', '));p.state.id=job.id;
  try{if(job.format)await take(p);else await finish(p,job.into);}catch(e){if(!p.state.cancelled)failed(L('The file could not be opened','无法打开文件'),e);}finally{p.close();}
}
// Data from a server: the service loads the files itself. The page stays where it is.
export async function download(name,args){
  const p=progress(name);
  try{p.show({stage:'download'});p.state.id=(await call('soda.fetch',{...args,name})).id;return await finish(p,true,true);}
  catch(e){if(!p.state.cancelled)failed(L('The data could not be loaded','无法加载数据'),e);}finally{p.close();}
}
async function finish(p,into,stay){
  const v=await p.follow();if(!v)return;
  if(!into){dropTabs();resetAssistant();}
  await refresh();if(into&&!stay)reloadTabs();if(!stay)home();p.close();
  const r=v.result,done=into?L(r.added+' added, '+r.updated+' updated, '+r.kept+' kept','新增 '+r.added+'，更新 '+r.updated+'，保留 '+r.kept):L('"'+r.database+'" is open: '+r.added.toLocaleString()+' objects from '+names[v.found],'已打开「'+r.database+'」：来自 '+names[v.found]+' 的 '+r.added.toLocaleString()+' 个对象');
  if(!r.problems.length){toast(done);return v;}
  const d=dialog(L('Opened, with remarks','已打开，但有提示'),[E('p',{},done),E('p','note',L('The reader reported the following. Check these points before you rely on results.','读取时出现以下提示，使用结果前请核对。')),
    E('ul','problems',r.problems.slice(0,100).map(([t,n])=>E('li',{},say(t)+(n>1?' ('+n.toLocaleString()+'×)':'')))),r.problems.length>100&&E('p','note',L((r.problems.length-100)+' more','另有 '+(r.problems.length-100)+' 条'))],[button(L('Close','关闭'),()=>d.close(),'primary')]);
}
async function take(p){const v=await p.follow();if(v)downloadJob(p.state.id);
  const open=v?.result?.open||[];
  if(open.length){const d=dialog(L('Exported, with a remark','已导出，但有提示'),[E('p',{},L('These product systems were written without supplier links, because they have too many links or cannot be calculated. openLCA will calculate only their reference process until you link them there.','以下产品系统因链接过多或无法计算，导出时未写入供应链接。在 openLCA 中重新链接之前，只会计算其参考过程。')),E('ul','problems',open.slice(0,100).map(n=>E('li',{},n)))],[button(L('Close','关闭'),()=>d.close(),'primary')]);}
  return !!v;}
export async function exportFile(format){
  const p=progress(L('Export ','导出 ')+app.state.database);
  try{p.show({stage:'start'});p.state.id=(await call('file.export',{format})).id;if(await take(p))toast(L('The export is ready','导出完成'));}
  catch(e){if(!p.state.cancelled)failed(L('The export did not work','导出失败'),e);}finally{p.close();}
}
// Files dropped anywhere on the window.
export function offer(files){
  if(document.querySelector('dialog[open]'))return;
  if(app.state?.database&&files.length===1&&/\.(geojson|kml)$/i.test(files[0].name))return attempt(async()=>placesFrom(await openMap(files[0])))();
  if(app.state?.database&&files.length===1&&/\.(xmile|stmx|itmx)$/i.test(files[0].name))return attempt(openModel)(files[0]);
  if(app.state?.database&&files.length===1&&/\.json$/i.test(files[0].name))return attempt(async()=>((await files[0].text()).includes('HSCSimFlowsheet')?flowSheet:openEpd)(files[0]))();
  if(!app.state?.database)return openFiles(files);
  const mode=modes(),d=dialog(files.length===1?files[0].name:L(files.length+' files',files.length+' 个文件'),[E('p',{},L('Open as a database of its own, or add the data to "'+app.state.database+'"?','作为单独的数据库打开，还是添加到「'+app.state.database+'」？')),field(L('When adding, if an object already exists','添加时，若对象已存在'),mode)],
    [button(L('Add to this database','添加到当前数据库'),()=>{d.close();openFiles(files,{into:true,mode:mode.value});}),button(L('Open as a database','作为数据库打开'),()=>{d.close();openFiles(files);},'primary')]);
}
export const modes=()=>select([['keep',L('Keep the version already here','保留现有版本')],['replace',L('Replace with the imported version','用导入版本覆盖')]]);
export function acceptDrops(){
  let depth=0;const has=e=>[...(e.dataTransfer?.types||[])].includes('Files'),mark=on=>document.body.classList.toggle('dropping',on);
  addEventListener('dragenter',e=>{if(has(e)){e.preventDefault();depth++;mark(true);}});
  addEventListener('dragleave',e=>{if(has(e)&&--depth<=0){depth=0;mark(false);}});
  addEventListener('dragover',e=>{if(has(e))e.preventDefault();});
  addEventListener('drop',e=>{if(!has(e))return;e.preventDefault();depth=0;mark(false);if(e.dataTransfer.files.length)offer([...e.dataTransfer.files]);});
}
