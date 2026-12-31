// Reads PDFs in the service process of the desktop app, where the reader behaves differently than in Node: npx electron test/desktop/paper.mjs
import {fileURLToPath} from 'node:url';
import {pdf} from '../pdf.mjs';
if(process.type==='browser'){
  const {app,utilityProcess}=await import('electron');
  app.whenReady().then(()=>{const child=utilityProcess.fork(fileURLToPath(import.meta.url),[],{stdio:'inherit'});child.once('exit',code=>app.exit(code));});
}else{
  const {pagesOf}=await import('../../src/files/paper.mjs');let bad=0;
  for(const [name,data,want] of [['Latin',pdf([['Sulfuric acid\t1,150\tkg']]),/Sulfuric acid\t1,150\tkg/],['Chinese',pdf([['硫酸 1150 kg']],true),/硫酸 1150 kg/]]){
    let text='';try{text=(await pagesOf(data))[0].text;}catch(e){text=e.message;}
    const ok=want.test(text);if(!ok)bad++;console.log(name+': '+(ok?'PASS':'FAIL '+text));
  }
  process.exit(bad);
}
