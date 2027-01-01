import {createWriteStream,mkdirSync,writeFileSync} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import path from 'node:path';
import {invalid} from '../core/errors.mjs';

// Data servers that run soda4LCA: most programmes for environmental product declarations and the Life Cycle Data Network.
// Only the search text and, if the person signs in, name and password leave this computer. A login is kept until the app closes.
export const servers=[['BRE EPD Hub','https://soda4lca.bregroup.com',1],['DAPCONS','https://soda.dapcons.com',1],['ECO Platform, small data providers','https://ecosmdp.eco-platform.org',1],['EPD Ireland','https://epdireland.lca-data.com',1],['EPD Italy','https://node.epditaly.it',1],['EPD Norway','https://epdnorway.lca-data.com',1],
  ['InData','https://data.indata.network',1],['Institut Bauen und Umwelt (IBU)','https://ibudata.lca-data.com',1],['International EPD System','https://data.environdec.com',1],['ITB, Poland','https://itb.lca-data.com',1],['MRPI, Netherlands','https://data.mrpi.nl',1],['ÖKOBAUDAT','https://oekobaudat.de/OEKOBAU.DAT',1],
  ['ecoinvent, production of chemicals','https://ecoinvent.lca-data.com',0],['ecosystem LCI database','https://weee-lci.ecosystem.eco',0],['EU research projects','https://eplca.jrc.ec.europa.eu/EUFRP',0],['Plastics Europe','https://plasticseurope.lca-data.com',0],['ProBas, Umweltbundesamt','https://data.probas.umweltbundesamt.de',0],['Sphera','https://lcdn.thinkstep.com',0],['TianGong','https://lcdn.tiangong.earth',0]]
  .map(([name,url,epd])=>({name,url,epd:!!epd}));
export const types=['processes','flows','lciamethods','lifecyclemodels','flowproperties','unitgroups','sources','contacts'];
const kinds={'process data set':'processes','flow data set':'flows','flow property data set':'flowproperties','unit group data set':'unitgroups','source data set':'sources','contact data set':'contacts','LCIA method data set':'lciamethods','lifeCycleModel data set':'lifecyclemodels','life cycle model data set':'lifecyclemodels'};
const uuid=/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i,most=50000;

