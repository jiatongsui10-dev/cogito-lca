import {L,E,call,button,field,select,toast,attempt,ask,dialog,picker,save,number,percent,fill,openMap,svg as S,mark as labelled} from './ui.js';
import {head,grid,numeric,removeButton} from './forms.js';
import {app,refresh} from './app.js';
import {land} from './world.js';

// Shapes of places, and impact factors for places calculated from a map.
const accept='.geojson,.json,.kml';
const pickMap=run=>{const f=E('input',{type:'file',accept,onchange:attempt(async()=>{if(f.files[0])await run(await openMap(f.files[0]));})});f.click();};
const cell=(...c)=>E('td',{},...c);

// Darker means more. A place without a value is only outlined.
export function shapeMap(d,{label=L('Map','地图'),unit=''}={}){
  let [w,s,e,n]=d.bounds;const size=Math.max(e-w,(n-s)*1.9,4)*1.12,cx=(w+e)/2,cy=(s+n)/2,width=Math.min(360,size),height=width/1.8;
  const values=d.shapes.map(x=>x.value).filter(Number.isFinite),low=values.reduce((a,b)=>Math.min(a,b),Infinity),high=values.reduce((a,b)=>Math.max(a,b),-Infinity),xy=p=>+(p[0]+180).toFixed(4)+' '+ +(90-p[1]).toFixed(4),line=(r,end='')=>'M'+r.map(xy).join('L')+end;
  const map=S('svg',{viewBox:[cx+180-width/2,90-cy-height/2,width,height].join(' '),class:'map shapes',role:'img','aria-label':label},S('path',{d:land,class:'land'}));
  for(const x of d.shapes){
    const known=Number.isFinite(x.value),g=S('g',{class:'shape'+(known||!values.length?'':' empty'),...(known&&{style:'--much:'+(high>low?.12+.78*(x.value-low)/(high-low):.5)})},S('title',{},[x.name,known&&number(x.value)+(unit?' '+unit:'')].filter(Boolean).join(': ')));
    if(x.rings.length)g.append(S('path',{d:x.rings.map(r=>line(r,'Z')).join('')}));if(x.lines.length)g.append(S('path',{class:'line',d:x.lines.map(r=>line(r)).join('')}));
    for(const p of x.points)g.append(S('circle',{cx:p[0]+180,cy:90-p[1],r:width/130}));map.append(g);
  }
  return E('figure','map-figure',map,values.length>0&&E('figcaption',{},E('span',{},number(low)),E('i','ramp'),E('span',{},number(high)+(unit?' '+unit:''))));
}

// The shape of one place in its editor.
export function placeShape(o,touch){
  const box=E('div',{}),paint=async()=>{
    fill(box,head(L('Shape on the map','地图形状'),undefined,button(labelled('open',L('Open a map file','打开地图文件')),()=>pickMap(async m=>{
      const take=attempt(async i=>{o.geometry=(await call('map.shape',{id:m.id,index:i})).geometry;touch();await paint();});
      if(m.names.length===1)return take(m.names[0].index);
      picker('Location',L('Which shape?','选择形状'),r=>take(r.id),{rows:m.names.map(n=>({id:n.index,name:n.name||L('Shape ','形状 ')+(n.index+1),category:''}))});}),'small'),
      button(L('Edit as text','编辑文本'),()=>{const t=E('textarea',{class:'code',rows:16,spellcheck:false,'aria-label':'GeoJSON'});t.value=o.geometry?JSON.stringify(o.geometry,null,1):'';
        const d=dialog(L('Shape as GeoJSON','GeoJSON 形状'),[t],[button(L('Apply','应用'),attempt(async()=>{
          if(!t.value.trim())delete o.geometry;else{let g;try{g=JSON.parse(t.value);}catch{throw Error(L('This is not a shape in GeoJSON','这不是 GeoJSON 形状'));}if(g.type==='FeatureCollection')g=g.features?.[0];if(g?.type==='Feature')g=g.geometry;o.geometry=(await call('map.draw',{geometry:g})).geometry;}
          d.close();touch();await paint();}),'primary')]);},'small'),
      o.geometry&&button(L('Remove','移除'),()=>{delete o.geometry;touch();paint();},'small')),
      o.geometry?shapeMap(await call('map.draw',{geometry:o.geometry}),{label:o.name}):E('p','note',L('A shape is needed to calculate impact factors for this place from a map.','从地图计算该地点的影响因子需要形状。')));
  };attempt(paint)();return box;
}

