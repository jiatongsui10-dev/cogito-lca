import {L,E,number,percent,svg as S} from './ui.js';

// Bars for projects and reports. Colours follow the order of the series and never repeat: what is left over is grey.
const wide=c=>c.codePointAt(0)>0x2e7f?1.75:1;
export function clip(t,max){let w=0,i=0;for(const c of t){w+=wide(c);if(w>max)return t.slice(0,i-1)+'…';i+=c.length;}return t;}
const steps=(low,high)=>{const raw=(high-low||1)/4,p=10**Math.floor(Math.log10(raw)),s=[1,2,2.5,5,10].map(x=>x*p).find(x=>x>=raw*.999)||10*p,out=[];for(let i=Math.floor(low/s+1e-9);i<=Math.ceil(high/s-1e-9);i++)out.push(+(i*s).toPrecision(12));return out;};
// A bar is square where it starts and rounded where it ends.
const block=(x1,x2,y,h,end)=>{const w=x2-x1,r=end?Math.min(4,Math.abs(w),h/2)*Math.sign(w||1):0,a=Math.abs(r);return r?`M${x1} ${y}H${x2-r}Q${x2} ${y} ${x2} ${y+a}V${y+h-a}Q${x2} ${y+h} ${x2-r} ${y+h}H${x1}Z`:`M${x1} ${y}H${x2}V${y+h}H${x1}Z`;};
export const legend=names=>names.length<2?'':E('p','chart-legend',names.map((n,i)=>E('span',{},E('i','s'+(n===null?0:i+1)),n===null?L('Others','其他'):n)));
// A saved figure stands alone, so the legend becomes part of the drawing.
export async function withLegend(chart,use){
  const keys=[...chart.previousElementSibling?.matches('.chart-legend')?chart.previousElementSibling.children:[]];if(!keys.length)return use(chart);
  const {width,height}=chart.viewBox.baseVal,copy=chart.cloneNode(true),head=S('g',{});copy.style='position:fixed;left:-9999px;width:'+width+'px';copy.append(head);chart.after(copy);
  try{
    let x=0,y=0;
    for(const k of keys){const text=S('text',{},k.textContent),mark=S('rect',{width:10,height:10,rx:3,class:k.querySelector('i').className});head.append(mark,text);const w=text.getBBox().width+34;if(x&&x+w-18>width){x=0;y+=20;}mark.setAttribute('x',x);mark.setAttribute('y',y);text.setAttribute('x',x+16);text.setAttribute('y',y+9.5);x+=w;}
    head.setAttribute('transform','translate(0 '+-(y+30)+')');return await use(copy,{x:-10,y:-(y+40),width:width+20,height:height+y+50});
  }finally{copy.remove();}
}
// groups: [{name, bars: [{name, parts: [{series, value, name}]}]}]. A bar with parts on both sides of zero gets a mark at its sum.
export function barChart(groups,{format=number,unit='',label='',named=false}={}){
  const W=720,H=16,gap=named?9:2,right=104,sum=(b,s)=>b.parts.reduce((a,p)=>a+(s*p.value>0?p.value:0),0),all=groups.flatMap(g=>g.bars);
  // Values of bars to the left of zero stand outside them, so they need room there.
  const edge=named?230:200,left=edge+(all.some(b=>sum(b,-1)<0&&!sum(b,1))?74:0),room=W-left-right;
  const low=Math.min(0,...all.map(b=>sum(b,-1))),high=Math.max(0,...all.map(b=>sum(b,1))),ticks=steps(low,high),a=Math.min(low,ticks[0]),z=Math.max(high,ticks.at(-1)),x=v=>left+(v-a)/(z-a||1)*room;
  const marks=[],labels=[];let y=8;
  for(const g of groups){
    const tall=g.bars.length*(H+gap)-gap;
    if(!named)labels.push(S('text',{x:edge-12,y:y+tall/2+4,'text-anchor':'end'},clip(g.name,30),S('title',{},g.name)));
    for(const b of g.bars){
      if(named)labels.push(S('text',{x:edge-12,y:y+H/2+4,'text-anchor':'end'},clip(b.name,34),S('title',{},b.name)));
      const total=b.parts.reduce((s,p)=>s+p.value,0);let up=0,down=0;
      for(const sign of [1,-1]){const own=b.parts.filter(p=>p.value*sign>0);own.forEach((p,i)=>{const from=sign>0?up:down,to=from+p.value,space=i?2*sign:0;if(sign>0)up=to;else down=to;const x1=x(from)+space,x2=x(to);if((x2-x1)*sign>.3)marks.push(S('path',{d:block(x1,x2,y,H,i===own.length-1),class:'s'+p.series},S('title',{},[g.name,b.name,p.name].filter((t,i,l)=>t&&l.indexOf(t)===i).join(' · ')+': '+format(p.value)+(unit?' '+unit:''))));});}
      const both=up&&down;if(both)marks.push(S('path',{d:`M${x(total)} ${y-3}V${y+H+3}`,class:'net'},S('title',{},L('Sum: ','合计：')+format(total))));
      const end=total<0&&!up;labels.push(S('text',{x:end?x(down)-6:x(up)+6,y:y+H/2+4,class:'value','text-anchor':end?'end':'start'},b.missing||format(total)));
      y+=H+gap;
    }
    y+=named?4:14;
  }
  const bottom=y,grid=ticks.map(t=>S('path',{d:`M${x(t)} 2V${bottom}`,class:t===0?'axis':'gridline'})),marksAt=ticks.map(t=>S('text',{x:x(t),y:bottom+15,class:'tick','text-anchor':'middle'},format(t)));
  return S('svg',{viewBox:`0 0 ${W} ${bottom+(unit?34:20)}`,class:'chart',role:'img','aria-label':label},...grid,...marks,...labels,...marksAt,...(unit?[S('text',{x:left+room/2,y:bottom+31,class:'tick','text-anchor':'middle'},unit)]:[]));
}
// Shares of the largest variant, one axis per category.
export function radarChart(names,series,label=''){
  const W=720,H=430,R=150,cx=W/2,cy=H/2,n=names.length,at=(i,v)=>{const w=-Math.PI/2+i/n*2*Math.PI;return [cx+Math.cos(w)*R*v,cy+Math.sin(w)*R*v];},line=f=>'M'+names.map((_,i)=>at(i,f(i)).map(v=>v.toFixed(1)).join(' ')).join('L')+'Z';
  return S('svg',{viewBox:`0 0 ${W} ${H}`,class:'chart radar',role:'img','aria-label':label},...[.25,.5,.75,1].map(v=>S('path',{d:line(()=>v),class:'gridline'})),...names.map((_,i)=>S('path',{d:`M${cx} ${cy}L${at(i,1).join(' ')}`,class:'gridline'})),
    ...series.map((s,k)=>S('path',{d:line(i=>Math.max(0,s.values[i]||0)),class:'line l'+(k+1)},S('title',{},s.name))),...names.map((t,i)=>{const [x,y]=at(i,1.09);return S('text',{x,y:y+4,'text-anchor':Math.abs(x-cx)<12?'middle':x<cx?'end':'start'},clip(t,28),S('title',{},t));}),
    ...[.5,1].map(v=>S('text',{x:cx+4,y:cy-R*v+12,class:'tick'},percent(v))));
}
