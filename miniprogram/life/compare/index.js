const lib=require('../lib')
const {units,analyze}=require('../price')
const blank=(name='',unit='件')=>({name,unit,price:'',qty:'1',size:'1',shipping:'',discount:'',threshold:'',cut:''})
const base=()=>({title:'',need:'需要',uses:'',budget:'',hasAlternative:false,offers:[blank()]})
function prepared(form){
 const f=JSON.parse(JSON.stringify(form))
 if(f.offers.length===1&&!f.offers[0].name.trim())f.offers[0].name=f.title.trim()
 return f
}
Page({
 data:{form:base(),needs:['想要','需要','急用'],units,expanded:[false],result:null,selected:0,status:'',ready:false},
 onLoad(q={}){
  lib.guard(()=>{
   const draft=lib.consume('compare'),s=lib.read()
   if(q.id)this.loadPlan(lib.get(s.plans,q.id),s)
   else{
    const f=base()
    if(draft){f.title=draft.title;f.budget=draft.amount;f.need='想要'}
    this.setData({form:f,ready:true,fromText:!!draft})
   }
  })
 },
 loadPlan(p,s){
  this.plan=p
  this.keepSelection=true
  this.setData({ready:true,form:p.form,selected:p.index,expanded:p.form.offers.map(o=>!!(o.shipping||o.discount||o.cut||o.threshold)),status:p.status,review:p.review})
  this.calculate(s,p.index)
 },
 onShow(){lib.guard(()=>{
   if(!this.data.ready)return
   const s=lib.read()
   if(this.plan){
    const latest=s.plans.find(p=>p.id===this.plan.id)
    if(!latest){this.setData({ready:false});return lib.toast('这份计划已删除')}
    if(latest.rev!==this.plan.rev)return this.loadPlan(latest,s)
   }
   if(this.data.result)this.calculate(s,this.keepSelection?this.data.selected:undefined)
   else this.summary(s)
 })},
 summary(s){
  const a=lib.stats(s)
  this.available=a.available
  this.setData({available:a.availableText,noBudget:a.budget===null,reserved:a.reservedText,spent:a.spentText})
 },
 field(e){
  const {key,i}=e.currentTarget.dataset
  this.setData({[i==null?'form.'+key:'form.offers['+i+'].'+key]:e.detail.value})
 },
 need(e){this.setData({'form.need':e.currentTarget.dataset.value})},
 unit(e){this.setData({['form.offers['+e.currentTarget.dataset.i+'].unit']:units[Number(e.detail.value)]})},
 extra(e){const i=e.currentTarget.dataset.i;this.setData({['expanded['+i+']']:!this.data.expanded[i]})},
 add(){
  const {form,expanded}=this.data
  if(form.offers.length>=4)return
  const offers=form.offers.map(o=>({...o}))
  if(offers.length===1&&!offers[0].name.trim())offers[0].name=form.title.trim()
  offers.push(blank('',offers[0].unit))
  this.setData({'form.offers':offers,expanded:expanded.concat(false)},()=>wx.pageScrollTo({selector:'#offer'+(offers.length-1),duration:250}))
 },
 remove(e){
  const i=Number(e.currentTarget.dataset.i)
  const {form,expanded}=this.data
  if(form.offers.length<2)return
  const drop=()=>this.setData({'form.offers':form.offers.filter((o,j)=>j!==i),expanded:expanded.filter((v,j)=>j!==i)})
  const o=form.offers[i]
  if(o.name||o.price||o.shipping||o.discount||o.cut||o.threshold)lib.modal('移除方案 '+(i+1)+'？','重新保存后，计划会按剩余方案更新。',drop,'移除')
  else drop()
 },
 analyze(){lib.guard(()=>{this.calculate(lib.read());this.keepSelection=false;wx.pageScrollTo({scrollTop:0,duration:0})})},
 calculate(s,index){
  this.summary(s)
  const f=prepared(this.data.form),p=this.plan
  const bought=!!p&&p.status==='bought'
  const result=analyze(f,bought?null:this.available)
  const chosen=index==null?(result.best>=0?result.best:result.cheapest):index
  const lowest=result.rows[result.cheapest].total
  result.rows=result.rows.map((r,i)=>({...r,price:lib.money(r.total),low:r.total===lowest,
    diff:r.total===lowest?'':'比最低总价多 '+lib.money(r.total-lowest),
    title:'方案 '+(i+1),size:f.offers[i].qty+' 份 × '+f.offers[i].size+f.offers[i].unit,
    after:this.available===null?'':lib.money(this.available-r.total),over:this.available!==null&&this.available<r.total}))
  const entry=bought?lib.get(s.entries,p.entryId):null
  this.setData({result,selected:chosen,paid:entry?lib.money(entry.amount):'',payDate:entry?entry.date:''})
 },
 choose(e){
  if(this.data.status==='bought')return
  this.keepSelection=true
  this.setData({selected:Number(e.currentTarget.dataset.i)})
 },
 edit(){this.setData({result:null,fromText:false});wx.pageScrollTo({scrollTop:0,duration:0})},
 save(e){
  if(this.busy||!this.data.result||this.data.status==='bought')return
  lib.guard(()=>{
   const {form,selected,result}=this.data
   const action=e.currentTarget.dataset.action,p=this.plan
   if(action==='buy'&&result.rows[selected].total===0)return lib.toast('零元无需记账')
   if(action==='buy'){
    const offer=result.rows[selected]
    return lib.go('entry',{},{
     kind:'purchase',id:p&&p.id,rev:p&&p.rev,index:selected,form:prepared(form),
     selected:offer.name,total:offer.total,committed:id=>{this.plan={id,rev:0}}
    })
   }
   const status=action==='wait'?'wait':'saved'
   const plan=lib.savePlan(prepared(form),p&&p.id,p&&p.rev,selected,status)
   this.plan=plan
   this.keepSelection=true
   this.setData({status:plan.status,review:plan.review})
   this.busy=true
   lib.toast(action==='wait'?'已加入明天的复盘':'已保存到购买计划')
   setTimeout(()=>{this.busy=false},500)
  })
 },
 ledger(){lib.go('ledger',{budget:1})},
 expiry(){
  if(this.data.status!=='bought')return
  lib.go('item',{},{kind:'expiry',title:this.plan.selected,purchaseDate:this.data.payDate})
 },
 receipt(){lib.go('entry',{id:this.plan.entryId})},
 plans(){lib.go('plans')},another(){lib.go('compare')}
})
