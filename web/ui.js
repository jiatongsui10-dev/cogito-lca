import {enter,leave,still} from './motion.js';
const key=document.querySelector('meta[name=key]').content;
history.replaceState(null,'','/?key='+key);
export const ui={language:(navigator.language||'').startsWith('zh')?'zh':'en'};
export const L=(en,zh)=>ui.language==='zh'?zh:en;

// Messages from the service are English. These patterns give the common ones in Chinese.
const zh=[
  [/^This social indicator does not exist$/,'该社会指标不存在'],[/^This file is no flow mapping of openLCA$/,'该文件不是 openLCA 的流映射文件'],[/^The saved diagram of a product system could not be read$/,'无法读取某个产品系统保存的图布局'],
  [/^An attached file is too large and was left out: (.+)$/,'附件过大，未读取：$1'],[/^A source has several files here, and one can be kept: (.+), kept (.+)$/,'来源「$1」有多个附件，只能保留一个，已保留 $2'],[/^Sources name a file that was not with the data\. Attach it yourself if you need it\. For example: (.+)$/,'部分来源所指的附件未随数据提供，如有需要请自行添加。例如：$1'],
  [/^Enter the text of the paper$/,'请填写论文文本'],[/^This text is too long$/,'文本过长'],[/^Choose an older and a newer result$/,'请选择旧结果和新结果'],[/^This saved result no longer exists$/,'该已保存的结果不存在'],
  [/^Zotero cannot be reached\. Start Zotero 7 or later on this computer$/,'无法连接 Zotero。请在本机启动 Zotero 7 或更高版本'],[/^Zotero does not allow other programs to read it\. .*$/,'Zotero 未允许其他程序读取。请在 Zotero 的「设置 → 高级」中允许本机其他应用程序与 Zotero 通信'],[/^Zotero sent an unexpected answer$/,'Zotero 返回了意外的内容'],[/^This Zotero library does not exist$/,'该 Zotero 文库不存在'],[/^This is not a Zotero item$/,'这不是 Zotero 条目'],[/^This file is larger than 100 MB$/,'该文件超过 100 MB'],[/^Choose 1 to 100 items$/,'请选择 1 至 100 个条目'],[/^This source is not linked to Zotero$/,'此来源未关联 Zotero'],[/^Nothing new was found in Zotero$/,'未在 Zotero 中找到新内容'],[/^The file in Zotero differs from the copy here$/,'Zotero 中的文件与此处的副本不同'],[/^The database was changed in the meantime$/,'数据库已切换'],
  [/^Choose 1 to 30 parameters that may change$/,'请选择 1 至 30 个可变参数'],[/^Choose 1 to 5 goals$/,'请选择 1 至 5 个目标'],[/^Choose 2 to 101 points$/,'取点数须为 2 至 101'],[/^Choose 8 to 400 solutions per generation$/,'每代方案数须为 8 至 400'],[/^Choose 1 to 2,000 generations$/,'代数须为 1 至 2,000'],[/^The seed must be a whole number of 0 or more$/,'随机种子须为非负整数'],[/^"(.+)" is chosen twice$/,'「$1」被重复选择'],[/^"(.+)" needs a lowest and a highest value$/,'请填写「$1」的最低值和最高值'],[/^The lowest value of "(.+)" is above its highest$/,'「$1」的最低值高于最高值'],[/^There is no whole number between the limits of "(.+)"$/,'「$1」的范围内没有整数'],[/^A limit needs both sides$/,'约束的两侧均需填写'],[/^A goal needs a result or a formula$/,'目标需要选择结果或填写公式'],[/^The discount rate must lie between 0 and 100%$/,'折现率须在 0 至 100% 之间'],[/^The price change per year is not usable$/,'每年价格变化的数值无效'],[/^The plan must cover more than 0 years$/,'计划涵盖年数须大于 0'],[/^"(.+)" needs an amount$/,'请填写「$1」的数额'],[/^"(.+)" needs a lifetime in years$/,'请填写「$1」的寿命（年）'],[/^Choose the price year of the study$/,'请填写结果的价格年份'],[/^The price year of "(.+)" must be a whole number$/,'「$1」的价格年份须为整数'],[/^Two chosen parameters are named "(.+)"\. Rename one of them$/,'所选参数中有两个名为「$1」，请重命名其中一个'],[/^The impact method does not have one of the chosen categories$/,'评价方法不含所选的某个类别'],[/^A cost item has no usable currency$/,'某个成本项的货币无效'],[/^The model has no costs\. Enter prices in the processes or add cost items$/,'模型中没有成本，请在过程中填写价格或添加成本项'],[/^"(.+)" is already a revenue in the costs of the model, so it is subtracted twice$/,'「$1」已作为收入计入模型成本，因此被重复扣减'],[/^The costs are already shared with "(.+)" by allocation\. Subtracting its revenue as well counts it twice$/,'成本已通过分配由「$1」分担，再扣减其收入会重复计算'],[/^"(.+)" replaces another product\. If that product has a price in the model, its costs are subtracted as well as the revenue$/,'「$1」替代了其他产品。若该产品在模型中有价格，其成本与收入会同时被扣减'],[/^Prices in the model are taken as prices of (.+)$/,'模型中的价格视为 $1 年价格'],[/^(\d+) combinations have no result and were left out: (.*)$/,'$1 个组合没有结果，已排除：$2'],[/^Not linear in the chosen parameters: (.+)$/,'对所选参数非线性：$1'],[/^The model has no result for some values: (.*)$/,'某些取值下模型没有结果：$1'],[/^Trying every combination needs whole numbers and at most 200,000 combinations$/,'枚举需要全部变量为整数，且组合数不超过 200,000'],[/^The solver did not find an end\. Check the limits$/,'求解未能完成，请检查约束'],[/^Choose at least one amount without a formula$/,'请至少选择一个未使用公式的数量'],[/^This result was replaced by a newer one$/,'该结果已被更新的结果取代'],[/^Give the scenario a name$/,'请填写情景名称'],[/^Cancelled$/,'已取消'],
  [/^This PDF is protected by a password$/,'此 PDF 受密码保护'],[/^This PDF cannot be read$/,'无法读取此 PDF'],[/^This PDF has more than 2,000 pages$/,'此 PDF 超过 2,000 页'],[/^Attach the paper to this source first$/,'请先将文献添加为该来源的附件'],[/^Only PDF, text, CSV and Excel files can be read$/,'只能读取 PDF、文本、CSV 和 Excel 文件'],
  [/^Choose pages from 1 to (\d+)$/,'请选择第 1 至 $1 页'],[/^This page does not exist$/,'此页不存在'],[/^Nothing is left of this proposal\. Dismiss it instead$/,'此提案已无内容，请直接放弃'],[/^This row is no longer in the proposal$/,'此行已不在提案中'],
  [/^The (moisture|purity) of "(.+)" must lie between 0 and 100%$/,'「$2」的含水率和纯度须在 0 至 100% 之间'],[/^With a moisture of 100% "(.+)" holds no dry matter$/,'含水率为 100% 时「$1」不含干物质'],[/^The density of "(.+)" must be positive$/,'「$1」的密度必须为正数'],[/^The formula of "(.+)" cannot be read: (.*)$/,'无法识别「$1」的化学式：$2'],
  [/^"(.*)" is not a chemical element$/,'「$1」不是化学元素'],[/^"(.+)" is listed twice in "(.+)"$/,'「$2」中重复列出了 $1'],[/^The content of (.*) in "(.+)" needs a number and a unit$/,'请填写「$2」中 $1 的含量数值和单位'],[/^The contents of "(.+)" add up to more than 100%$/,'「$1」的含量合计超过 100%'],
  [/^Choose 1 to 30 elements$/,'请选择 1 至 30 个元素'],[/^A tolerance cannot be negative$/,'容差不能为负'],[/^The change of stock of "(.+)" needs a number$/,'请填写「$1」的库存变化数值'],[/^A flow in the stock is not in this database$/,'库存中的流不在当前数据库中'],
  [/^One of the databases was changed\. Compare them again$/,'其中一个数据库已更改，请重新比较'],[/^Compare the databases again$/,'请重新比较数据库'],[/^Choose at least one data set$/,'请至少选择一个数据集'],[/^Choose at least one changed data set$/,'请至少选择一个已修改的数据集'],[/^Describe the changes in a few words$/,'请简要说明修改内容'],
  [/^Wait until the exchange with the repository has finished$/,'请等待与仓库的交换完成'],[/^This database is already connected$/,'此数据库已连接'],[/^This database is not connected to a repository$/,'此数据库未连接仓库'],[/^Give the address of a repository or a shared folder$/,'请填写仓库地址或共享文件夹'],[/^Give the name that others will see$/,'请填写其他人可见的名字'],
  [/^Leave the password out of the address\..*$/,'地址中请勿包含密码，程序会另行询问'],[/^Only addresses with https:\/\/ and folders are supported$/,'仅支持 https:// 地址和文件夹'],[/^This is not a valid address$/,'地址无效'],[/^The local part of the repository is missing\..*$/,'仓库的本地部分缺失，请断开数据库后重新连接'],
  [/^These data sets have an ID or a folder name that a repository cannot hold: (.+)$/,'以下数据集的 ID 或文件夹名称无法存入仓库：$1'],[/^Decide first about the data sets that both sides changed$/,'请先决定双方都修改的数据集'],[/^More changes have arrived\. Look at them again$/,'又有新的修改，请重新查看'],[/^The database was changed in the meantime\. Try again$/,'数据库在此期间已更改，请重试'],
  [/^Save a version first$/,'请先保存一个版本'],[/^Someone sent changes in the meantime\. Get them first$/,'其他人刚发送了修改，请先获取'],[/^Someone else is sending changes at this moment\. Try again shortly$/,'其他人正在发送修改，请稍后重试'],[/^Nothing differs from this version$/,'与此版本没有差异'],[/^This version does not exist$/,'此版本不存在'],
  [/^The server refused the data: (.+)$/,'服务器拒绝了数据：$1'],[/^The server did not accept this user name and password$/,'服务器不接受此用户名和密码'],[/^The server asks for a user name and password$/,'服务器要求用户名和密码'],[/^You have no permission for this repository$/,'你没有此仓库的权限'],[/^There is no repository at this address, or you may not see it$/,'此地址没有仓库，或你无权查看'],
  [/^The server cannot be reached: (.+)$/,'无法连接服务器：$1'],[/^This repository has no branch named main$/,'此仓库没有名为 main 的分支'],[/^This folder cannot be written: (.+)$/,'无法写入此文件夹：$1'],[/^The folder (.+) cannot be reached$/,'无法访问文件夹 $1'],[/^There is no repository in this folder$/,'此文件夹中没有仓库'],[/^Give the full path of the folder$/,'请填写文件夹的完整路径'],
  [/^This folder is the working copy of a repository\..*$/,'此文件夹是仓库的工作副本，请选择空文件夹或裸仓库'],[/^This folder holds other files\. Choose an empty folder$/,'此文件夹含有其他文件，请选择空文件夹'],[/^A data set in the repository cannot be read: (.+)$/,'无法读取仓库中的数据集：$1'],[/^These data sets are too large for one version\..*$/,'这些数据集对一个版本而言过大，请分批保存'],
  [/^A result needs one product$/,'结果需要且仅需要一个产品'],[/^The amount of the product must be positive$/,'产品数量必须为正数'],[/^The product of a result cannot be an elementary flow$/,'结果的产品不能是基本流'],[/^The declared amount must be positive$/,'声明数量必须为正数'],[/^Choose the declared product$/,'请选择声明产品'],[/^A module needs a name$/,'请填写模块名称'],
  [/^Module "(.*)" is listed twice with the same result$/,'模块「$1」以相同结果重复列出'],[/^The EPD ends before it is published$/,'EPD 的到期日早于发布日期'],[/^Calculate with an impact method first$/,'请先使用评价方法计算'],[/^This product system has no analysis groups$/,'此产品系统没有分析组'],
  [/^This is not a map in GeoJSON or KML$/,'这不是 GeoJSON 或 KML 地图'],[/^This is not a shape in GeoJSON$/,'这不是 GeoJSON 形状'],[/^This file holds no shapes$/,'此文件不含形状'],[/^Open the map again$/,'请重新打开地图'],
  [/^None of the chosen places has a shape$/,'所选地点均无形状'],[/^Every place with a shape has factors already$/,'所有带形状的地点均已有因子'],[/^Wait until the current map calculation has finished, or stop it$/,'请等待当前地图计算完成，或将其停止'],
  [/^The map calculation failed: (.*)$/,'地图计算失败：$1'],[/^Add at least one flow$/,'请至少添加一个流'],[/^The formula "(.*)" gives no number$/,'公式「$1」没有得到数值'],
  [/^Choose 10 to 100,000 runs$/,'模拟次数须为 10 至 100,000'],[/^Choose 2 to 1,000 steps$/,'步数须为 2 至 1,000'],[/^Choose a parameter and its first and last value$/,'请选择参数并填写起始值和结束值'],
  [/^This makes (.+) combinations\. 2,000 are possible: choose fewer steps or parameters$/,'共 $1 种组合，最多 2,000 种，请减少步数或参数'],[/^A parameter is listed twice$/,'同一参数列出了两次'],
  [/^No finite result$/,'没有得到有限的结果'],[/^The database has changed since this simulation began, so its runs do not belong together$/,'模拟开始后数据库已有修改，各次模拟不属于同一版本'],[/^Wait until the current simulation has finished, or stop it$/,'请等待当前模拟完成，或先停止它'],[/^This simulation is no longer in memory\. Run it again\.$/,'该模拟已不在内存中，请重新运行'],[/^No exchange, parameter or impact factor in this system has an uncertainty distribution$/,'该系统中没有任何交换、参数或影响因子设有不确定性分布'],
  [/^No impact category of this method has a result$/,'该方法没有任何类别得出结果'],[/^Choose an impact method$/,'请选择评价方法'],[/^A calculation without a method and costs has nothing to compare$/,'没有评价方法和成本的计算无可比较的内容'],
  [/^This product system has no parameter set "(.+)"$/,'该产品系统没有参数集「$1」'],[/^This normalisation and weighting set is not in the method$/,'该评价方法不含此归一化与加权方案'],[/^This table has too many rows for Excel$/,'表格行数超出 Excel 上限'],[/^Unexpected error: (.+)$/,'意外错误：$1'],
  [/^A name is required$/,'请填写名称'],[/^The amount must be a positive number$|^The amount must be positive$/,'需求量必须为正数'],
  [/^"(.+)" has no quantitative reference$/,'「$1」没有定量参考流'],[/^No quantitative reference$/,'没有定量参考流'],
  [/^Nothing supplies "(.+)"$/,'「$1」没有供应过程'],[/^"(.+)" has (\d+) possible providers and none is chosen$/,'「$1」有 $2 个可选供应过程，尚未指定'],
  [/^The chosen supplier of "(.+)" is not in the database.*$/,'为「$1」指定的供应过程不在数据库中，或不供应该产品。未改用其他过程，因此结果缺少其上游负荷'],
  [/^Save the product system first$/,'请先保存产品系统'],[/^This product system has more links than fit into a file$/,'该产品系统的链接过多，无法写入文件'],[/^Suppliers or processes in this product system have changed since it was saved.*$/,'该产品系统保存后，其供应过程或过程数据已有变化。重新保存即表示接受'],
  [/^This impact category has no result$/,'此影响类别没有结果'],[/^No impact category of this method has a result$/,'该方法没有任何影响类别可得出结果'],[/^The factor is not a number$/,'因子不是数值'],
  [/^This product system is not in the database that is open in openLCA$/,'openLCA 当前打开的数据库中没有该产品系统'],[/^This impact method is not in the database that is open in openLCA$/,'openLCA 当前打开的数据库中没有该评价方法'],
  [/^No provider for "(.+)"\. Its upstream burden is missing$/,'「$1」没有供应过程，结果缺少其上游负荷'],
  [/^"(.+)" has (\d+) possible providers\. "(.+)" was used because none is set$/,'「$1」有 $2 个可选供应过程，未指定，已采用「$3」'],
  [/^(\d+) of (\d+) elementary flows have no factor in this method$/,'$2 个基本流中有 $1 个在此方法中没有特征化因子'],
  [/^This method covers none.*$/,'此方法不含该系统的任何基本流，下面的零不是有效结果'],
  [/^Several products and no allocation\. .*$/,'多产品过程未设分配，每个产品都计入全部负荷，联产品相加会重复计算'],[/^Several products and no allocation method$/,'有多个产品但未设分配方法'],
  [/^An exchange has no causal allocation factor\..*$/,'有交换缺少因果分配因子，与 openLCA 相同，按全额计入'],
  [/^Several products, and .* factors are missing.*$/,'多产品过程缺少所用产品的分配因子，与 openLCA 相同，该产品计入全部负荷'],[/^Allocation factors add up to (.+) instead of 1$/,'分配因子之和为 $1，应为 1'],
  [/^No description of scope, year or data source$/,'未说明范围、年份或数据来源'],[/^No location$/,'未填写地点'],[/^Only the reference flow is listed$/,'仅列出参考流'],
  [/^"(.+)" is an estimate that still needs a source$/,'「$1」为估计值，仍需补充来源'],[/^"(.+)" is listed twice on the same side$/,'「$1」在同一侧重复列出'],
  [/^"(.+)" has the amount 0$/,'「$1」的数量为 0'],[/^"(.+)" has a negative amount$/,'「$1」的数量为负'],
  [/^Mass in (.+) kg, mass out ([\d.e+-]+) kg(.*)$/,'输入质量 $1 kg，输出质量 $2 kg'],
  [/^Wait until the database has been copied or compacted$/,'请等待数据库复制或压缩完成'],[/^There is not enough free disk space to compact this database\. It needs three times its size$/,'可用磁盘空间不足，无法压缩此数据库，需要其大小三倍的空间'],[/^The database was closed$/,'数据库已关闭'],[/^The database is being changed\. Try again in a moment$/,'数据库正在更改，请稍后再试'],[/^Still used by (.+?) and at least (\d+) more$/,'仍被引用：$1，以及至少另外 $2 项'],[/^Still used by (.+)$/,'仍被引用：$1'],[/^This object was changed elsewhere.*$/,'该对象已在别处修改，请重新打开后再保存'],
  [/^The model changed after this proposal.*$/,'提案生成后模型已变化，请让助手更新提案'],[/^Cannot reach openLCA\..*$/,'无法连接 openLCA。请打开数据库、启动 IPC 服务并核对端口'],
  [/^The process network has no stable solution\..*$/,'过程网络没有稳定解。请检查是否有过程耗尽自身产出'],[/^A database with this name already exists$/,'已有同名数据库'],
  [/^No exchange, parameter or impact factor in this system has an uncertainty distribution$/,'该系统的交换、参数和特征化因子均未设置不确定性分布'],
  [/^The chosen provider of "(.+)" is not in the database or does not supply it$/,'为「$1」指定的供应过程不在数据库中，或不供应该产品'],[/^"(.+)" does not produce "(.+)"$/,'「$1」不产出「$2」'],
  [/^The output of "(.+)" is 0, so this supplier counts as empty$/,'「$1」的产量为 0，该供应过程按空过程计算'],[/^Product system "(.+)" contains itself$/,'产品系统「$1」包含自身'],
  [/^(\d+) flows have factors for single places\. They count only in a regionalised calculation$/,'$1 个流有特定地点的因子，仅在区域化计算中采用'],
  [/^The amount of "(.+)" is not a number, so it counts as 0$/,'「$1」的数量不是数值，按 0 计入'],[/^The price of "(.+)" has no usable currency and is missing in the costs$/,'「$1」的价格没有可用的货币，未计入成本'],
  [/^A formula uses random\(\), so this result is another one in every calculation$/,'有公式使用了 random()，每次计算的结果都不同'],[/^An allocation factor of "(.+)" has no value, so it counts as 0$/,'「$1」的分配因子没有数值，按 0 计入'],
  [/^There is no parameter "(.+)" in "(.+)", so the value given for it has no effect$/,'「$2」中没有参数「$1」，为其设定的数值不起作用'],[/^There is no parameter "(.+)" for the whole database, so the value given for it has no effect$/,'没有名为「$1」的全局参数，为其设定的数值不起作用'],
  [/^"(.+)" was saved from an incomplete result: ([^]*)$/,(_,a,b)=>'「'+a+'」保存自不完整的结果：'+b.split('; ').map(say).join('；')],[/^This loop needs more of its products than it makes, so no amount of production is enough: (.+)$/,'该循环对自身产品的需求超过其产量，无论生产多少都无法满足：$1'],[/^Flow "(.+)" has no usable conversion factor$/,'流「$1」没有可用的换算系数'],
  [/^A formula cannot be calculated, so the stored value is used: (.*)$/,'公式无法计算，已采用存储的数值：$1'],
  [/^Used as input and as output: (.+?)( and \d+ more)?\. openLCA may show the opposite sign for them$/,'$1 既作输入又作输出，openLCA 中其符号可能相反'],
  [/^(.+) was not found\. Install it, sign in, and check the path in Settings\.$/,'未找到 $1。请安装并登录，再到设置核对路径'],
  [/^The type of a flow in use cannot change$/,'使用中的流不能更改类型'],[/^An import cannot be undone.*$/,'导入无法撤销，请先用单独的数据库试导入'],
  [/^This object was changed again later\. .*$/,'该对象之后又有修改，请先撤销较晚的修改'],[/^Unknown parameter "(.+)"$/,'未知参数「$1」'],
  [/^Choose a unit that fits "(.+)"$/,'请为「$1」选择匹配的单位'],[/^This package uses the openLCA 1 format\..*$/,'该文件为 openLCA 1 格式，请用 openLCA 2 打开后重新导出 JSON-LD'],
  [/^No openLCA JSON-LD data was found.*$/,'文件中没有 openLCA JSON-LD 数据'],[/^No openLCA, ecoSpold, ILCD, SimaPro CSV or Excel process data was found in this file$/,'文件中没有 openLCA、ecoSpold、ILCD、SimaPro CSV 或 Excel 过程数据'],
  [/^"(.+)" is damaged or not complete$/,'「$1」已损坏或不完整'],[/^This backup holds no openLCA database.*$/,'该备份中没有可打开的 openLCA 数据库'],[/^This backup comes from a newer openLCA version.*$|^This package comes from a newer openLCA version.*$/,'该文件来自更新版本的 openLCA，本程序尚不能读取'],
  [/^This backup comes from an openLCA version that is too old to read$/,'该备份的 openLCA 版本过旧，无法读取'],[/^This database uses the openLCA library (.+?)\. Choose .*$/,'该数据库使用 openLCA 库 $1。请同时选择库文件（.zip）和数据库，以免缺少数据'],[/^The openLCA library (.+) is encrypted.*$/,'openLCA 库 $1 已加密，只能由 openLCA 读取'],[/^The openLCA library (.+) holds only total results.*$/,'openLCA 库 $1 只含过程的总结果，不含其输入'],[/^The openLCA library could not be written$/,'无法写出 openLCA 库'],
  [/^The openLCA library (.+) needs the library (.+)\. Choose the packages together$/,'openLCA 库 $1 需要库 $2，请同时选择这些文件'],[/^This package uses the openLCA library (.+), which is not among the chosen files\..*$/,'该文件使用 openLCA 库 $1，但所选文件中没有。其他版本的过程不同，不能替代'],
  [/^This package uses openLCA libraries.*$/,'该文件使用 openLCA 库，请同时选择库文件（.zip）'],
  [/^Open one openLCA backup at a time$/,'每次只能打开一个 openLCA 备份'],[/^Open the openLCA .* separately from the other files$/,'请将 openLCA 文件与其他文件分开打开'],
  [/^No process, flow or impact method could be read from these files(.*)$/,'未能从这些文件读取任何过程、流或评价方法$1'],[/^Not enough free disk space: about (\d+) GB is needed and (\d+) GB is free$/,'磁盘空间不足：约需 $1 GB，可用 $2 GB'],[/^There is not enough free disk space$/,'磁盘空间不足'],
  [/^This computer has too little free memory for this file$/,'可用内存不足，无法读取该文件'],[/^The file converter is missing\..*$/,'缺少文件转换组件，请重新安装 Cogito LCA'],[/^The file could not be read: (.*)$/,'无法读取文件：$1'],
  [/^Wait until the (import|current import or export) has finished$/,'请等待导入或导出完成'],[/^This database has no processes to export$/,'该数据库没有可导出的过程'],
  [/^Distributions with impossible values, which have no effect in a simulation\. "Check" lists them all\. For example: (.+)$/,'部分不确定性分布的数值无效，模拟时不起作用，可在「检查」中查看全部。例如：$1'],[/^No distribution in this system can be used\. Check the database to see what is wrong with them$/,'该系统的不确定性分布均无效，请检查数据库了解原因'],
  [/^The uncertainty of "(.+)" needs a number$/,'请填写「$1」不确定性的数值'],[/^The uncertainty of "(.+)" needs a positive geometric standard deviation$/,'「$1」的几何标准差必须为正数'],
  [/^The uncertainty of "(.+)" needs a standard deviation of 0 or more$/,'「$1」的标准差不能为负'],[/^The limits of the uncertainty of "(.+)" are in the wrong order$/,'「$1」的不确定性上下限顺序有误'],
  [/^(?:Unit|Parameter|Flow property|Impact category|Social indicator|Normalisation and weighting set) "(.+)" is listed twice$/,'「$1」重复列出'],[/^The data quality of (.+) does not fit "(.+)"$/,'$1 的数据质量评分与「$2」不符'],
  [/^The base uncertainty of "(.+)" must be 1 or more$/,'「$1」的基础不确定性不能小于 1'],[/^Choose a currency for the price of "(.+)"$/,'请为「$1」的价格选择货币'],[/^The price of "(.+)" needs a number$/,'请填写「$1」的价格'],
  [/^The time period of the process ends before it starts$/,'过程的结束日期早于开始日期'],[/^The conversion factor of the reference (property|unit) must be 1$/,'参考项的换算系数必须为 1'],
  [/^A removed flow property is still used by (.+)$/,'已移除的流属性仍被「$1」使用'],[/^A unit group needs one reference unit$/,'单位组需要一个参考单位'],[/^A unit needs a name$/,'请填写单位名称'],
  [/^The conversion factor(?: of "(.+)")? must be positive$/,'换算系数必须为正数：$1'],[/^Unit "(.+)" is still used by (.+)$/,'单位「$1」仍被「$2」使用'],[/^"(.+)" does not use this unit group$/,'「$1」不使用此单位组'],
  [/^The reference unit cannot change: "(.+)" converts (.+) into another quantity$/,'不能更改参考单位：「$1」在 $2 与其他量之间换算'],[/^The unit group of a flow property in use cannot change$/,'使用中的流属性不能更改单位组'],
  [/^UnitGroup \? is not in this database$/,'请选择单位组'],[/^The year needs a whole number$/,'年份必须为整数'],[/^The link must start with http.*$/,'链接必须以 http:// 或 https:// 开头'],[/^A location needs a code$/,'请填写地点代码'],[/^Another location has the code "(.+)"$/,'代码「$1」已用于其他地点'],
  [/^The latitude must lie between .*$/,'纬度必须在 -90 与 90 之间'],[/^The longitude must lie between .*$/,'经度必须在 -180 与 180 之间'],[/^A currency needs a code$/,'请填写货币代码'],[/^A data quality system needs an indicator$/,'数据质量体系需要至少一个指标'],[/^A data quality system needs scores$/,'数据质量体系需要评分等级'],
  [/^An indicator needs a name$/,'请填写指标名称'],[/^The uncertainty factors of "(.+)" must be 1 or more$/,'「$1」的不确定性系数不能小于 1'],[/^The number of indicators and scores of a system in use cannot change$/,'使用中的体系不能更改指标和等级的数量'],
  [/^Choose a unit of the activity variable$/,'请选择活动变量的单位'],[/^A normalisation and weighting set needs a name$/,'请填写归一化与加权集的名称'],[/^A normalisation factor cannot be 0$/,'归一化因子不能为 0'],[/^The factor of "(.+)" needs a number$/,'请填写「$1」的因子'],[/^The allocation factor of "(.+)" needs a number$/,'请填写「$1」的分配因子'],
  [/^This folder is empty$/,'该文件夹为空'],[/^A folder cannot move into itself$/,'文件夹不能移动到自身之内'],[/^The folder already has this name$/,'文件夹已是此名称'],[/^This folder holds (\d+) data sets\. .*$/,'该文件夹有 $1 个数据集，每次最多移动 5000 个'],
  [/^"(.+)" has no price$/,'「$1」没有价格'],[/^"(.+)" does not have this quantity$/,'「$1」没有这个量'],[/^The products add up to 0$/,'产品合计为 0'],
  [/^PubChem cannot be reached\..*$/,'无法连接 PubChem，请检查网络'],[/^PubChem knows no compound with this name$/,'PubChem 中没有该名称的化合物'],[/^This file is not a readable Excel workbook$/,'无法读取该 Excel 文件'],[/^This is an old Excel file\..*$/,'这是旧版 Excel 文件，请先另存为 .xlsx'],
  [/^This table has more than (\d+) rows$/,'表格超过 $1 行'],[/^This file is not a table$/,'该文件不是表格'],[/^This workbook is empty$/,'该工作簿为空'],[/^Choose a unit that fits (.+)$/,'请为 $1 选择匹配的单位'],
  [/^Process data sets in the file that could not be imported$/,'文件中未能导入的过程数据集'],
  [/^"(.+)" is left out on purpose: (.*)$/,'「$1」已有意排除：$2'],[/^This supply chain is too large to store\..*$/,'该供应链过大，无法存储，请在每次计算时自动选择供应过程'],[/^A link of this system is not complete$/,'该系统有不完整的链接'],
  [/^Give a reason for leaving out "(.+)"$/,'请填写排除「$1」的理由'],[/^A parameter set needs a name$/,'请填写参数集名称'],[/^An analysis group needs a name$/,'请填写分析组名称'],[/^A variant needs a name$/,'请填写方案名称'],
  [/^(?:Parameter set|Analysis group|Variant) "(.+)" is listed twice$/,'「$1」重复列出'],[/^Parameter "(.+?)"(?: of "(.+)")? needs a number$/,'请为参数「$1」填写数值'],[/^The amount of "(.+)" must be positive$/,'「$1」的数量必须为正'],
  [/^This project has no variant to calculate$/,'该项目没有可计算的方案'],[/^This project is empty$/,'该项目为空'],[/^This product system has no parameter set "(.+)"$/,'该产品系统没有参数集「$1」'],
  [/^Nothing to change$/,'没有需要更改的内容'],[/^The new flow is not in this database$/,'新流不在当前数据库中'],[/^The factor must be a number other than 0$/,'系数必须为非零数值'],[/^An elementary flow and a product cannot replace each other$/,'基本流与产品不能相互替换'],
  [/^The new flow is measured in another quantity\. Give a factor$/,'新流的计量方式不同，请填写系数'],[/^The unit of the new flow is not in this database$/,'新流的单位不在当前数据库中'],[/^Choose another supplier$/,'请选择其他供应过程'],[/^"(.+)" does not supply "(.+)"$/,'「$1」不供应「$2」'],
  [/^A parameter name holds letters.*$/,'参数名称只能包含字母、数字和 _，且以字母开头'],[/^A parameter named "(.+)" exists already$/,'已有名为「$1」的参数'],[/^"(.+)" has its own parameter named "(.+)"$/,'「$1」已有自己的参数「$2」'],
  [/^This file is not a flow mapping\..*$/,'该文件不是流映射文件。前三列应为旧流、新流和系数'],[/^This folder has no elementary flows$/,'该文件夹没有基本流'],[/^Choose the folders with your own processes$/,'请选择你自己的过程所在文件夹'],
  [/^These folders hold (\d+) processes\..*$/,'所选文件夹包含 $1 个过程。请只选择自己的过程，不要选择背景数据库'],[/^"(.+)" is measured in (.+) in this database, not in (.+)$/,'「$1」在当前数据库中以 $2 计量，而非 $3'],[/^This database has no method "(.+)"$/,'当前数据库没有评价方法「$1」'],
  [/^The database file is in use: (.+)$/,'数据库文件正被占用：$1'],[/^Database "(.+)" does not exist$/,'数据库「$1」不存在'],[/^Choose another database than the open one$/,'请选择当前打开的数据库以外的数据库'],
  [/^Choose who may connect$/,'请选择允许谁连接'],[/^Choose a port from 1024 to 65535$/,'请选择 1024 至 65535 之间的端口'],[/^Port (\d+) is already in use.*$/,'端口 $1 已被占用，可能由 openLCA 使用，请选择其他端口'],
  [/^Write a query first$/,'请先填写查询'],[/^This query is too long$/,'查询过长'],[/^Only queries that read are possible here.*$/,'此处只能执行读取查询：SELECT 或 WITH'],[/^Wait until the current query has finished, or stop it$/,'请等待当前查询完成，或先停止它'],
  [/^The query took longer than 5 minutes and was stopped$/,'查询超过 5 分钟，已停止'],[/^The query failed: (.*)$/,'查询失败：$1'],[/^SQL: (.*)$/,'SQL：$1'],[/^Stopped$/,'已停止'],
  [/^A script with this name already exists$/,'已有同名脚本'],[/^This script is too long$/,'脚本过长'],[/^Python 3 was not found on this computer\..*$/,'本机未找到 Python 3，请从 python.org 安装'],[/^Switch on the connection for scripts first$/,'请先开启脚本连接'],
  [/^Save the script first$/,'请先保存脚本'],[/^Wait until the current script has finished, or stop it$/,'请等待当前脚本完成，或先停止它'],
  [/^The list of flows cannot be fetched from GitHub: (.+)$/,'无法从 GitHub 获取流清单：$1'],[/^The list of flows is not complete\..*$/,'流清单不完整，请稍后再试'],
  [/^This file is not a flow sheet of HSC Sim\..*$/,'该文件不是 HSC Sim 流程图。新版 HSC Sim 可导出 openLCA 或 ecoSpold 文件，可像其他文件一样打开'],[/^This flow sheet has no streams$/,'该流程图没有物流'],[/^Choose the main product among the outputs$/,'请在输出中选择主产品'],
  [/^"(.+)" is not measured in (.+)$/,'「$1」不能以 $2 计量'],[/^Choose between 1 and 500 processes$/,'请选择 1 至 500 个过程'],
  [/^Give the address of the server, such as (.+)$/,'请输入服务器地址，例如 $1'],[/^The server cannot be reached\. .*$/,'无法连接服务器，请检查地址和网络'],[/^The server asks for a login, or your login may not read this$/,'服务器要求登录，或当前账号无权读取'],[/^The server did not answer the request \((\d+)\)$/,'服务器未响应请求（$1）'],
  [/^This address does not answer like a soda4LCA server$/,'该地址不是 soda4LCA 服务器'],[/^This data stock does not exist$/,'该数据集库不存在'],[/^A password is only sent to an address with https$/,'密码只会发送到 https 地址'],[/^The server did not accept this name and password$/,'服务器不接受该用户名和密码'],
  [/^Choose between 1 and 500 data sets$/,'请选择 1 至 500 个数据集'],[/^Too many data sets at once$/,'一次加载的数据集过多'],[/^The server sent no data set$/,'服务器未返回数据集'],[/^Choose a kind of data$/,'请选择数据类型'],
  [/^This file is not an openEPD declaration$/,'该文件不是 openEPD 声明'],[/^This declaration holds no results$/,'该声明没有结果'],[/^This declaration has no declared unit$/,'该声明没有声明单位'],[/^This declaration is already in the database$/,'该声明已在数据库中'],[/^"(.+)" has values in different units$/,'「$1」的数值单位不一致'],
  [/^The declared product needs a flow, an amount and a unit$/,'声明产品需要流、数量和单位'],[/^Two impact categories have the same openEPD indicator$/,'两个影响类别对应同一 openEPD 指标'],[/^No impact category has an openEPD indicator$/,'没有影响类别对应 openEPD 指标'],
  // Backups and damaged files
  [/^Database "(.+)" is damaged\. Its backups are under Database, Manage, Backups$/,'数据库「$1」已损坏，其备份位于「数据库」「管理」「备份」'],[/^Another program is using this database\. Close it there and try again$/,'其他程序正在使用此数据库，请关闭后重试'],[/^The database file cannot be written\. Check the rights of its folder$/,'无法写入数据库文件，请检查文件夹权限'],[/^The database file cannot be opened\. Check the rights of its folder$/,'无法打开数据库文件，请检查文件夹权限'],[/^The database file cannot be read or written\. Check the drive$/,'无法读写数据库文件，请检查磁盘'],
  [/^There is not enough free disk space\. Nothing was changed$/,'磁盘空间不足，未做任何修改'],[/^There is not enough free disk space for a backup$/,'磁盘空间不足，无法备份'],[/^This backup no longer exists$/,'该备份已不存在'],[/^Wait until the backup has finished$/,'请等待备份完成'],[/^The backup did not work: (.+)$/,'备份失败：$1'],[/^This database was made by a newer version of Cogito LCA\. Update the program to open it$/,'此数据库由更新版本的 Cogito LCA 创建，请更新程序后打开'],
  // System dynamics models
  [/^"([^"]+)" at ([-\d.e+]+): (.+)$/,(_,n,t,m)=>'「'+n+'」在时间 '+t+'：'+say(m)],[/^"([^"]+)": (.+)$/,(_,n,m)=>'「'+n+'」：'+say(m)],
  [/^There is no dimension "(.*)"$/,'没有维度「$1」'],[/^"(.*)" does not name one element of (.+)$/,'「$1」未指明 $2 的一个元素'],[/^There is no variable or function "(.*)"$/,'没有变量或函数「$1」'],[/^There is no variable "(.*)"$/,'没有变量「$1」'],[/^There is no function "(.*)"$/,'没有函数「$1」'],[/^There is no flow "(.*)"$/,'没有流量「$1」'],
  [/^These variables need each other: (.+)$/,'以下变量相互依赖：$1'],[/^The start of the simulation needs a number$/,'开始时间需要数值'],[/^The end of the simulation needs a number$/,'结束时间需要数值'],[/^The time step must be above 0$/,'时间步长必须大于 0'],[/^The simulation ends before it starts$/,'结束时间早于开始时间'],[/^This simulation has more than 200,000 time steps$/,'该模拟超过 200,000 个时间步'],
  [/^This model has no variables$/,'该模型没有变量'],[/^A variable needs a name$/,'变量需要名称'],[/^Variable "(.*)" is listed twice$/,'变量「$1」重复'],[/^An equation is missing$/,'缺少方程'],[/^"(.*)" is a word of the equation language$/,'「$1」是方程语言的保留字'],[/^The table needs pairs of numbers$/,'表格需要成对的数值'],[/^The x values of the table must rise$/,'表格的 x 值必须递增'],
  [/^The equation gives no number$/,'方程未得出数值'],[/^The equation gives an array with other dimensions$/,'方程得出的数组维度不符'],[/^An element of an array needs one number$/,'数组元素需要单个数值'],[/^A table needs a number$/,'表格需要数值'],[/^The dimensions of flow "(.*)" do not fit$/,'流量「$1」的维度不匹配'],[/^Variable "(.*)" is not a single number$/,'变量「$1」不是单个数值'],[/^This simulation gives more numbers than fit into memory\. Use longer time steps$/,'该模拟的数值超出内存容量，请使用更长的时间步长'],
  [/^ImpactMethod (.+) is not in this database$/,'评价方法 $1 不在当前数据库中'],[/^ProductSystem (.+) is not in this database$/,'产品系统 $1 不在当前数据库中'],[/^The amount of "(.*)" needs a number$/,'「$1」的数量需要数值'],[/^Choose an impact method or switch on costs, or the product systems are not calculated$/,'请选择评价方法或启用成本，否则不会计算产品系统'],
  [/^A dimension needs a name$/,'维度需要名称'],[/^Dimension "(.*)" is listed twice$/,'维度「$1」重复'],[/^Dimension "(.*)" needs elements$/,'维度「$1」需要元素'],[/^An element of "(.*)" is listed twice$/,'维度「$1」的元素重复'],[/^Dimension "(.*)" has no element (.+)$/,'维度「$1」没有元素 $2'],[/^An array has (\d+) dimensions, not (\d+)$/,'数组有 $1 个维度，而不是 $2 个'],[/^Unknown kind of variable$/,'未知的变量类型'],
  [/^A closing quote is missing$/,'缺少右引号'],[/^The end of a comment is missing$/,'注释没有结束'],[/^"(.*)" cannot stand here$/,'此处不能使用「$1」'],[/^The equation is not complete$/,'方程不完整'],[/^This equation is too long$/,'方程过长'],[/^The number of an element must be 1 or more$/,'元素序号必须不小于 1'],[/^Two arrays have different sizes: (.+) and (.+)$/,'两个数组大小不同：$1 与 $2'],
  [/^"?([^"]+)"? cannot use (nothing|a table|an array|[-\d.e+]+)(?: and (nothing|a table|an array|[-\d.e+]+))?$/,(_,w,a,b)=>'「'+say(w)+'」不能用于'+[a,b].filter(Boolean).map(say).join('和')],[/^nothing$/,'空值'],[/^a table$/i,'表格'],[/^an array$/,'数组'],[/^Division by zero$/,'除数为零'],[/^"(.*)" needs a number, not (.+)$/,(_,w,a)=>'「'+w+'」需要数值，而不是'+say(a)],[/^(\w+) needs a number above 0$/,'$1 需要大于 0 的数值'],[/^(\w+) needs a number of 0 or more$/,'$1 需要不小于 0 的数值'],[/^(\w+) needs a number from -1 to 1$/,'$1 需要 -1 到 1 之间的数值'],
  [/^The first limit of RANDOM must be below the second$/,'RANDOM 的下限必须小于上限'],[/^"(.*)" is not an array$/,'「$1」不是数组'],[/^INIT needs the name of one variable$/,'INIT 需要一个变量名称'],[/^(\w+) needs (at least )?(\d+) values?$/,(_,f,m,n)=>f+' 需要'+(m?'至少 ':' ')+n+' 个数值'],[/^This equation cannot be calculated$/,'无法计算该方程'],
  [/^No process of these product systems has costs$/,'这些产品系统的过程均无成本数据'],[/^A table has no ([xy]) values$/,'表格没有 $1 值'],[/^This file is not a system dynamics model in XMILE$/,'该文件不是 XMILE 格式的系统动力学模型'],[/^This file holds no model$/,'该文件不含模型'],[/^This file holds (\d+) models\. Only the first is read$/,'该文件含 $1 个模型，仅读取第一个'],[/^The file asks for the method (.+)\. Euler is used, as in openLCA$/,'文件指定的积分方法为 $1。与 openLCA 相同，此处使用 Euler 法'],[/^Elements of the kind "(.*)" are left out$/,'未读取类型为「$1」的元素'],[/^This file is not valid XML$/,'该文件不是有效的 XML'],
  [/^Parameter "(.*)" belongs to a process and is linked at a product system\. Its link is left out$/,'参数「$1」属于过程，应在产品系统中链接，此链接未使用'],[/^"(.*)" has no parameter "(.*)"\. Its link is left out$/,'「$1」没有参数「$2」，此链接未使用'],[/^No system uses parameter "(.*)"\. Its link is left out$/,'没有产品系统使用参数「$1」，此链接未使用'],[/^This model uses random numbers\. Each run gives other results$/,'该模型使用随机数，每次运行的结果不同'],[/^"(.*)" is not a finite number from (.+) on$/,'「$1」自 $2 起不是有限数值'],[/^This simulation is no longer in memory\. Run it again\.$/,'该模拟已不在内存中，请重新运行']
];
// Why a distribution cannot be used.
export const faultText=f=>({unknown:L('this kind of distribution is not known','未知的分布类型'),number:L('a number is missing','缺少数值'),geomSd:L('the geometric standard deviation must be positive','几何标准差必须为正数'),sd:L('the standard deviation must be 0 or more','标准差不能为负'),order:L('the limits are in the wrong order','上下限顺序有误')})[f.reason]||'';
export function say(message){
  if(ui.language!=='zh')return message;
  for(const [pattern,text] of zh)if(pattern.test(message))return message.replace(pattern,text);
  return message;
}
async function post(url,body,headers={}){
  let res;
  try{res=await fetch(url,{method:'POST',headers:{'X-Key':key,...headers},body});}catch{throw Error(L('The calculation service does not respond. Try again in a moment. If that does not help, restart Cogito LCA.','计算服务没有响应，请稍后重试。如仍无响应，请重新启动 Cogito LCA。'));}
  const data=await res.json();
  if(!res.ok)throw Object.assign(Error(say(data.error)),{signIn:data.signIn});
  return data;
}
export const call=(method,args={})=>post('/api/'+method,JSON.stringify(args));
export const sheet=file=>post('/sheet',file,{'X-Name':encodeURIComponent(file.name||'')});
export const attach=(id,file)=>post('/attach?id='+encodeURIComponent(id),file,{'X-Name':encodeURIComponent(file.name)});
export const openMap=file=>post('/map',file,{'X-Name':encodeURIComponent(file.name)});
export const attachedUrl=id=>'/attached?id='+encodeURIComponent(id)+'&key='+key;
export const send=(id,file)=>post('/file?id='+id,file,{'X-Name':encodeURIComponent(file.name)});
export function downloadJob(id){const a=E('a',{href:'/download?id='+id,download:''});document.body.append(a);a.click();a.remove();}

