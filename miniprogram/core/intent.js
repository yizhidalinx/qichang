'use strict'
// Nearest-neighbour intent classifier. Sparse character n-grams keep inference local.
const corpus=require('./samples')
const anchors={
  club:'社团 招新 路演 答辩 宣讲 迎新 文艺汇演 比赛 演讲',
  class:'班级 课堂 班会 教室 团日活动 班委 联欢 运动会',
  trip:'出差 旅行 旅游 旅途 出行 行李 搬家 出国 酒店 返程 高铁 机场',
  kit:'数码 摄影 相机 电脑 配件 充电器 耳机 无人机 笔记本 拍摄',
  camp:'露营 露天营地 野餐 扎营 天幕 帐篷 营地',
  tour:'文旅 导游 研学 讲解员 游学 参观 带队 景区 领队 导览 展馆 博物馆',
  aid:'志愿 义工 公益活动 社区 帮扶 发放 救助 物资点',
  fair:'义卖 公益集市 爱心集市 公益市集 市集 义捐 摆摊 捐赠'
}
function grams(str) {
  const bag=Object.create(null)
  const words=String(str).toLowerCase().match(/[a-z\u4e00-\u9fff]+/g)||[]
  for(const s of words)for(let n=1;n<=3;n++){
    for(let i=0;i+n<=s.length;i++){
      const k=s.slice(i,i+n)
      bag[k]=(bag[k]||0)+1
    }
  }
  return bag
}
function build(){
 const rows=[],df=Object.create(null)
 for(const id of Object.keys(corpus)){
   const texts=corpus[id].concat(anchors[id].split(' '))
   texts.forEach(text=>{
     const bag=grams(text)
     rows.push({id,bag})
     Object.keys(bag).forEach(k=>{df[k]=(df[k]||0)+1})
   })
 }
 function vector(bag){
   const v=Object.create(null)
   let sum=0
   for(const k of Object.keys(bag)){
     if(!df[k])continue
     const w=(1+Math.log(bag[k]))*(1+Math.log((rows.length+1)/(1+df[k])))*[0,.22,1,1.2][k.length]
     sum+=w*w
     v[k]=w
   }
   for(const k of Object.keys(v))v[k]/=Math.sqrt(sum)
   return v
 }
 rows.forEach(row=>{row.v=vector(row.bag);delete row.bag})
 return text=>{
   const query=vector(grams(text)),keys=Object.keys(query)
   if(!keys.some(k=>k.length>1))return ''
   const scores={}
   for(const {id,v} of rows){
     let dot=0
     for(const k of keys)dot+=query[k]*(v[k]||0)
     if(!scores[id])scores[id]=[]
     scores[id].push(dot)
   }
   const ranked=Object.keys(scores).map(id=>{
     const top=scores[id].sort((a,b)=>b-a)
     return {id,value:top[0]+.4*top[1]+.25*top[2]}
   }).sort((a,b)=>b.value-a.value)
   // For mixed intents prefer a specific activity over incidental equipment.
   const special=ranked.find(x=>['club','class','camp','tour','aid','fair','trip'].includes(x.id)&&x.value>=.78*ranked[0].value)
   return ranked[0].value<.2?'':(special||ranked[0]).id
 }
}
let classifier
module.exports=function classify(text){if(!classifier)classifier=build();return classifier(text)}
