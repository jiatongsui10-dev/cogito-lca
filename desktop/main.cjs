const {app,BrowserWindow,Menu,dialog,shell,utilityProcess}=require('electron');
const path=require('node:path');
if(!app.requestSingleInstanceLock())app.quit();
if(process.platform==='win32')app.setAppUserModelId(app.isPackaged?'org.cogito.lca':process.execPath);
let win,core,origin,closing=false;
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
app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus();}});
app.whenReady().then(()=>{
  Menu.setApplicationMenu(process.platform==='darwin'?Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'windowMenu'}]):null);
  core=utilityProcess.fork(path.join(__dirname,'../src/main.mjs'),[],{env:{...process.env,COGITO_LCA_DATA:process.env.COGITO_LCA_DATA||path.join(app.getPath('userData'),'data')},stdio:'inherit'});
  core.once('message',m=>open(m.url));
  core.once('exit',code=>{core=null;if(!closing)fail('The calculation service stopped (code '+code+').');});
}).catch(fail);
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',()=>{closing=true;core?.postMessage('close');});
