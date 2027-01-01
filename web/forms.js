import {trialPanel} from './trial.js';
import {L,E,call,button,field,select,number,toast,picker,dialog,mark as labelled} from './ui.js';

// Building blocks of the editors. Each one writes into the object it is given and calls touch() after a change.
export const refOf=(type,r)=>({'@type':type,'@id':r.id||r['@id'],name:r.name});
const put=(o,key,v)=>{if(v===''||v===null||v===undefined)delete o[key];else o[key]=v;};
export const line=(o,key,touch,props={})=>E('input',{value:o[key]??'',oninput:e=>{put(o,key,e.target.value);touch();},...props});
export const area=(o,key,touch,props={})=>E('textarea',{value:o[key]??'',oninput:e=>{put(o,key,e.target.value);touch();},...props});
export const text=(label,o,key,touch,props)=>field(label,line(o,key,touch,props));
export const long=(label,o,key,touch)=>field(label,area(o,key,touch));
// Text that is no number is marked and sent as it is, so that saving explains the problem instead of losing the input.
export const numeric=(o,key,touch,props={})=>E('input',{inputMode:'decimal',value:o[key]??'',oninput:e=>{const v=e.target.value.trim(),n=Number(v);put(o,key,v===''?'':Number.isFinite(n)?n:v);e.target.setAttribute('aria-invalid',String(v!==''&&!Number.isFinite(n)));touch();},...props});
// A number, or a formula that replaces it.
export const formulaInput=(o,value,formula,touch,props={})=>E('input',{value:o[formula]||(o[value]??''),oninput:e=>{const v=e.target.value.trim(),n=Number(v);if(v===''){delete o[value];delete o[formula];}else if(Number.isFinite(n)){o[value]=n;delete o[formula];}else o[formula]=v;touch();},...props});
export const check=(label,o,key,touch)=>E('label','check',E('input',{type:'checkbox',checked:!!o[key],onchange:e=>{o[key]=e.target.checked;touch();}}),E('span',{},label));
export const date=(o,key,touch,props={})=>E('input',{type:'date',value:String(o[key]||'').slice(0,10),onchange:e=>{put(o,key,e.target.value);touch();},...props});

export function refButton(o,key,type,title,touch,{empty=L('Choose…','选择…'),after,clear=true,options}={}){
  const box=E('span','refbox'),paint=()=>{
    const r=o[key];
    box.replaceChildren(button(r?.name||empty,async()=>picker(type,title,x=>{o[key]=refOf(type,x);touch();paint();after?.(x);},await options?.()),'pickfield'+(r?'':' faded'),{title:r?.name||'','aria-label':title}),
      ...(r&&clear?[button('×',()=>{delete o[key];touch();paint();after?.(null);},'icon',{'aria-label':L('Clear ','清除 ')+title})]:[]));
  };paint();return box;
}
export const refField=(label,o,key,type,touch,options)=>{const f=E('div','field',E('span',{},label),refButton(o,key,type,label,touch,options));return f;};
export function refList(label,o,key,type,touch){
  const box=E('div','field'),paint=()=>box.replaceChildren(E('span',{},label),E('div','chips',(o[key]||[]).map((r,i)=>E('span','chip',r.name,button('×',()=>{o[key].splice(i,1);if(!o[key].length)delete o[key];touch();paint();},'icon',{'aria-label':L('Remove ','移除 ')+r.name}))),
    button(labelled('plus',L('Add','添加')),()=>picker(type,label,x=>{o[key]??=[];if(!o[key].some(r=>r['@id']===x.id))o[key].push(refOf(type,x));touch();paint();}),'small',{'aria-label':L('Add ','添加 ')+label})));
  paint();return box;
}
// One value of a list of fixed words. A word from another program that is not in the list stays available.
export const word=(o,key,words,touch,props)=>select([['',''],...[...new Set([...words,...(o[key]?[o[key]]:[])])].map(w=>Array.isArray(w)?w:[w,w])],o[key]||'',e=>{put(o,key,e.target.value);touch();},props);

