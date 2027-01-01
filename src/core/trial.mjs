import {sample,histogram} from './engine.mjs';
import {uncertaintyFault} from './checks.mjs';

// Draws from one distribution the way a simulation does, before anything is saved. The numbers are the same every time.
export function trial({uncertainty,value,from,to,runs=5000}){
  const fault=uncertaintyFault(uncertainty);if(fault)return {fault};
  let seed=1;const random=()=>{seed=seed+0x6D2B79F5>>>0;let t=seed;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
  const n=Math.min(100000,Math.max(100,Math.round(runs)||5000)),v=Array.from({length:n},()=>sample(uncertainty,value,random)).sort((a,b)=>a-b),at=p=>v[Math.min(n-1,Math.floor(p*n))],share=f=>v.filter(f).length/n;
  const mean=v.reduce((a,b)=>a+b,0)/n,low=Number.isFinite(from),high=Number.isFinite(to);
  return {runs:n,histogram:histogram(v),mean,sd:Math.sqrt(v.reduce((s,a)=>s+(a-mean)**2,0)/(n-1)),p5:at(.05),p25:at(.25),median:at(.5),p75:at(.75),p95:at(.95),
    // The other sign turns an input into an output. That is rarely meant.
    flipped:value?share(x=>value>0?x<0:x>0):0,...(low&&{below:share(x=>x<from)}),...(high&&{above:share(x=>x>to)})};
}
