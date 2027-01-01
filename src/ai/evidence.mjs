import {readPaper,judge} from '../files/paper.mjs';
import {invalid} from '../core/errors.mjs';

// What the assistant may read of a paper, and whether the numbers it takes from there can be found again.
export const shared=(store,id)=>store.attached(id)?store.meta('paper:'+id)||'':'';
export async function read(store,a){
  store.need('Source',a.source_id);const range=shared(store,a.source_id);if(!range)throw invalid('The user has not shared this paper. Ask them to choose "Build a model from this paper" on the page of the source.');
  const [first,last]=range.split('-').map(Number),p=await readPaper(store,a.source_id),words=String(a.find||'').toLowerCase().split(/\s+/).filter(Boolean);
  const pages=p.pages.filter(x=>x.page>=Math.max(first,a.from||1)&&x.page<=Math.min(last,a.to||last)&&words.every(w=>x.text.toLowerCase().includes(w))),out=[];let size=0;
  for(const x of pages){if(out.length&&size+x.text.length>60000)break;size+=x.text.length;out.push({page:x.page,...(x.label&&{printed_as:x.label}),text:x.text.slice(0,60000)});}
  return {source_id:a.source_id,shared_pages:range,pages:out,...(out.length<pages.length&&{next_page:pages[out.length].page}),...(!pages.some(x=>x.text.trim())&&pages.length&&{warning:'These pages hold no text. They are probably scanned pictures.'})};
}
// The rows of a proposal, each with its place in the proposal ("step.row") and the verdict on its evidence.
export async function judged(store,p){
  const papers=new Map(),out=[];
  for(const [i,s] of p.steps.entries())for(const l of s.lines){
    const op=p.operations[i],x=l.row!==undefined?op.exchanges[l.row]:l.label==='reference'&&op.reference?{...op.reference}:op,isRow=l.row!==undefined||op.op==='add_exchange'||op.op==='update_exchange';
    const v=l.evidence;let verdict;
    if(v){
      const id=v.source['@id'];if(!papers.has(id))papers.set(id,await readPaper(store,id).then(p=>p.pages,()=>null));
      verdict=papers.get(id)?judge({amount:x.amount,unit:x.unit,evidence:v},papers.get(id)):{state:'doubtful',problems:['no-paper']};
    }else if(isRow&&l.source==='document')verdict={state:'none',problems:['no-evidence']};
    out.push({...l,step:i,at:l.row!==undefined?i+'.'+l.row:String(i),kind:s.kind,op:s.op,title:s.title,change:isRow,...(isRow&&{amount:x.amount,unit:x.unit||'',stored:!!store.get('Flow',l.flow)}),...(verdict&&{verdict})});
  }
  return out;
}
// Changes of a person to a draft: rows left out, corrected amounts, another supplier, or a tick after reading the paper.
export function amended(operations,changes){
  const list=structuredClone(operations),drop=new Set(),rows=new Map();
  for(const [at,c] of Object.entries(changes)){
    const [i,j]=at.split('.').map(Number),op=list[i],x=j===undefined||Number.isNaN(j)?op:op?.exchanges?.[j];if(!x)throw invalid('This row is no longer in the proposal');
    if(c.leave){if(x===op)drop.add(i);else{if(!rows.has(i))rows.set(i,new Set());rows.get(i).add(j);}continue;}
    if(c.amount!==undefined){if(!Number.isFinite(c.amount))throw invalid('The amount needs a number');x.amount=c.amount;delete x.formula;}
    if(c.unit!==undefined)x.unit=c.unit;
    if(c.provider!==undefined)x.provider=c.provider||null;
    if(c.checked!==undefined){if(x.evidence)x.evidence.checked=!!c.checked;else if(c.checked)x.source='user';}
  }
  for(const [i,gone] of rows)list[i].exchanges=list[i].exchanges.filter((_,j)=>!gone.has(j));
  const out=list.filter((_,i)=>!drop.has(i));if(!out.length)throw invalid('Nothing is left of this proposal. Dismiss it instead');
  return out;
}
