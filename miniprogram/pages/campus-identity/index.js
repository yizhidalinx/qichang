const api=require('../../core/campus')
const {go}=require('../../core/view')
const config=require('../../core/campus-config')
const options=[{id:'student',name:'学生'},{id:'guest',name:'新用户'},{id:'org',name:'社团负责人'},{id:'admin',name:'学校管理员'}]
const labels={none:'未提交',pending:'待审核',approved:'已认证',rejected:'未通过'}
const roles={admin:'学校管理员',org:'社团负责人',student:'学生'}
const fields=['school','name','number','club']
Page({
 data:{options,me:{},error:'',loading:false,ready:false,demo:false,role:'',school:'',name:'',number:'',club:'',applications:[],pairCode:'',pairSeconds:0,expired:false},
 onShow(){
   this._visible=true
   if(wx.hideShareMenu)wx.hideShareMenu()
   return this.load()
 },
 onHide(){
   this._visible=false
   this._request=null
   this.clearCode()
   this.setData({loading:false})
 },
 onUnload(){
   this._visible=false
   this._request=null
   this.clearCode()
 },
 async onPullDownRefresh(){try{await this.load()}finally{wx.stopPullDownRefresh()}},
 clearCode(expired=false){
   clearTimeout(this._timer)
   this._timer=null
   this._expiry=0
   this.setData({pairCode:'',pairSeconds:0,expired:expired===true})
 },
 countDown(){
   clearTimeout(this._timer)
   const remaining=this._expiry-Date.now()
   if(remaining<=0||this._visible===false)return this.clearCode(remaining<=0)
   this.setData({pairSeconds:Math.ceil(remaining/1000)})
   this._timer=setTimeout(()=>this.countDown(),Math.min(1000,remaining))
 },
 async load(action='view',args={},message=''){
  if(this.data.loading||this._visible===false)return
  const request={started:Date.now()}
  this._request=request
  if(this.data.pairCode||this.data.expired)this.clearCode()
  this.setData({loading:true,error:''})
  try{
   const v=await api.run(action,args)
   if(this._request!==request)return
   const me=v.me
   const verified=me.status==='approved'
   const admin=verified&&me.role==='admin'
   const manager=verified&&(admin||me.role==='org')
   const cloud=v.mode==='cloud'
   const demo=!cloud&&v.demo===true
   const applications=[]
   if(admin)v.users.forEach(u=>{
     if(u.status==='pending')applications.push({...u,key:u.id+'-s',type:'verify'})
     if(u.clubStatus==='pending')applications.push({...u,key:u.id+'-c',type:'verifyClub'})
   })
   const sameIdentity=this.data.me.id===me.id&&this.data.mode===v.mode
   if(!sameIdentity||!this._edited)this._edited={}
   const form={}
   for(const key of fields){
     const submitted=(action==='profile'||action==='applyClub')&&args[key]===this.data[key]
     const approved=key==='club'?me.clubStatus==='approved':verified
     if(submitted||approved)delete this._edited[key]
     if(!this._edited[key])form[key]=me[key]||''
   }
   this.setData({...form,me,admin,mode:v.mode,demo,cloud,role:verified?roles[me.role]:demo?'演示访客':'微信用户',
     onComputer:demo&&config.demo&&api.devtools(),manager,applications,ready:true,canLocal:false,
     status:labels[me.status],clubStatus:labels[me.clubStatus]})
   if(action==='pairCode'&&sameIdentity&&manager&&!demo){
     if(typeof v.pairCode!=='string'||!/^[A-Z0-9]{10}$/.test(v.pairCode))throw new Error('配对码生成失败，请重试')
     const limit=request.started+120000
     this._expiry=Number.isFinite(v.pairExpiresAt)?Math.min(limit,v.pairExpiresAt):limit
     if(this._expiry<=Date.now())return this.clearCode(true)
     this.setData({pairCode:v.pairCode})
     this.countDown()
   }
   if(message)api.toast(message)
  }catch(e){
    if(this._request!==request)return
    if(action==='view')this.setData({ready:false,error:e.message||'校园服务暂时不可用，请重试',
      canLocal:config.demo===true&&!config.cloudEnv&&this.data.demo&&this.data.mode==='server'})
    else api.toast(e)
  }finally{
    if(this._request===request){this._request=null;this.setData({loading:false})}
  }
 },
 field(e){
   const key=e.currentTarget.dataset.key
   if(!fields.includes(key))return
   if(!this._edited)this._edited={}
   this._edited[key]=true
   this.setData({[key]:e.detail.value})
 },
 submit(){
   const {school,name,number}=this.data
   if(!school.trim()||!name.trim()||!number.trim())return api.toast('请填写学校、姓名和学号')
   wx.showModal({title:'提交身份认证',content:'学校管理员将看到学校、姓名和学号，用于审核报名和借阅资格。'+(this.data.demo?'演示请使用虚构信息。':''),confirmText:'提交',success:r=>{if(r.confirm)this.load('profile',{school,name,number},'已提交认证')}})
 },
 club(){this.load('applyClub',{club:this.data.club},'已提交负责人申请')},
 review(e){
   const {key,approve}=e.currentTarget.dataset
   const row=this.data.applications.find(x=>x.key===key)
   if(!row)return
   const applicationRevision=(row.type==='verifyClub'?row.clubRevision:row.profileRevision)||0
   wx.showModal({title:(approve?'通过':'驳回')+'申请？',content:row.name+' · '+(row.type==='verifyClub'?row.club:row.school+' '+row.number),success:r=>{
    if(r.confirm)this.load(row.type,{userId:row.id,approve,applicationRevision},'已处理')
   }})
 },
 switchRole(e){if(this.data.demo)return this.load('switchActor',{actor:e.currentTarget.dataset.actor},'已切换演示身份')},
 async switchMode(e){
   if(!this.data.demo&&!this.data.canLocal)return
   try{await api.changeMode(e.currentTarget.dataset.mode);await this.load()}catch(err){api.toast(err)}
 },
 retry(){return this.load()},
 pairing(){
   if(!this.data.ready||!this.data.manager||this.data.demo||this.data.pairCode)return
   return this.load('pairCode')
 },
 manage(e){go('/pages/campus-'+e.currentTarget.dataset.page+'/index?tab=manage')}
})
