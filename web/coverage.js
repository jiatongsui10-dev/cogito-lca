import {L,E,call,button,field,select,number,percent,attempt,dialog,picker,excel,two,say,fill,mark} from './ui.js';

// Which flows a category counts, and why the others do not count. And which categories of the database resemble each other.
const reasons={
  broken:['Factor cannot be used','因子无法使用'],formula:['Formula fails, stored value used','公式无法计算，采用存储的数值'],place:['Factor only for other places','只有其他地点的因子'],
  twin:['Same name, other flow','同名但不是同一个流'],medium:['Same name, other compartment','同名但环境介质不同'],cas:['Same CAS number, other name','CAS 号相同但名称不同'],
  unknown:['Not in this method at all','整个方法都未涉及'],other:['Counts in other categories only','仅计入其他类别'],zero:['Factor is 0','因子为 0'],counted:['Counted','已计入']};
const explain={
  broken:['The category has a factor for this flow, but its unit or value is not valid. The category has no result until that is mended.','该流有因子，但单位或数值无效，修正前此类别没有结果。'],
  place:['Choose "Regionalised" if the factors for places should count, or give the category a factor for this place.','如需采用分地点因子，请勾选「区域化」，或为该地点补充因子。'],
  twin:['The flow most likely comes from another flow list than the method. Flow mapping on the Database page can replace it.','该流很可能来自另一套流列表。可在「数据库」页面用流映射替换。'],
  medium:['The substance has a factor, but for another compartment. That can be right.','该物质有因子，但对应其他环境介质。这可能是正确的。'],
  cas:['A substance with the same CAS number has a factor. Fossil and biogenic carbon dioxide are such a pair, and there it is intended.','CAS 号相同的物质有因子。例如化石源和生物源二氧化碳，此时属有意区分。'],
  unknown:['No category of this method has a factor for the flow or its name. Often the method does not cover it.','该方法的任何类别都没有此流或同名流的因子，通常是方法未覆盖。'],
  other:['Most flows do not concern most categories. This is no error.','大多数流与大多数类别无关，这不是错误。']};
const grid=(heads,rows,name='')=>E('div','scroll',E('table',name,E('thead',{},E('tr',{},heads.map(h=>Array.isArray(h)?E('th',h[1],h[0]):E('th',{},h)))),E('tbody',{},rows)));
const later=(input,run)=>{let t;input.oninput=()=>{clearTimeout(t);t=setTimeout(run,250);};};

