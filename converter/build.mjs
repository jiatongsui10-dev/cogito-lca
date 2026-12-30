// Builds the file converter for the app: node converter/build.mjs [win32|linux] …   (default: this computer's system)
// Result: converter/dist/<system>/ with a small Java runtime and the open-source openLCA libraries.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url)),cache=path.join(here,'cache'),dist=path.join(here,'dist');
const temurin='https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.4%2B7/OpenJDK25U-',tail='_hotspot_25.0.4_7.';
const files={
  linux:{jdk:'jdk_x64_linux'+tail+'tar.gz',jmods:'jmods_x64_linux'+tail+'tar.gz'},
  win32:{jdk:'jdk_x64_windows'+tail+'zip',jmods:'jmods_x64_windows'+tail+'zip'}
};
const sums={[files.linux.jdk]:'e58fcdcd637b25c03ca84cbbcefc70d11efb8f4b4cbd05decc9f661769d77f94',[files.linux.jmods]:'f6ef833f741d549c61f8db740d030ebc4d5bbd6e6b062264d5efd94490fb41ac',
  [files.win32.jmods]:'b61df3205a98e941188949a0c4d0832a85868a7fc99ad244b84185b7bf6408ef'};
const modules='java.base,java.desktop,java.instrument,java.logging,java.management,java.naming,java.rmi,java.sql,java.xml,jdk.charsets,jdk.unsupported,jdk.zipfs';
const env={...process.env};delete env._JAVA_OPTIONS;delete env.JAVA_TOOL_OPTIONS;
const run=(file,args)=>execFileSync(file,args,{stdio:'inherit',env});
const sha=data=>createHash('sha256').update(data).digest('hex');

async function get(url,to,sum){
  if(existsSync(to)&&(!sum||sha(readFileSync(to))===sum))return to;
  console.log('download '+path.basename(to));
  const r=await fetch(url);if(!r.ok)throw Error(url+': '+r.status);
  const data=Buffer.from(await r.arrayBuffer());
  sum??=(await (await fetch(url+'.sha256.txt')).text()).trim().split(/\s+/)[0];
  if(sha(data)!==sum)throw Error(url+' does not match its checksum');
  mkdirSync(path.dirname(to),{recursive:true});writeFileSync(to+'.part',data);renameSync(to+'.part',to);return to;
}
// Unpacks an archive once and returns the only folder in it.
async function archive(name){
  const file=await get(temurin+name,path.join(cache,name),sums[name]),to=path.join(cache,name.replace(/\.(zip|tar\.gz)$/,''));
  if(!existsSync(to)){
    mkdirSync(to+'.part',{recursive:true});
    if(name.endsWith('.zip')&&process.platform!=='win32')run('unzip',['-q',file,'-d',to+'.part']);
    else run(process.platform==='win32'?path.join(process.env.SystemRoot,'System32/tar.exe'):'tar',['-xf',file,'-C',to+'.part']);
    renameSync(to+'.part',to);
  }
  return path.join(to,readdirSync(to)[0]);
}

const jdk=path.join(await archive(files[process.platform].jdk),'bin'),lib=path.join(cache,'lib');
rmSync(lib,{recursive:true,force:true});mkdirSync(lib,{recursive:true});
for(const [jar,sum] of Object.entries(JSON.parse(readFileSync(path.join(here,'jars.json'),'utf8')))){
  const name=jar.split('/').pop();cpSync(await get('https://repo1.maven.org/maven2/'+jar,path.join(cache,'maven',name),sum),path.join(lib,name));
}
const classes=path.join(cache,'classes');rmSync(classes,{recursive:true,force:true});
run(path.join(jdk,'javac'),['-proc:none','-d',classes,'-cp',path.join(lib,'*'),path.join(here,'Convert.java')]);
run(path.join(jdk,'jar'),['--create','--file',path.join(lib,'convert.jar'),'-C',classes,'.']);
for(const system of process.argv.slice(2).length?process.argv.slice(2):[process.platform]){
  const out=path.join(dist,system),jmods=await archive(files[system].jmods);
  rmSync(out,{recursive:true,force:true});mkdirSync(out,{recursive:true});
  run(path.join(jdk,'jlink'),['--module-path',jmods,'--add-modules',modules,'--strip-debug','--no-header-files','--no-man-pages','--compress','zip-6','--output',path.join(out,'java')]);
  cpSync(lib,path.join(out,'lib'),{recursive:true});cpSync(path.join(here,'NOTICE.txt'),path.join(out,'NOTICE.txt'));
  console.log('built '+out);
}
