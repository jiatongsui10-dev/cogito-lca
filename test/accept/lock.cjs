// electron-builder runs this before it packs (package.json, build.beforePack). No installer is made of a program that did not pass
// the acceptance exactly as it is now: node test/accept.mjs
const path=require('node:path');
module.exports=async()=>{
  const {accepted}=await import('./record.mjs'),{ok,why}=accepted(path.join(__dirname,'../..'));
  if(!ok)throw Error(why+' Run "npm run accept" first.');
};
