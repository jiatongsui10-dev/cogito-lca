import {L,E,call,button,field,select,number,toast,attempt,ask,save,csv,two,mark,say,fill,dialog} from './ui.js';
import {app,refresh} from './app.js';
import {glide,enter} from './motion.js';
import {card} from './assistant.js';
import {scriptReport,examples,completions,sqlWords} from './script-help.js';
import {completing} from './complete.js';

// Doors to other programs, and tools for people who like to write their questions themselves.
const code=(text,rows=10,props={})=>{
  const t=E('textarea',{class:'code',rows,spellcheck:false,autocapitalize:'off',...props});t.value=text;
  // Tab indents. Escape first lets the key leave the field as usual.
  let leave=false;t.onkeydown=e=>{
    if(t.choosing?.(e))return;
    if(e.key==='Escape'){leave=true;return;}
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();t.run?.();return;}
    if(e.key==='Tab'&&!e.shiftKey&&!leave){e.preventDefault();t.setRangeText('    ',t.selectionStart,t.selectionEnd,'end');t.dispatchEvent(new Event('input'));}leave=false;};
  return t;
};
const copyable=text=>E('div','copyable',E('pre',{},text),button(L('Copy','复制'),attempt(async()=>{await navigator.clipboard.writeText(text);toast(L('Copied','已复制'));}),'small'));
const seconds=ms=>ms<1000?ms+' ms':number(ms/1000,3)+' s';
const table=(heads,rows,name='')=>E('div','scroll',E('table',name,E('thead',{},E('tr',{},heads.map(h=>E('th',{},h)))),E('tbody',{},rows)));
const parts={connections:[['Connections','连接'],connections],scripts:[['Python scripts','Python 脚本'],scripts],sql:[['SQL','SQL'],sql],formulas:[['Formulas','公式'],formulas],log:[['Log','日志'],log]};
const alone=new Set(['connections','log']);

export function toolsPage(tab,{part}={}){
  const s=tab.state??={part:part||'connections'},body=E('div','tools'),shown=Object.entries(parts).filter(([k])=>app.state.database||alone.has(k));if(!shown.some(([k])=>k===s.part))s.part='connections';
  const bar=E('div','segments',shown.map(([k,[t]])=>E('button',{type:'button','aria-pressed':String(k===s.part),onclick:attempt(async()=>{if(k===s.part)return;if(tab.dirty&&!await leave())return;tab.dirty=false;tab.save=null;s.part=k;paint();})},two(t))));
  const leave=()=>ask(L('Unsaved changes','未保存的修改'),L('Leave the script and lose the changes?','离开脚本并放弃修改？'),L('Leave','离开'));
  const paint=()=>{clearInterval(tab.timer);for(const [i,[k]] of shown.entries())bar.childNodes[i].setAttribute('aria-pressed',String(k===s.part));bar.querySelector('.mark')?.remove();glide(bar,bar.querySelector('[aria-pressed=true]'));const at=E('div',{});body.replaceChildren(at);return attempt(()=>parts[s.part][1](at,s,tab))();};
  fill(tab.node,E('h1',{},L('Tools','工具')),bar,body);return paint();
}
// Runs while the page exists and is on screen.
const every=(tab,at,ms,run)=>{clearInterval(tab.timer);tab.timer=setInterval(()=>{if(!tab.node.contains(at)||!app.tabs.includes(tab))return clearInterval(tab.timer);if(at.isConnected)run().catch(()=>{});},ms);};

