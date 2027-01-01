import {L,E,call,button,select,toast,attempt,say,icon,mark} from './ui.js';
import {enter} from './motion.js';
import {app,open,current,refresh,reloadTabs} from './app.js';

const toolNames={lca_overview:['Read the database overview','读取数据库概况'],lca_search:['Search','搜索'],lca_get:['Read an object','读取对象'],lca_check:['Check a process','检查过程'],lca_breakdown:['Break down a result','分解结果'],lca_papers:['List the papers','列出文献'],lca_read_paper:['Read the paper','阅读文献'],lca_calculate:['Calculate','计算'],lca_contributions:['Analyse contributions','分析贡献'],lca_upstream:['Follow the supply chain','追溯供应链'],lca_usage:['Look up where it is used','查找使用位置'],lca_propose:['Draft a proposal','起草提案']};
const sourceNames={user:['from you','您提供'],database:['from the database','数据库'],document:['from your text','您的文本'],estimate:['estimate, not verified','估计值，未核实']};
// Only a small, safe part of Markdown. Everything becomes text nodes.
function markdown(text){
  const inline=s=>s.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map(p=>p.startsWith('**')&&p.length>4?E('strong',{},p.slice(2,-2)):p.startsWith('`')&&p.length>2?E('code',{},p.slice(1,-1)):p);
  const out=[],lines=text.split('\n');
  for(let i=0;i<lines.length;){
    const l=lines[i];
    if(/^\s*\|.*\|\s*$/.test(l)&&/^\s*\|[\s:|-]+\|\s*$/.test(lines[i+1]||'')){
      const cells=x=>x.trim().slice(1,-1).split('|').map(c=>c.trim()),head=cells(l),rows=[];i+=2;
      while(/^\s*\|.*\|\s*$/.test(lines[i]||''))rows.push(cells(lines[i++]));
      out.push(E('div','scroll',E('table',{},E('thead',{},E('tr',{},head.map(c=>E('th',{},inline(c))))),E('tbody',{},rows.map(r=>E('tr',{},r.map(c=>E('td',{},inline(c)))))))));continue;
    }
    const list=/^\s*(?:[-*]|\d+[.)])\s+/;
    if(list.test(l)){const ordered=/^\s*\d/.test(l),items=[];while(list.test(lines[i]||''))items.push(E('li',{},inline(lines[i++].replace(list,''))));out.push(E(ordered?'ol':'ul',{},items));continue;}
    const h=/^#{1,6}\s+(.*)/.exec(l);
    if(h)out.push(E('h4',{},inline(h[1])));else if(l.trim())out.push(E('p',{},inline(l)));
    i++;
  }
  return out;
}
// A drafted change with everything it would do. Nothing is saved before the user confirms it.
export function card(p){
  const n=p.steps.reduce((s,x)=>s+x.lines.filter(l=>l.source==='estimate').length,0);
  const state=E('div','card-actions');
  const box=E('div','proposal',E('strong',{},p.title),p.reason&&E('p',{},p.reason),p.unverified?E('p','finding warning',L(p.unverified+(p.unverified===1?' number was':' numbers were')+' not found in the paper as stated. Check line by line before you save.',p.unverified+' 个数值未能在文献中按所述找到，保存前请逐行核对。')):null,n?E('p','finding warning',L(n+(n===1?' number is an estimate':' numbers are estimates')+' by the assistant. Check them before you rely on the result.',n+' 个数值为助手估计，使用结果前请核实。')):null,
    E('div','steps',p.steps.map(s=>E('details',{open:p.steps.length<=4},E('summary',{},E('span',{},s.title),E('small',{},(s.op.startsWith('create')?L('new','新建'):L('change','修改'))+' · '+s.lines.length)),s.warning&&E('p','finding warning',s.warning==='A flow with this name already exists'?L(s.warning,'已有同名的流'):s.warning),
      s.lines.map(l=>E('div','change',l.before!==undefined&&E('del',{},l.before),l.after&&E('span',{},l.after),E('small',{class:l.source==='estimate'?'estimate':''},[({input:L('input','输入'),output:L('output','输出'),credit:L('credit','抵扣'),reference:L('reference','参考流'),parameter:L('parameter','参数'),factor:L('factor','因子'),type:L('type','类型')})[l.label],l.source&&L(...sourceNames[l.source]),l.note].filter(Boolean).join(' · '))))))),state);
  const answered=(text,saved)=>{box.dataset.state=p.state;fillState(text,saved);};
  const fillState=(text,saved)=>state.replaceChildren(E('small',p.state==='accepted'&&saved?'done':{},p.state==='accepted'&&saved&&icon('check'),text),...(saved||[]).filter(s=>['Process','ProductSystem'].includes(s.type)).slice(0,6).map(s=>button(s.name,()=>open(s.type,s.id,s.name),'link')));
  p.answered=()=>answered(p.undone?L('Undone','已撤销'):L('Saved','已保存'),p.undone?null:p.saved);
  if(p.undone)answered(L('Undone','已撤销'));
  else if(p.state==='open')state.append(button(L('Confirm and save','确认并保存'),attempt(async e=>{
    const r=await call('ai.accept',{id:p.id});p.state='accepted';p.saved=r.saved;answered(L('Saved','已保存'),r.saved);
    toast(L('Saved','已保存'),{label:L('Undo','撤销'),run:attempt(async()=>{await call('undo',{batch:r.batch});p.undone=true;answered(L('Undone','已撤销'));await refresh();reloadTabs();})});await refresh();reloadTabs();}),'primary'),
    p.steps.some(s=>s.lines.some(l=>l.evidence||l.source==='document'))?button(L('Check line by line','逐行核对'),()=>open('review',p.id,p.title,{proposal:p})):'',
    button(L('Dismiss','放弃'),attempt(async()=>{await call('ai.dismiss',{id:p.id});p.state='dismissed';answered(L('Dismissed','已放弃'));})));
  else answered(p.state==='accepted'?L('Saved','已保存'):L('Dismissed','已放弃'),p.saved);
  return box;
}
export function assistantPanel(root){
  let engines=[],drawn=[],session='',sessionEngine='',running=null,draft='';
  const log=E('div',{class:'log','aria-live':'polite'}),input=E('textarea',{rows:3,oninput:()=>{draft=input.value;}}),bar=E('div','composer'),head=E('div','side-head');
  root.append(head,log,bar);
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send();}};
  const starters=()=>[
    ['Process',L('Build a model from a description','根据描述建模'),L('Build a process from this description. Ask me for central numbers that are missing, and mark your own estimates.\n\n','请根据以下描述建立过程。缺少关键数值时先问我，并标明您自己的估计值。\n\n'),true],
    ['check',L('Review the open process','审查当前过程'),L('Review the process I have open. Check completeness, units, providers and plausibility of the amounts, and list what I should verify first.','审查我当前打开的过程：检查完整性、单位、供应过程和数值合理性，并列出应优先核实的项目。')],
    ['scenarios',L('Explain the open result','解释当前结果'),L('Explain the result I have open. What drives it, which assumptions matter most, and what should I check before I use it?','解释我当前打开的结果：主要由什么决定，哪些假设影响最大，使用前应核实什么？')],
    ['text',L('Draft a methods section','起草方法部分'),L('Draft the goal and scope and life cycle inventory sections for a paper, based on the open model or result. Use only facts from the database and mark what is missing.','根据当前模型或结果，起草论文的目标与范围及清单分析部分。只使用数据库中的事实，并标明缺失内容。')]
  ];
  function paint(){
    const found=engines.filter(e=>e.found),engine=found.some(e=>e.id===app.state?.engine)?app.state.engine:found[0]?.id;
    head.replaceChildren(icon('assistant'),E('strong',{},L('Assistant','助手')),found.length>1?select(found.map(e=>[e.id,e.name]),engine,attempt(async e=>{app.state=await call('settings',{engine:e.target.value});})):E('small',{},found[0]?.name||''),
      button(L('New chat','新对话'),()=>{if(!running)reset();},'small',{disabled:!!running}));
    input.placeholder=L('Ask about the model, or describe a process','询问模型，或描述一个过程');input.value=draft;
    if(!app.state?.database)bar.replaceChildren();
    else if(!found.length)bar.replaceChildren(E('p','note',engines.length?L('The assistant uses Claude Code or Codex with your own account. Install one of them, sign in, then check Settings. Everything else works without it.','助手使用您自己账号下的 Claude Code 或 Codex。请安装其一并登录，再到设置中检查。其他功能不依赖助手。'):L('Looking for installed assistants…','正在查找已安装的助手…')));
    else if(!app.state.aiAllowed)bar.replaceChildren(E('p','note',L('What the assistant reads in this database (names, amounts, results) is sent to your model provider. Check the licence of the data first, for example for ecoinvent.','助手读取的内容（名称、数量、结果）会发送给您的模型服务商。请先确认数据许可是否允许，例如 ecoinvent。')),button(L('Allow for "'+app.state.database+'"','允许读取「'+app.state.database+'」'),attempt(async()=>{app.state=await call('db.allowAi',{allow:true});paint();input.focus();}),'primary'));
    else bar.replaceChildren(input,E('div','row',running?button(L('Stop','停止'),()=>call('ai.stop',{id:running})):button(mark('send',L('Send','发送')),()=>send(),'primary')));
    if(!log.childNodes.length&&app.state?.database)log.replaceChildren(E('div','starters',starters().map(([glyph,t,text,wait])=>button(mark(glyph,t),()=>{draft=input.value=text;if(wait||!app.state.aiAllowed||!found.length){input.focus();}else send();}))));
    panel.engine=engine;
  }
  function reset(){session='';sessionEngine='';drawn=[];log.replaceChildren();paint();}
  const send=attempt(async()=>{
    const prompt=input.value.trim();if(!prompt||running||!app.state.aiAllowed||!panel.engine)return;
    log.querySelector('.starters')?.remove();
    const engine=panel.engine,answer=E('div','answer',E('p','thinking',L('Thinking…','思考中…')));
    const {id}=await call('ai.start',{engine,prompt,view:current(),session:sessionEngine===engine?session:''});
    log.append(enter(E('div','question',prompt),{y:10}),enter(answer,{delay:80}));draft=input.value='';running=id;paint();log.scrollTop=log.scrollHeight;
    let version=-1,blocks=0,last;const cards=new Map(),proposals=new Map();
    const draw=r=>{
      last=r;
      for(const p of r.proposals)if(!cards.has(p.id)){proposals.set(p.id,p);cards.set(p.id,enter(card(p),{y:12,duration:280}));}
      const steps=r.activity,working=r.state==='running'&&!!steps.length&&!steps.at(-1).done,body=markdown(r.text),unfolded=answer.querySelector('.activity')?.open;
      // Only paragraphs that are new fade in. The rest stays still while the text grows.
      for(const b of body.slice(blocks))enter(b,{y:4,duration:220});blocks=body.length;
      answer.replaceChildren(...(steps.length?[E('details',{class:'activity'+(working?' working':''),open:unfolded},E('summary',{},working?L(...(toolNames[steps.at(-1).name]||[steps.at(-1).name,steps.at(-1).name]))+'…':L(steps.length+(steps.length===1?' step':' steps'),steps.length+' 个步骤')),steps.map(s=>E('small',{},L(...(toolNames[s.name]||[s.name,s.name])))))]:[]),
        ...body,...cards.values(),r.state==='running'&&!r.text&&!steps.length?E('p','thinking',L('Thinking…','思考中…')):'',r.state==='failed'?E('p','finding error',say(r.error)):'',r.state==='stopped'?E('p','note',L('Stopped','已停止')):'');
    };
    drawn.push(()=>{if(!last)return;for(const [k,p] of proposals)cards.set(k,card(p));draw(last);});
    try{
      for(;;){
        const r=await call('ai.view',{id});
        if(r.version!==version||r.state!=='running'){
          version=r.version;const bottom=log.scrollHeight-log.scrollTop-log.clientHeight<60;
          draw(r);
          if(bottom)log.scrollTop=log.scrollHeight;
        }
        if(r.state!=='running'){if(r.state==='done'){session=r.session;sessionEngine=engine;}break;}
        await new Promise(f=>setTimeout(f,350));
      }
    }catch(e){answer.append(E('p','finding error',e.message));}
    finally{running=null;paint();}
  });
  const relabel=()=>{for(const d of drawn)d();if(log.querySelector('.starters'))log.replaceChildren();paint();};
  const panel={paint,reset,relabel,engine:'',
    async engines(refreshNow){engines=await call('ai.engines',{refresh:!!refreshNow}).catch(()=>[{id:'claude',name:'Claude Code',found:false}]);paint();},
    ask(text){draft=input.value=text;paint();if(app.state.aiAllowed&&panel.engine&&!running)send();else input.focus();}};
  return panel;
}
