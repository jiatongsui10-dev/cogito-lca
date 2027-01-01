// What a script written for openLCA needs here, examples for frequent tasks, and words for completion. No window is needed for any of it.
// kind: runs = works as it is, change = has a counterpart here, none = has none in a script.
const rules=[
  {id:'ipc',kind:'runs',at:/^\s*(import|from)\s+(olca_ipc|olca_schema|cogito_lca)\b/,why:['Goes through the connection for scripts. Runs without changes.','通过脚本连接运行，无需修改。']},
  {id:'old',kind:'change',at:/^\s*(import\s+olca\b|from\s+olca\s+import)/,why:['This is the package for openLCA 1. Use olca_ipc and olca_schema for openLCA 2, or cogito_lca.','这是 openLCA 1 的程序包。请改用 openLCA 2 的 olca_ipc 与 olca_schema，或 cogito_lca。'],use:'from cogito_lca import lca'},
  {id:'java',kind:'change',at:/^\s*(import|from)\s+(org\.openlca|java|javax|gnu|org\.eclipse|com\.)\b/,why:['Java classes of openLCA do not exist here. The line can go once the calls below are rewritten.','此处没有 openLCA 的 Java 类。改写下列调用后可删除该行。'],use:'from cogito_lca import lca'},
  {id:'calc',kind:'change',at:/\b(SystemCalculator|CalculationSetup|FullResult|LcaResult|ContributionResult|SimpleResult)\b/,why:['A calculation is one call.','计算只需一次调用。'],use:"result = lca.calculate('System name', 'Method name', amount=1, parameters={'yield_rate': 0.9})"},
  {id:'result',kind:'change',at:/\.(getTotalImpacts?|getTotalFlows?|getTotalFlowResults?|getImpactContributions|getDirectImpacts?|getUpstreamTree|getTotalImpactResults?|totalImpacts?|totalFlows?)\b|\.(totalImpactOf|totalFlowOf|directImpactOf)\(/,why:['Results are read from the result object.','结果从结果对象读取。'],use:'result.impacts()   result.flows()   result.contributions(category)'},
  {id:'simulate',kind:'change',at:/\b(Simulator|MonteCarlo\w*|SimulationResult)\b/,why:['Simulate one run after another through the connection, or use Sensitivity and uncertainty in the window.','可通过连接逐次模拟，或使用窗口中的「敏感性与不确定性」。'],use:"state = lca.call('result/simulate', {...})   lca.call('result/simulate/next', state)"},
  {id:'dao',kind:'change',at:/\b\w+Dao\s*\(|\bDaos\.\w+|\bdb\.(get|getForName|getAll|getDescriptors?|allOf|entityOf)\s*\(/,why:['Data sets are read by type and name or ID. They are dictionaries with the field names of olca-schema.','按类型和名称或 ID 读取数据集，结果为采用 olca-schema 字段名的字典。'],use:"lca.list('Process')   lca.get('Process', 'Name or ID')"},
  {id:'write',kind:'change',at:/\bdb\.(insert|update|save)\s*\(|\bdao\.(insert|update|save)\s*\(/i,why:['Saving needs "Scripts may change the database" under Connections. The change history can undo it.','保存需在「连接」中允许脚本修改数据库，并可在修改历史中撤销。'],use:'lca.save(process)'},
  {id:'remove',kind:'change',at:/\bdb\.delete\s*\(|\bdao\.delete(All)?\s*\(/i,why:['Deleting is a call of the protocol.','删除为协议中的一个调用。'],use:"lca.call('data/delete', {'@type': 'Process', '@id': '...'})"},
  {id:'build',kind:'change',at:/\b(ProductSystemBuilder|LinkingConfig|ProviderLinking)\b/,why:['The server builds the supply chain.','由服务端构建供应链。'],use:"lca.call('data/create/system', {'process': lca.ref('Process', 'Name')})"},
  {id:'sql',kind:'change',at:/\bNativeSql\b|\bDriverManager\b|\bcreateStatement\b/,why:['Tools, SQL answers such questions. The tables have other names, listed there.','请使用「工具」中的 SQL。表名不同，见该页列表。']},
  {id:'field',kind:'change',at:/\.(refId|quantitativeReference|exchanges|impactCategories|impactFactors|flowType|defaultProviderId|referenceProcess|processLinks|parameterSets)\b(?!\s*\()/,why:['Fields are read with brackets: ID is "@id", the reference is the exchange with "isQuantitativeReference".','字段用方括号读取：ID 为 "@id"，定量参考为含 "isQuantitativeReference" 的交换。'],use:"process['@id']   process['exchanges'][0]['amount']"},
  {id:'file',kind:'none',at:/\b(JsonImport|JsonExport|ZipStore|EcoSpold\w*|ILCD\w*|SimaPro\w*|XlsProcess\w*|ExcelExport\w*|\w+Import\s*\(|\w+Export\s*\()/,why:['Files are opened and exported in the window.','文件的打开与导出在窗口中完成。']},
  {id:'window',kind:'none',at:/\b(App\.|Navigator\.|Editors\.|ResultEditor|MsgBox|FileChooser|UI\.|Workspace\.|FormDialog|Popup\.|swt\b|openlca\.app)/,why:['A script cannot open parts of the window. Print the result, or write a file.','脚本不能打开窗口界面。请打印结果或写入文件。'],use:"print(result.impacts())"},
  {id:'log',kind:'change',at:/\blog\.(info|warn|error|debug|trace)\s*\(/,why:['Use print. The text appears below the script.','请使用 print，文字显示在脚本下方。'],use:'print(...)'},
  {id:'python2',kind:'change',at:/^\s*print\s+(?![=(])\S|^\s*print\s*$|\.(iteritems|itervalues|has_key)\s*\(|\bxrange\s*\(|\bunicode\s*\(|\braw_input\s*\(|^\s*except\s+[\w.]+\s*,\s*\w+\s*:/,why:['The editor of openLCA used Python 2 for a long time. This is written differently in Python 3.','openLCA 编辑器长期使用 Python 2，此处在 Python 3 中写法不同。'],use:'print(x)   d.items()   range(n)   except Error as e:'}
];
// Text in quotes and comments says nothing about what a script calls.
function bare(text){
  let open='';
  return text.replace(/\r\n?/g,'\n').split('\n').map(line=>{
    let out='';for(let i=0;i<line.length;){
      if(open){const end=line.indexOf(open,i);if(end<0)return out;i=end+open.length;if(open.length<3)out+="''";open='';continue;}
      if(line.startsWith('"""',i)||line.startsWith("'''",i)){open=line.slice(i,i+3);i+=3;continue;}
      const c=line[i];if(c==='#')break;
      if(c==='"'||c==="'"){let j=i+1;while(j<line.length&&line[j]!==c)j+=line[j]==='\\'?2:1;out+="''";i=j+1;continue;}
      out+=c;i++;
    }
    return out;
  });
}
export function scriptReport(text){
  const lines=String(text).replace(/\r\n?/g,'\n').split('\n'),found=new Map();
  bare(text).forEach((line,i)=>{for(const r of rules)if(r.at.test(line)){if(!found.has(r.id))found.set(r.id,{id:r.id,kind:r.kind,why:r.why,use:r.use,lines:[]});found.get(r.id).lines.push({n:i+1,text:lines[i].trim().slice(0,160)});}});
  const list=[...found.values()].sort((a,b)=>['none','change','runs'].indexOf(a.kind)-['none','change','runs'].indexOf(b.kind)),open=new Set(list.filter(f=>f.kind!=='runs').flatMap(f=>f.lines.map(l=>l.n)));
  return {state:list.some(f=>f.kind==='none')?'parts':open.size?'change':list.length?'runs':'plain',lines:open.size,found:list};
}
export const examples=[
  {name:['Totals of every product system','所有产品系统的总结果'],text:`from cogito_lca import lca

method = lca.list('ImpactMethod')[0]['name']
for system in lca.list('ProductSystem'):
    result = lca.calculate(system['@id'], method)
    print(system['name'])
    for category, amount in result.impacts().items():
        print('   ', category, amount)
`},
  {name:['Largest contributions to one category','单个类别的主要贡献'],text:`from cogito_lca import lca

system = lca.list('ProductSystem')[0]
method = lca.list('ImpactMethod')[0]
result = lca.calculate(system['@id'], method['@id'])
category, total = list(result.impacts().items())[0]
print(system['name'], '|', category, total)
for process, amount in result.contributions(category)[:10]:
    share = amount / total * 100 if total else 0
    print('%12.5g  %6.1f %%  %s' % (amount, share, process))
`},
  {name:['One parameter in steps','参数逐步变化'],text:`from cogito_lca import lca, Result

system = lca.list('ProductSystem')[0]
method = lca.list('ImpactMethod')[0]
parameters = lca.call('data/get/parameters', {'@type': 'ProductSystem', '@id': system['@id']})
first = parameters[0]
print('step', first['name'], 'results', sep='\\t')
for step in range(5):
    value = first['value'] * (0.8 + 0.1 * step)
    changed = dict(first, value=value)
    setup = {'target': lca.ref('ProductSystem', system['@id']), 'impactMethod': lca.ref('ImpactMethod', method['@id']), 'parameters': [changed]}
    result = Result(lca, lca.call('result/calculate', setup))
    print(step + 1, value, *result.impacts().values(), sep='\\t')
`},
  {name:['Inputs without a supplier','缺少供应过程的输入'],text:`from cogito_lca import lca

for p in lca.list('Process'):
    process = lca.get('Process', p['@id'])
    for e in process.get('exchanges', []):
        product = e['flow'].get('flowType') == 'PRODUCT_FLOW' and e.get('isInput')
        if product and not e.get('defaultProvider'):
            print(process['name'], '|', e['flow']['name'], e['amount'], e['unit']['name'])
`},
  {name:['Write the inventory to a CSV file','将清单写入 CSV 文件'],text:`import csv
from cogito_lca import lca

system = lca.list('ProductSystem')[0]
result = lca.calculate(system['@id'])
with open('inventory.csv', 'w', newline='', encoding='utf-8-sig') as f:
    writer = csv.writer(f)
    writer.writerow(['Flow', 'Folder', 'Direction', 'Amount'])
    writer.writerows(result.flows())
print('inventory.csv lies in the folder of the scripts')
`},
  {name:['Change a value in a process (needs permission)','修改过程中的数值（需授权）'],text:`from cogito_lca import lca

# "Scripts may change the database" under Connections must be on. The change history can undo this.
process = lca.get('Process', lca.list('Process')[0]['@id'])
process['description'] = (process.get('description') or '') + ' Checked by a script.'
lca.save(process)
print('Saved:', process['name'])
`}
];
const types=['Actor','Currency','DQSystem','Epd','Flow','FlowProperty','ImpactCategory','ImpactMethod','Location','Parameter','Process','ProductSystem','Project','Result','SocialIndicator','Source','UnitGroup'];
const own={lca:['list(','get(','save(','ref(','calculate(','call(','port'],result:['impacts()','flows()','contributions(','call(','warnings','id']};
const calls=['data/create/system','data/delete','data/get','data/get/all','data/get/descriptor','data/get/descriptors','data/get/parameters','data/get/providers','data/get/usage','data/put','export/json-ld','result/calculate','result/direct-impacts-of','result/dispose','result/envi-flows','result/grouped-impact-results-of','result/impact-categories','result/impact-contributions-of','result/sankey','result/simulate','result/simulate/next','result/state','result/tech-flows','result/total-costs','result/total-flows','result/total-impacts','result/total-impacts/normalized','result/total-impacts/weighted','result/total-requirements','result/upstream-impacts-of'];
const fields=['@id','@type','name','category','description','exchanges','amount','amountFormula','flow','flowType','unit','isInput','isQuantitativeReference','isAvoidedProduct','defaultProvider','parameters','value','formula','isInputParameter','location','impactCategories','impactFactors','refUnit','refProcess','processLinks','targetAmount','parameterSets','tags','version','lastChange'];
const python=['import','from','def','return','for','in','if','elif','else','while','try','except','with','as','print(','len(','range(','sorted(','sum(','open(','dict(','list(','None','True','False','lambda','and','or','not'];
// Words that fit before the cursor: what stands there already, and how it can go on.
export function completions(before){
  const line=before.slice(before.lastIndexOf('\n')+1),quote=/(['"])([^'"]*)$/.exec(line),odd=quote&&(line.slice(0,quote.index).split(quote[1]).length-1)%2===0,pick=(list,part)=>({part,list:list.filter(w=>w!==part&&w.toLowerCase().startsWith(part.toLowerCase())).slice(0,40)});
  if(odd){const part=quote[2],call=/(\w+)\(\s*(?:r|u|f)?$/.exec(line.slice(0,quote.index));
    return pick(call&&['list','get','ref'].includes(call[1])?types:call?.[1]==='call'?calls:/\[\s*$/.test(line.slice(0,quote.index))||/\.get\(\s*$/.test(line.slice(0,quote.index))||/[{,]\s*$/.test(line.slice(0,quote.index))?fields:/['"]@type['"]\s*:\s*$/.test(line.slice(0,quote.index))?types:[],part);}
  const member=/(\w+)\.(\w*)$/.exec(line);if(member)return pick(member[1]==='lca'||member[1]==='client'?own.lca:/^r(es(ult)?)?$/.test(member[1])?own.result:[],member[2]);
  const word=/[A-Za-z_]\w*$/.exec(line)?.[0]||'',used=[...new Set(before.match(/[A-Za-z_]\w{2,}/g)||[])].filter(w=>w!==word&&!python.includes(w)&&!python.includes(w+'('));
  return word?pick(['lca',...used,...python].filter((w,i,a)=>a.indexOf(w)===i),word):{part:'',list:[]};
}
export const sqlWords=(tables,before)=>{
  const word=/[A-Za-z_]\w*$/.exec(before)?.[0]||'';if(!word)return {part:'',list:[]};
  const names=[...Object.keys(tables),...Object.values(tables).flatMap(v=>v.split(', ')),'SELECT','FROM','WHERE','JOIN','LEFT JOIN','ON','GROUP BY','ORDER BY','DESC','LIMIT','COUNT(*)','SUM(','AVG(','MIN(','MAX(','DISTINCT','LIKE','IS NULL','IS NOT NULL','AND','OR','NOT','AS','CASE WHEN','HAVING'];
  return {part:word,list:[...new Set(names)].filter(w=>w!==word&&w.toLowerCase().startsWith(word.toLowerCase())).slice(0,40)};
};
