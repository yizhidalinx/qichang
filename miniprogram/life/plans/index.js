const lib=require('../lib')
const labels={saved:'待决定',wait:'待复盘',bought:'已购买'}
Page({
 data:{filter:'all',tabs:[{id:'all',name:'全部'},...Object.keys(labels).map(id=>({id,name:labels[id]}))]},
 onShow(){lib.guard(()=>{
   const s=lib.read(),today=lib.today()
   this.rows=s.plans.map(p=>{
     const row=p.entryId&&s.entries.find(e=>e.id===p.entryId)
     return {id:p.id,rev:p.rev,status:p.status,label:labels[p.status],title:p.title,chosen:p.selected,price:lib.money(row?row.amount:p.total),
       due:p.status==='wait'&&p.review<=today,meta:row?row.date+' · 实付':p.review?p.review+' 复盘':p.date+' · '+p.form.offers.length+' 个方案'}
   })
   this.refresh()
 })},
 refresh(){this.setData({rows:this.rows.filter(r=>this.data.filter==='all'||r.status===this.data.filter)})},
 filter(e){this.setData({filter:e.currentTarget.dataset.id});this.refresh()},
 open(e){lib.go('compare',{id:e.currentTarget.dataset.id})},
 add(){lib.go('compare')},
 remove(e){
   const p=this.data.rows[e.currentTarget.dataset.i]
   lib.modal('删除这份购买计划？',p.title+(p.status==='bought'?'\n已记录的支出将保留。':'\n报价和复盘将一起移除。'),()=>{
     lib.remove('plans',p.id,p.rev);this.onShow()
   },'删除')
 }
})
