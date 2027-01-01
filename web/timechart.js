import {L,E,number,svg as S} from './ui.js';
import {clip,legend} from './charts.js';

const W=460,H=200,left=62,right=14,top=22,bottom=34;
const ticks=(low,high,n=4)=>{const raw=(high-low||1)/n,p=10**Math.floor(Math.log10(raw)),s=[1,2,2.5,5,10].map(x=>x*p).find(x=>x>=raw*.999)||10*p,out=[];for(let i=Math.ceil(low/s-1e-9);i<=Math.floor(high/s+1e-9);i++)out.push(+(i*s).toPrecision(12));return out;};
// Long runs have more steps than the drawing has points. Each group of steps then keeps its lowest and highest value.
function thin(values){
  const n=values.length,size=Math.ceil(n/900);if(size<2)return values.map((v,i)=>i);
  const out=[];for(let a=0;a<n;a+=size){const b=Math.min(n,a+size);let low=a,high=a;for(let i=a;i<b;i++){if(values[i]===null){low=high=i;break;}if(values[i]<values[low])low=i;if(values[i]>values[high])high=i;}out.push(...new Set([Math.min(low,high),Math.max(low,high)]));}
  if(out.at(-1)!==n-1)out.push(n-1);return out;
}
// series: [{name, values, slot}], up to eight. The pointer or the arrow keys read the values of one step.
export function timeChart({name,unit='',time,timeUnit='',series}){
  const all=series.flatMap(s=>s.values.filter(v=>v!==null));if(!all.length)return E('p','empty',L('No values to draw','没有可绘制的数值'));
  let low=Infinity,high=-Infinity;for(const v of all){if(v<low)low=v;if(v>high)high=v;}
  if(high-low<1e-12*Math.max(Math.abs(low),Math.abs(high))||high===low){const d=Math.abs(high)*.1||1;low-=d;high+=d;}else if(low>0&&low<high*.5)low=0;else if(high<0&&high>low*.5)high=0;
  const marks=ticks(low,high);const pad=(high-low)*.04;if(low!==0)low-=pad;if(high!==0)high+=pad;
  const t0=time[0],t1=time.at(-1),X=t=>left+(t1>t0?(t-t0)/(t1-t0):.5)*(W-left-right),Y=v=>H-bottom-(v-low)/(high-low)*(H-top-bottom),f=v=>number(v,4);
  const lines=series.map((s,k)=>{let d='',pen=false;for(const i of thin(s.values)){const v=s.values[i];if(v===null){pen=false;continue;}d+=(pen?'L':'M')+X(time[i]).toFixed(1)+' '+Y(v).toFixed(1);pen=true;}
    return S('path',{d:s.values.length===1?`M${X(t0)-4} ${Y(s.values[0])}h8`:d,class:'line l'+(s.slot||k+1)});});
  const hair=S('path',{class:'hair','data-screen':'',visibility:'hidden'}),dots=series.map((s,k)=>S('circle',{r:4,class:'dot s'+(s.slot||k+1),'data-screen':'',visibility:'hidden'}));
  const chart=S('svg',{viewBox:`0 0 ${W} ${H}`,class:'chart time',role:'img',tabindex:0,'aria-label':name+(unit?' ('+unit+')':'')+'. '+L('Arrow keys read the values','方向键可读取数值')},...marks.map(v=>S('path',{d:`M${left} ${Y(v)}H${W-right}`,class:v===0?'axis':'gridline'})),...marks.map(v=>S('text',{x:left-8,y:Y(v)+4,class:'tick','text-anchor':'end'},f(v))),
    ...ticks(t0,t1,5).map(t=>S('text',{x:X(t),y:H-bottom+17,class:'tick','text-anchor':'middle'},number(t,6))),S('text',{x:W-right,y:H-3,class:'tick','text-anchor':'end'},L('Time','时间')+(timeUnit?' ('+timeUnit+')':'')),S('text',{x:left,y:12,class:'tick'},unit),hair,...lines,...dots);
  const tip=E('div',{class:'tip',hidden:true,role:'status'}),frame=E('div','time-frame',chart,tip);let at=-1;
  const show=i=>{
    at=Math.max(0,Math.min(time.length-1,i));const x=X(time[at]);hair.setAttribute('d',`M${x} ${top}V${H-bottom}`);hair.setAttribute('visibility','visible');
    series.forEach((s,k)=>{const v=s.values[at],on=v!==null;dots[k].setAttribute('visibility',on?'visible':'hidden');if(on){dots[k].setAttribute('cx',x);dots[k].setAttribute('cy',Y(v));}});
    tip.replaceChildren(E('strong',{},number(time[at],6)+(timeUnit?' '+timeUnit:'')),...series.map((s,k)=>E('span',{},series.length>1&&E('i','s'+(s.slot||k+1)),series.length>1&&E('em',{},s.name),number(s.values[at],6)+(unit?' '+unit:''))));
    tip.hidden=false;const side=x>W/2;tip.style.left=side?'':x/W*100+'%';tip.style.right=side?(1-x/W)*100+'%':'';tip.classList.toggle('before',side);
  };
  const hide=()=>{at=-1;tip.hidden=true;hair.setAttribute('visibility','hidden');for(const d of dots)d.setAttribute('visibility','hidden');};
  chart.addEventListener('pointermove',e=>{const r=chart.getBoundingClientRect(),t=t0+((e.clientX-r.left)/r.width*W-left)/(W-left-right)*(t1-t0);let a=0,b=time.length-1;while(b-a>1){const m=a+b>>1;if(time[m]>t)b=m;else a=m;}show(Math.abs(time[a]-t)<=Math.abs(time[b]-t)?a:b);});
  chart.addEventListener('pointerleave',hide);chart.addEventListener('blur',hide);
  chart.addEventListener('keydown',e=>{const step={ArrowLeft:-1,ArrowRight:1,PageUp:-10,PageDown:10}[e.key];if(step){e.preventDefault();show(at<0?0:at+step);}else if(e.key==='Home'||e.key==='End'){e.preventDefault();show(e.key==='Home'?0:time.length-1);}});
  const keys=legend(series.map(s=>s.name));if(keys)keys.querySelectorAll('i').forEach((i,k)=>{i.className='s'+(series[k].slot||k+1);});
  return {title:clip(name,60),keys,frame,chart};
}