export function E(tag,props={},...children){
  const el=document.createElement(tag);
  if(typeof props==='string')props={class:props};
  for(const [k,v] of Object.entries(props)){
    if(v===undefined||v===null||v===false)continue;
    if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);
    else if(k in el&&!['list','style','role'].includes(k)&&!k.startsWith('aria'))el[k]=v;else el.setAttribute(k,v===true?'':v);
  }
  el.append(...children.flat().filter(c=>c!==undefined&&c!==null&&c!==false));
  return el;
}
const shapes={
  calculate:'M4 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM5.5 5h5M5.5 8.2h.01M8 8.2h.01M10.5 8.2h.01M5.5 11h.01M8 11h.01M10.5 11h.01',
  scenarios:'M3 13.5V8M8 13.5v-11M13 13.5V6',
  history:'M2.6 6.3A5.6 5.6 0 1 1 2.4 9M2.3 2.8v3.5h3.5M8 5v3.2l2.1 1.3',
  transfer:'M5 13V3.5M2.5 6 5 3.5 7.5 6M11 3v9.5M8.5 10l2.5 2.5 2.5-2.5',
  open:'M2 12.5v-9h4l1.5 2H14v7zM2 7.5h12',
  settings:'M2 5h5.5M11.5 5H14M2 11h2.5M8.5 11H14M11.5 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM8.5 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
  assistant:'M3 3h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H8l-3 2.5V11H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z',
  ProductSystem:'M2 3h4v3H2zM10 3h4v3h-4zM10 10h4v3h-4zM6 4.5h4M12 6v4',
  Project:'M2 3.5h5v9H2zM9 3.5h5v5H9zM9 11h5',
  Process:'M4.5 4h6v8h-6zM1.5 8h3M10.5 8h4M12.7 6.2 14.5 8l-1.8 1.8',
  Flow:'M8 2s4.5 4.6 4.5 7.5a4.5 4.5 0 0 1-9 0C3.5 6.6 8 2 8 2z',
  ImpactMethod:'M2.5 12a5.8 5.8 0 1 1 11 0M8 11l2.3-3.8',
  Parameter:'M1.5 8.5h2.7l2-5 3.3 9 2-4h3',
  ImpactCategory:'M3 13V7M6.5 13V4M10 13V9M13.5 13V6',
  FlowProperty:'M1.5 5.5h13v5h-13zM4.5 5.5V8M8 5.5v3M11.5 5.5V8',
  UnitGroup:'M8 2.5v11M3 13.5h10M3 4.5h10M3 4.5 1.5 9h3zM13 4.5 11.5 9h3z',
  Location:'M8 14s4.5-4 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 10 8 14 8 14zM8 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  Source:'M3 2.5h7.5L13 5v8.5H3zM5.5 7h5M5.5 10h5',
  Actor:'M8 8a2.7 2.7 0 1 0 0-5.4A2.7 2.7 0 0 0 8 8zM2.8 13.5a5.2 5.2 0 0 1 10.4 0',
  Currency:'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM10 5.8H7.3a1.3 1.3 0 0 0 0 2.4h1.4a1.3 1.3 0 0 1 0 2.4H6M8 4.5v7',
  DQSystem:'M2.5 2.5h11v11h-11zM2.5 6.2h11M2.5 9.8h11M6.2 2.5v11M9.8 2.5v11',
  Result:'M3 13.5V8.5M8 13.5v-11M13 13.5v-7',Epd:'M4 1.8h5.5L12.5 5v9.2H4zM6.3 9.3l1.4 1.5 2.6-3.1',
  SdModel:'M2 5.5h5v5H2zM9 8h5M12 6l2 2-2 2M4.5 5.5c0-3 6-3.5 7-.2',
  SocialIndicator:'M5.5 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM11 8a1.7 1.7 0 1 0 0-3.4A1.7 1.7 0 0 0 11 8zM1.8 13a3.7 3.7 0 0 1 7.4 0M10.5 10a3.2 3.2 0 0 1 3.7 3',
  tree:'M2.5 3h11v10h-11zM6.5 3v10M4 5.5h1M4 7.8h1',
  tools:'M2.5 3.5h11v9h-11zM5 6.5l2 1.75L5 10M8.5 10.5H11',
  database:'M13 4c0 1.1-2.2 2-5 2S3 5.1 3 4s2.2-2 5-2 5 .9 5 2zM3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2',
  search:'M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM10 10l3.5 3.5',
  plus:'M8 3.5v9M3.5 8h9',
  save:'M4 2.5h8v11L8 10.5l-4 3z',
  download:'M8 2.5V10M5 7.2 8 10l3-2.8M3 13.5h10',
  compare:'M3 5h10M10.3 2.5 12.9 5l-2.6 2.5M13 11H3M5.7 8.5 3.1 11l2.6 2.5',
  down:'m4.5 6.5 3.5 3.5 3.5-3.5',
  copy:'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  trash:'M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.7 9h6.6l.7-9',
  balance:'M8 2.5v11M5 13.5h6M2.5 5h11M2.5 5 1 9.5h3zM13.5 5 12 9.5h3z',
  optimise:'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  theme:'M13.5 9.5A6 6 0 0 1 6.5 2.5a6 6 0 1 0 7 7z',
  chevron:'m6.5 4.5 3.5 3.5-3.5 3.5',
  send:'M8 13V3.2M4 7.2l4-4 4 4',
  check:'m3.5 8.5 3 3 6-7',
  text:'M3 4h10M3 8h10M3 12h6'
};
export const svg=(tag,attributes={},...children)=>{const e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attributes))e.setAttribute(k,v);e.append(...children);return e;};
export const icon=name=>svg('svg',{viewBox:'0 0 16 16',class:'glyph','aria-hidden':'true'},svg('path',{d:shapes[name]}));
export const mark=(name,text)=>[icon(name),E('span',{},text)];
export const fill=(el,...c)=>{el.replaceChildren(...c.flat().filter(x=>x!==undefined&&x!==null&&x!==false));return el;};
export const button=(label,onclick,style='',props={})=>E('button',{type:'button',class:'btn '+style,onclick,...props},label);
export const field=(label,control,hint)=>E('label','field',E('span',{},label),control,hint&&E('small',{},hint));
export const select=(options,value,onchange,props={})=>{const s=E('select',{onchange,...props},options.map(([v,t])=>E('option',{value:v},t)));if(value!==undefined)s.value=value;return s;};
export function number(v,digits=5){
  if(v===null||v===undefined||!Number.isFinite(v))return '—';
  if(v===0)return '0';
  const a=Math.abs(v);
  return a>=1e6||a<1e-3?v.toExponential(digits-2).replace('-','−').replace('e+','e').replace('e-','e−'):Number(v.toPrecision(digits)).toLocaleString('en-US',{maximumFractionDigits:10}).replace('-','−');
}
export const percent=v=>Number.isFinite(v)?(v*100).toFixed(Math.abs(v)<.0995?1:0).replace('-','−')+'%':'—';
export function toast(text,action){
  document.querySelector('.toast')?.remove();
  const t=E('div',{class:'toast',role:'status'},E('span',{},text),action&&button(action.label,()=>{t.remove();action.run();},'small'));
  (document.querySelector('dialog[open]')||document.body).append(t);enter(t,{y:14,duration:240});
  let timer;const arm=()=>{timer=setTimeout(()=>leave(t,10),action?9000:4500);};
  t.onmouseenter=()=>clearTimeout(timer);t.onmouseleave=arm;arm();
}
// A short list of further actions under a button. Items: {label, icon, run, danger}. Arrow keys move, Escape and a click elsewhere close it.
export function menu(label,items,style=''){
  // A press on the button closes an open list by itself, so the click that follows must not open it again.
  const b=button([E('span',{},label),icon('down')],()=>{if(!pressed)show();pressed=false;},style,{'aria-haspopup':'menu','aria-expanded':'false',onpointerdown:()=>{pressed=!!list?.isConnected;}});let list,pressed=false;
  const show=()=>{
    list=E('div',{class:'menu',role:'menu',popover:'auto','aria-label':label},items.map(i=>E('button',{type:'button',role:'menuitem',class:i.danger?'danger':'',onclick:()=>{list.hidePopover();i.run();}},icon(i.icon),E('span',{},i.label))));
    const mine=list,rows=[...list.children];
    list.addEventListener('keydown',e=>{const at=rows.indexOf(document.activeElement),to=e.key==='ArrowDown'?at+1:e.key==='ArrowUp'?at-1:e.key==='Home'?0:e.key==='End'?-1:null;if(e.key==='Tab')mine.hidePopover();if(to===null)return;e.preventDefault();rows.at(to%rows.length).focus();});
    // The list stays at its button when the page moves underneath.
    const place=()=>{
      if(!b.isConnected)return mine.hidePopover();
      const r=b.getBoundingClientRect(),w=mine.offsetWidth,h=mine.offsetHeight;mine.style.left=Math.max(8,Math.min(r.right-w,innerWidth-w-8))+'px';mine.style.top=(r.bottom+6+h>innerHeight?Math.max(8,r.top-h-6):r.bottom+6)+'px';
    };
    list.addEventListener('toggle',e=>{if(e.newState!=='closed')return;removeEventListener('scroll',place,true);removeEventListener('resize',place);b.setAttribute('aria-expanded','false');mine.remove();});
    document.body.append(list);list.showPopover();b.setAttribute('aria-expanded','true');
    place();enter(list,{y:-4,duration:120});rows[0].focus({preventScroll:true});addEventListener('scroll',place,true);addEventListener('resize',place);
  };
  return b;
}
export const attempt=fn=>async(...a)=>{try{return await fn(...a);}catch(e){toast(e.message);}};
export function dialog(title,content,actions=[]){
  const d=E('dialog',{},E('header',{},E('h2',{},title),button('×',()=>d.close(),'icon',{'aria-label':L('Close','关闭')})),E('div','body',content),actions.length>0&&E('footer',{},actions));
  d.onclose=()=>setTimeout(()=>d.remove(),still()?0:200);document.body.append(d);d.showModal();return d;
}
export const ask=(title,text,yes)=>new Promise(resolve=>{
  const d=dialog(title,E('p',{},text),[button(L('Cancel','取消'),()=>d.close()),button(yes,()=>{resolve(true);d.close();},'primary')]);
  d.addEventListener('close',()=>resolve(false));
});
export function save(name,data,type='text/csv;charset=utf-8'){
  const a=E('a',{href:URL.createObjectURL(data instanceof Blob?data:new Blob(['\ufeff',data],{type})),download:name});
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
// An Excel file with one sheet.
export const excel=async(name,rows)=>{const {data}=await call('table.excel',{name,rows});save(name+'.xlsx',new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));};
// Text that a spreadsheet would run as a formula is kept as text.
export const csv=rows=>rows.map(r=>r.map(v=>{
  if(typeof v==='number')return String(v);
  let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;
  return /[",\n\r]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
}).join(',')).join('\r\n');
export const kinds={Project:['Projects','项目'],ProductSystem:['Product systems','产品系统'],Process:['Processes','过程'],Flow:['Flows','流'],ImpactMethod:['Impact methods','评价方法'],Parameter:['Global parameters','全局参数']};
// Data sets that processes, flows and methods refer to.
export const basics={ImpactCategory:['Impact categories','影响类别'],FlowProperty:['Flow properties','流属性'],UnitGroup:['Unit groups','单位组'],Location:['Locations','地点'],Source:['Sources','来源'],Actor:['Actors','人员与机构'],
  Currency:['Currencies','货币'],DQSystem:['Data quality systems','数据质量体系'],SocialIndicator:['Social indicators','社会指标'],Result:['Stored results','已保存的结果'],Epd:['EPDs','EPD'],
  SdModel:['System dynamics models','系统动力学模型']};
export const kindName=k=>two(kinds[k]||basics[k])||k;
export const flowTypes={PRODUCT_FLOW:['Product','产品'],WASTE_FLOW:['Waste','废物'],ELEMENTARY_FLOW:['Elementary','基本流']};
export const two=p=>p?L(...p):'';

export function picker(type,title,choose,{filter=()=>true,query='',rows:given,limit=400}={}){
  const list=E('div','pick-list'),input=E('input',{type:'search',placeholder:L('Search name, category or ID','按名称、分类或 ID 搜索'),value:query});
  const d=dialog(title,[input,list]);d.classList.add('picker');let timer,seq=0;
  const load=attempt(async()=>{
    const n=++seq,words=input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const rows=given?given.filter(r=>words.every(w=>[r.name,r.category,r.location,r.id].join(' ').toLowerCase().includes(w))).slice(0,limit):(await call('list',{type,query:input.value,limit})).filter(filter);
    if(n!==seq)return;
    list.replaceChildren(...rows.map(r=>E('button',{type:'button',class:'pick',onclick:()=>{d.close();choose(r);}},E('strong',{},r.name),E('small',{},[two(flowTypes[r.flowType]),r.unit,r.code,r.location,r.category,r.note].filter(Boolean).join(' · ')))),
      ...(rows.length?[]:[E('p','empty',L('Nothing found','没有找到'))]));
  });
  input.oninput=()=>{clearTimeout(timer);timer=setTimeout(load,150);};
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)list.querySelector('button')?.click();};
  load();input.focus();
}