export function addPlaces(){
  pickMap(m=>placesFrom(m));
}
export function placesFrom(m){
  const mode=select([['new',L('Add new places only','仅添加新地点')],['update',L('Only give existing places a shape, where they have none','仅为没有形状的现有地点添加形状')],['both',L('Both','两者')]],'both',()=>count()),text=E('p',{role:'status'}),go=button(L('Add','添加'),attempt(async()=>{const r=await call('map.places',{id:m.id,mode:mode.value,name:m.name,write:true});d.close();await refresh();toast(L(r.added+' places added, '+r.updated+' shapes added','新增 '+r.added+' 个地点，补充 '+r.updated+' 个形状'));}),'primary');
  const count=attempt(async()=>{const r=await call('map.places',{id:m.id,mode:mode.value});go.disabled=!(r.added+r.updated);text.textContent=L(r.added+' new places, '+r.updated+' places get a shape, '+r.kept+' stay as they are, '+r.skipped+' cannot be used','新地点 '+r.added+' 个，补充形状 '+r.updated+' 个，保持不变 '+r.kept+' 个，无法使用 '+r.skipped+' 个');});
  const d=dialog(L('Places from ','导入地点：')+m.name,[E('p','note',L('Places are matched by ID, code or name.','按 ID、代码或名称匹配地点。')),field(L('What to do','操作'),mode),text],[button(L('Cancel','取消'),()=>d.close()),go]);count();
}