async function connections(at,s,tab){
  const v=await call('connections.view'),port=E('input',{type:'number',min:1024,max:65535,value:v.port}),check=on=>E('input',{type:'checkbox',checked:on});
  const scripts=check(v.scripts),write=check(v.write),ai=check(v.ai),cogito=check(v.cogito),proposals=E('div',{}),used=E('p','note'),box=(input,title,text)=>E('label','check choice',input,E('span',{},E('strong',{},title),E('small',{},text)));
  const apply=async()=>{
    // Reading by an AI program leaves this computer, so the database needs the same consent as for the assistant.
    if((ai.checked||cogito.checked)&&app.state.database&&!app.state.aiAllowed){
      if(!await ask(L('Let AI programs read this database?','允许 AI 程序读取此数据库？'),L('What an AI program reads in "'+app.state.database+'" (names, amounts, results) is sent to its provider. Check the licence of the data first, for example for ecoinvent.','AI 程序在「'+app.state.database+'」中读取的内容（名称、数量、结果）会发送给其服务商。请先确认数据许可是否允许，例如 ecoinvent。'),L('Allow','允许')))return;
      app.state=await call('db.allowAi',{allow:true});
    }
    await call('connections.start',{port:+port.value,scripts:scripts.checked,write:write.checked,ai:ai.checked,cogito:cogito.checked});await refresh();await tab.load();
  };
  write.disabled=!scripts.checked;scripts.onchange=()=>{write.disabled=!scripts.checked;if(!scripts.checked)write.checked=false;};
  const url='http://127.0.0.1:'+v.port,b=v.bridge,file=JSON.stringify({mcpServers:{'cogito-lca':{command:b.command,args:[b.script],env:{COGITO_LCA_PORT:String(v.port),...(b.electron&&{ELECTRON_RUN_AS_NODE:'1'})}}}},null,2);
  fill(at,E('p','lead',L('Scripts and AI programs on this computer can work with the open database. Other computers and web pages cannot.','本机上的脚本和 AI 程序可以使用当前打开的数据库；其他计算机和网页无法访问。')),
    E('div',{class:'status '+(v.open?'on':'off'),role:'status'},E('span','dot'),v.open?L('On, at port '+v.port,'已开启，端口 '+v.port):L('Off','已关闭')),
    E('div','choices',box(scripts,L('Scripts','脚本'),L('Python and other scripts written for the IPC server of openLCA run without changes.','为 openLCA 的 IPC 服务编写的 Python 等脚本无需修改即可运行。')),
      box(write,L('Scripts may change the database','脚本可以修改数据库'),L('Each change appears in the history and can be undone.','每次修改都会出现在修改记录中，可以撤销。')),
      box(ai,L('AI programs','AI 程序'),L('Claude Code, Claude Desktop, Codex and others can search, read and calculate. They can only draft changes, and you confirm them here.','Claude Code、Claude Desktop、Codex 等可以搜索、读取和计算；修改只能起草，由您在此确认。')),
      box(cogito,'Cogito',L('The research client can start calculations, read saved results and sources, and preview which numbers of a paper are out of date. It cannot change the model.','科研客户端可以发起计算、读取已保存的结果和来源，并预览论文中哪些数值已过期；不能修改模型。'))),
    E('div','row end',field(L('Port','端口'),port),button(v.open?L('Apply','应用'):L('Switch on','开启'),attempt(apply),'primary'),v.open&&button(L('Switch off','关闭'),attempt(async()=>{await call('connections.stop');await refresh();await tab.load();}))),
    v.open&&used,proposals,
    v.open&&v.scripts&&E('details',{},E('summary',{},L('How a script connects','脚本如何连接')),E('p',{},L('With the package of openLCA (pip install olca-ipc):','使用 openLCA 的程序包（pip install olca-ipc）：')),copyable('import olca_ipc as ipc\nclient = ipc.Client('+v.port+')')),
    v.open&&v.ai&&E('details',{open:true},E('summary',{},L('How an AI program connects','AI 程序如何连接')),E('p',{},'Claude Code'),copyable('claude mcp add --transport http cogito-lca '+url+'/mcp'),E('p',{},'Codex'),copyable('codex mcp add cogito-lca --url '+url+'/mcp'),
      E('p',{},L('Claude Desktop and other programs with a JSON file of servers','Claude Desktop 及其他使用 JSON 服务器配置文件的程序')),copyable(file)));
  const shown=new Map(),watch=async()=>{
    const now=await call('connections.view');if(now.open!==v.open){await refresh();return tab.load();}
    used.textContent=now.used?L('Last used ','上次使用：')+new Date(now.used).toLocaleTimeString():L('Not used yet','尚未使用');
    for(const p of now.proposals.slice().reverse())if(!shown.has(p.id)){const c=card(p);shown.set(p.id,c);proposals.prepend(c);enter(c,{y:8,duration:220});}
    if(shown.size&&!proposals.querySelector('h3'))proposals.prepend(E('h3',{},L('Changes drafted by AI programs','AI 程序起草的修改')));
  };
  await watch();if(v.open)every(tab,at,2000,watch);
}

