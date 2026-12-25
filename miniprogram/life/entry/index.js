const lib=require('../lib')
Page({
 data:{form:{},cats:[],types:[{id:'out',name:'支出'},{id:'in',name:'收入'}],today:lib.today()},
 onLoad(q={}){
  lib.guard(()=>{
   const draft=lib.consume('entry'),state=lib.read(),today=lib.today()
   let form={title:'',amount:'',kind:'out',category:'餐饮',note:'',date:today},hint='',confirm='保存记录',source=null
   if(q.id){
    const row=lib.get(state.entries,q.id)
    form={...row,amount:lib.yuan(row.amount)}
    if(row.source)hint=row.source.type==='bill'?'这笔支出来自账单。修改实付金额不会变更下期账单。':'这笔支出来自购买计划。修改实付金额会同步到计划。'
    wx.setNavigationBarTitle({title:'收支详情'})
   }else if(q.billId){
    const bill=lib.get(state.items,q.billId)
    if(bill.kind!=='bill'||bill.done)throw Error('账单已处理')
    source={type:'bill',id:bill.id,rev:bill.rev}
    const next=lib.nextDay(bill)
    Object.assign(form,{title:bill.title,amount:lib.yuan(bill.amount),category:bill.category})
    hint='确认已付 '+bill.date+' 这期账单。'+(next?'下期为 '+next+'。':'保存后标记为已缴。')+'这里只记账，不发起扣款。'
    confirm='已缴费，记入支出'
    wx.setNavigationBarTitle({title:'核对账单'})
   }else if(draft&&draft.kind==='purchase'){
    this.purchase=draft
    const title=draft.form.title.trim()
    Object.assign(form,{title:draft.selected,amount:lib.yuan(draft.total),category:'购物',note:!title||title===draft.selected?'':'购买计划 · '+title})
    hint='请按实际付款金额记账。保存后计划会标为已购，不会发起订单或扣款。'
    confirm='已购买，记入支出'
    wx.setNavigationBarTitle({title:'核对实付'})
   }else if(draft){
    Object.assign(form,draft)
    hint='已从文字中提取，请核对收支方向、金额和日期。'
   }else if(q.ym&&q.ym<lib.month()){
    lib.dateObj(q.ym+'-01')
    form.date=lib.addMonths(q.ym+'-01',0,31)
   }
   const cats=lib.categories[form.kind]
   if(!cats.includes(form.category))form.category='其他'
   this.source=source
   this.setData({form,cats,hint,confirm,locked:!!(source||form.source||this.purchase),ready:true,today})
  })
 },
 field(e){const k=e.currentTarget.dataset.key;this.setData({['form.'+k]:e.detail.value})},
 type(e){
  const kind=e.currentTarget.dataset.kind
  if(this.data.locked||kind===this.data.form.kind)return
  this.setData({'form.kind':kind,cats:lib.categories[kind],'form.category':lib.categories[kind][0]})
 },
 category(e){this.setData({'form.category':e.currentTarget.dataset.cat})},
 save(){
  if(this.busy||!this.data.ready)return
  lib.guard(()=>{
   const f={...this.data.form}
   if(!f.title.trim())f.title=f.category
   if(this.purchase)this.purchase.committed(lib.purchase(this.purchase,f))
   else lib.saveEntry(f,this.source)
   this.busy=true
   lib.leave()
  })
 },
 remove(){
  const f=this.data.form
  lib.guard(()=>{
   const s=lib.read(),bill=s.items.find(b=>b.last&&b.last.entryId===f.id)
   const plan=s.plans.find(p=>p.entryId===f.id)
   const note=bill?'将恢复 '+bill.last.date+' 的待缴账单。':plan?'购买计划会回到待决定。':'删除后将重新统计当月收支。'
   lib.modal('删除这笔收支？',note,()=>{lib.remove('entries',f.id,f.rev);lib.leave()},'删除')
  })
 }
})