const ways=()=>[['WEIGHTED_AVERAGE',L('Average weighted by area','按面积加权平均')],['AVERAGE',L('Average','平均值')],['MINIMUM',L('Minimum','最小值')],['MAXIMUM',L('Maximum','最大值')]];
// Factors for places: every number of the map becomes a parameter, and a formula per flow turns it into a factor.
export function regional(o,touch,repaint,places,s={}){
  const box=E('div',{});
  const working=async(text,run)=>{
    const p=E('p',{role:'status'},text),bar=E('div',{class:'bar unknown',role:'progressbar'},E('i')),d=dialog(L('Calculating','正在计算'),[p,bar],[button(L('Stop','停止'),()=>call('map.stop').catch(()=>{}))]);d.oncancel=e=>e.preventDefault();d.querySelector('header button').remove();
    const timer=setInterval(async()=>{const r=await call('map.progress').catch(()=>null);if(r?.total){bar.classList.remove('unknown');bar.firstChild.style.width=100*r.done/r.total+'%';p.textContent=text+' '+r.done.toLocaleString()+' / '+r.total.toLocaleString();}},400);
    try{return await run();}finally{clearInterval(timer);d.close();}
  };
  const show=async p=>dialog(p?p.name:s.map.name,[shapeMap(await call('map.drawing',{id:s.map.id,property:p?.name}),{label:p?.name||s.map.name})]).classList.add('wide');
  const test=attempt(async()=>{
    const r=await working(L('Checking the shapes','正在检查形状'),()=>call('map.check',{id:s.map.id})),bad=Object.values(r.shapes).reduce((a,x)=>a+x.invalid,0);
    const d=dialog(L('Shapes of the map','地图形状检查'),[E('table',{},E('thead',{},E('tr',{},[L('Kind','类型'),L('Usable','可用'),L('Faulty','有误')].map(t=>E('th',{},t)))),E('tbody',{},Object.entries(r.shapes).map(([k,x])=>E('tr',{},cell(k||L('No shape','无形状')),E('td','num',x.valid.toLocaleString()),E('td','num',x.invalid.toLocaleString()))))),
      bad>0&&E('p','note',L('Repairing redraws outlines that cross themselves. Parts of such a shape can get lost, so look at the map afterwards.','修复会重新绘制自相交的轮廓，形状的一部分可能丢失，修复后请查看地图。'))],
      [bad>0&&button(L('Repair','修复'),attempt(async()=>{d.close();const x=await working(L('Repairing the shapes','正在修复形状'),()=>call('map.repair',{id:s.map.id}));toast(L(x.repaired+' shapes repaired','已修复 '+x.repaired+' 个形状'));})),button(L('Close','关闭'),()=>d.close(),'primary')].filter(Boolean));
  });
  const calculate=attempt(async chosen=>{
    const used=[...new Set(o.impactFactors.map(f=>f.location?.['@id']).filter(Boolean))];
    const r=await working(L('Comparing places with the map','正在比对地点与地图'),()=>call('map.factors',{id:s.map.id,properties:s.map.properties,flows:s.map.flows,places:chosen||'missing',used}));results(r);
  });
  const results=r=>{
    const outside=r.places.filter(p=>!p.hits),mode=select([['keep',L('Keep the factors already here','保留现有因子')],['replace',L('Replace them','替换现有因子')]]),flow=select(s.map.flows.map(f=>[f.flow,f.name]),undefined,()=>paint()),view=E('div',{});
    const paint=()=>{const list=r.factors.filter(f=>f.flow['@id']===flow.value),by=new Map(list.map(f=>[f.location?.['@id']||'',f])),unit=(o.refUnit||'1')+'/'+(list[0]?.unit?.name||'');
      fill(view,shapeMap({...r.drawing,shapes:r.drawing.shapes.map(x=>({...x,value:by.get(x.place)?.value}))},{label:flow.selectedOptions[0].text,unit}),
        E('div','scroll short',E('table',{},E('thead',{},E('tr',{},[L('Place','地点'),L('Factor','因子'),L('Shapes met','相交形状数')].map(t=>E('th',{},t)))),E('tbody',{},E('tr',{},cell(L('Everywhere else','其他地点')),E('td','num',number(by.get('')?.value)),cell()),r.places.slice(0,500).map(p=>E('tr',{},cell(p.name+(p.code?' · '+p.code:'')),E('td','num',number(by.get(p.place)?.value)),E('td','num',p.hits.toLocaleString())))))));};
    const d=dialog(L('Calculated factors','计算所得因子'),[E('p',{},L(r.factors.length.toLocaleString()+' factors for '+r.places.length+' places','为 '+r.places.length+' 个地点计算了 '+r.factors.length.toLocaleString()+' 个因子')),
      outside.length>0&&E('p','note',L((outside.length===1?'1 place does not touch the map and gets':outside.length+' places do not touch the map and get')+' the default values: ',outside.length+' 个地点与地图不相交，使用默认值：')+outside.slice(0,8).map(p=>p.name).join(', ')+(outside.length>8?' …':'')),
      r.without>0&&E('p','note',L(r.without+' chosen places have no shape and were left out',r.without+' 个所选地点没有形状，已略过')),
      r.faulty.some(p=>p.ok)&&E('p','note',L('The outlines of these places cross themselves and were redrawn for this calculation: ','以下地点的轮廓自相交，计算时已重新绘制：')+r.faulty.filter(p=>p.ok).map(p=>p.name).join(', ')),
      r.faulty.some(p=>!p.ok)&&E('p','note warned',L('The shapes of these places are faulty and could not be used fully: ','以下地点的形状有误，无法完整使用：')+r.faulty.filter(p=>!p.ok).map(p=>p.name).join(', ')),
      r.broken>0&&E('p','note warned',L(r.broken+' shapes of the map could not be used fully. Check the map first.','地图中有 '+r.broken+' 个形状无法完整使用，请先检查地图。')),
      ...r.problems.map(([t,n])=>E('p','note warned',t+(n>1?' ('+n+'×)':''))),
      E('div','grid2',field(L('Show','显示'),flow),field(L('Where a factor exists already','已有因子时'),mode)),view],[button(L('Cancel','取消'),()=>d.close()),button(L('Take over','采用'),()=>{
        const key=f=>f.flow['@id']+'|'+(f.location?.['@id']||''),have=new Set((mode.value==='keep'?o.impactFactors:r.factors).map(key));let n;
        if(mode.value==='keep'){const add=r.factors.filter(f=>!have.has(key(f)));n=add.length;o.impactFactors.push(...add);}else{n=r.factors.length;o.impactFactors.splice(0,o.impactFactors.length,...o.impactFactors.filter(f=>!have.has(key(f))),...r.factors);}
        for(const f of s.map.flows)places[f.flow]??=f.category;d.close();touch();repaint();toast(L(n.toLocaleString()+' factors taken over. Save the category to keep them.','已采用 '+n.toLocaleString()+' 个因子，保存类别后生效。'));},'primary')]);d.classList.add('wide');paint();
  };
  const paint=()=>{
    const m=s.map,flows=m?.flows;
    const open=button(labelled('open',m?L('Open another map','打开其他地图'):L('Open a map file','打开地图文件')),()=>pickMap(x=>{s.map=x;paint();if(x.lost)toast(L(x.lost+' flows of this setup are not in this database','该设置中有 '+x.lost+' 个流不在此数据库中'));}),'small');
    if(!m)return fill(box,E('p','note',L('Calculates factors for places from a map with numbers, for example water scarcity by river basin. Open a GeoJSON or KML file, or a setup saved by openLCA.','根据带有数值的地图（例如流域缺水指数）计算各地点的因子。可打开 GeoJSON、KML 文件或 openLCA 保存的设置。')),open);
    const add=r=>{if(!flows.some(f=>f.flow===r.id))flows.push({flow:r.id,name:r.name,category:r.category||'',formula:m.properties[0]?.identifier||'1'});};
    fill(box,E('div','row',E('strong',{},m.name),E('span','unit',L(m.shapes.toLocaleString()+' shapes',m.shapes.toLocaleString()+' 个形状')),button(L('Show','查看'),attempt(()=>show()),'small'),button(L('Check','检查'),test,'small'),
        button(L('Save the setup','保存设置'),attempt(async()=>save('setup.json',new Blob([(await call('map.setup',{id:m.id,properties:m.properties,flows})).text],{type:'application/json'}))),'small',{title:L('openLCA can open this file too','openLCA 也可打开此文件')}),open),
      head(L('Numbers of the map','地图数值'),m.properties.length),
      m.properties.length?grid([L('Name','名称'),L('In formulas','公式中的名称'),L('Outside the map','地图范围外的值'),L('Range','范围'),L('A place that meets several shapes','地点与多个形状相交时'),''],m.properties.map(p=>E('tr',{},cell(p.name),cell(E('code',{},p.identifier)),cell(numeric(p,'defaultValue',()=>{},{'aria-label':L('Outside the map: ','地图范围外的值：')+p.name})),cell(number(p.min)+' – '+number(p.max)),
        cell(select(ways(),p.aggregation,e=>{p.aggregation=e.target.value;},{'aria-label':L('Combine ','合并方式：')+p.name})),cell(button(L('Map','地图'),attempt(()=>show(p)),'small')))),'geo'):E('p','note',L('The shapes of this map carry no numbers.','此地图的形状不含数值。')),
      head(L('Flows','流'),flows.length,button(labelled('plus',L('Flow','流')),()=>picker('Flow',L('Flow','流'),r=>{add(r);paint();}),'small'),o.impactFactors.length>0&&button(L('All flows of this category','此类别的所有流'),()=>{for(const f of o.impactFactors)add({id:f.flow['@id'],name:f.flow.name,category:places[f.flow['@id']]});paint();},'small')),
      grid([L('Flow','流'),L('Formula','公式'),''],flows.map(f=>E('tr',{},cell(f.name,E('small',{},f.category)),cell(E('input',{value:f.formula,'aria-label':L('Formula for ','公式：')+f.name,oninput:e=>{f.formula=e.target.value;}})),cell(removeButton(f.name,()=>{flows.splice(flows.indexOf(f),1);paint();})))),'geo'),
      flows.length>0&&E('div','row',button(labelled('calculate',L('Calculate for places without factors','为尚无因子的地点计算')),()=>calculate(),'primary'),button(L('Choose places…','选择地点…'),attempt(async()=>choosePlaces(await call('list',{type:'Location',limit:100000}))))));
  };
  const choosePlaces=rows=>{
    const chosen=new Set(),find=E('input',{type:'search',placeholder:L('Search places','搜索地点'),oninput:()=>list()}),at=E('div','checks'),list=()=>{const q=find.value.toLowerCase();at.replaceChildren(...rows.filter(r=>(r.name+' '+(r.code||'')).toLowerCase().includes(q)).slice(0,300).map(r=>E('label','check',E('input',{type:'checkbox',checked:chosen.has(r.id),onchange:e=>{chosen[e.target.checked?'add':'delete'](r.id);}}),E('span',{},r.name+(r.code?' · '+r.code:'')))));};
    const d=dialog(L('Places','地点'),[find,at],[button(L('Calculate','计算'),()=>{if(!chosen.size)return toast(L('Choose at least one place','请至少选择一个地点'));d.close();calculate([...chosen]);},'primary')]);list();
  };
  paint();return box;
}
