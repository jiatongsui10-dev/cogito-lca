// Motion shows where something came from or that work is going on. It never changes a number on its way,
// so every value on screen is a real one. The system setting for reduced motion turns all of it off.
const calm=matchMedia('(prefers-reduced-motion: reduce)');
export const still=()=>calm.matches;
export const motion=(el,frames,duration=200,options={})=>calm.matches||!el.animate?null:el.animate(frames,{duration,easing:'cubic-bezier(.22,.8,.26,1)',fill:'backwards',...options});
// Settles with a trace of overshoot. For what a person moved: a highlight, a dialog. Never for numbers or bars.
export const spring=globalThis.CSS?.supports?.('transition-timing-function','linear(0,1)')?'linear(0,.46 24%,.86 48%,1.025 70%,1)':'cubic-bezier(.22,.8,.26,1)';
export const enter=(el,{y=6,x=0,duration=200,delay=0}={})=>{motion(el,[{opacity:0,transform:`translate(${x}px,${y}px)`},{opacity:1,transform:'none'}],duration,{delay});return el;};
export function leave(el,y=6){
  const a=motion(el,[{opacity:1},{opacity:0,transform:`translateY(${y}px)`}],140,{fill:'forwards'});
  if(a)a.onfinish=()=>el.remove();else el.remove();
}
export const flash=el=>motion(el,[{backgroundColor:'var(--flash)'},{backgroundColor:'transparent'}],1100,{easing:'ease-out'});

// Moves the highlight from the previously chosen item to the new one. The owner stays in the page, its items may be rebuilt.
const places=new WeakMap();
export function glide(owner,item){
  if(!item)return;
  const mark=document.createElement('i');mark.className='mark';mark.setAttribute('aria-hidden','true');item.prepend(mark);
  const a=mark.getBoundingClientRect(),b=owner.getBoundingClientRect(),old=places.get(owner);
  if(!a.width)return;
  const now={x:a.x-b.x+owner.scrollLeft,y:a.y-b.y+owner.scrollTop,w:a.width,h:a.height};places.set(owner,now);
  if(old&&(Math.abs(old.x-now.x)>1||Math.abs(old.y-now.y)>1))
    motion(mark,[{transformOrigin:'0 0',transform:`translate(${old.x-now.x}px,${old.y-now.y}px) scale(${old.w/now.w},${old.h/now.h})`},{transformOrigin:'0 0',transform:'none'}],280,{easing:spring});
}
// Rows and bars keep their identity through a new result: they move and resize from where they were.
export function morph(owner,replace){
  const rows=()=>[...owner.querySelectorAll('[data-row]')].slice(0,60),top=()=>owner.getBoundingClientRect().top;
  const read=()=>{const t=top();return new Map(rows().map(r=>{const f=r.querySelector('.fill');return [r.dataset.row,{y:r.getBoundingClientRect().top-t,left:f?.style.left,width:f?.style.width}];}));};
  const old=calm.matches?new Map():read();replace();if(calm.matches)return;
  const t=top();rows().forEach((r,i)=>{
    const was=old.get(r.dataset.row),f=r.querySelector('.fill'),delay=was?0:Math.min(i,12)*18;
    if(was){const dy=was.y-(r.getBoundingClientRect().top-t);if(Math.abs(dy)>1)motion(r,[{transform:`translateY(${dy}px)`},{transform:'none'}],320);}
    if(!f)return;
    const zero=r.querySelector('.zero')?.style.left||'0%';
    motion(f,[{left:was?.left||zero,width:was?.width||'0%'},{left:f.style.left,width:f.style.width}],was?.width?320:380,{delay});
  });
}
// A line is drawn from where it starts to where it leads. Only for solid lines: a dashed one carries a meaning.
export function draw(path,duration=420,delay=0){
  if(calm.matches||!path.animate)return;
  path.setAttribute('pathLength','1');
  const a=path.animate([{strokeDasharray:'1 1',strokeDashoffset:1,opacity:.1},{strokeDasharray:'1 1',strokeDashoffset:0}],{duration,delay,easing:'cubic-bezier(.22,.8,.26,1)',fill:'backwards'});
  a.onfinish=a.oncancel=()=>path.removeAttribute('pathLength');
}
// The opening of the window, once per session. Any key or click ends it.
export function opening(){
  try{if(calm.matches||sessionStorage.getItem('cogito.opened'))return;sessionStorage.setItem('cogito.opened','1');}catch{return;}
  const NS='http://www.w3.org/2000/svg',node=(t,a)=>{const e=document.createElementNS(NS,t);for(const [k,v] of Object.entries(a))e.setAttribute(k,v);return e;};
  const box=document.createElement('div'),svg=node('svg',{viewBox:'0 0 64 64'}),arc=node('path',{d:'M41 23a13 13 0 1 0 0 18',pathLength:1});
  box.className='opening';box.setAttribute('aria-hidden','true');box.append(svg);svg.append(arc);
  arc.animate([{strokeDasharray:'1 1',strokeDashoffset:1,opacity:0},{opacity:1,offset:.15},{strokeDasharray:'1 1',strokeDashoffset:0}],{duration:620,delay:260,easing:'cubic-bezier(.6,0,.2,1)',fill:'backwards'});
  for(const [x,y,color,dx,dy,delay] of [[32,27.5,'#4fb3cf',0,-26,0],[28,34.5,'#8a80e0',-26,16,70],[36,34.5,'#d9945a',26,16,140]]){
    const dot=node('circle',{cx:x,cy:y,r:2.7,fill:color});svg.append(dot);
    dot.animate([{opacity:0,transform:`translate(${dx}px,${dy}px)`},{opacity:1,offset:.3},{opacity:1,transform:'none'}],{duration:640,delay,easing:'cubic-bezier(.22,.8,.26,1)',fill:'backwards'});
  }
  document.body.append(box);
  let gone=false;const end=()=>{if(gone)return;gone=true;removeEventListener('keydown',end);removeEventListener('pointerdown',end);leave(box,0);};
  addEventListener('keydown',end);addEventListener('pointerdown',end);setTimeout(end,1080);
}
