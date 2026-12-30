// Puts the totals of two programs side by side. Categories belong together only if their IDs are equal. Nothing is left out:
// a category that only one side has, or that cannot be compared, stays in the list with the reason.
const plain=u=>String(u||'').toLowerCase().replace(/[\s.·*^_()-]/g,'').replace(/₂/g,'2').replace(/₃/g,'3').replace(/₄/g,'4');
export function comparison(ours,theirs,limit=1e-6){
  const count=list=>{const m=new Map();for(const x of list)m.set(x.id,(m.get(x.id)||0)+1);return m;},twice=[count(ours),count(theirs)],rows=[];
  const top=Math.max(0,...ours.map(x=>Math.abs(x.amount||0)),...theirs.map(x=>Math.abs(x.amount||0)));
  for(const id of new Set([...ours,...theirs].map(x=>x.id))){
    const a=ours.find(x=>x.id===id),b=theirs.find(x=>x.id===id),row={id,name:a?.name||b.name,ours:a?.amount??null,theirs:b?.amount??null,unit:a?.unit||'',otherUnit:b?.unit||'',status:a?.status};
    const reason=twice.some(m=>m.get(id)>1)?'duplicate':!b?'only-ours':!a?'only-theirs':!Number.isFinite(a.amount)?'no-result':!Number.isFinite(b.amount)?'no-result-there':plain(a.unit)!==plain(b.unit)?'unit':null;
    if(reason){
      row.reason=reason;
      // The same name with another ID is worth a look, but it is not a match.
      const alike=!b?theirs:!a?ours:[];const like=alike.find(x=>x.name===row.name&&x.id!==id);if(like)row.alike=like.id;
    }else{
      row.difference=a.amount-b.amount;
      const size=Math.max(Math.abs(a.amount),Math.abs(b.amount));
      // Next to zero a percentage says nothing, so only the difference itself counts.
      row.relative=b.amount&&size>top*1e-12?row.difference/Math.abs(b.amount):null;
      row.equal=Math.abs(row.difference)<=limit*size||size<=top*1e-12;
    }
    rows.push(row);
  }
  const compared=rows.filter(r=>!r.reason);
  return {rows,compared:compared.length,equal:compared.filter(r=>r.equal).length,open:rows.length-compared.length,
    verdict:rows.length&&compared.length===rows.length&&compared.every(r=>r.equal)&&ours.every(x=>(x.status||'valid')==='valid')?'equal':compared.some(r=>!r.equal)?'different':'incomplete'};
}
