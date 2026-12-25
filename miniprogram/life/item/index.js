const lib=require('../lib')
const fields={
 task:{label:'待办',hint:'例如 取快递',when:'计划日期',action:'完成本次',done:'已完成',lead:0},
 bill:{label:'账单',hint:'例如 视频会员',when:'缴费日期',action:'已缴，去记账',done:'已缴费',lead:1},
 expiry:{label:'物品',hint:'例如 牛奶',when:'到期日期',action:'标记已处理',done:'已处理',lead:3}
}
const cycles=Object.keys(lib.repeats)
const categories=lib.categories.out
const leadText=Array.from({length:366},(_,i)=>i?'提前 '+i+' 天':'当天')
function asForm(row){
 return {...row,amount:row.kind==='bill'?lib.yuan(row.amount):''}
}
function calendarEvent(row){
 const date=lib.dateObj(row.date)
 const [h,m]=(row.time||'09:00').split(':').map(Number)
 date.setHours(h,m,0,0)
 if(date.getHours()!==h||date.getMinutes()!==m)throw Error('该时刻在当前时区不存在，请重新选时')
 const now=Date.now(),startTime=date.getTime()/1000
 if(date.getTime()<=now)throw Error(row.time?'开始时间已过，请重新选时':'默认 09:00 已过，请指定未来时间')
 const alarm=new Date(date.getTime())
 alarm.setDate(date.getDate()-row.lead)
 const alarmOffset=alarm.getTime()>now?(date.getTime()-alarm.getTime())/1000:0
 return {title:row.title,startTime,endTime:startTime+1800,alarm:true,alarmOffset}
}
function preview(form){
 const {kind,date,time,lead,done,repeat,anchor}=form
 const summary=date?lib.describe(form):null
 const next=date&&repeat!=='none'?lib.nextDay({date,repeat,anchor}):''
 const late={task:'已超时',bill:'已逾期',expiry:'已到期'}
 return {when:done?fields[kind].done:!date?'待选日期':summary.late?late[kind]:summary.due,dateValue:date||lib.today(),
  highlight:date?lib.addDays(date,-lead):'',next,
  categoryIndex:categories.indexOf(form.category),repeatIndex:cycles.indexOf(repeat),
  calendarTime:time||'09:00'}
}
Page({
 data:{ready:false,dirty:false,draft:false,form:{},categories,calendarTip:'',settings:false,
  repeatText:cycles.map(key=>lib.repeats[key]),leadText,adding:false,added:false,
  durations:['天','个月','年'],span:'',unit:0,showCalc:false},
 onLoad(options={}){
  lib.guard(()=>{
   const draft=lib.consume('item')
   if(options.id)return this.showSaved(lib.get(lib.read().items,options.id))
   const kind=(draft&&draft.kind)||options.kind||'task'
   if(!Object.keys(fields).includes(kind))throw Error('请从生活管家选择事项')
   const form={kind,title:'',date:kind==='task'?lib.today():'',time:'',amount:'',
    category:'其他',note:'',repeat:'none',lead:fields[kind].lead,...draft}
   if(kind==='expiry')form.repeat='none'
   if(!categories.includes(form.category))form.category='其他'
   const purchaseDate=draft&&draft.purchaseDate
   this.setData({ready:true,form,draft:!!draft,config:fields[kind],label:lib.labels[kind],
    start:purchaseDate||lib.today(),showCalc:!!purchaseDate,...preview(form)})
   wx.setNavigationBarTitle({title:'添加'+fields[kind].label})
  })
 },
 onShow(){lib.guard(()=>{
  const {form,dirty,ready}=this.data
  if(!ready||dirty)return
  if(form.id){
   const row=lib.read().items.find(i=>i.id===form.id)
   if(!row)return this.setData({ready:false})
   if(row.rev!==form.rev)return this.showSaved(row)
   if(!this.data.added&&lib.calendarAdded(row))this.setData({added:true})
  }
  this.setData(preview(form))
 })},
 showSaved(row){
  this.saved=asForm(row)
  this.setData({form:this.saved,dirty:false,ready:true,draft:false,added:lib.calendarAdded(row),showCalc:false,
   calendarTip:'',settings:false,
   start:lib.today(),span:'',unit:0,
   config:fields[row.kind],label:lib.labels[row.kind],...preview(this.saved)})
  wx.setNavigationBarTitle({title:fields[row.kind].label+'详情'})
 },
 change(e){
  const key=e.currentTarget.dataset.field
  let value=e.detail.value
  if(key==='lead')value=Number(value)
  if(key==='repeat')value=cycles[value]
  if(key==='category')value=categories[value]
  this.edit(key,value)
 },
 clearTime(){this.edit('time','')},
 calculator(){this.setData({showCalc:!this.data.showCalc})},
 period(e){const k=e.currentTarget.dataset.key;this.setData({[k]:k==='unit'?Number(e.detail.value):e.detail.value})},
 applyDate(){lib.guard(()=>{
  const {start,unit,span}=this.data
  if(!/^[1-9]\d{0,4}$/.test(span))return lib.toast('请填写有效的正整数期限')
  const date=unit===0?lib.addDays(start,+span):lib.addMonths(start,Number(span)*(unit===1?1:12))
  if(date>'2199-12-31'||date.length!==10)return lib.toast('请缩短期限')
  this.edit('date',date)
  this.setData({showCalc:false})
  lib.toast('已填入日期，请核对')
 })},
 edit(key,value){
  const {form}=this.data
  if(form.done||form[key]===value)return
  const updated={...form,[key]:value}
  const prev=this.saved
  if(prev)updated.anchor=prev.date===updated.date&&prev.repeat===updated.repeat?prev.anchor:Number(updated.date.slice(-2))
  const dirty=!prev||Object.keys(updated).some(k=>updated[k]!==prev[k])
  const patch={form:updated,dirty}
  if(['time','date','lead','repeat','category'].includes(key))Object.assign(patch,preview(updated))
  this.setData(patch)
 },
 discard(){if(this.saved)this.setData({form:this.saved,dirty:false,...preview(this.saved)})},
 save(){lib.guard(()=>{
  const {form,dirty,ready}=this.data
  if(!ready||form.done||(form.id&&!dirty))return
  if(!form.title.trim())return lib.toast('请填写'+this.data.config.label+'名称')
  if(!form.date)return lib.toast('请选择'+this.data.config.when)
  const row=lib.saveItem(form)
  this.showSaved(row)
  lib.toast('已保存到生活管家')
 })},
 current(){
  const {form,dirty}=this.data
  if(!form.id||dirty)throw Error('请先保存修改')
  return lib.get(lib.read().items,form.id,form.rev)
 },
 finish(){lib.guard(()=>{
  const row=this.current()
  if(row.done)return
  if(row.kind==='bill')return lib.go('entry',{billId:row.id})
  const next=lib.nextDay(row)
  lib.modal(this.data.config.action+'？','「'+row.title+'」'+(next?'将移到下一期 '+next+'。':'将移到已完成列表。'),
   ()=>this.showSaved(lib.complete(row.id,row.rev)))
 })},
 undo(){lib.guard(()=>{
  const row=this.current()
  if(!row.last||row.last.entryId)return
  lib.modal('撤销上次处理？','「'+row.title+'」将恢复到 '+row.last.date+'。',()=>{
   lib.undo(row.id,row.rev)
   this.onShow()
  },'撤销')
 })},
 receipt(){lib.guard(()=>{
  const row=this.current()
  if(row.last&&row.last.entryId)lib.go('entry',{id:row.last.entryId})
 })},
 remove(){lib.guard(()=>{
  const row=this.current()
  const text='删除「'+row.title+'」'+(row.repeat==='none'?'':'及后续重复安排')+'？'
  lib.modal('删除'+this.data.config.label,text+(row.kind==='bill'?'已记账的支出会保留。':'')+'已添加的手机日历事件需单独删除。',()=>{
   lib.remove('items',row.id,row.rev)
   lib.leave()
  },'删除')
 })},
 calendar(){lib.guard(()=>{
  const row=this.current()
  if(row.done||this.data.adding||this.confirming)return
  if(typeof wx.addPhoneCalendar!=='function')return lib.toast('请在支持日历的手机微信上操作')
  const event=calendarEvent(row),again=this.data.added||lib.calendarAdded(row)
  const reminder=event.alarmOffset?'提前 '+row.lead+' 天提醒':row.lead?'提前时间已过，改为开始时提醒':'开始时提醒'
  const warning=again?'本次已提交过，重新添加可能产生重复事件。\n':''
  this.confirming=true
  const release=()=>{this.confirming=false}
  try{
   wx.showModal({
    title:again?'重新添加本次日历？':'添加本次到手机日历？',
    content:warning+row.date+' '+this.data.calendarTime+'，'+reminder+'。仅添加本次，后续更改需在日历中另行处理。',
    confirmText:again?'重新添加':'添加',confirmColor:'#4054c6',
    success:r=>{
     release()
     if(r.confirm)lib.guard(()=>this.writeCalendar(row,event,again))
    },
    fail:()=>{release();lib.toast('确认窗口未打开，请重试')}
   })
  }catch(err){release();throw err}
 })},
 writeCalendar(row,event,again){
  const current=this.current()
  if(current.id!==row.id||current.rev!==row.rev||current.done||this.data.adding)return
  if(!again&&lib.calendarAdded(current))return this.setData({added:true})
  const fresh=calendarEvent(current)
  if(fresh.startTime!==event.startTime||fresh.alarmOffset!==event.alarmOffset)return lib.toast('提醒时刻有变化，请重新确认')
  this.setData({adding:true,calendarTip:'',settings:false})
  try{
   wx.addPhoneCalendar({...fresh,
    success:()=>{
     try{lib.markCalendar(row.id,row.rev)}
     catch(_){
      if(this.data.form.rev===row.rev)this.setData({added:true,calendarTip:'日历请求成功，记录标记未保存，请先核对手机日历。'})
      return lib.toast('请先核对手机日历，避免重复')
     }
     if(this.data.form.rev===row.rev)this.setData({added:true})
     lib.toast('请在手机日历中核对')
    },
    fail:err=>this.calendarFailed(err),
    complete:()=>this.setData({adding:false})
   })
  }catch(err){this.setData({adding:false});this.calendarFailed(err)}
 },
 calendarFailed(err={}){
  const reason=err.errMsg||err.message||''
  if(/cancel/i.test(reason))return lib.toast('已取消添加')
  const privacy=/privacy|隐私/i.test(reason)
  const settings=!privacy&&/auth|den(?:y|ied)|permission|授权|权限/i.test(reason)
  const code=err.errno||err.errCode
  const calendarTip=privacy?'请先完成小程序隐私授权，再点添加。':settings?
   '请在小程序设置允许添加日历，并检查手机是否允许微信访问日历。授权后再点添加。':
   '日历请求未成功，请核对手机日历后重试。'+(code?'错误码 '+code:'')
  this.setData({calendarTip,settings})
  lib.toast(settings?'请检查日历权限':'请查看日历提示')
 },
 calendarSetting(e){
  if(e.detail.authSetting&&e.detail.authSetting['scope.addPhoneCalendar']){
   this.setData({settings:false,calendarTip:'已开启小程序日历权限，请再次点击添加。'})
  }
 },
 back(){lib.leave()}
})
