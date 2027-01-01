import {L,E,call,button,field,number,attempt,fill,faultText} from './ui.js';
import {distribution} from './analysis.js';

// Shows what a distribution does before it is saved. Limits entered here only count the draws outside and are not stored.
export function trialPanel(read,unit=()=>''){
  const limits={},out=E('div',{'aria-live':'polite'}),percent=x=>(x>0&&x<.001?'< 0.1':number(x*100,3))+' %';
  const limit=(k,t)=>field(t,E('input',{type:'number',step:'any',placeholder:L('no limit','不限'),oninput:e=>{limits[k]=e.target.value===''?undefined:+e.target.value;}}));
  const run=attempt(async()=>{
    const {uncertainty,value}=read(),r=await call('trial',{uncertainty,value,...limits}),u=unit()||'';
    if(r.fault)return fill(out,E('p','finding error',L('This distribution cannot be used: ','无法使用该分布：')+faultText(r.fault)));
    const show=x=>number(x)+(u?' '+u:''),off=Number.isFinite(value)&&value&&Math.abs(r.mean-value)>Math.max(.05*Math.abs(value),4*r.sd/Math.sqrt(r.runs));
    fill(out,distribution({...r,name:L('trial draws','试抽样'),unit:u}),
      E('table','plain quantiles',E('thead',{},E('tr',{},['5 %','25 %',L('Median','中位数'),'75 %','95 %',L('Mean','平均值'),L('Standard deviation','标准差')].map(t=>E('th','num',t)))),E('tbody',{},E('tr',{},[r.p5,r.p25,r.median,r.p75,r.p95,r.mean,r.sd].map(x=>E('td','num',show(x)))))),
      r.flipped>0&&E('p','finding warning',L(percent(r.flipped)+' of the draws have the opposite sign of the entered amount. In a simulation an input then counts as an output, or the other way round.',percent(r.flipped)+' 的抽样与输入数量符号相反。模拟时输入会被当作输出，反之亦然。')),
      r.below>0&&E('p','finding warning',L(percent(r.below)+' of the draws are below your lower limit','有 '+percent(r.below)+' 的抽样低于下限')),r.above>0&&E('p','finding warning',L(percent(r.above)+' of the draws are above your upper limit','有 '+percent(r.above)+' 的抽样高于上限')),
      (limits.from!==undefined||limits.to!==undefined)&&!r.below&&!r.above&&E('p','note',L('No draw is outside your limits','没有抽样超出界限')),
      off&&E('p','finding note',L('The mean of the draws, '+show(r.mean)+', is not the entered amount, '+show(value)+'. A simulation then has another centre than the calculation.','抽样平均值 '+show(r.mean)+' 与输入数量 '+show(value)+' 不一致，模拟的中心将与计算结果不同。')),
      E('p','note',L(r.runs.toLocaleString()+' draws, drawn as in a simulation. Nothing is saved by this.','按模拟方式抽样 '+r.runs.toLocaleString()+' 次，不会保存任何内容。')));
  });
  const node=E('div','trial',E('div','setup few',limit('from',L('Count draws below','统计低于此值')),limit('to',L('Count draws above','统计高于此值')),button(L('Try it','试抽样'),run,'small')),out);
  for(const k of ['input','change'])node.addEventListener(k,e=>e.stopPropagation());
  node.clear=()=>fill(out);return node;
}
