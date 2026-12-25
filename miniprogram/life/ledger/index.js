const lib=require('../lib')
const FIRST='1900-01',LAST='2099-12',PAGE_SIZE=40
const filters={kind:'',category:'',keyword:''}
const monthName=ym=>ym.slice(0,4)+' 年 '+Number(ym.slice(5))+' 月'
const validMonth=ym=>/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)&&ym>=FIRST&&ym<=LAST
function meter(amount,budget){
 return budget?Math.min(100,Math.round(amount/budget*1000)/10):amount?100:0
}
Page({
 data:{...filters,ym:'',current:'',first:FIRST,last:LAST,summary:{},editing:false,draft:'',rows:[],count:0,
  tabs:[{id:'',name:'全部'},{id:'out',name:'支出'},{id:'in',name:'收入'}]},
 onLoad(options={}){
  this.openEditor=String(options.budget)==='1'
  this.setData({ym:validMonth(options.ym)?options.ym:lib.month()})
 },
 onShow(){
  this.refresh()
  if(this.openEditor&&this.data.summary.ym){this.openEditor=false;this.editBudget()}
 },
 refresh(){
  lib.guard(()=>{
   const {ym,category}=this.data,current=lib.month()
   const {entries,...summary}=lib.stats(lib.read(),ym)
   this.entries=entries
   // 进度条按已付和待缴分别计入，上限只影响绘图，超支仍显示准确金额。
   const paid=meter(summary.spent,summary.budget)
   const reserved=meter(summary.spent+summary.reserved,summary.budget)-paid
   const hasBudget=summary.budget!==null
   const over=hasBudget&&summary.available<0
   const focus=hasBudget?lib.money(Math.abs(summary.available)):summary.spentText
   const label=hasBudget?(over?'超出预算':ym<current?'预算剩余':'预算可用'):'当月支出'
   this.setData({summary,current,monthName:monthName(ym),hasBudget,over,focus,label,paid,reserved,
    category:summary.breakdown.some(r=>r.name===category)?category:''})
   this.renderEntries(this.limit)
  })
 },
 chooseMonth(ym){
  if(!validMonth(ym)||ym===this.data.ym||this.data.editing)return
  this.limit=PAGE_SIZE
  this.setData({...filters,ym})
  this.refresh()
 },
 shift(e){this.chooseMonth(lib.addMonths(this.data.ym+'-01',Number(e.currentTarget.dataset.offset)).slice(0,7))},
 pickMonth(e){this.chooseMonth(e.detail.value)},
 thisMonth(){this.chooseMonth(lib.month())},
 editBudget(){
  if(!this.data.summary.ym)return
  this.setData({editing:true,draft:this.data.hasBudget?lib.yuan(this.data.summary.budget):''})
 },
 inputBudget(e){this.setData({draft:e.detail.value})},
 cancelBudget(){this.setData({editing:false,draft:''})},
 saveBudget(){
  if(!this.data.editing)return
  const raw=this.data.draft.trim()
  if(!raw)return lib.toast('请输入月预算金额')
  lib.guard(()=>{
   lib.setBudget(this.data.ym,raw)
   this.cancelBudget()
   this.refresh()
   lib.toast('月预算已保存')
  })
 },
 clearBudget(){
  const ym=this.data.ym
  lib.modal('清除月预算','清除'+monthName(ym)+'的预算？收支记录和账单都会保留。',()=>{
   lib.setBudget(ym,'')
   this.cancelBudget()
   this.refresh()
   lib.toast('月预算已清除')
  },'清除')
 },
 renderEntries(limit=PAGE_SIZE){
  const {category,kind,keyword}=this.data
  const key=keyword.trim().toLowerCase()
  const matched=(this.entries||[]).filter(r=>(!kind||r.kind===kind)&&(!category||r.category===category)&&
   (!key||[r.title,r.category,r.note].some(v=>String(v||'').toLowerCase().includes(key))))
  this.limit=limit
  const rows=matched.slice(0,limit).map(r=>({
   id:r.id,title:r.title,kind:r.kind,amount:(r.kind==='in'?'+':'−')+lib.money(r.amount),
   meta:[r.date.slice(5).replace('-','/'),r.category,r.source?(r.source.type==='bill'?'账单':'购买计划'):'',r.note].filter(Boolean).join(' · ')
  }))
  this.setData({rows,count:matched.length,filtered:!!(key||category||kind)})
 },
 showMore(){this.renderEntries(this.limit+PAGE_SIZE)},
 selectCategory(e){
  const name=e.currentTarget.dataset.name,clear=this.data.category===name
  this.setData({category:clear?'':name,kind:clear?'':'out'})
  this.renderEntries()
 },
 tab(e){this.setData({kind:e.currentTarget.dataset.kind,category:''});this.renderEntries()},
 search(e){this.setData({keyword:e.detail.value});this.renderEntries()},
 clearSearch(){this.setData({keyword:''});this.renderEntries()},
 clearFilters(){this.setData(filters);this.renderEntries()},
 bills(){lib.go('manager',{kind:'bill'})},
 detail(e){lib.go('entry',{id:e.currentTarget.dataset.id})},
 add(){if(this.data.ym>lib.month())this.thisMonth();lib.go('entry',{ym:this.data.ym})}
})