export function base(url){
  let u;try{u=new URL(String(url||'').trim());}catch{throw invalid('Give the address of the server, such as https://data.example.org');}
  if(!/^https?:$/.test(u.protocol)||u.username||u.password)throw invalid('Give the address of the server, such as https://data.example.org');
  u.search=u.hash='';return u.href.replace(/\/+$/,'').replace(/\/resource$/,'')+'/resource';
}
const said=(v,lang='en')=>typeof v==='string'?v:Array.isArray(v)?String((v.find(x=>x?.lang===lang&&x.value)||v.find(x=>x?.value))?.value??''):'';
export class Soda{
  constructor(){this.logins=new Map();}
  async get(url,{wait=60000,signal,...more}={}){
    const at=[...this.logins.keys()].find(b=>url.startsWith(b+'/')),limit=AbortSignal.timeout(wait);let r;
    try{r=await fetch(url,{...more,headers:{...more.headers,...(at&&this.logins.get(at))},signal:signal?AbortSignal.any([signal,limit]):limit});}catch(e){if(signal?.aborted)throw e;throw invalid('The server cannot be reached. Check the address and the internet connection');}
    if(r.status===401||r.status===403){await r.body?.cancel();throw invalid('The server asks for a login, or your login may not read this');}
    if(!r.ok){await r.body?.cancel();throw invalid('The server did not answer the request ('+r.status+')');}
    return r;
  }
  async json(url){const r=await this.get(url,{headers:{Accept:'application/json'}});try{return JSON.parse(await r.text());}catch{throw invalid('This address does not answer like a soda4LCA server');}}
  async search({url,type='processes',text='',stock,start=0,lang='en'}){
    if(!types.includes(type))throw invalid('Choose a kind of data');if(stock&&!uuid.test(stock))throw invalid('This data stock does not exist');
    const q=new URLSearchParams({search:'true',format:'json',startIndex:String(Math.max(0,start|0)),pageSize:'50',lang,langFallback:'true',...(String(text).trim()&&{name:String(text).trim().slice(0,300)})});
    const r=await this.json(base(url)+(stock?'/datastocks/'+stock:'')+'/'+type+'?'+q);if(!Array.isArray(r?.data))throw invalid('This address does not answer like a soda4LCA server');
    return {total:Number(r.totalCount)||r.data.length,start:Number(r.startIndex)||0,rows:r.data.filter(d=>uuid.test(d?.uuid)).map(d=>({id:d.uuid,version:String(d.version||''),name:said(d.name,lang),place:String(d.geo||''),category:said(d.classific,lang),kind:d.type==='EPD'?'EPD':'',data:String(d.subType||''),owner:said(d.owner,lang),number:String(d.regNo||''),year:d.refYear||'',until:d.validUntil||'',rules:(d.compliance||[]).map(c=>said(c?.name,lang)).filter(Boolean)}))};
  }
  async stocks(url,lang='en'){
    const r=await this.json(base(url)+'/datastocks?format=json');
    return (Array.isArray(r?.dataStock)?r.dataStock:[]).filter(s=>uuid.test(s?.uuid)).map(s=>({id:s.uuid,name:s.shortName||said(s.name,lang)||s.uuid,text:said(s.name,lang)}));
  }
  async login({url,user,password}){
    const at=base(url);if(!user){this.logins.delete(at);return {};}
    if(at.startsWith('http:')&&!/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(at))throw invalid('A password is only sent to an address with https');
    const ask=async p=>{try{return await fetch(at+'/authenticate/'+p,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:user,password:String(password||'')}),signal:AbortSignal.timeout(30000),redirect:'error'});}catch{throw invalid('The server cannot be reached. Check the address and the internet connection');}};
    const r=await ask('getToken'),token=(await r.text()).trim();
    if(r.ok&&/^[\w.~+/=-]{20,}$/.test(token)){this.logins.set(at,{Authorization:'Bearer '+token});return {};}
    // Older servers know sessions only.
    const s=await ask('login'),cookie=s.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');await s.body?.cancel();
    if(!s.ok||!cookie)throw invalid('The server did not accept this name and password');this.logins.set(at,{Cookie:cookie});return {};
  }
  // Writes the chosen data sets and all they need into a folder, as files the converter can read.
  async fetch({url,type,items,stock},folder,{signal,progress=()=>{}}={}){
    const at=base(url);
    if(stock&&!items){if(!uuid.test(stock))throw invalid('This data stock does not exist');await this.archive(at+'/datastocks/'+stock+'/export',path.join(folder,'stock.zip'),signal,36e5);return 1;}
    if(!types.includes(type)||!Array.isArray(items)||!items.length||items.length>500||items.some(i=>!uuid.test(i?.id)))throw invalid('Choose between 1 and 500 data sets');
    let open=[],done=0;const known=new Set(),count=()=>progress(done,done+open.length),add=(t,id,version,chosen)=>{const k=t+'/'+id.toLowerCase();if(!known.has(k)){known.add(k);open.push({type:t,id,version,chosen});}};
    for(const i of items)add(type,i.id,i.version,true);
    const one=async x=>{
      const v=/^[\d.]+$/.test(x.version||'')?x.version:'';
      // Servers pack a process together with all it refers to.
      if(x.type==='processes'&&x.chosen)try{await this.archive(at+'/processes/'+x.id+'/zipexport'+(v?'?version='+v:''),path.join(folder,x.id+'.zip'),signal,3e5);return;}catch(e){if(signal?.aborted||/login|reached/.test(e.message))throw e;}
      let text;try{text=await (await this.get(at+'/'+x.type+'/'+x.id+'?format=xml'+(v?'&version='+v:''),{signal})).text();if(!/<[\w:]*(DataSet)[\s>]/.test(text))throw invalid('The server sent no data set');}
      catch(e){if(signal?.aborted||x.chosen)throw e;return void missing.push(x);}
      mkdirSync(path.join(folder,x.type),{recursive:true});writeFileSync(path.join(folder,x.type,x.id+'.xml'),text);
      for(const m of text.matchAll(/<[\w:]+\s([^<>]*\brefObjectId="[^"]*"[^<>]*)>/g)){
        const a=n=>new RegExp('(?:^|\\s)'+n+'="([^"]*)"').exec(m[1])?.[1]||'',t=kinds[a('type')],id=a('refObjectId');
        // A process names other processes only as a remark, but a model needs them.
        if(t&&uuid.test(id)&&(t!=='processes'||x.type==='lifecyclemodels'))add(t,id,a('version'),false);
      }
      if(known.size>most)throw invalid('Too many data sets at once');
    };
    const missing=[];
    while(open.length){const now=open.splice(0,8);await Promise.all(now.map(one));done+=now.length;count();}
    return missing.length;
  }
  async archive(url,to,signal,wait){
    const r=await this.get(url,{signal,wait}),reader=Readable.fromWeb(r.body);let head;
    await pipeline(reader,async function*(s){for await(const c of s){if(!head){head=Buffer.from(c.subarray(0,2)).toString();if(head!=='PK')throw invalid('The server sent no data set');}yield c;}},createWriteStream(to));
    if(!head)throw invalid('The server sent no data set');
  }
}
