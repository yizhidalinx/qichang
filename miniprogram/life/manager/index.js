const lib=require('../lib')
const kinds=['bill','task','expiry','wait']
Page({
 data:{kind:'all',filter:'all',query:'',kinds:[{id:'all',name:'全部'},...kinds.map(id=>({id,name:{bill:'账单',task:'待办',expiry:'到期',wait:'复盘'}[id]}))],
 filters:[{id:'all',name:'待处理'},{id:'soon',name:'近 7 天'},{id:'late',name:'已逾期'},{id:'done',name:'已完成'}],
 adds:kinds.slice(0,3).map(id=>({id,name:lib.labels[id]})),rows:[]},
 onLoad(q={}){if(kinds.includes(q.kind))this.setData({kind:q.kind})},
 onShow(){lib.guard(()=>{
  const s=lib.read(),a=lib.stats(s)
  this.active=lib.upcoming(s)
  this.finished=s.items.filter(i=>i.done).map(i=>lib.describe(i)).concat(s.plans.filter(p=>p.status==='bought').map(p=>lib.describe({kind:'wait',title:p.title,date:(s.entries.find(e=>e.id===p.entryId)||p).date,id:p.id,done:true}))).sort((a,b)=>b.date.localeCompare(a.date))
  this.setData({summary:{spent:a.spentText,available:a.availableText,reserved:a.reservedText,over:a.available<0},attention:this.active.filter(i=>i.attention).length})
  this.refresh()
 })},
 refresh(){
  const {kind,filter,query}=this.data
  const rows=(filter==='done'?this.finished:this.active).filter(r=>(kind==='all'||r.kind===kind)&&
   (filter!=='soon'||(!r.late&&r.days>=0&&r.days<7))&&(filter!=='late'||r.late)&&
   (r.title+' '+(r.note||'')).toLowerCase().includes(query.trim().toLowerCase()))
  this.setData({rows})
 },
 search(e){this.setData({query:e.detail.value});this.refresh()},
 pick(e){const {key,id}=e.currentTarget.dataset;this.setData({[key]:id});this.refresh()},
 open(e){lib.openRow(this.data.rows[e.currentTarget.dataset.i])},
 add(e){lib.go('item',{kind:e.currentTarget.dataset.kind})},
 ledger(){lib.go('ledger')},entry(){lib.go('entry')},
 act(e){
  const r=this.data.rows[e.currentTarget.dataset.i]
  if(r.kind==='bill')return lib.go('entry',{billId:r.id})
  if(r.kind==='wait')return lib.openRow(r)
  const next=lib.nextDay(r)
  lib.modal(r.kind==='expiry'?'已处理这件物品？':'完成这次待办？',r.title+' · '+r.date+(next?'\n下一次为 '+next:'\n可在已完成列表中撤销。'),()=>{
   lib.complete(r.id,r.rev);this.onShow()
  })
 }
})
