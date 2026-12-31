const {app,BrowserWindow,Menu,dialog,shell,utilityProcess}=require('electron');
const path=require('node:path');
if(!app.requestSingleInstanceLock())app.quit();
if(process.platform==='win32')app.setAppUserModelId(app.isPackaged?'org.cogito.lca':process.execPath);
let win,core,origin,address,closing=false,ends=[];
const fail=e=>{dialog.showErrorBox('Cogito LCA',String(e?.message||e));app.quit();};
function open(url){
  origin=new URL(url).origin;
  win=new BrowserWindow({width:1440,height:920,minWidth:980,minHeight:620,show:false,title:'Cogito LCA',autoHideMenuBar:true,
    icon:path.join(__dirname,'Cogito.ico'),webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  win.webContents.setWindowOpenHandler(({url})=>{if(/^https:/.test(url)||/^zotero:\/\/(select|open-pdf)\/(library|groups\/\d+)\/items\/[A-Z0-9]{8}(\?page=\d+)?$/.test(url))shell.openExternal(url);return {action:'deny'};});
  win.webContents.on('will-navigate',(e,url)=>{if(new URL(url).origin!==origin)e.preventDefault();});
  win.webContents.on('context-menu',(_,p)=>{const roles=p.isEditable?['undo','redo','cut','copy','paste','selectAll']:p.selectionText?['copy']:[];if(roles.length)Menu.buildFromTemplate(roles.map(role=>({role}))).popup({window:win});});
  // The page asks before it is left with unsaved edits.
  win.webContents.on('will-prevent-unload',e=>{if(dialog.showMessageBoxSync(win,{type:'question',message:'有未保存的修改，仍要关闭吗？\nClose without saving your changes?',buttons:['取消 / Cancel','关闭 / Close'],defaultId:0,cancelId:0})===1)e.preventDefault();});
  win.once('ready-to-show',()=>win.show());
  win.loadURL(url).catch(fail);
}
// If the service ends by itself, a new one takes its place under the same address, so the window and what is not saved in it stay. After three times in ten minutes the app gives up.
function start(){
  const again=address&&{COGITO_LCA_PORT:address.port,COGITO_LCA_KEY:address.searchParams.get('key')};
  core=utilityProcess.fork(path.join(__dirname,'../src/main.mjs'),[],{env:{...process.env,COGITO_LCA_DATA:process.env.COGITO_LCA_DATA||path.join(app.getPath('userData'),'data'),...again},stdio:'inherit'});
  core.once('message',m=>{
    if(!address){address=new URL(m.url);return open(m.url);}
    dialog.showMessageBox(win,{type:'warning',title:'Cogito LCA',buttons:['OK'],message:'计算服务意外停止，已重新启动。\nThe calculation service stopped unexpectedly and was started again.',detail:'已保存的数据没有丢失，窗口中未保存的修改也还在。正在进行的计算或导入需要重新开始。\nSaved data are complete, and edits you have not saved are still in the window. Start a calculation or import that was running again.'}).catch(()=>{});
  });
  core.once('exit',code=>{
    core=null;if(closing)return;
    ends=[...ends.filter(t=>Date.now()-t<6e5),Date.now()];console.error('The calculation service stopped (code '+code+')');
    if(!win||win.isDestroyed()||ends.length>3)fail('The calculation service stopped (code '+code+').');else start();
  });
}
app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus();}});
app.whenReady().then(()=>{
  Menu.setApplicationMenu(process.platform==='darwin'?Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'windowMenu'}]):null);
  start();
}).catch(fail);
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',()=>{closing=true;core?.postMessage('close');});