export async function coverage(args,{reach,name,setup}){
  const state=setup.coverage??={state:'open',query:''},box=E('div',{}),list=E('div',{}),head=E('div','row filters'),find=E('input',{type:'search',value:state.query,placeholder:L('Search flows and places','搜索流和地点')});let limit=100,seq=0;
  const sheet=r=>[[L('Reason','原因'),L('Flow','流'),L('Folder','分类'),L('Place','地点'),L('Amount','数量'),L('Unit','单位'),L('Factor','因子'),L('Impact','影响')+' ('+r.category.unit+')',L('Similar flow with a factor','有因子的相近流'),L('Its folder','其分类'),L('Its factor','其因子'),L('Would add','将增加')+' ('+r.category.unit+')',L('Counts in','计入的类别'),L('Main processes','主要过程')],
    ...r.rows.map(x=>[two(reasons[x.state])+(x.text?': '+say(x.text):''),x.name,x.category,x.place?.name||'',x.amount,x.unit,x.factor??'',x.impact||'',x.like?.name||'',x.like?.category||'',x.like?.factor??'',x.would??'',(x.others||[]).join('; '),x.processes.map(p=>p.name+(p.location?' ('+p.location+')':'')+': '+number(p.amount)).join('; ')])];
  const load=attempt(async()=>{
    const n=++seq,r=await call('coverage',{...args,state:state.state,query:state.query,limit});if(n!==seq)return;
    const count=k=>r.counts[k].toLocaleString(),open=Object.entries(r.counts).filter(([k])=>!['counted','other','zero'].includes(k)).reduce((a,[,v])=>a+v,0),all=Object.values(r.counts).reduce((a,v)=>a+v,0);
    fill(head,select([['open',L('Worth a look','值得核对')+' ('+open.toLocaleString()+')'],['',L('All flows','全部流')+' ('+all.toLocaleString()+')'],...Object.keys(reasons).filter(k=>r.counts[k]||k===state.state).map(k=>[k,two(reasons[k])+' ('+count(k)+')'])],state.state,e=>{state.state=e.target.value;limit=100;load();},{'aria-label':L('Show','显示')}),find);
    const row=x=>E('tr',{},E('td',{},reach('Flow',x.flow,x.name),E('small','block',x.category)),E('td',{},x.place?x.place.name:'—'),E('td','num',number(x.amount)+' '+x.unit),
      E('td',{},two(reasons[x.state]),x.text&&E('small','block bad',say(x.text)),x.others&&E('small','block',x.others.join(', ')),x.like&&E('small','block',L('Factor exists for ','已有因子：'),reach('Flow',x.like.id,x.like.name),' · '+x.like.category+(x.like.factor!==undefined?' · '+number(x.like.factor)+' '+r.category.unit+'/'+x.like.unit:''))),
      E('td','num',x.would!==undefined?E('span',{title:L('If this flow had that factor','若采用该因子')},(x.would>=0?'+':'')+number(x.would)+' '+r.category.unit,r.total?E('small','block',percent(x.would/Math.abs(r.total))):''):x.impact?number(x.impact)+' '+r.category.unit:''),
      E('td',{},x.processes.slice(0,3).map(p=>E('div',{},reach(p.type,p.id,p.name),E('small',{},' '+[p.location,number(p.amount)+' '+x.unit].filter(Boolean).join(' · ')))),x.users>3&&E('small','block',L('and '+(x.users-3)+' more','另有 '+(x.users-3)+' 个'))));
    fill(list,E('p','note',explain[state.state]?two(explain[state.state]):state.state!=='open'?'':L('Flows for which the category might be expected to have a factor. Flows that count only in other categories are left out here: that is usual. The last but one column says what the similar factor would add.','此处列出可能应有因子的流。仅计入其他类别的流属正常情况，未列出。倒数第二列为采用相近因子时将增加的数值。')),
      r.rows.length?grid([L('Flow','流'),L('Place','地点'),[L('Amount','数量'),'num'],L('Why','原因'),[L('Impact','影响'),'num'],L('Main processes','主要过程')],r.rows.map(row),'coverage'):E('p','empty',state.state==='open'&&!state.query?L('Every flow of this result counts here, or concerns other categories only','该结果的所有流均已计入，或仅与其他类别有关'):L('Nothing found','没有找到')),
      E('div','row',r.count>r.rows.length&&button(L('Show more ('+(r.count-r.rows.length)+')','显示更多（'+(r.count-r.rows.length)+'）'),()=>{limit+=400;load();},'small'),!!r.rows.length&&button(mark('download','Excel'),attempt(async()=>excel(name+' '+L('coverage','覆盖'),sheet(await call('coverage',{...args,state:state.state,query:state.query,limit:100000})))),'small')));
  });
  later(find,()=>{state.query=find.value;limit=100;load();});box.append(head,list);await load();return box;
}

