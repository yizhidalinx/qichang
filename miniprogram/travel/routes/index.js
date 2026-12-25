const lib=require('../lib')
const campus=require('../../core/campus')
const {go}=require('../../core/view')
Page({
 data:{tags:['全部',...new Set(lib.routes.map(r=>r.tag))],tag:'全部',rows:[],opened:'',count:0},
 onLoad(q){
  this.focus=lib.routes.find(r=>r.id===q.route)
  this.setData({opened:this.focus?this.focus.id:''})
  this.seen=new Set()
  this.visit(this.data.opened)
 },
 onShow(){this.list()},
 list(keepOrder=false){
  const ids=lib.read().plan
  const rows=lib.routes.filter(r=>this.data.tag==='全部'||r.tag===this.data.tag).map(r=>{
    const stops=r.stops.map(s=>{
     const p=lib.byId(s.id)
     return {...s,name:p.name,spot:p.spot,city:p.id==='changbai'?'池北区':p.city,art:p.art}
    })
    const match=stops.filter(p=>ids.includes(p.id)).length
    const cover=lib.byId((stops.find(s=>s.id!=='water'&&lib.byId(s.id).photoCount)||stops[0]).id)
    return {...r,stops,match,preview:stops.map(p=>p.name).join(' → '),cover:cover.art,coverLabel:cover.name+' · '+cover.artLabel}
  })
  // Re-rank on entry, not under the visitor's finger after tapping "加入".
  if(keepOrder){
    const order=this.data.rows.map(r=>r.id)
    rows.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id))
  }else rows.sort((a,b)=>Number(b.id===(this.focus||{}).id)-Number(a.id===(this.focus||{}).id)||b.match-a.match)
  this.setData({rows,count:ids.length,opened:rows.some(r=>r.id===this.data.opened)?this.data.opened:''})
 },
 choose(e){this.focus=null;this.setData({tag:e.currentTarget.dataset.tag,opened:''});this.list()},
 visit(id){
   if(!id||this.seen.has(id)||!campus.visit)return
   this.seen.add(id)
   campus.visit({routeId:id,channel:'direct'})
 },
 expand(e){
   const id=e.currentTarget.dataset.id
   this.setData({opened:this.data.opened===id?'':id})
   this.visit(this.data.opened)
 },
 group(e){lib.go('group',{route:e.currentTarget.dataset.id})},
 follow(e){go('/pages/member/index?route='+encodeURIComponent(e.currentTarget.dataset.id))},
 append(e){
   const row=this.data.rows.find(r=>r.id===e.currentTarget.dataset.id)
   if(row.match===row.stops.length)return this.plan()
   if(lib.add(row.stops.map(p=>p.id)))this.list(true)
 },
 place(e){lib.go('place',{id:e.currentTarget.dataset.id,route:this.data.opened})},
 copy(e){lib.copy(e.currentTarget.dataset.value)},
 plan(){lib.go('plan')}
})
