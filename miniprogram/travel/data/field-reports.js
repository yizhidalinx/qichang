'use strict'
// These photographs stay on the publisher's website. Only the article URLs are included.
const reports={
 guangdong:['人民网吉林频道','稻田里的观光小火车','http://jl.people.com.cn/n2/2023/0712/c349771-40490513.html','2023-07-12'],
 jindalai:['人民网吉林频道','村口大门与传统民居','http://jl.people.com.cn/n2/2022/0130/c349771-35119468.html','2022-01-30'],
 laolike:['新华网','老里克湖景区雪景','https://www.news.cn/politics/20240117/31302239cbf848b98660a6dbc59747b5/c.html','2024-01-17'],
 xiaowangqing:['中国吉林网','小汪清（马村）抗日游击根据地遗址','https://yanbian.cnjiwang.com/ztlm/ztnr/202104/3364826.html',''],
 dunhua:['吉林省地方志编纂委员会','寒葱岭东北抗联密营遗址踏查','https://dfz.jl.gov.cn/fzdt/201611/t20161102_5222628.html','2016-11-02'],
 antu:['中国吉林网','吉林魔界的冬景','https://zhuanti.cnjiwang.com/ztlypd/201610/2239394.html','2016-10-12']
}
module.exports=id=>{
 if(!Object.prototype.hasOwnProperty.call(reports,id))return null
 const [org,title,url,date]=reports[id]
 return {org,title,url,date,for:'现场图文 · 在原文中查看照片'}
}
