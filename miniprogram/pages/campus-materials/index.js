const campus=require('../../core/campus')
const store=require('../../core/store')
const {simple}=require('../../core/view')
Page({
 data:{event:null,rows:[],error:''},
 onLoad(q){this.id=q.id},
 async onShow(){
  try{
    const v=await campus.run()
    const event=v.events.find(e=>e.id===this.id&&e.canManage)
    if(!event)throw Error('请使用活动主办方身份进入')
    const rows=store.list().filter(t=>t.campusOwner===v.actor&&t.campusEvent===event.id).map(simple)
    this.owner=v.actor
    this.setData({event:{title:event.title,place:event.place},rows,error:''})
  }catch(e){this.setData({event:null,rows:[],error:e.message})}
 },
 create(){
   if(this.data.event)return require('../../core/quick-list')(this,{event:{id:this.id,title:this.data.event.title,actor:this.owner}})
 }
})
