// Motion shows where something came from or that work is going on. It never changes a number on its way,
// so every value on screen is a real one. The system setting for reduced motion turns all of it off.
const calm=matchMedia('(prefers-reduced-motion: reduce)');
export const still=()=>calm.matches;
export const motion=(el,frames,duration=200,options={})=>calm.matches||!el.animate?null:el.animate(frames,{duration,easing:'cubic-bezier(.2,.8,.2,1)',fill:'backwards',...options});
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
    motion(mark,[{transformOrigin:'0 0',transform:`translate(${old.x-now.x}px,${old.y-now.y}px) scale(${old.w/now.w},${old.h/now.h})`},{transformOrigin:'0 0',transform:'none'}],220);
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