export const grid=(heads,rows,name='')=>rows.length?E('table','grid '+name,E('thead',{},E('tr',{},heads.map(t=>E('th',{},t)))),E('tbody',{},rows)):null;
export const removeButton=(name,run)=>button('×',run,'icon',{'aria-label':L('Remove ','移除 ')+name});
export const head=(title,count,...tools)=>E('div','group-head',E('h3',{},title,count!==undefined&&E('small',{},count)),E('span','row',tools));
// Parts of a long page are filled when they are opened, and stay open when the page is drawn again.
export function section(tab,id,title,note,build){
  tab.opened??=new Set();
  const small=E('small',{},note||''),d=E('details',{class:'section',open:tab.opened.has(id)},E('summary',{},E('strong',{},title),small)),box=E('div','section-body');
  d.append(box);const fill=()=>{if(!box.childNodes.length)box.append(...[build(t=>{small.textContent=t;})].flat(9).filter(Boolean));};
  d.firstChild.onclick=fill;d.ontoggle=()=>{tab.opened[d.open?'add':'delete'](id);};if(d.open)fill();d.note=t=>{small.textContent=t;};return d;
}

export const distributions={'':['None','无'],LOG_NORMAL_DISTRIBUTION:['Log-normal','对数正态'],NORMAL_DISTRIBUTION:['Normal','正态'],TRIANGLE_DISTRIBUTION:['Triangular','三角'],UNIFORM_DISTRIBUTION:['Uniform','均匀']};
const spread={LOG_NORMAL_DISTRIBUTION:[['geomMean',['Geometric mean','几何平均值']],['geomSd',['Geometric standard deviation','几何标准差']]],NORMAL_DISTRIBUTION:[['mean',['Mean','平均值']],['sd',['Standard deviation','标准差']]],
  TRIANGLE_DISTRIBUTION:[['minimum',['Minimum','最小值']],['mode',['Most likely','众数']],['maximum',['Maximum','最大值']]],UNIFORM_DISTRIBUTION:[['minimum',['Minimum','最小值']],['maximum',['Maximum','最大值']]]};
export function uncertaintyFields(o,value,unit){
  const box=E('div','grid3'),amount=()=>typeof value==='function'?value():value,all=E('div',{}),test=trialPanel(()=>({uncertainty:o.uncertainty,value:amount()}),()=>unit),v0=amount(),v=Number.isFinite(v0)?v0:1,start={geomMean:v,geomSd:1.1,mean:v,sd:Math.abs(v)*.1,minimum:v-Math.abs(v)*.1,mode:v,maximum:v+Math.abs(v)*.1};
  const paint=()=>{const kind=o.uncertainty?.distributionType||'';box.replaceChildren(field(L('Distribution','分布'),select(Object.entries(distributions).map(([k,t])=>[k,L(...t)]),kind,e=>{
    const k=e.target.value;if(k)o.uncertainty={'@type':'Uncertainty',distributionType:k,...Object.fromEntries(spread[k].map(([f])=>[f,+start[f].toPrecision(6)]))};else delete o.uncertainty;paint();})),
    ...(spread[kind]||[]).map(([k,t])=>field(L(...t),numeric(o.uncertainty,k,()=>{}))));test.clear();test.hidden=!spread[kind];};
  box.addEventListener('input',test.clear);paint();all.append(box,test);all.repaint=paint;return all;
}
export const uncertaintyText=u=>u?.distributionType&&distributions[u.distributionType]?L(...distributions[u.distributionType])+' '+spread[u.distributionType].map(([k])=>number(u[k],3)).join(' / '):'';
export function uncertaintyButton(o,value,touch,name,unit){
  const b=button('',()=>{
    const draft=structuredClone({uncertainty:o.uncertainty}),d=dialog(L('Uncertainty of ','不确定性：')+name,uncertaintyFields(draft,value(),unit),[button(L('Cancel','取消'),()=>d.close()),button(L('Apply','应用'),()=>{if(draft.uncertainty)o.uncertainty=draft.uncertainty;else delete o.uncertainty;paint();touch();d.close();},'primary')]);
  },'pickfield'),paint=()=>{b.textContent=uncertaintyText(o.uncertainty)||L('None','无');b.title=b.textContent;b.classList.toggle('faded',!o.uncertainty);};
  b.setAttribute('aria-label',L('Uncertainty of ','不确定性：')+name);paint();return b;
}
export function parameterTable(o,scope,mark,touch){
  const box=E('div',{});o.parameters??=[];
  const paint=()=>box.replaceChildren(head(L('Parameters','参数'),o.parameters.length,button(labelled('plus',L('Parameter','参数')),()=>{
    let i=o.parameters.length+1;while(o.parameters.some(p=>p.name==='p'+i))i++;
    o.parameters.push({'@type':'Parameter','@id':crypto.randomUUID(),name:'p'+i,value:1,isInputParameter:true,parameterScope:scope,version:'01.00.000'});mark();paint();},'small')),
    grid([L('Name','名称'),L('Value or formula','数值或公式'),L('Uncertainty','不确定性'),L('Description','说明'),''],o.parameters.map(p=>{
      const unsure=uncertaintyButton(p,()=>p.value,touch,p.name),lock=()=>{unsure.disabled=p.isInputParameter===false;};lock();
      return E('tr',{},E('td',{},E('input',{'data-col':'name','aria-label':L('Name','名称'),value:p.name,oninput:e=>{p.name=e.target.value.trim();mark();}})),
        E('td',{},E('input',{'data-col':'value','aria-label':L('Value or formula','数值或公式'),value:p.isInputParameter===false?p.formula:String(p.value),oninput:e=>{const v=e.target.value.trim(),n=Number(v);if(v&&Number.isFinite(n)){p.value=n;p.isInputParameter=true;delete p.formula;}else{p.formula=v;p.isInputParameter=false;}lock();mark();}})),
        E('td',{},unsure),E('td',{},E('input',{'data-col':'text','aria-label':L('Description','说明'),value:p.description||'',oninput:e=>{p.description=e.target.value;touch();}})),
        E('td',{},removeButton(p.name,()=>{o.parameters.splice(o.parameters.indexOf(p),1);mark();paint();})));
    }),'params')||'');
  paint();sheetKeys(box);return box;
}

