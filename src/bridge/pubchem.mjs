import {invalid} from '../core/errors.mjs';

// Looks up a compound in PubChem (US National Library of Medicine) by name, CAS number or formula. No key or account is needed.
const base='https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/';
async function read(url,get){
  let res;try{res=await get(url,{signal:AbortSignal.timeout(20000),headers:{Accept:'application/json'}});}catch{throw invalid('PubChem cannot be reached. Check the internet connection');}
  if(res.status===404)return null;
  if(!res.ok)throw invalid('PubChem did not answer the request ('+res.status+')');
  return res.json();
}
export async function lookUp(query,get=fetch){
  const q=typeof query==='string'?query.trim().slice(0,300):'';if(!q)throw invalid('Give a name or a CAS number');
  const found=await read(base+'name/'+encodeURIComponent(q)+'/property/MolecularFormula,MolecularWeight,IUPACName,InChIKey/JSON',get);
  const p=found?.PropertyTable?.Properties?.[0];if(!p)throw invalid('PubChem knows no compound with this name');
  const more=await read(base+'cid/'+p.CID+'/synonyms/JSON',get),names=more?.InformationList?.Information?.[0]?.Synonym||[];
  // A CAS number has a check digit, which tells it from other numbers in the list.
  const cas=n=>{const m=/^(\d{2,7})-(\d\d)-(\d)$/.exec(n);return m&&[...(m[1]+m[2])].reverse().reduce((a,d,i)=>a+d*(i+1),0)%10===+m[3];};
  return {cid:p.CID,formula:p.MolecularFormula||'',weight:+p.MolecularWeight||null,iupac:p.IUPACName||'',inchikey:p.InChIKey||'',cas:names.find(cas)||'',synonyms:names.filter(n=>!cas(n)&&/[a-z]/i.test(n)&&!/^(\w+[-_ ]?\d{3,}|[A-Z]{10,}-)/.test(n)).slice(0,8)};
}
