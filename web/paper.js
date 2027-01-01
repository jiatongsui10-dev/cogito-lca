import {L,E,call,button,field,select,number,toast,attempt,picker,dialog,fill,say,attachedUrl} from './ui.js';
import {pageLink} from './zotero.js';
import {open,refresh,reloadTabs,askAssistant,app} from './app.js';

// A paper next to the model: reading it, letting the assistant read it, and checking every number a draft took from it.
let library;const pdfjs=()=>library??=import('/reader/pdf.min.mjs').then(m=>{m.GlobalWorkerOptions.workerSrc='/reader/pdf.worker.min.mjs';return m;});
const even=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[‐‑‒–—−﹣－]/g,'-').replace(/[“”„«»]/g,'"').replace(/[‘’‚′]/g,"'").replace(/\u00ad/g,'').replace(/\s+/g,'');

// Shows one page and marks a quote on it.
export async function viewer(id){
  const info=await call('paper.view',{id}),sheet=E('div','paper-sheet'),place=E('input',{type:'number',min:1,max:info.pages.length,value:1,'aria-label':L('Page','页码')}),printed=E('small',{}),away=E('span',{});
  let doc,page=1,quote='',scale=1,turn=0,task;
  const draw=async()=>{
    const n=++turn;place.value=page;fill(away,pageLink(info.zotero,page));const label=info.pages[page-1]?.label;printed.textContent=label?L('printed as ','印刷页码 ')+label:'';
    if(!info.pdf){const p=await call('paper.page',{id,page});if(n===turn)fill(sheet,marked(p.text,quote));return;}
    const lib=await pdfjs();doc??=lib.getDocument({url:attachedUrl(id),cMapUrl:'/reader/cmaps/',cMapPacked:true,standardFontDataUrl:'/reader/standard_fonts/',isEvalSupported:false}).promise;
    const p=await (await doc).getPage(page);if(n!==turn)return;
    const wide=Math.max(320,sheet.clientWidth||480)*scale,view=p.getViewport({scale:wide/p.getViewport({scale:1}).width}),dense=devicePixelRatio||1,canvas=E('canvas',{width:view.width*dense,height:view.height*dense});canvas.style.width=view.width+'px';
    task?.cancel();task=p.render({canvas,viewport:view,transform:dense===1?null:[dense,0,0,dense,0,0]});try{await task.promise;}catch(e){if(e?.name==='RenderingCancelledException')return;throw e;}
    if(n!==turn)return;const layer=E('div','paper-page',canvas);layer.style.width=view.width+'px';let first=null;
    if(quote){
      const items=(await p.getTextContent()).items.filter(i=>i.str);let all='';const spans=items.map(i=>{const from=all.length;all+=even(i.str);return [from,all.length,i];}),wanted=even(quote),at=all.indexOf(wanted);
      // A word that is broken at the end of a line keeps its hyphen here, so the longest beginning that fits is marked.
      const joined=at<0?all.indexOf(wanted.slice(0,Math.ceil(wanted.length/2))):at,to=joined+(at<0?Math.ceil(wanted.length/2):wanted.length);
      if(joined>=0)for(const [a,b,i] of spans)if(b>joined&&a<to&&b>a){const [x,y]=view.convertToViewportPoint(i.transform[4],i.transform[5]),h=Math.hypot(i.transform[2],i.transform[3])*view.scale,m=E('span','paper-mark');Object.assign(m.style,{left:x-2+'px',top:y-h*.95+'px',width:i.width*view.scale+4+'px',height:h*1.25+'px'});layer.append(m);first??=m;}
    }
    if(n!==turn)return;fill(sheet,layer);first?.scrollIntoView({block:'center',inline:'nearest'});
  };
  const go=attempt(async(to,words)=>{page=Math.min(info.pages.length,Math.max(1,Math.round(to)||1));if(words!==undefined)quote=words;await draw();});
  place.onchange=()=>go(+place.value);
  const node=E('div','paper',E('div','paper-bar',button('‹',()=>go(page-1),'icon',{'aria-label':L('Previous page','上一页')}),place,E('span','note','/ '+info.pages.length),button('›',()=>go(page+1),'icon',{'aria-label':L('Next page','下一页')}),printed,E('span','grow'),away,
    info.pdf&&button('−',()=>{scale=Math.max(.5,scale/1.25);go(page);},'icon',{'aria-label':L('Smaller','缩小')}),info.pdf&&button('+',()=>{scale=Math.min(4,scale*1.25);go(page);},'icon',{'aria-label':L('Larger','放大')})),sheet);
  return {node,go,info};
}
function marked(text,quote){
  const box=E('pre','paper-text');if(!quote)box.textContent=text;
  else{const map=[];let all='';[...text].forEach((c,i)=>{const e=even(c);for(const x of e){all+=x;map.push(i);}});const chars=[...text],at=all.indexOf(even(quote));
    if(at<0)box.textContent=text;else{const a=map[at],b=map[at+even(quote).length-1]+1;box.append(chars.slice(0,a).join(''),E('mark',{},chars.slice(a,b).join('')),chars.slice(b).join(''));}}
  return box;
}
export async function paperPage(tab,{page,quote}={}){
  const v=await viewer(tab.id);fill(tab.node,E('div','page-head',E('h1',{},tab.title),E('div','actions',button(L('Build a model…','建立模型…'),()=>build(tab.id,tab.title,v.info)))),v.node);tab.go=v.go;await v.go(page||1,quote||'');
}
export function showEvidence(v){
  if(!v?.source?.['@id'])return;const known=app.tabs.find(t=>t.kind==='paper'&&t.id===v.source['@id']);
  open('paper',v.source['@id'],v.source.name,{page:v.page,quote:v.quote});known?.go?.(v.page||1,v.quote||'');
}
// What leaves the computer is chosen here, page by page.
export const build=attempt(async(id,name,info)=>{
  info??=await call('paper.view',{id});const last=info.pages.length,[a,b]=(info.shared||'1-'+Math.min(last,40)).split('-'),from=E('input',{type:'number',min:1,max:last,value:a}),to=E('input',{type:'number',min:1,max:last,value:b}),wish=E('textarea',{rows:3,placeholder:L('For example: the hydrometallurgical route in Table 2, for 1 kg of black mass','例如：表 2 的湿法路线，以 1 kg 黑粉为单位')}),size=E('p','note');
  const count=()=>{const part=info.pages.filter(p=>p.page>=+from.value&&p.page<=+to.value),n=part.reduce((s,p)=>s+p.length,0),blank=part.filter(p=>p.length<20).length;size.textContent=L('The assistant can read the text of these '+part.length+' pages ('+n.toLocaleString()+' characters). It is sent to your model provider. Pictures are not sent.','助手可以读取这 '+part.length+' 页的文字（'+n.toLocaleString()+' 个字符），并会发送给您的模型服务商。图片不会发送。')+(blank?' '+L(blank+' pages hold hardly any text, for example scans.',blank+' 页几乎没有文字，可能是扫描件。'):'');};
  from.oninput=to.oninput=count;count();
  const d=dialog(L('Build a model from this paper','根据此文献建立模型'),[E('div','grid2',field(L('From page','起始页'),from),field(L('To page','结束页'),to)),size,field(L('What should be modelled','建模内容'),wish),info.shared?E('p',{},button(L('Stop sharing this paper','停止共享此文献'),attempt(async()=>{await call('paper.share',{id,off:true});d.close();toast(L('The assistant can no longer read this paper','助手不能再读取此文献'));}),'small')):null].filter(Boolean),
    [button(L('Cancel','取消'),()=>d.close()),button(L('Share and start','共享并开始'),attempt(async()=>{
      await call('paper.share',{id,from:+from.value,to:+to.value});d.close();
      askAssistant(L('Build a model from the paper "'+name+'" (source_id '+id+'). Read it first. Then tell me the functional unit, the boundary and the route, and draft the processes with evidence for every number. ','根据文献「'+name+'」（source_id '+id+'）建立模型。请先阅读，再说明功能单位、系统边界和工艺路线，并起草过程，为每个数值给出出处。')+(wish.value.trim()?'\n\n'+wish.value.trim():''));}),'primary')]);
});