// Other categories with factors for the same flows. Nothing is merged: the person looks at the differences and decides.
export function similarCategories(o,open){
  const box=E('div',{}),out=E('div',{}),usual=x=>x.ratio===null?'—':number(x.ratio,4)+(x.steady<1?' ('+percent(x.steady)+')':'');
  const beside=async(id,title)=>{
    const s={only:'different',query:'',limit:100},list=E('div',{}),find=E('input',{type:'search',placeholder:L('Search flows','搜索流')}),head=E('div','row filters');let seq=0;
    const load=attempt(async()=>{
      const n=++seq,args={a:o['@id'],b:id,only:s.only,query:s.query},r=await call('category.beside',{...args,limit:s.limit});if(n!==seq)return;const c=r.counts,sum=c.same+c.different+c.a+c.b;
      fill(head,select([['different',L('Different factor','因子不同')+' ('+c.different+')'],['same',L('Same factor','因子相同')+' ('+c.same+')'],['a',L('Only in ','仅见于 ')+r.a.name+' ('+c.a+')'],['b',L('Only in ','仅见于 ')+r.b.name+' ('+c.b+')'],['',L('All','全部')+' ('+sum+')']],s.only,e=>{s.only=e.target.value;s.limit=100;load();},{'aria-label':L('Show','显示')}),find,button(mark('download','Excel'),attempt(async()=>{const all=await call('category.beside',{...args,only:'',limit:100000});excel(r.a.name+' – '+r.b.name,[[L('Flow','流'),L('Folder','分类'),L('Place','地点'),L('Unit','单位'),r.a.name+' ('+r.a.unit+')',r.b.name+' ('+r.b.unit+')',L('Ratio','比值')],...all.rows.map(x=>[x.name,x.category,x.place,x.unit,x.a??'',x.b??'',x.ratio??''])]);}),'small'));
      fill(list,r.a.unit!==r.b.unit&&E('p','finding note',L('The two have different units ('+r.a.unit+', '+r.b.unit+'), so their factors cannot be compared directly. A ratio that is the same everywhere points to a pure change of unit.','两者单位不同（'+r.a.unit+'、'+r.b.unit+'），因子不能直接比较。比值处处相同说明只是单位换算。')),
        r.ratio!==null&&E('p','note',L('Usual ratio of the factors: '+number(r.ratio,6)+', for '+percent(r.steady)+' of the shared flows. The flows furthest from it come first.','因子的常见比值：'+number(r.ratio,6)+'，适用于 '+percent(r.steady)+' 的共有流。偏离最大的流排在最前。')),
        r.rows.length?grid([L('Flow','流'),L('Place','地点'),[r.a.name+' ('+r.a.unit+')','num'],[r.b.name+' ('+r.b.unit+')','num'],[L('Ratio','比值'),'num']],r.rows.map(x=>E('tr',{},E('td',{},x.name,E('small','block',x.category+' · '+L('per ','每 ')+x.unit)),E('td',{},x.place||L('everywhere','不限')),E('td','num',x.a===null?'—':number(x.a)),E('td','num',x.b===null?'—':number(x.b)),E('td','num',x.ratio===null?'':number(x.ratio,4))))):E('p','empty',L('Nothing found','没有找到')),
        r.count>r.rows.length&&button(L('Show more ('+(r.count-r.rows.length)+')','显示更多（'+(r.count-r.rows.length)+'）'),()=>{s.limit+=400;load();},'small'));
    });
    later(find,()=>{s.query=find.value;load();});const d=dialog(o.name+' – '+title,[head,list],[button(L('Close','关闭'),()=>d.close(),'primary')]);d.classList.add('wide');await load();
  };
  const load=attempt(async()=>{
    fill(out,E('p','note',L('Comparing…','正在比较…')));const r=await call('category.similar',{id:o['@id']});
    fill(out,r.rows.length?grid([L('Impact category','影响类别'),L('Unit','单位'),[L('Shared flows','共有的流'),'num'],[L('Only here / only there','仅此处 / 仅对方'),'num'],[L('Places','地点数'),'num'],[L('Similarity','相似度'),'num'],[L('Usual ratio','常见比值'),'num'],''],r.rows.map(x=>E('tr',{},
      E('td',{},button(x.name,()=>open('ImpactCategory',x.id,x.name),'link'),E('small','block',x.methods.join(', '))),E('td',x.unit===r.self.unit?'':'bad',x.unit||'—'),E('td','num',x.both.toLocaleString()),E('td','num',x.only.toLocaleString()+' / '+x.other.toLocaleString()),E('td','num',r.self.places||x.places?r.self.places+' / '+x.places:'—'),E('td','num',percent(x.similarity)),E('td','num',usual(x)),E('td',{},button(L('Differences','差异'),attempt(()=>beside(x.id,x.name)),'small'))))):E('p','empty',L('No other category has factors for the same flows','没有其他类别含有相同流的因子')),
      r.count>r.rows.length&&E('p','note',L('The closest '+r.rows.length+' of '+r.count+' are shown.','仅显示最接近的 '+r.rows.length+' 个，共 '+r.count+' 个。')));
  });
  box.append(E('p','note',L('Similarity is the mean agreement of the factors over all flows that either one has, as in openLCA. The usual ratio shows whether two categories hold the same factors in another unit. Saved factors are compared, not open changes. Nothing is merged.','相似度为两者所有流的因子平均一致程度，与 openLCA 相同。常见比值可说明两个类别是否只是单位不同。比较的是已保存的因子，不会合并任何数据。')),
    E('div','row',button(L('Compare with all categories','与所有类别比较'),load),button(L('Compare with one…','与指定类别比较…'),()=>picker('ImpactCategory',L('Impact category','影响类别'),r=>attempt(()=>beside(r.id,r.name))()))),out);return box;
}
