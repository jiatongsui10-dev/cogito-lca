import {invalid} from './errors.mjs';

// Solves x = d + Z·x, where column j of Z holds what one unit of product j needs from every other product.
// Small systems use LU with pivoting. Large ones use Gauss–Seidel, then BiCGSTAB. A result is only returned if its error is small.
// The error is measured in two ways: against the largest demand, and, row by row, against the terms that add up in that row.
// The second one does not depend on units. Where a power plant stands next to a milligram, rounding alone can exceed the first.
const DENSE=700,TOLERANCE=1e-10,ROUNDING=1e-13,ACCEPTED=1e-11;

export class Matrix{
  constructor(n,entries,halt){ // entries: Map<column, Map<row, value>> as an array of Maps
    this.n=n;this.halt=halt;
    const rows=new Int32Array(n+1),cols=new Int32Array(n+1);let count=0;
    for(let j=0;j<n;j++)for(const [i,v] of entries[j])if(v){rows[i+1]++;cols[j+1]++;count++;}
    for(let i=0;i<n;i++){rows[i+1]+=rows[i];cols[i+1]+=cols[i];}
    this.size=count;
    this.row={start:rows,index:new Int32Array(count),value:new Float64Array(count)};
    this.col={start:cols,index:new Int32Array(count),value:new Float64Array(count)};
    const r=rows.slice(),c=cols.slice();
    for(let j=0;j<n;j++)for(const [i,v] of entries[j])if(v){
      let k=r[i]++;this.row.index[k]=j;this.row.value[k]=v;
      k=c[j]++;this.col.index[k]=i;this.col.value[k]=v;
    }
  }
  // (I − Z)·x, or its transpose.
  apply(x,transpose=false,out=new Float64Array(this.n)){
    const {start,index,value}=transpose?this.col:this.row;
    for(let i=0;i<this.n;i++){let s=x[i];for(let k=start[i];k<start[i+1];k++)s-=value[k]*x[index[k]];out[i]=s;}
    return out;
  }
  factor(){
    if(this.lu)return this.lu;
    const n=this.n,a=new Float64Array(n*n),p=new Int32Array(n);
    for(let i=0;i<n;i++){a[i*n+i]=1;p[i]=i;}
    const {start,index,value}=this.row;
    for(let i=0;i<n;i++)for(let k=start[i];k<start[i+1];k++)a[i*n+index[k]]-=value[k];
    for(let k=0;k<n;k++){
      let m=k;for(let i=k+1;i<n;i++)if(Math.abs(a[i*n+k])>Math.abs(a[m*n+k]))m=i;
      if(Math.abs(a[m*n+k])<1e-14)throw singular();
      if(m!==k){for(let j=0;j<n;j++){const t=a[k*n+j];a[k*n+j]=a[m*n+j];a[m*n+j]=t;}const t=p[k];p[k]=p[m];p[m]=t;}
      for(let i=k+1;i<n;i++){
        const f=a[i*n+k]/=a[k*n+k];
        if(f)for(let j=k+1;j<n;j++)a[i*n+j]-=f*a[k*n+j];
      }
    }
    return this.lu={a,p};
  }
  solve(d,transpose=false){
    let norm=0;for(const v of d)norm=Math.max(norm,Math.abs(v));
    if(!norm)return {x:new Float64Array(this.n),residual:0,method:'none'};
    let x,method;
    if(this.n<=DENSE){x=this.direct(d,transpose);method='LU';}
    else{
      x=this.sweep(d,transpose,norm);method='Gauss–Seidel';
      if(!x){x=this.krylov(d,transpose,norm);method='BiCGSTAB';}
    }
    const residual=this.residual(x,d,transpose)/norm;
    if(!(residual<1e-7)&&!(this.spread(x,d,transpose)<ACCEPTED))throw singular();
    return {x,residual,method};
  }
  residual(x,d,transpose){const r=this.apply(x,transpose);let m=0;for(let i=0;i<this.n;i++){const v=Math.abs(r[i]-d[i]);if(!(v<=m))m=v;}return m;}
  // The largest error of a row, relative to the sizes of what is added up in it.
  spread(x,d,transpose){
    const {start,index,value}=transpose?this.col:this.row;let m=0;
    for(let i=0;i<this.n;i++){
      let s=x[i]-d[i],size=Math.abs(x[i])+Math.abs(d[i]);
      for(let k=start[i];k<start[i+1];k++){const v=value[k]*x[index[k]];s-=v;size+=Math.abs(v);}
      if(s!==0){const e=Math.abs(s)/size;if(!(e<=m))m=e;}
    }
    return m;
  }
  direct(d,transpose){
    const {a,p}=this.factor(),n=this.n,y=new Float64Array(n);
    if(!transpose){
      for(let i=0;i<n;i++){let s=d[p[i]];for(let j=0;j<i;j++)s-=a[i*n+j]*y[j];y[i]=s;}
      for(let i=n-1;i>=0;i--){let s=y[i];for(let j=i+1;j<n;j++)s-=a[i*n+j]*y[j];y[i]=s/a[i*n+i];}
      return y;
    }
    for(let i=0;i<n;i++){let s=d[i];for(let j=0;j<i;j++)s-=a[j*n+i]*y[j];y[i]=s/a[i*n+i];}
    for(let i=n-1;i>=0;i--){let s=y[i];for(let j=i+1;j<n;j++)s-=a[j*n+i]*y[j];y[i]=s;}
    const x=new Float64Array(n);for(let i=0;i<n;i++)x[p[i]]=y[i];
    return x;
  }
  sweep(d,transpose,norm){
    const n=this.n,{start,index,value}=transpose?this.col:this.row,x=Float64Array.from(d);
    let last=Infinity,stale=0;
    for(let turn=0;turn<2000;turn++){
      this.halt?.();
      // Suppliers come after their consumers, so demand is settled going down and intensities going up.
      for(let s=0;s<n;s++){
        const i=transpose?n-1-s:s;let sum=d[i],own=1;
        for(let k=start[i];k<start[i+1];k++)if(index[k]===i)own-=value[k];else sum+=value[k]*x[index[k]];
        if(Math.abs(own)<1e-14)return null;
        x[i]=sum/own;
      }
      if(turn%5===4){
        const r=this.residual(x,d,transpose)/norm;
        // Small rows can still be far off when the largest one is right, and together they show in a total.
        const e=this.spread(x,d,transpose);
        if(e<ROUNDING)return x;
        if(!(r<1e12))return null;
        if(r>last*.95){if(++stale>8)return r<TOLERANCE||e<ACCEPTED?x:null;}else stale=0;
        last=r;
      }
    }
    return null;
  }
  krylov(d,transpose,norm){
    const n=this.n,x=new Float64Array(n),r=Float64Array.from(d),r0=Float64Array.from(d,(v,i)=>v+norm*(.5+((i*2654435761>>>0)%1000)/1000)),p=new Float64Array(n),v=new Float64Array(n),s=new Float64Array(n),t=new Float64Array(n);
    const dot=(a,b)=>{let z=0;for(let i=0;i<n;i++)z+=a[i]*b[i];return z;};
    let rho=1,alpha=1,omega=1;
    for(let turn=0;turn<5000;turn++){
      this.halt?.();
      const next=dot(r0,r);if(!next)break; // a shadow residual with full support avoids an early breakdown for unit demand
      const beta=next/rho*(alpha/omega);rho=next;
      for(let i=0;i<n;i++)p[i]=r[i]+beta*(p[i]-omega*v[i]);
      this.apply(p,transpose,v);alpha=rho/dot(r0,v);
      for(let i=0;i<n;i++)s[i]=r[i]-alpha*v[i];
      this.apply(s,transpose,t);const tt=dot(t,t);omega=tt?dot(t,s)/tt:0;
      let max=0;
      for(let i=0;i<n;i++){x[i]+=alpha*p[i]+omega*s[i];r[i]=s[i]-omega*t[i];max=Math.max(max,Math.abs(r[i]));}
      if(max/norm<TOLERANCE)return x;
      if(!omega||!Number.isFinite(max))break;
    }
    return x;
  }
}
// Loops in which one unit of a product needs, all the way round, one unit or more of itself. The equations still have a solution there,
// often a plausible one with turned signs, but no amount of production could meet the demand. Gives the members of the first such loop.
// A group of processes that need each other (a strongly connected part) is sound if some production in it leaves something over for others.
// The solution x mostly shows that already, otherwise the group is solved for one unit of each product. A group with credits inside is not
// judged, because a credit can make up for the need.
export function overdrawn(columns,x){
  const n=columns.length,order=new Int32Array(n).fill(-1),low=new Int32Array(n),on=new Uint8Array(n),stack=[];let count=0;
  for(let s=0;s<n;s++){
    if(order[s]>=0)continue;
    const work=[[s,null]];
    while(work.length){
      const top=work.at(-1),j=top[0];
      if(!top[1]){order[j]=low[j]=count++;stack.push(j);on[j]=1;top[1]=columns[j].entries();}
      let down=false;
      for(let e=top[1].next();!e.done;e=top[1].next()){
        const [i,v]=e.value;if(!v)continue;
        if(order[i]<0){work.push([i,null]);down=true;break;}
        if(on[i])low[j]=Math.min(low[j],order[i]);
      }
      if(down)continue;
      work.pop();if(work.length)low[work.at(-1)[0]]=Math.min(low[work.at(-1)[0]],low[j]);
      if(low[j]!==order[j])continue;
      const part=[];let i;do{i=stack.pop();on[i]=0;part.push(i);}while(i!==j);
      if((part.length>1||columns[j].get(j))&&!sound(columns,x,part))return part;
    }
  }
  return null;
}
function sound(columns,x,part){
  if(part.every(j=>!x[j]))return true;
  const at=new Map(part.map((j,k)=>[j,k])),inside=part.map(()=>new Map()),left=part.map(j=>x[j]),size=part.map(j=>Math.abs(x[j]));
  for(const [k,j] of part.entries())for(const [i,v] of columns[j]){
    const r=at.get(i);if(r===undefined||!v)continue;
    if(v<0)return true;
    inside[k].set(r,v);left[r]-=v*x[j];size[r]+=Math.abs(v*x[j]);
  }
  // All of it runs the same way and something is left over.
  for(const way of [1,-1])if(part.every((j,k)=>x[j]*way>0&&left[k]*way>=-1e-12*size[k])&&left.some((v,k)=>v*way>1e-9*size[k]))return true;
  let y;try{y=new Matrix(part.length,inside).solve(new Float64Array(part.length).fill(1)).x;}catch(e){if(!e.statusCode)throw e;return false;}
  return y.every(v=>v>0);
}
const singular=()=>invalid('The process network has no stable solution. Check for a process that consumes as much of its own product as it makes.');
