const lib=require('../lib')
Page({
 data:{rows:[],scope:'all',q:'',active:'',today:'',count:0},
 onLoad(q){
  this.focus=lib.byId(q.id)
  this.setData({scope:q.plan==='1'?'plan':'all',active:this.focus?this.focus.id:''})
 },
 onShow(){this.refresh()},
 refresh(){
  const s=lib.read()
  const d=new Date()
  const today=[d.getFullYear(),('0'+(d.getMonth()+1)).slice(-2),('0'+d.getDate()).slice(-2)].join('-')
  const rows=lib.filter(this.data.q).filter(p=>this.data.scope!=='plan'||s.plan.includes(p.id)).map(p=>({
   id:p.id,name:p.name,city:p.id==='changbai'?'池北区':p.city,ticket:p.ticket,keyword:p.keyword,art:p.art,artLabel:p.artLabel,sources:p.sources.filter(r=>r.for!=='地图标点'),
   checked:!!s.checked[p.id],date:s.dates[p.id]||'',pickerDay:s.dates[p.id]>today?s.dates[p.id]:today
  }))
  const focus=this.focus&&this.focus.id
  rows.sort((a,b)=>Number(b.id===focus)-Number(a.id===focus)||(this.data.scope==='plan'?s.plan.indexOf(a.id)-s.plan.indexOf(b.id):0))
  this.setData({today,rows,count:s.plan.length})
 },
 search(e){this.setData({q:e.detail.value});this.refresh()},
 scope(e){this.focus=null;this.setData({scope:e.currentTarget.dataset.scope,q:'',active:''});this.refresh()},
 expand(e){const id=e.currentTarget.dataset.id;this.setData({active:this.data.active===id?'':id})},
 copy(e){lib.copy(e.currentTarget.dataset.value)},
 phone(e){lib.phone(e.currentTarget.dataset.value)},
 date(e){if(lib.mark(e.currentTarget.dataset.id,e.detail.value))this.refresh()},
 clear(e){if(lib.mark(e.currentTarget.dataset.id,''))this.refresh()},
 toggle(e){if(lib.mark(e.currentTarget.dataset.id))this.refresh()},
 place(e){lib.go('place',{id:e.currentTarget.dataset.id})}
})
