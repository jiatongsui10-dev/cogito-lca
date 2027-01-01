import {save,svg as S} from './ui.js';

// Saves a drawing as it is on screen. The styles are written into it, because a file does not have the ones of the page.
const kept=['fill','stroke','stroke-width','stroke-dasharray','opacity','fill-opacity','font-size','font-weight','font-family','text-anchor'];
function standalone(svg,box){
  const copy=svg.cloneNode(true),a=[svg,...svg.querySelectorAll('*')],b=[copy,...copy.querySelectorAll('*')];
  a.forEach((el,i)=>{const s=getComputedStyle(el);b[i].removeAttribute('class');b[i].setAttribute('style',kept.map(k=>k+':'+s.getPropertyValue(k)).join(';'));});
  for(const [i,el] of a.entries())if(el.dataset?.screen!==undefined)b[i].remove();
  copy.querySelector('[data-view]')?.removeAttribute('transform');
  const {x,y,width,height}=box;copy.setAttribute('viewBox',[x,y,width,height].join(' '));copy.setAttribute('width',width);copy.setAttribute('height',height);copy.setAttribute('xmlns','http://www.w3.org/2000/svg');
  copy.prepend(S('rect',{x,y,width,height,style:'fill:'+getComputedStyle(document.body).backgroundColor}));
  return {text:new XMLSerializer().serializeToString(copy),width,height};
}
export async function saveFigure(svg,name,type='svg',box=svg.viewBox.baseVal){
  const {text,width,height}=standalone(svg,box);
  if(type==='svg')return save(name+'.svg',new Blob([text],{type:'image/svg+xml'}));
  // Three pixels for each point give about 300 dots per inch at the width of a page.
  const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(text);await img.decode();
  const scale=Math.min(3,8000/Math.max(width,height)),canvas=document.createElement('canvas');canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
  canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
  save(name+'.png',await new Promise(done=>canvas.toBlob(done,'image/png')));
}
