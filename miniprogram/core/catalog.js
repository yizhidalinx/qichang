// Original drafts generated via Gemini Neon, curated by hand. They run fully offline.
const templates = [
  {"id":"club","title":"社团路演","tagline":"路演清点装备并复位讲台","items":[{"name":"无线麦克风","qty":2,"group":"设备包","role":"gear"},{"name":"便携音箱","qty":1,"group":"设备包","role":"gear"},{"name":"数据线","qty":2,"group":"设备包","role":"gear"},{"name":"桌面立牌","qty":2,"group":"物料袋","role":"gear"},{"name":"投影遥控器","qty":1,"group":"讲台左侧","role":"site"}],"scene":"campus","stops":[]},
  {"id":"class","title":"班级活动","tagline":"活动清点道具并复位教室","items":[{"name":"翻页激光笔","qty":1,"group":"主讲袋","role":"gear"},{"name":"白板笔","qty":3,"group":"文具盒","role":"gear"},{"name":"剪刀","qty":1,"group":"文具盒","role":"gear"},{"name":"手机支架","qty":1,"group":"器材袋","role":"gear"},{"name":"空调遥控器","qty":1,"group":"讲台抽屉","role":"site"}],"scene":"campus","stops":[]},
  {"id":"trip","title":"周末旅行","tagline":"出行前分包清点必带物","items":[{"name":"证件卡包","qty":1,"group":"随身包","role":"gear"},{"name":"充电宝","qty":1,"group":"随身包","role":"gear"},{"name":"折叠晴雨伞","qty":1,"group":"随身包","role":"gear"},{"name":"洗漱收纳包","qty":1,"group":"行李箱","role":"gear"},{"name":"折叠拖鞋","qty":1,"group":"行李箱","role":"gear"}],"scene":"life","stops":[]},
  {"id":"kit","title":"数码套装","tagline":"出门前分袋清点数码件","items":[{"name":"笔记本电脑","qty":1,"group":"电脑包","role":"gear"},{"name":"无线鼠标","qty":1,"group":"电脑包","role":"gear"},{"name":"快充充电头","qty":1,"group":"配件袋","role":"gear"},{"name":"快充数据线","qty":2,"group":"配件袋","role":"gear"},{"name":"扩展坞","qty":1,"group":"配件袋","role":"gear"}],"scene":"life","stops":[]},
  {"id":"camp","title":"周末露营","tagline":"露营按点位清点收齐装备","items":[{"name":"折叠露营椅","qty":2,"group":"天幕营位","role":"gear"},{"name":"营地露营灯","qty":2,"group":"天幕营位","role":"gear"},{"name":"防潮野餐垫","qty":1,"group":"天幕营位","role":"gear"},{"name":"金属露营杯","qty":2,"group":"野餐桌区","role":"gear"},{"name":"保温水壶","qty":1,"group":"野餐桌区","role":"gear"}],"scene":"tour","stops":["营地集合","装备收拢","离营检查"]},
  {"id":"tour","title":"城市研学","tagline":"研学按站点清点随行器材","items":[{"name":"无线讲解器","qty":1,"group":"集合出发点","role":"gear"},{"name":"导览折页夹","qty":1,"group":"集合出发点","role":"gear"},{"name":"手写采访本","qty":1,"group":"展馆研学站","role":"gear"},{"name":"卡片相机","qty":1,"group":"户外采风点","role":"gear"},{"name":"手持自拍杆","qty":1,"group":"户外采风点","role":"gear"}],"scene":"tour","stops":["集合出发","展馆研学","户外采风"]},
  {"id":"aid","title":"志愿服务","tagline":"清点志愿发放物资与工具","items":[{"name":"瓶装水","qty":6,"group":"补给分发区","role":"supply"},{"name":"一次性雨衣","qty":4,"group":"补给分发区","role":"supply"},{"name":"便携湿巾","qty":6,"group":"便民服务台","role":"supply"},{"name":"便携纸巾","qty":2,"group":"便民服务台","role":"supply"},{"name":"手持扩音器","qty":1,"group":"执勤工具区","role":"gear"}],"scene":"public","stops":[]},
  {"id":"fair","title":"公益集市","tagline":"出摊核对义卖物料与工具","items":[{"name":"手绘明信片","qty":10,"group":"义卖展示台","role":"supply"},{"name":"公益帆布袋","qty":6,"group":"义卖展示台","role":"supply"},{"name":"纪念徽章","qty":8,"group":"义卖展示台","role":"supply"},{"name":"牛皮手提袋","qty":10,"group":"打包物料区","role":"supply"},{"name":"便携计算器","qty":1,"group":"摊位工具箱","role":"gear"}],"scene":"public","stops":[]}
]
const scenes = [
  {id:'campus',name:'校园生活',short:'校园',hint:'借还登记 · 场地复位',accent:'#3659ed',tint:'#eef2ff',label:'地点与安排',placeholder:'例如 教学楼 201，周五下午社团活动'},
  {id:'life',name:'数字生活',short:'生活',hint:'分包收纳 · 返程防漏',accent:'#de7227',tint:'#fff3e7',label:'出行计划',placeholder:'例如 3 天 2 晚，带电脑出差'},
  {id:'tour',name:'文旅服务',short:'文旅',hint:'行程站点 · 装备检查',accent:'#09816d',tint:'#e5f8f3',label:'路线与集合点',placeholder:'例如 从校门出发，参观科技馆'},
  {id:'public',name:'公共服务',short:'公益',hint:'物资发放 · 余量核查',accent:'#ce4863',tint:'#fff0f2',label:'服务点位',placeholder:'例如 社区广场志愿服务台'}
]
const phases={prepare:'准备中',active:'进行中',done:'已完成'}
function meta(id){return scenes.find(s=>s.id===id)||scenes[0]}
function pick(id){return templates.find(t=>t.id===id)}
function clone(v){return JSON.parse(JSON.stringify(v))}
function stamp(at){const d=new Date(at);return (d.getMonth()+1)+'月'+d.getDate()+'日 '+('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2)}
function suggest(text){
  const key=(text||'').trim()
  if(/出差|乘机|赶飞机/.test(key)&&!/专门收纳|数码套装/.test(key))return 'trip'
  if(/上课|下课|开班会/.test(key)&&!/社团|路演/.test(key))return 'class'
  const matched=require('./intent')(key)
  if(matched)return matched
  const match=[['kit',/数码|相机|摄影|电脑|电子设备|耳机/],['camp',/营地|露营|野营|野餐/],['tour',/研学|参观|景区|博物|导览|游学|跟团/],['aid',/志愿|公益活动|社区|义工|补给/],['fair',/义卖|市集|集市|摆摊/],['class',/班会|班级|教室|讲座|考试|课堂/],['club',/社团|路演|活动|比赛|汇演|校园/],['trip',/旅行|出差|出行|天游|搬家|行李|旅游|假期/]].find(row=>row[1].test(key))
  return match?match[0]:''
}
module.exports={scenes,templates,phases,meta,pick,clone,stamp,suggest}
