'use strict'
const lib=require('../lib')
const campus=require('../../core/campus')
const {go}=require('../../core/view')
const {stamp}=require('../../pages/campus-common')
const routeBy=id=>lib.routes.find(r=>r.id===id)
const routes=lib.routes.map(r=>({id:r.id,name:r.name}))
function codeRoute(code){
  const match=/^YB-([A-Z]+)-[A-Z0-9]{10}$/.exec(code)
  return match&&routeBy(match[1].toLowerCase())
}
function summary(t){
  const route=routeBy(t.routeId)
  return {id:t.id,name:t.name,type:t.archived?'个人复盘':t.solo?'独自出行':t.leader?'队长':'队员',
    done:t.arrived.length,total:route.stops.length,routeId:t.routeId}
}

Page({
  data:{routes,busy:false,ready:false,error:'',rows:[],route:null,current:null,invite:'',note:'',
    stops:[],meet:null,markers:[],points:[],demo:false},
  onLoad(q={}){
    this.seen=new Set()
    this.focus=routeBy(q.route)
    this.tripId=q.trip||''
    if(q.invite){
      const invite=String(q.invite).trim().toUpperCase()
      const route=codeRoute(invite)
      if(route&&(!q.route||route.id===q.route)){
        this.focus=route
        this.setData({invite})
      }else lib.toast('邀请链接无效，请索取新口令')
    }
  },
  onShow(){return this.refresh()},
  async onPullDownRefresh(){
    try{await this.refresh()}finally{wx.stopPullDownRefresh()}
  },
  refresh(){return this.request('view')},
  async request(action,payload={},message=''){
    if(this.data.busy)return
    this.setData({busy:true,error:''})
    try{
      const view=await campus.run(action,payload)
      if(!Array.isArray(view.trips))throw Error('组队服务尚未更新。可先查看路线、地图和景点详情。')
      if(this.actor&&this.actor!==view.me.id){
        this.tripId=''
        this.seen.clear()
        this.setData({current:null,note:'',invite:''})
      }
      this.actor=view.me.id
      this.trips=view.trips.filter(t=>routeBy(t.routeId))
      this.setData({ready:true,rows:this.trips.map(summary),demo:!!view.demo})
      if(action==='tripCreate'||action==='tripJoin'){
        this.focus=routeBy(payload.routeId)
        this.tripId=''
        this.setData({invite:''})
      }else if(action==='tripLeave'||action==='tripClose'){
        this.tripId=''
        this.focus=null
      }
      let current=this.trips.find(t=>t.id===this.tripId)
      if(this.tripId&&!current){
        this.tripId=''
        this.focus=null
        lib.toast('行程已结束或你已退出')
      }
      if(current)this.focus=routeBy(current.routeId)
      else if(this.focus)current=this.trips.find(t=>t.routeId===this.focus.id&&!t.archived)
      if(current&&this.data.invite)lib.toast('已有该路线行程，请先查看')
      this.render(current,view,action==='tripJoin')
      if(message)lib.toast(message)
    }catch(e){
      if(action==='view'){
        this.trips=[]
        this.setData({ready:false,rows:[],current:null,note:''})
        this.render()
      }
      this.setData({error:e.message||'暂时无法同步，请重试'})
    }finally{this.setData({busy:false})}
  },
  render(current,initial,joined=false){
    const route=this.focus,previous=this.data.current
    if(current)this.tripId=current.id
    const note=current&&previous&&previous.id===current.id&&!current.review&&!current.archived?this.data.note:''
    if(!route)return this.setData({current:null,route:null,note:'',meet:null,markers:[],stops:[]})
    if(this.data.ready&&campus.visit&&!this.seen.has(route.id)){
      this.seen.add(route.id)
      campus.visit({routeId:route.id,channel:joined||this.data.invite?'team':'direct'},initial)
    }
    const members=current?current.members:[]
    const stops=route.stops.map(s=>{
      const p=lib.byId(s.id)
      return {id:s.id,day:s.day,name:p.name,geo:p.geo,where:p.geo?p.geo.name:p.address,
        done:!!current&&current.arrived.includes(s.id),count:members.filter(m=>m.arrived.includes(s.id)).length}
    })
    const chosen=current?current.meet:(this.data.meet||{}).id
    const meet=stops.find(p=>p.id===chosen)||stops[0]
    const pins=stops.filter(p=>p.geo)
    const markers=pins.map(p=>{
      const selected=p.id===meet.id&&this.data.ready&&(current?!current.solo&&!current.archived:!this.data.invite)
      const label=(selected?'集合 · ':'')+p.geo.name
      return {id:stops.indexOf(p)+1,latitude:p.geo.latitude,longitude:p.geo.longitude,
        iconPath:'/assets/yb/marker'+(selected?'-active':'')+'.png',width:selected?30:23,height:selected?38:29,
        callout:{content:label,display:selected?'ALWAYS':'BYCLICK',padding:6,fontSize:12,color:'#163e38',bgColor:'#ffffff',borderRadius:8}}
    })
    const patch={
      route:{id:route.id,name:route.name,note:route.note},routeIndex:lib.routes.indexOf(route),
      current:current||null,note,meet,meetIndex:stops.indexOf(meet),stops,markers,
      points:markers.map(m=>({latitude:m.latitude,longitude:m.longitude})),
      until:current&&current.invite?stamp(current.inviteUntil):'',
      end:current&&!current.archived?stamp(current.ends):'',
      allDone:!!current&&stops.every(s=>s.done)
    }
    if(current)patch.invite=''
    this.setData(patch)
  },
  select(e){
    if(this.data.busy)return
    const {id}=e.currentTarget.dataset
    const target=this.trips.find(t=>t.id===id)
    this.tripId=target?target.id:''
    this.focus=target?routeBy(target.routeId):lib.routes[Number(e.detail&&e.detail.value)]
    this.setData({invite:'',error:'',meet:null})
    this.render(target||this.trips.find(t=>this.focus&&t.routeId===this.focus.id&&!t.archived))
  },
  overview(){
    if(this.data.busy)return
    this.tripId=''
    this.focus=null
    this.setData({invite:'',error:''})
    this.render()
  },
  code(e){this.setData({invite:e.detail.value.replace(/\s/g,'').replace(/[－—–]/g,'-').toUpperCase()})},
  confirm(title,content,action,payload,message){
    if(this.data.busy||!this.data.ready)return
    const actor=this.actor
    wx.showModal({title,content,confirmColor:'#11695c',success:r=>{
      if(r.confirm&&this.actor===actor)return this.request(action,payload,message)
    }})
  },
  create(e){
    const {route,meet}=this.data,solo=e.currentTarget.dataset.mode==='solo'
    if(!route||!meet)return
    this.confirm(solo?'独自出行？':'创建队伍？',route.name+'。'+(solo?'只有本人可见进度。':
      '集合站为'+meet.where+'。加入的队友能看见彼此主动标记的到达站点。')+'行程保留 30 天。',
      'tripCreate',{routeId:route.id,meet:meet.id,solo},solo?'已开启个人行程':'已建队')
  },
  join(){
    const {invite}=this.data,route=codeRoute(invite)
    if(!route)return lib.toast('请填写完整的延边出行口令')
    this.confirm('加入「'+route.name+'」？','队内用编号区分成员。大家能看见彼此主动标记的到达站点，无需实时定位。退出后移除进度。',
      'tripJoin',{routeId:route.id,invite},'已加入队伍')
  },
  setMeet(e){
    if(this.data.busy)return
    const {stops,current,meet}=this.data
    const point=stops[Number(e.detail.value)]
    if(!point||meet.id===point.id)return
    if(!current){this.setData({meet:point});return this.render()}
    if(current.leader&&!current.solo)this.change('更换集合站？','更换为'+point.where+'。请通知其他人刷新队伍页。','tripMeet',{meet:point.id},'已更新集合站')
  },
  change(title,content,action,extra={},message=''){
    const trip=this.data.current
    if(trip&&!trip.archived)this.confirm(title,content,action,{tripId:trip.id,routeId:trip.routeId,...extra},message)
  },
  mark(e){
    const stop=this.data.stops.find(p=>p.id===e.currentTarget.dataset.id)
    const trip=this.data.current
    if(!trip||trip.review||!stop)return
    this.change(stop.done?'撤销本站到达？':'已到达本站？',stop.name+'。'+(trip.solo?'仅记录你的个人进度。':'队友刷新后可见你的进度。'),
      'tripMark',{stop:stop.id,arrived:!stop.done},stop.done?'已撤销':'已记录')
  },
  renew(){this.change('更新队伍口令？','旧口令和已发出的旧邀请将失效。','tripRenew',{},'已更新口令')},
  leave(){this.change('退出队伍？','未复盘的进度将清除。队长退出后由最早加入的队员接任，并更新口令。','tripLeave',{},'已退出')},
  close(){
    const trip=this.data.current
    if(trip)this.change(trip.solo?'结束个人行程？':'解散队伍？','所有未复盘的进度都会清除，已保存的个人复盘仍然保留。','tripClose',{},'行程已结束')
  },
  input(e){this.setData({note:e.detail.value})},
  review(){
    const note=this.data.note.trim()
    if(!note)return lib.toast('先写下旅途中印象最深的事')
    this.change('保存个人复盘？','仅本人可见。每条路线保留最新一篇，提交后锁定本次到达记录，同一路线只计一次成长。','tripReview',{note},'已保存复盘')
  },
  journal(){
    const {current}=this.data
    if(!current||!current.review)return
    wx.showModal({title:'带到助手起草游记？',content:'这段复盘仅用于本机起草，不会自动加入发送给 DeepSeek 的资料。',success:r=>{
      if(!r.confirm)return
      wx.navigateTo({url:'/pages/assistant/index?scene=tour&id='+encodeURIComponent(current.routeId)+'&mode=journal',
        success:res=>res.eventChannel.emit('tripJournal',{note:current.review}),
        fail:()=>lib.toast('请稍后再试')})
    }})
  },
  onShareAppMessage(e){
    const {route,current}=this.data
    const invite=!this.data.demo&&e&&e.from==='button'&&current&&current.leader&&current.invite&&current.inviteUntil>Date.now()?current.invite:''
    const path=invite?'/travel/group/index?route='+route.id+'&invite='+encodeURIComponent(invite):
      route?'/travel/routes/index?route='+route.id:'/travel/routes/index'
    return {title:(invite?'邀请你一起走 · ':'漫游延边 · ')+(route?route.name:'路线推荐'),path,imageUrl:'/assets/yb/city.jpg'}
  },
  copy(){if(this.data.current&&this.data.current.invite)lib.copy(this.data.current.invite)},
  place(e){lib.go('place',{id:e.currentTarget.dataset.id,route:this.data.route.id})},
  pin(e){
    const stop=this.data.stops[Number(e.detail&&e.detail.markerId||e.markerId)-1]
    if(stop&&stop.geo)lib.locate(lib.byId(stop.id))
  },
  locate(e){const p=lib.byId(e.currentTarget.dataset.id);if(p)lib.locate(p)},
  detail(){lib.go('routes',{route:this.focus&&this.focus.id})},
  member(){go('/pages/member/index?route='+encodeURIComponent(this.focus.id))}
})
