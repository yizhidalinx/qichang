const api=require('../../core/campus')
const {go}=require('../../core/view')
const {stamp}=require('../campus-common')
const study=require('../../core/campus-study')
const roleLabels={admin:'学校管理员',org:'社团负责人',student:'学生'}
const statusLabels={none:'申请校园认证',pending:'校园认证审核中',rejected:'重新申请认证',approved:'校园已认证'}
Page({
 data:{ready:false,error:'',pending:false},
 onShow(){
   this._visible=true
   return this.refresh()
 },
 onHide(){this._visible=false;this._request=null;this.setData({pending:false})},
 onUnload(){this._visible=false;this._request=null},
 async onPullDownRefresh(){try{await this.refresh()}finally{wx.stopPullDownRefresh()}},
 async refresh(){
   if(this.data.pending)return
   const request={}
   this._request=request
   this.setData({pending:true,error:''})
   try{
     const v=await api.run()
     if(this._request!==request||this._visible===false)return
     const me=v.me
     const verified=me.status==='approved'
     const cloud=v.mode==='cloud'
     const manager=verified&&['org','admin'].includes(me.role)
     const own=v.signups.filter(s=>s.userId===me.id&&['approved','pending','checked'].includes(s.status)&&v.events.some(e=>e.id===s.eventId&&e.end>Date.now()))
     const loans=v.loans.filter(l=>l.userId===me.id&&['reserved','borrowed'].includes(l.status))
     const events=v.events.map((e,i)=>({id:e.id,title:e.title,place:e.place,date:stamp(e.start),start:e.start,free:e.capacity-e.joined,
        end:e.end,deadline:e.deadline,closed:e.closed,image:e.poster||'/assets/campus-event-'+i%4+'.png',category:e.category}))
       .filter(e=>!e.closed&&e.deadline>Date.now()&&e.free>0).sort((a,b)=>a.start-b.start).slice(0,3)
     const alerts=loans.map(l=>({time:l.status==='reserved'?l.expiresAt:l.dueAt,action:l.status==='reserved'?'取书':'还书',title:l.title})).sort((a,b)=>a.time-b.time)
     const next=alerts[0]
     const alert=next?(next.time<Date.now()?'已逾期':stamp(next.time)+' 前'+next.action)+' · '+next.title:''
     const role=verified?roleLabels[me.role]:statusLabels[me.status]
     const schedule=study.brief(v.schedules||[],Date.now())
     this.setData({ready:true,me,events,verified,role,manager,alert,cloud,schedule,status:statusLabels[me.status],books:v.books.filter(b=>b.active&&b.available>0).length,
       eventCount:v.events.filter(e=>!e.closed&&e.deadline>Date.now()&&e.capacity>e.joined).length,
       demo:!cloud&&v.demo,connection:cloud?'微信云开发':v.mode==='server'?'电脑联动':'单机演示',joined:own.length,loans:loans.length,
       review:v.users.filter(u=>u.status==='pending'||u.clubStatus==='pending').length})
   }catch(e){
     if(this._request===request)this.setData({ready:false,error:e.message||'校园服务暂时不可用，请重试'})
   }finally{
     if(this._request===request){this._request=null;this.setData({pending:false})}
   }
 },
 open(e){
   const {page,tab,id}=e.currentTarget.dataset
   go('/pages/campus-'+page+'/index'+(id?'?id='+encodeURIComponent(id):tab?'?tab='+tab:''))
 }
})
