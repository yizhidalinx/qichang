'use strict'
const api=require('../../core/campus')
const {routes}=require('../../core/yanbian-lite')
const {stamp}=require('../campus-common')
const {go,notice}=require('../../core/view')
const roles=[{id:'student',name:'学生甲'},{id:'peer',name:'学生乙'},{id:'org',name:'主办方'},{id:'admin',name:'管理员'}]
const tabs=[{id:'grow',name:'成长记录'},{id:'feed',name:'关注动态'},{id:'groups',name:'我的队伍'}]
function summary(stats,events){
  if(!stats)return null
  const percent=r=>r.rate==null?'观察中':r.rate+'%'
  const rows=stats.events.map(r=>({...r,title:(events.find(e=>e.id===r.id)||{}).title||'校园活动'}))
  return {rows,followers:stats.followers,attendees:stats.attendees,repeat:stats.repeat,
    d1:percent(stats.retention.d1),d7:percent(stats.retention.d7),routes:stats.routes}
}
const params=o=>o.type==='route'?{routeId:o.id}:{eventId:o.id}
const destination=(type,id)=>type==='route'?'/travel/routes/index?route='+encodeURIComponent(id):
  '/pages/campus-events/index?id='+encodeURIComponent(id)+'&channel=feed'
const actions={
  passStart:['模拟开通 30 天月卡？','只对接下来获得的成长加速。本机演示，不收取费用。','已模拟开通'],
  passExpire:['让本张模拟月卡到期？','已获得的成长和等级会保留，新的记录按普通速度计算。','已模拟到期'],
  passRefund:['模拟本期月卡退款？','仅撤销本期额外成长，等级按余额重算。没有真实资金转入或转出。','已模拟退款']
}
Page({
  data:{tabs,tab:'grow',roles,busy:false,ready:false,error:'',focus:null,member:null,lab:false,canLab:false,
    teams:[],trips:[],feed:[],unread:0,recommendations:[],follows:[],actor:'',selected:''},
  onLoad(q){
    this.target=q.event?{type:'event',id:q.event}:q.route?{type:'route',id:q.route}:null
    this.setData({canLab:api.canRehearse(),lab:api.isRehearsing(),tab:this.target||q.tab==='feed'?'feed':q.tab==='groups'?'groups':'grow'})
  },
  onShow(){return this.load()},
  onUnload(){this.disposed=true},
  async onPullDownRefresh(){try{await this.load()}finally{wx.stopPullDownRefresh()}},
  async load(action='view',payload={},msg=''){
    if(this.data.busy)return false
    this.setData({busy:true,error:''})
    try{
      const view=await api.run(action,payload)
      if(this.disposed||this.data.lab!==api.isRehearsing())return false
      if(!view.membership||!view.ops){
        this.setData({ready:false,error:'当前服务尚未更新会员与组队功能。已有报名和借阅可照常使用。'})
        return false
      }
      this.render(view)
      if(action==='view')api.visit({},view)
      if(msg)notice(msg)
      return true
    }catch(e){
      if(!this.disposed){
        if(action==='view')this.setData({ready:false,error:e.message||'连接失败，请重试'})
        else notice(e.message||'未完成操作，请刷新')
      }
      return false
    }finally{if(!this.disposed)this.setData({busy:false})}
  },
  render(v){
    const m=v.membership
    const member={...m,progress:m.next?Math.min(100,Math.floor(100*(m.score-m.min)/(m.next-m.min))):100,
      until:m.pass?stamp(m.pass.end):'',history:m.history.map(i=>({...i,time:stamp(i.at),key:i.type+'-'+i.id}))}
    const {feed,follows,unread,recommendations,followedEventIds,followedRouteIds}=v.ops
    let focus=null
    if(this.target){
      const {type,id}=this.target
      const isRoute=type==='route'
      const source=(isRoute?routes:v.events).find(r=>r.id===id)
      if(source)focus={type,id,name:isRoute?source.name:source.organizer,followed:(isRoute?followedRouteIds:followedEventIds).includes(id)}
    }
    const teams=(v.teams||[]).map(t=>{
      const e=v.events.find(i=>i.id===t.eventId)
      return {id:t.eventId,name:e?e.title:'校园活动',detail:(t.leader?'队长':'队员')+' · '+t.checked+'/'+t.total+' 已签到'}
    })
    const trips=(v.trips||[]).map(t=>({id:t.id,name:t.name,detail:t.review?'已复盘':(t.solo?'个人':t.leader?'队长':'队员')+' · 本人已到 '+t.arrived.length+' 站'}))
    this.setData({ready:true,member,feed,follows,unread,recommendations,teams,trips,focus,actor:this.data.lab?v.actor:'',
      stats:summary(v.ops.stats,v.events),
      selected:(roles.find(i=>i.id===v.actor)||{}).name||'访客'})
  },
  retry(){return this.load()},
  tab(e){this.setData({tab:e.currentTarget.dataset.tab})},
  confirm(title,content,callback,allowLoading=false){
    if(this.data.busy&&!allowLoading)return
    wx.showModal({title,content,confirmText:'确认',success:r=>{if(r.confirm&&!this.disposed)return callback()}})
  },
  toggleLab(){
    const lab=this.data.lab
    this.confirm(lab?'退出本机演示？':'进入本机演示？',lab?'回到当前微信账号。演示进度在本机独立保存。':
      '只切换校园、会员和出行队伍。使用虚构人物和样本，不扣款、不发送微信提醒。原有本机账本和清单仍可访问。',()=>{
      try{
        api.setRehearsal(!lab)
        wx.reLaunch({url:'/pages/member/index',fail:()=>{api.setRehearsal(lab);notice('切换失败，请重试')}})
      }catch(e){notice(e.message)}
    },!lab&&!this.data.ready)
  },
  role(e){
    const actor=e.currentTarget.dataset.id
    if(!this.data.lab||actor===this.data.actor||!roles.some(r=>r.id===actor))return
    this.confirm('切换本机演示身份？','系统将关闭已打开的页面，避免混用不同角色的资料。',async()=>{
      if(await this.load('switchActor',{actor}))wx.reLaunch({url:'/pages/member/index'})
    })
  },
  pass(e){
    const key=e.currentTarget.dataset.key
    const row=actions[key]
    if(!Array.isArray(row)||!this.data.lab||!this.data.member)return
    const pass=this.data.member.pass
    this.confirm(row[0],row[1],()=>this.load(key,key==='passStart'?{lastId:pass?pass.id:''}:{id:pass&&pass.id},row[2]))
  },
  follow(e){
    const {index}=e.currentTarget.dataset
    const item=index==null?this.data.focus:this.data.follows[index]
    if(!item)return
    const follow=index==null&&!item.followed
    this.confirm(follow?'确认关注？':'取消关注？',item.name+(follow?' 的更新会显示在站内动态。微信提醒需另外授权。':' 的动态将从列表移除。'),
      ()=>this.load('opsFollow',{...params(item),follow},follow?'已关注':'已取关'))
  },
  readAll(){return this.load('opsRead',{all:true},'动态已读')},
  async open(e){
    const {type,id,index}=e.currentTarget.dataset
    if(this.data.busy||!id)return
    if(index!=null&&this.data.feed[index]&&!this.data.feed[index].read)await this.load('opsRead',{id})
    if(this.disposed)return
    if(type==='team')return go('/pages/teams/index?id='+encodeURIComponent(id))
    if(type==='trip')return go('/travel/group/index?trip='+encodeURIComponent(id))
    go(destination(type,id))
  },
  home(){wx.reLaunch({url:'/pages/home/index'})}
})
