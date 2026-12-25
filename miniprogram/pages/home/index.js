const store=require('../../core/store')
const {scenes}=require('../../core/catalog')
const {simple,go,notice}=require('../../core/view')
const startList=require('../../core/quick-list')
const campus=require('../../core/campus')
Page({
  data:{scenes,top:44,bar:44,ongoing:[],count:0,quick:[
    {id:'campus',scene:'campus',title:'校园生活',subtitle:'活动报名与图书借阅'},
    {id:'trip',scene:'life',title:'周末旅行',subtitle:'出发与返程防漏'}
  ]},
  onLoad(){
    const info=wx.getWindowInfo?wx.getWindowInfo():wx.getSystemInfoSync()
    const top=info.statusBarHeight||22, capsule=wx.getMenuButtonBoundingClientRect()
    this.setData({top,bar:capsule&&capsule.height?Math.max(40,(capsule.top-top)*2+capsule.height):44})
  },
  onShow(){
    this.setData({rehearsal:campus.isRehearsing()})
    try{
      const tasks=store.list().filter(t=>t.phase!=='done')
      this.setData({ongoing:tasks.slice(0,2).map(simple),count:tasks.length})
    }catch(error){
      this.setData({ongoing:[],count:0})
      notice(error.message||'读取任务失败，请重试')
    }
  },
  start(e){
    const d=e.currentTarget.dataset
    if(d.scene==='life'&&!d.tpl)return go('/life/home/index')
    if(d.scene==='tour')return go('/travel/home/index')
    if(d.scene==='campus'||d.tpl==='campus')return go('/pages/campus/index')
    if(d.scene==='public')return go('/pages/community/index')
    if(d.tpl)return startList(this,{template:d.tpl})
    if(d.scene)return startList(this,{scene:d.scene})
    return startList(this,{describe:true})
  },
  tasks(){wx.reLaunch({url:'/pages/tasks/index'})}
})
