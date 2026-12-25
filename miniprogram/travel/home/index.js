const lib=require('../lib')
const featured=['changbai','museum','wall','fangchuan'].map(lib.byId).map(p=>({id:p.id,name:p.name,art:p.art,label:p.artLabel}))
Page({
 data:{entries:[{icon:'route',title:'路线推荐',page:'routes'},{icon:'headphones',title:'语音讲解',page:'listen'},{icon:'pass',title:'票务服务',page:'pass'},{icon:'shop',title:'文创导购',page:'shop'}],
   featured,photoOnly:false,photoTotal:lib.places.filter(p=>p.photoCount).length,
   cities:lib.cities,city:'全部',q:'',items:[],count:0},
 onShow(){this.list()},
 list(){
   const ids=lib.read().plan
   this.setData({count:ids.length,items:lib.filter(this.data.q,this.data.city).filter(p=>!this.data.photoOnly||p.photoCount).map(p=>({
    id:p.id,name:p.name,city:p.city,tag:p.tag,spot:p.spot,art:p.art,artLabel:p.artLabel,photoCount:p.photoCount,seconds:p.seconds,inPlan:ids.includes(p.id)
   }))})
 },
 search(e){this.setData({q:e.detail.value});this.list()},
 city(e){this.setData({city:e.currentTarget.dataset.v});this.list()},
 photos(){this.setData({photoOnly:!this.data.photoOnly});this.list()},
 reset(){this.setData({q:'',city:'全部',photoOnly:false});this.list()},
 nav(e){lib.go(e.currentTarget.dataset.page)},
 place(e){lib.go('place',{id:e.currentTarget.dataset.id})},
 listen(e){lib.go('listen',{id:e.currentTarget.dataset.id,play:1})},
 add(e){const id=e.currentTarget.dataset.id
   if(lib.read().plan.includes(id))return lib.go('plan')
   if(lib.add([id]))this.list()
 },
 gear(){return require('../../core/quick-list')(this,{scene:'tour'})}
})