const problems={'no-evidence':['No place in the paper is given','未给出文献中的位置'],'no-quote':['No quote is given','未给出原文'],'quote-missing':['The quote is not on this page','此页没有这段原文'],'no-original':['The original value is missing','缺少原始数值'],'number-missing':['The original value is not in the quote','原文中没有该原始数值'],
  'number-ambiguous':['The comma can separate thousands or decimals. Check which one is meant','逗号可能是千位分隔符或小数点，请核对'],'amount-differs':['The amount does not follow from the original value and the conversion','数量与原始数值及换算不符'],'unit-differs':['The unit differs from the paper, without a conversion','单位与文献不同，且未说明换算'],'no-conversion':['The conversion is not explained','未说明换算依据'],'no-paper':['The file of this source is missing','缺少该来源的附件']};
const problem=p=>p.startsWith('other-page:')?L('The quote stands on page '+p.slice(11),'原文在第 '+p.slice(11)+' 页'):L(...(problems[p]||[p,p]));
const verdicts={verified:['Found in the paper','已在文献中找到'],doubtful:['Check this','需核对'],none:['No evidence','无出处']};
// The draft of a model, line by line: the paper on the left, the numbers on the right. Nothing is saved before the last step.
export async function reviewPage(tab,{proposal}){
  let rows=await call('ai.rows',{id:tab.id}),active=null,seq=0;const papers=new Map(),left=E('div','review-paper'),list=E('div','review-rows'),changes=tab.changes??={};
  const show=attempt(async r=>{
    active=r.at;paint();const v=r.evidence,n=++seq;if(!v){fill(left,E('p','empty',L('No place in a paper is given for this row.','此行未给出文献中的位置。')));return;}
    const id=v.source['@id'];if(!papers.has(id))papers.set(id,viewer(id));let p;try{p=await papers.get(id);}catch(e){papers.delete(id);if(n===seq)fill(left,E('p','finding warning',e.message));return;}if(n!==seq)return;
    if(left.firstChild!==p.node)fill(left,p.node);const other=r.verdict?.problems.find(x=>x.startsWith('other-page:'));await p.go(other?+other.slice(11):v.page||1,v.quote||'');
  });
  const change=(at,c)=>{changes[at]={...changes[at],...c};for(const k of Object.keys(changes[at]))if(changes[at][k]===undefined)delete changes[at][k];if(!Object.keys(changes[at]).length)delete changes[at];paint();};
  const detail=r=>{
    const c=changes[r.at]||{},v=r.evidence,o=v?.original,amount=E('input',{value:c.amount??r.amount??'',inputMode:'decimal','aria-label':L('Amount','数量'),onchange:e=>{const n=Number(e.target.value.trim());if(!e.target.value.trim()||!Number.isFinite(n)){toast(L('The amount needs a number','请填写数值'));return;}change(r.at,{amount:n===r.amount?undefined:n});}});
    return E('div','review-detail',...(r.verdict?.problems||[]).map(p=>E('p','finding warning',problem(p))),v?.quote&&E('blockquote',{},v.quote),o&&E('p','note',L('Original value: ','原始数值：')+number(o.amount,8)+' '+o.unit+(o.factor!==1?' × '+number(o.factor,8)+' = '+number(o.amount*o.factor,8):'')+(o.note?' ('+o.note+')':'')),
      r.note&&E('p','note',r.note),E('div','row',field(L('Amount in the model','模型中的数量'),E('span','row',amount,r.unit)),o&&Math.abs(o.amount*o.factor-(c.amount??r.amount))>2e-3*Math.abs(o.amount*o.factor)?button(L('Use ','采用 ')+number(o.amount*o.factor,8),()=>change(r.at,{amount:+(o.amount*o.factor).toPrecision(12)}),'small'):null),
      r.stored&&r.label!=='reference'?E('div','row',E('span','note',L('Supplier: ','供应过程：')+(c.providerName??r.providerName??L('Automatic','自动'))),button(L('Choose…','选择…'),attempt(async()=>{const list=await call('providers',{flow:r.flow});if(!list.length)throw Error(L('Nothing in this database supplies this flow','数据库中没有供应该流的过程'));picker('Process',L('Provider','供应过程'),p=>change(r.at,{provider:p.id,providerName:p.name}),{rows:list});}),'small')):null,
      E('label','check',E('input',{type:'checkbox',checked:c.checked??!!v?.checked,onchange:e=>change(r.at,{checked:e.target.checked||undefined})}),E('span',{},v?L('I compared this with the paper','我已与文献核对'):L('I take responsibility for this number','此数值由我确认'))));
  };
  const paint=()=>{
    const lines=rows.filter(r=>r.change),kept=lines.filter(r=>!changes[r.at]?.leave),bad=kept.filter(r=>r.verdict&&r.verdict.state!=='verified'&&!changes[r.at]?.checked&&!r.evidence?.checked),guess=kept.filter(r=>r.source==='estimate'&&!changes[r.at]?.checked);let title='';
    fill(list,E('p','note',L(lines.length+' numbers, '+lines.filter(r=>r.verdict?.state==='verified').length+' found in the paper, '+bad.length+' to check, '+guess.length+' estimates','共 '+lines.length+' 个数值，已找到 '+lines.filter(r=>r.verdict?.state==='verified').length+' 个，待核对 '+bad.length+' 个，估计值 '+guess.length+' 个')),
      ...rows.flatMap(r=>{
        const out=[];if(r.title!==title){title=r.title;out.push(E('h3',{},r.title));}if(!r.change){out.push(E('p','review-fixed',E('span',{},r.after),E('small',{},r.label==='reference'?L('reference','参考流'):'')));return out;}
        const c=changes[r.at]||{},state=c.leave?'left':c.checked||r.evidence?.checked?'checked':r.verdict?.state||(r.source==='estimate'?'estimate':'plain');
        out.push(E('div',{class:'review-row '+state,'data-active':String(active===r.at)},E('input',{type:'checkbox',checked:!c.leave,'aria-label':L('Take over: ','采用：')+r.after,onchange:e=>change(r.at,{leave:e.target.checked?undefined:true})}),
          E('button',{type:'button',class:'review-line',onclick:()=>show(r)},E('span',{},({input:'→ ',output:'← ',credit:'− '}[r.label]||'')+r.after,c.amount!==undefined?E('strong',{},' ⇒ '+number(c.amount,8)+' '+r.unit):null),E('small',{},state==='checked'?L('Checked by you','您已核对'):r.verdict?L(...verdicts[r.verdict.state])+(r.evidence?.page?' · '+L('p. ','第 ')+r.evidence.page+L('',' 页'):''):r.source==='estimate'?L('Estimate','估计值'):'')),active===r.at?detail(r):null));
        return out;}));
    accept.textContent=bad.length?L('Save with '+bad.length+' open checks','保存（'+bad.length+' 项未核对）'):L('Save','保存');
  };
  const accept=button('',attempt(async()=>{
    const clean=Object.fromEntries(Object.entries(changes).map(([k,{providerName,...c}])=>[k,c]));
    if(Object.keys(clean).length){rows=await call('ai.amend',{id:tab.id,changes:clean});for(const k of Object.keys(changes))delete changes[k];}
    const r=await call('ai.accept',{id:tab.id});if(proposal){proposal.state='accepted';proposal.saved=r.saved;proposal.answered?.();}
    await refresh();reloadTabs(tab);app.tabs=app.tabs.filter(t=>t!==tab);const p=r.saved.find(s=>s.type==='Process');if(p)open('Process',p.id,p.name);else{app.active=app.tabs.at(-1)||null;open('history','',()=>L('History','记录'));}
    toast(L('Saved','已保存'),{label:L('Undo','撤销'),run:attempt(async()=>{await call('undo',{batch:r.batch});if(proposal){proposal.undone=true;proposal.answered?.();}await refresh();reloadTabs();})});
  }),'primary');
  fill(tab.node,E('div','page-head',E('h1',{},tab.title),E('div','actions',accept)),E('div','review',left,list));paint();
  const start=rows.find(r=>r.change&&r.verdict&&r.verdict.state!=='verified')||rows.find(r=>r.evidence);if(start)await show(start);
}
