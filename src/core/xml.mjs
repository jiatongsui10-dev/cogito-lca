import {invalid} from './errors.mjs';

// Reads small XML files into {name,attrs,children,text}. Names lose their prefix. Entities a file defines itself are refused.
const known={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
const plain=s=>s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi,(all,e)=>{
  if(e[0]!=='#')return known[e]??all;
  const n=/^#x/i.test(e)?parseInt(e.slice(2),16):+e.slice(1);return n>0&&n<=0x10ffff?String.fromCodePoint(n):'';
});
const local=n=>n.slice(n.indexOf(':')+1);
export function readXml(source){
  const s=String(source).replace(/^\ufeff/,''),bad=()=>{throw invalid('This file is not valid XML');},top={name:'',attrs:{},children:[],text:''},open=[top];
  let at=0;
  const skip=(start,end)=>{const i=s.indexOf(end,at+start);if(i<0)bad();const inside=s.slice(at+start,i);at=i+end.length;return inside;};
  while(at<s.length){
    const now=open.at(-1);
    if(s[at]!=='<'){const i=s.indexOf('<',at),end=i<0?s.length:i;now.text+=plain(s.slice(at,end));at=end;}
    else if(s.startsWith('<!--',at))skip(4,'-->');
    else if(s.startsWith('<![CDATA[',at))now.text+=skip(9,']]>');
    else if(s.startsWith('<?',at))skip(2,'?>');
    else if(s.startsWith('<!',at)){if(skip(2,'>').includes('['))bad();}
    else if(s[at+1]==='/'){const name=local(skip(2,'>').trim());if(open.length<2||now.name!==name)bad();open.pop();}
    else{
      const m=/<([^\s/>="'<]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y;m.lastIndex=at;const t=m.exec(s);if(!t)bad();
      if(open.length>200)bad();
      const e={name:local(t[1]),attrs:{},children:[],text:''};for(const a of t[2].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))e.attrs[local(a[1])]=plain((a[2]??a[3]).replace(/[\t\r\n]/g,' '));
      now.children.push(e);if(!t[3])open.push(e);at=m.lastIndex;
    }
  }
  if(open.length!==1||top.children.length!==1)bad();
  return top.children[0];
}
export const child=(e,name)=>e?.children.find(c=>c.name===name);
export const childrenOf=(e,name)=>e?.children.filter(c=>c.name===name)||[];
export const escapeXml=v=>String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
