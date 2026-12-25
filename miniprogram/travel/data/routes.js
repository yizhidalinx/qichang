'use strict'
// 编选标题和提示，站点次序、分天和游览时长按下列公开线路保留。
const jl='吉林省文化和旅游厅'
const base='https://whhlyt.jl.gov.cn/ztzl/jlslyxlhxj/'
function source(title,url,date='2025-06-25',org=jl){return {org,title,url,date,for:'线路与站点顺序'}}
const yan=source('延吉区域旅游线路（1581–1610）',base+'gdxl/ybz/yjs/202506/t20250625_9264370.html')
const ice=source('吉兴玩雪 · 冰雪体验（0356–0385）',base+'jxwxssxxy/202505/t20250523_9238843.html','2025-05-23')
const wang=[
 source('汪清县旅游线路（1789–1816）',base+'gdxl/ybz/wqx/202506/t20250625_9264392.html'),
 source('吉林省旅游线路“焕新记”——延边篇（1581–1846）','https://www.sohu.com/a/910813986_121123804','','搜狐网转载')
]
function route(id,name,tag,excerpt,note,stops,ref){
 return {id,name,tag,excerpt,note,stops:stops.map(([id,day='',hours=''])=>({id,day,hours})),sources:[].concat(ref)}
}
module.exports=[
 route('yan','从早市到民俗园','市区','1593 · 民俗游','水上市场已迁址，请按景点详情里的新地址出发。游览时间不含交通和排队。',[
 ['water','',1.5],['market','',1.5],['folk','',3]],yan),
 route('culture','从馆藏看向街巷','市区','周末攻略 · 首日节选','先查看博物馆可预约的日期。原线路最后一站布尔哈通河夜景未收录。',[
 ['museum'],['market'],['wall']],source('48小时玩转延吉，这个周末之旅到“胃”了！','https://www.thepaper.cn/newsDetail_forward_30319274','2025-03-06','澎湃新闻 · 政务号')),
 route('frontier','珲春与图们两日游','边境','1606 · 两日景点顺序','原线从延吉出发，首日在珲春游览，次日经图们返延吉。仅游览开放区域，遵守现场拍摄规定。',[
 ['fangchuan',1,2],['hunchun',1,2],['tumen',2,1],['sun',2,2]],yan),
 route('longjing','明东村与琵岩山','乡村','1607 · 首日节选','原线首日从延吉前往龙井。看完村落再上山，出发前确认山上项目开放情况。',[
 ['mingdong',1,2],['piyan',1,3]],yan),
 route('village','龙井到和龙的村落','乡村','西部线 · 选取三站','保留原线次序。光东村与金达莱村之间的青龙村以及线路前后其他村落未收录。',[
 ['mingdong'],['guangdong'],['jindalai']],source('线路二 · 延边朝鲜族乡村民俗精品游（西部线）','https://zhuanti.mct.gov.cn/jl_detail/320.html','2021-05-14','文化和旅游部')),
 route('heritage','敦化山林与历史','人文','1679 · 前两站','从六鼎山到寒葱岭。原线最后一站亿洋美食街区未收录。',[
 ['liuding'],['dunhua']],source('敦化市旅游线路（1678–1711）',base+'gdxl/ybz/dhs/202506/t20250625_9264387.html')),
 route('snow','老里克湖到长白山','冰雪','0357 · 第 2 至 4 天节选','冬季线路每天选一站，省略吉林市和温泉等站点。北景区从池北区方向进入，请核实天气、预约及通行情况。',[
 ['laolike',2],['changbai',3],['antu',4]],ice),
 route('study','延吉与汪清研学','人文','1815 · 亲子研学两日游节选','选取原线三站，省略延边大学、恐龙博物馆、农乐舞展示馆和好记文化旅游度假区。请提前确认场馆预约。',[
 ['museum'],['folk'],['xiaowangqing']],wang),
 route('park','汪清到珲春自驾','山水','1804 · 自驾游首尾站','仅列原线路的起点和终点。中间还有百草沟镇美食街、磨盘山民俗村等五站，出行前请查看完整线路。',[
 ['mantianxing'],['hunchun']],wang),
 route('sunrise','从日光山看图们','边境','图们沿边自驾 · 前两站','取图们、石岘、凉水环线的开头两站，未收录其余站点。请在开放区域内按标识游览。',[
 ['sun'],['tumen']],source('图们市旅游线路（1648–1677）',base+'gdxl/ybz/tms/202506/t20250625_9264385.html'))
]
