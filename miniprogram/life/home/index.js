const lib=require('../lib')
const {parse}=require('../parse')
Page({
 data:{text:'',examples:['午饭18元','明天下午三点取快递','牛奶还有3天过期','想买耳机预算300元'],
 shortcuts:[{icon:'out',name:'记一笔',page:'entry'},{icon:'bill',name:'账单',kind:'bill'},{icon:'task',name:'待办',kind:'task'},{icon:'expiry',name:'物品到期',kind:'expiry'},{icon:'wait',name:'购买计划',page:'plans'}]},
 onShow(){lib.guard(()=>{
  const s=lib.read(),a=lib.stats(s),rows=lib.upcoming(s),now=new Date()
  this.setData({hidden:s.hidden,hasBudget:a.budget!==null,month:now.getMonth()+1,spent:a.spentText,reserved:a.reservedText,budget:a.budgetText,
   available:a.availableText,over:a.available<0,rows:rows.slice(0,4).map(r=>s.hidden&&r.kind==='bill'?{...r,meta:r.meta.split('¥')[0]+'•••'}:r),
   total:rows.length,attention:rows.filter(r=>r.attention).length,plans:s.plans.filter(p=>p.status!=='bought').length})
 })},
 hide(){lib.guard(()=>{lib.toggleHidden();this.onShow()})},
 open(e){const {page,kind}=e.currentTarget.dataset;lib.go(page||'item',kind?{kind}:{})},
 budget(){lib.go('ledger',{budget:1})},
 detail(e){lib.openRow(this.data.rows[e.currentTarget.dataset.i])},
 text(e){this.setData({text:e.detail.value})},
 example(e){this.setData({text:e.currentTarget.dataset.text});this.submit()},
 submit(){lib.guard(()=>{
   const draft=parse(this.data.text,lib.today())
   if(!draft)return lib.toast('试试下方例句，或手动添加')
   const page=draft.kind==='buy'?'compare':['in','out'].includes(draft.kind)?'entry':'item'
   lib.go(page,{},draft)
   this.setData({text:''})
 })},
 trip(){return require('../../core/quick-list')(this,{scene:'life'})}
})
