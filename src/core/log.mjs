// What the program did and what went wrong, kept in memory for the page "Log".
export class Log{
  constructor(size=1000){this.size=size;this.rows=[];this.last=0;}
  add(level,from,text,ms){this.rows.push({n:++this.last,at:new Date().toISOString(),level,from,text:String(text).slice(0,4000),...(Number.isFinite(ms)&&{ms})});if(this.rows.length>this.size)this.rows.shift();}
  list(after=0){return {last:this.last,rows:this.rows.filter(r=>r.n>after)};}
  clear(){this.rows=[];}
}
