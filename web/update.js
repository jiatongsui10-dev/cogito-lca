import {L,E,call,button,field,select,toast,attempt,fill,csv,save,number,mark as labelled} from './ui.js';
import {removeButton,head} from './forms.js';

// Which numbers of a paper come from an older result? The text is only changed in the copy that the person takes.
const states={update:['Update','更新'],check:['Check first','先核对'],unclear:['Several values fit','有多个匹配值'],gone:['No longer in the new result','新结果中已没有'],same:['Still right','仍然正确']};
export async function updatePage(tab){
  const runs=(await call('scenario.list')).reverse(),k=tab.kept??={pairs:runs.length>1?[{from:runs[1].id,to:runs[0].id}]:[],text:'',found:null,on:new Set()},out=E('div',{}),pairs=E('div',{});
  if(runs.length<2){fill(tab.node,E('h1',{},L('Update a paper','更新论文')),E('p','empty',L('Save the older and the newer result as scenarios first.','请先将旧结果和新结果保存为情景。')));return;}
  const names=runs.map(r=>[r.id,r.name+' · '+new Date(r.at).toLocaleDateString()]),text=E('textarea',{class:'paper-input',rows:12,value:k.text,placeholder:L('Paste the text or a table of the paper, or the answers to reviewers','粘贴论文正文、表格或审稿回复'),oninput:e=>{k.text=e.target.value;if(k.found){k.found=null;show();}}});
  const draw=()=>fill(pairs,head(L('Results','结果'),k.pairs.length,button(labelled('plus',L('Pair','一组')),()=>{k.pairs.push({from:runs.at(-1).id,to:runs[0].id});draw();},'small')),k.pairs.map((p,i)=>E('div','row pair',field(L('In the paper now','论文中现用'),select(names,p.from,e=>{p.from=e.target.value;})),field(L('Replace with','替换为'),select(names,p.to,e=>{p.to=e.target.value;})),k.pairs.length>1&&removeButton(L('pair ','第 ')+(i+1),()=>{k.pairs.splice(i,1);draw();}))));
  const show=()=>{
    const f=k.found;if(!f){fill(out);return;}const open=f.filter(x=>x.replacement!==null&&x.state!=='same');
    const copy=button('',attempt(async()=>{let t='',at=0;for(const [i,x] of f.entries())if(k.on.has(i)){t+=k.text.slice(at,x.at)+x.replacement;at=x.at+x.length;}await navigator.clipboard.writeText(t+k.text.slice(at));toast(L('Copied. Your paper itself is unchanged.','已复制，论文原文未作修改。'));}),'primary'),label=()=>{copy.textContent=L('Copy the text with '+k.on.size+' replacements','复制文本（含 '+k.on.size+' 处替换）');copy.disabled=!k.on.size;};label();
    fill(out,E('h2',{},L(f.length===1?'1 place holds a value of the older results':f.length+' places hold a value of the older results','共 '+f.length+' 处含有旧结果的数值')),E('p','note',L('Totals are found with two or more digits, also in units a thousand times larger or smaller. Percentages, sums and figures made from them are not found.','可查找两位以上有效数字的总量，包括相差一千倍的单位；由其推算的百分比、合计和图不在查找范围内。')),
      f.length?E('div','stale',f.map((x,i)=>{const m=x.matches[0],can=open.includes(x);return E('label','stale-row '+x.state,E('input',{type:'checkbox',disabled:!can,checked:k.on.has(i),onchange:e=>{k.on[e.target.checked?'add':'delete'](i);label();}}),E('div',{},E('p',{},'…'+x.before,E('mark',{},x.text),can&&E('ins',{},' '+x.replacement),x.after+'…'),
        E('small',{},E('strong',{},L(...states[x.state])),' · ',(x.state==='unclear'?x.matches:[m]).map(m=>m.category+' ('+m.run+'): '+number(m.old)+' → '+(m.new===null?'—':number(m.new))+' '+m.unit+(m.scale?' '+m.scale:'')+(m.turned?L(', other sign','，符号相反'):'')).join('; '))));})):E('p','empty',L('None of the older values stands in this text.','文本中没有旧结果的数值。')),
      f.length&&E('div','row',copy,button(L('List as CSV','列表导出 CSV'),()=>save(L('Values to update','待更新数值')+'.csv',csv([['Text','Replacement','State','Category','Old result','Old','New result','New','Unit','Context'],...f.map(x=>{const m=x.matches[0];return [x.text,x.replacement??'',states[x.state][0],m.category,m.run,m.old,m.next,m.new??'',m.unit,x.before+x.text+x.after];})])),'small')));
  };
  fill(tab.node,E('h1',{},L('Update a paper','更新论文')),E('p','lead',L('Finds numbers in a text that come from an older result and shows the new ones. Your text stays on this computer.','查找文本中来自旧结果的数值，并给出新数值。文本不会离开本机。')),pairs,field(L('Text','文本'),text),
    E('div','row',button(labelled('search',L('Find old values','查找旧数值')),attempt(async()=>{const r=await call('scenario.stale',{text:k.text,pairs:k.pairs});k.found=r.found;k.on=new Set(r.found.flatMap((x,i)=>x.state==='update'?[i]:[]));show();}),'primary')),out);
  draw();show();
}
