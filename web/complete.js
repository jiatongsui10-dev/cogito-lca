import {E} from './ui.js';

// Completion in a text field. Ctrl+Space opens the list, a dot does too. Arrows choose, Enter or Tab take the word, Escape closes.
export function completing(t,find){
  const list=E('ul',{class:'words',role:'listbox',hidden:true,id:'words-'+Math.random().toString(36).slice(2)}),box=E('div','code-box');let now=null,at=0;
  box.append(t,list);t.setAttribute('aria-controls',list.id);t.setAttribute('aria-autocomplete','list');
  const close=()=>{now=null;list.hidden=true;t.removeAttribute('aria-activedescendant');};
  const mark=()=>{[...list.children].forEach((li,i)=>li.setAttribute('aria-selected',String(i===at)));const li=list.children[at];li?.scrollIntoView({block:'nearest'});if(li)t.setAttribute('aria-activedescendant',li.id);};
  const take=i=>{const word=now.list[i],end=t.selectionStart,from=end-now.part.length;t.focus();t.setRangeText(word,from,t.selectionEnd,'end');close();t.dispatchEvent(new Event('input'));};
  const show=()=>{
    if(t.selectionStart!==t.selectionEnd)return close();const before=t.value.slice(0,t.selectionStart),r=find(before);if(!r.list.length)return close();
    now=r;at=0;list.replaceChildren(...r.list.map((w,i)=>E('li',{id:list.id+'-'+i,role:'option',onpointerdown:e=>{e.preventDefault();take(i);}},w)));list.hidden=false;
    // The letters are all of one width, so the place of the cursor can be worked out.
    const s=getComputedStyle(t),line=parseFloat(s.lineHeight)||18,rows=before.split('\n'),width=E('span',{style:'position:absolute;visibility:hidden;white-space:pre;font:'+s.font},rows.at(-1).slice(0,rows.at(-1).length-r.part.length));box.append(width);
    list.style.top=Math.min(t.offsetHeight-8,parseFloat(s.paddingTop)+rows.length*line-t.scrollTop+4)+'px';list.style.left=Math.max(0,Math.min(t.clientWidth-180,parseFloat(s.paddingLeft)+width.offsetWidth-t.scrollLeft))+'px';width.remove();mark();
  };
  t.choosing=e=>{
    if(e.key===' '&&e.ctrlKey){e.preventDefault();show();return true;}
    if(!now)return false;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();return true;}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();at=(at+(e.key==='ArrowDown'?1:now.list.length-1))%now.list.length;mark();return true;}
    if((e.key==='Enter'&&!e.ctrlKey&&!e.metaKey||e.key==='Tab')&&!e.shiftKey){e.preventDefault();take(at);return true;}
    return false;
  };
  t.addEventListener('input',e=>{if(e.data==='.'||now)show();});t.addEventListener('blur',close);t.addEventListener('click',close);t.addEventListener('scroll',close);return box;
}