const example=()=>examples[0].text;
async function scripts(at,s,tab){
  const {scripts:list,folder}=await call('scripts.list'),chosen=list.find(x=>x.name===s.script)||(s.script===null?null:list[0]),name=E('input',{value:chosen?.name||'',maxLength:80,placeholder:L('Name','名称'),'aria-label':L('Name of the script','脚本名称')}),text=code(chosen?.text??example(),18,{'aria-label':L('Script','脚本')}),out=E('pre',{class:'output','aria-live':'polite'}),state=E('span','note');
  if(chosen)s.script=chosen.name;
  const dirty=()=>{if(!tab.dirty)tab.dirty=true;},store=async()=>{if(!name.value.trim()){name.focus();throw Error(L('Give the script a name','请填写脚本名称'));}const r=await call('scripts.save',{name:name.value,text:text.value,old:chosen?.name});tab.dirty=false;return r.name;};
  name.oninput=text.oninput=dirty;const typed=completing(text,completions);tab.save=attempt(async()=>{s.script=await store();await tab.load();toast(L('Saved','已保存'));});
  const go=attempt(async()=>{
    const fresh=!chosen||name.value!==chosen.name;s.script=await store();
    const {connection}=app.state;if(!connection?.scripts){
      if(!await ask(L('Switch on the connection for scripts?','开启脚本连接？'),L('Scripts reach the open database through a port that only programs on this computer can use. It stays on until you switch it off.','脚本通过仅限本机程序使用的端口访问当前数据库。该连接会保持开启，直到您将其关闭。'),L('Switch on','开启')))return;
      await call('connections.start',{port:connection?.port||(await call('connections.view')).port,scripts:true,write:false,ai:!!connection?.ai,cogito:!!connection?.cogito});await refresh();
    }
    const r=await call('scripts.run',{name:s.script});s.run=r.id;if(fresh)return tab.load();follow();
  });
  const run=button(mark('calculate',L('Run','运行')),go,'primary',{title:'Ctrl+Enter'}),stop=button(L('Stop','停止'),attempt(async()=>{await call('scripts.stop',{id:s.run});follow();}));text.run=go;
  const follow=async()=>{
    const r=s.run&&await call('scripts.view',{id:s.run}).catch(()=>null);stop.hidden=r?.state!=='running';run.disabled=r?.state==='running';out.hidden=!r;if(!r){state.textContent='';return;}
    const end=out.scrollTop+out.clientHeight>=out.scrollHeight-20;if(out.textContent!==r.text)out.textContent=r.text;if(end)out.scrollTop=out.scrollHeight;
    state.textContent={running:L('Running…','运行中…'),done:L('Finished in ','已完成，用时 ')+seconds(r.ms||0),failed:L('Ended with an error','因错误结束'),stopped:L('Stopped','已停止')}[r.state];
    if(r.state==='running')setTimeout(()=>{if(out.isConnected||tab.node.contains(out))follow();},300);else if(s.seen!==r.id){s.seen=r.id;const old=app.state.revision,now=await call('state');if(now.revision!==old)await refresh();}
  };
  const report=E('div',{'aria-live':'polite'}),put=(title,t)=>{text.value=t;if(title&&!name.value)name.value=title.slice(0,80);dirty();report.replaceChildren();};
  const replace=async(title,t)=>{if(text.value.trim()&&text.value!==chosen?.text&&text.value!==example()&&!await ask(L('Replace the text?','替换文本？'),L('The changes in the editor are not saved.','编辑器中的修改尚未保存。'),L('Replace','替换')))return;if(chosen&&!tab.dirty){s.draft={title,text:t};s.script=null;s.run=null;return tab.load();}put(title,t);};
  const samples=select([['',L('Examples','示例')],...examples.map((x,i)=>[i,two(x.name)])],'',attempt(async e=>{const x=examples[+e.target.value];if(e.target.value==='')return;e.target.value='';await replace(two(x.name).replace(/[<>:"/\\|?*]/g,''),x.text);}),{'aria-label':L('Examples','示例')});
  const choose=E('input',{type:'file',accept:'.py,.txt',hidden:true,onchange:attempt(async()=>{const f=choose.files[0];choose.value='';if(!f)return;if(f.size>2e6)throw Error(L('This script is too long','脚本过长'));await replace(f.name.replace(/\.\w+$/,''),await f.text());if(text.isConnected)judge();})});
  // Names what a script written for openLCA's own editor calls, and what stands for it here.
  const judge=()=>{
    const r=scriptReport(text.value),kinds={runs:['finding note',L('Runs','可运行')],change:['finding warning',L('Rewrite','需改写')],none:['finding error',L('Not in a script','脚本中不可用')]};
    fill(report,E('p','strong',{runs:L('Nothing in this script depends on Java classes of openLCA. It should run as it is.','此脚本不依赖 openLCA 的 Java 类，应可直接运行。'),plain:L('This script calls nothing of openLCA that is known here.','此脚本未调用已知的 openLCA 功能。'),change:L(r.lines+(r.lines===1?' line has':' lines have')+' to be rewritten. Each has a counterpart here.','有 '+r.lines+' 行需要改写，均有对应写法。'),parts:L(r.lines+(r.lines===1?' line has':' lines have')+' to be rewritten, and some of it is not possible in a script.','有 '+r.lines+' 行需要改写，其中部分无法在脚本中实现。')}[r.state]),
      ...r.found.map(f=>E('div',kinds[f.kind][0],E('div',{},E('strong',{},kinds[f.kind][1]+': '),two(f.why),f.use&&E('pre','use',f.use),f.kind!=='runs'&&E('small','block',f.lines.slice(0,6).map(l=>L('Line ','第 ')+l.n+L(': ',' 行：')+l.text).join('\n')+(f.lines.length>6?'\n'+L('and '+(f.lines.length-6)+' more','另有 '+(f.lines.length-6)+' 行'):''))))),
      E('p','note',L('The check reads the text only. It knows the usual classes, so a line it does not name can still fail.','此检查仅分析文本，只识别常用类，未列出的行仍可能出错。')));
  };
  if(s.draft){const d=s.draft;delete s.draft;put(d.title,d.text);if(/\bopenlca\b/.test(d.text))judge();}
  const pick=select([...list.map(x=>[x.name,x.name]),['',L('New script','新建脚本')]],chosen?.name||'',attempt(async e=>{const to=e.target.value;if(tab.dirty&&!await ask(L('Unsaved changes','未保存的修改'),L('Leave the script and lose the changes?','离开脚本并放弃修改？'),L('Leave','离开'))){e.target.value=chosen?.name||'';return;}tab.dirty=false;s.script=to||null;s.run=null;await tab.load();}),{'aria-label':L('Choose a script','选择脚本')});
  fill(at,E('p','lead',L('Scripts run with the Python on this computer and work with the open database. cogito_lca needs no installation, and the package olca-ipc of openLCA works too.','脚本使用本机的 Python 运行并操作当前数据库。cogito_lca 无需安装，也可使用 openLCA 的 olca-ipc 程序包。')),
    E('div','row',pick,name,run,stop,button(L('Save','保存'),tab.save),chosen&&button(L('Delete','删除'),attempt(async()=>{if(!await ask(L('Delete script','删除脚本'),L('Delete "'+chosen.name+'"? This cannot be undone.','删除「'+chosen.name+'」？此操作无法撤销。'),L('Delete','删除')))return;await call('scripts.remove',{name:chosen.name});tab.dirty=false;s.script=undefined;s.run=null;await tab.load();})),state),
    typed,E('div','row',samples,button(L('Open a script…','打开脚本…'),()=>choose.click(),'small'),button(L('Check for openLCA','检查 openLCA 兼容性'),()=>judge(),'small'),choose,E('span','note',L('Ctrl+Space completes a word','Ctrl+空格 补全'))),report,out,E('p','note',L('The scripts are files in ','脚本保存在：')+folder+L('. To let them change the database, allow it under Connections.','。如需让脚本修改数据库，请在「连接」中允许。')));
  await follow();
}

const queries=()=>[
  [L('Exchanges per process','各过程的交换数'),'SELECT process, COUNT(*) AS exchanges, SUM(is_input) AS inputs\nFROM exchanges\nGROUP BY process_id\nORDER BY exchanges DESC'],
  [L('Inputs without a supplier','没有供应过程的输入'),"SELECT e.process, e.flow, e.amount, e.unit\nFROM exchanges e JOIN flows f ON f.id = e.flow_id\nWHERE e.is_input = 1 AND f.type = 'PRODUCT_FLOW' AND e.provider_id IS NULL"],
  [L('Elementary flows and how often they are used','基本流及其使用次数'),"SELECT f.name, f.category, f.unit, COUNT(e.process_id) AS uses\nFROM flows f LEFT JOIN exchanges e ON e.flow_id = f.id\nWHERE f.type = 'ELEMENTARY_FLOW'\nGROUP BY f.id\nORDER BY uses DESC"],
  [L('Factors of one flow in all categories','一个流在所有类别中的因子'),"SELECT category, flow, value, unit, location\nFROM impact_factors\nWHERE flow LIKE '%methane%'\nORDER BY category"],
  [L('All parameters','所有参数'),'SELECT owner, name, value, formula, description\nFROM parameters\nORDER BY name']
];
const fields={processes:'id, name, category, location, type, version, last_change',flows:'id, name, category, type, unit, cas, formula',exchanges:'process_id, process, number, flow_id, flow, amount, unit, formula, is_input, is_reference, is_credit, provider_id, provider',impact_categories:'id, name, category, unit',impact_factors:'category_id, category, flow_id, flow, value, unit, formula, location',impact_methods:'method_id, method, category_id, category',product_systems:'id, name, category, process_id, process, amount, unit',parameters:'owner_id, owner, name, value, formula, description',objects:'type, id, name, category, extra, json'};
async function sql(at,s){
  const text=code(s.sql??queries()[0][1],8,{'aria-label':L('Query','查询'),oninput:()=>{s.sql=text.value;}}),out=E('div',{});
  const paint=()=>{const r=s.answer;fill(out,!r?null:[E('div','row',E('span','note',L(r.rows.length.toLocaleString()+(r.more?' rows shown, there are more':r.rows.length===1?' row':' rows'),r.more?'仅显示前 '+r.rows.length.toLocaleString()+' 行':r.rows.length.toLocaleString()+' 行')+' · '+seconds(r.ms)),r.rows.length>0&&button('CSV',()=>save('query.csv',csv([r.columns,...r.rows])),'small')),
    r.rows.length?table(r.columns,r.rows.slice(0,1000).map(x=>E('tr',{},x.map(v=>E('td',typeof v==='number'?'num':{},v===null?'':typeof v==='number'?number(v,7):String(v))))),'sql-rows'):E('p','empty',L('No rows','没有结果'))]);};
  const run=button(mark('calculate',L('Run','运行')),attempt(async()=>{run.disabled=true;stop.hidden=false;try{s.answer=await call('console.sql',{text:text.value});paint();}finally{run.disabled=false;stop.hidden=true;}}),'primary',{title:'Ctrl+Enter'}),stop=button(L('Stop','停止'),attempt(()=>call('console.stop')));stop.hidden=true;text.run=()=>run.click();const typed=completing(text,b=>sqlWords(fields,b));
  const samples=select([['',L('Examples','示例')],...queries().map(([n],i)=>[i,n])],'',e=>{if(e.target.value==='')return;s.sql=text.value=queries()[+e.target.value][1];e.target.value='';text.focus();},{'aria-label':L('Examples','示例')});
  fill(at,E('p','lead',L('Ask the open database in SQL (SQLite). Queries only read. To change many data sets at once, use Database, Replace.','用 SQL（SQLite）查询当前数据库。查询只读；如需批量修改，请使用「数据库」中的「批量替换」。')),typed,E('div','row',run,stop,samples),out,
    E('details',{},E('summary',{},L('Tables and columns','数据表与列')),table([L('Table','数据表'),L('Columns','列')],Object.entries(fields).map(([k,v])=>E('tr',{},E('td',{},E('code',{},k)),E('td',{},v))))));paint();
}

async function formulas(at,s){
  const text=code(s.formulas??L('# Global parameters can be used by name\n','# 可直接使用全局参数名\n')+'yield = 0.92\n1000 / yield\nif(yield > 0.9; 1; 2)',10,{'aria-label':L('Formulas','公式')}),out=E('div','answers');let timer,seq=0;
  const run=async()=>{const n=++seq,{rows}=await call('console.formula',{text:text.value});if(n===seq)out.replaceChildren(...rows.map(r=>E('div',r?.error?'wrong':{},r?r.error?say(r.error):(r.name?r.name+' = ':'')+number(r.value,10):' ')));};
  text.oninput=()=>{s.formulas=text.value;clearTimeout(timer);timer=setTimeout(attempt(run),200);};text.run=attempt(run);
  fill(at,E('p','lead',L('Try formulas with the functions of openLCA. Each line gives one value, and "name = formula" keeps it for the lines below.','使用 openLCA 的函数试算公式。每行给出一个值；「名称 = 公式」的结果可在后续行中使用。')),E('div','formulas',text,out));await run();
}

async function log(at,s,tab){
  const rows=[],only=select([['',L('Everything','全部')],['warning',L('Problems only','仅问题')]],s.level||'',e=>{s.level=e.target.value;paint();},{'aria-label':L('Show','显示')}),body=E('tbody',{}),empty=E('p','empty',L('Nothing has been recorded yet','暂无记录'));let last=0;
  const who={program:L('Program','程序'),script:L('Script','脚本'),ai:L('AI program','AI 程序'),cogito:'Cogito'},levels={info:'',warning:L('Problem','问题'),error:L('Error','错误')};
  const paint=()=>{const list=rows.filter(r=>!s.level||r.level!=='info').slice(-500).reverse();body.replaceChildren(...list.map(r=>E('tr',{class:r.level},E('td',{},new Date(r.at).toLocaleTimeString()),E('td',{},who[r.from]||r.from),E('td',{},levels[r.level]),E('td','message',r.text),E('td','num',r.ms===undefined?'':seconds(r.ms)))));grid.hidden=!list.length;empty.hidden=!!list.length;};
  const grid=table([L('Time','时间'),L('From','来源'),'',L('What happened','内容'),L('Duration','用时')],[],'log-rows');grid.querySelector('tbody').replaceWith(body);
  const more=async()=>{const r=await call('log',{after:last});if(r.last===last)return;last=r.last;rows.push(...r.rows);paint();};
  fill(at,E('p','lead',L('What scripts and AI programs asked for, and problems of the program, since it was started.','程序启动以来，脚本和 AI 程序的请求以及程序出现的问题。')),E('div','row',only,button(L('Save as a file','保存为文件'),()=>save('cogito-lca-log.csv',csv([['time','from','level','message','ms'],...rows.map(r=>[r.at,r.from,r.level,r.text,r.ms??''])]))),button(L('Clear','清空'),attempt(async()=>{await call('log.clear');rows.length=0;paint();}))),grid,empty);
  await more();paint();every(tab,at,1500,more);
}