// Tables behave like a spreadsheet: Enter and the arrow keys change the row, Ctrl+D repeats the cell above, and a copied column fills the cells below.
export function sheetKeys(box,{table}={}){
  const column=el=>[...el.closest('table').querySelectorAll('input[data-col="'+el.dataset.col+'"]')].filter(x=>!x.disabled);
  const set=(el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));};
  box.addEventListener('keydown',e=>{
    const el=e.target;if(!el.dataset?.col||e.isComposing)return;
    const list=column(el),i=list.indexOf(el);
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d'){e.preventDefault();if(i>0)set(el,list[i-1].value);return;}
    const to=e.key==='ArrowUp'?i-1:e.key==='ArrowDown'||e.key==='Enter'?i+1:-1;
    if(to>=0&&list[to]&&!e.ctrlKey&&!e.altKey){e.preventDefault();list[to].focus();list[to].select();}
  });
  box.addEventListener('paste',e=>{
    const el=e.target;if(!el.dataset?.col)return;
    const data=e.clipboardData.getData('text/plain').replace(/\r/g,'').replace(/\n+$/,'');
    if(table&&/\t/.test(data)&&/\n/.test(data)){e.preventDefault();table(data);return;}
    const values=data.split('\n');if(values.length<2)return;
    e.preventDefault();
    const list=column(el),cells=list.slice(list.indexOf(el),list.indexOf(el)+values.length),old=cells.map(c=>c.value);
    cells.forEach((c,i)=>set(c,values[i].trim()));
    toast(L(cells.length+' cells filled','已填充 '+cells.length+' 个单元格')+(values.length>cells.length?L('. '+(values.length-cells.length)+' values had no row','，'+(values.length-cells.length)+' 个数值没有对应的行'):''),{label:L('Undo','撤销'),run:()=>cells.forEach((c,i)=>set(c,old[i]))});
  });
}

// Data quality: one score per indicator, written as (1;3;n.a.).
export async function dqSystem(ref){const id=ref?.['@id'];if(!id)return null;const {object}=await call('get',{type:'DQSystem',id});object.indicators?.sort((a,b)=>a.position-b.position);return object;}
export function dqFields(system,o,key='dqEntry',changed=()=>{}){
  const now=/^\((.*)\)$/.exec(o[key]||'')?.[1].split(';').map(s=>s.trim())||[],list=system.indicators||[];
  return E('div','grid2',list.map((x,i)=>field(x.name,select([['n.a.',L('Not given','未评')],...(x.scores||[]).slice().sort((a,b)=>a.position-b.position).map(s=>[String(s.position),(s.label||s.position)+(s.description?' – '+s.description:'')])],now[i]||'n.a.',e=>{
    now[i]=e.target.value;const all=list.map((_,j)=>now[j]||'n.a.');if(all.every(v=>v==='n.a.'))delete o[key];else o[key]='('+all.join(';')+')';changed();}))));
}
export const dqSpread=(system,entry,base=1)=>{
  const now=/^\((.*)\)$/.exec(entry||'')?.[1].split(';')||[];
  return Math.exp(Math.sqrt((system.indicators||[]).reduce((a,x,i)=>{const s=x.scores.find(s=>String(s.position)===now[i]?.trim())||x.scores.at(-1);return a+Math.log(s.uncertainty||1)**2;},Math.log(base||1)**2)));
};
