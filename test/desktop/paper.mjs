// Reads PDFs in the service process of the desktop app, where the reader behaves differently than in Node: npx electron test/desktop/paper.mjs
// The main process prints, because Windows loses what the service process writes. The exit code is the number of failures.
import {fileURLToPath} from 'node:url';
import {pdf} from '../pdf.mjs';
if(process.type==='browser'){
  const {app,utilityProcess}=await import('electron');
  app.whenReady().then(()=>{const child=utilityProcess.fork(fileURLToPath(import.meta.url),[]);child.on('message',m=>{child.removeAllListeners('exit');for(const l of m.lines)console.log(l);app.exit(m.bad);});child.once('exit',code=>{console.log('FAIL the service process ended early, code '+code);app.exit(1);});});
}else{
  const {pagesOf}=await import('../../src/files/paper.mjs');let bad=0;const lines=[];
  for(const [name,data,want] of [['Latin',pdf([['Sulfuric acid\t1,150\tkg']]),/Sulfuric acid\t1,150\tkg/],['Chinese',pdf([['硫酸 1150 kg']],true),/硫酸 1150 kg/]]){
    let text='';try{text=(await pagesOf(data))[0].text;}catch(e){text=e.message;}
    const ok=want.test(text);if(!ok)bad++;lines.push(name+': '+(ok?'PASS':'FAIL '+text));
  }
  process.parentPort.postMessage({lines,bad});
}
