const lib=require('../lib')
Page({
 data:{rows:[],marked:0},
 onShow(){
   const s=lib.read(),rows=s.plan.map(id=>{
    const p=lib.byId(id)
    return {name:p.name,id,city:id==='changbai'?'池北区':p.city,art:p.art,artLabel:p.artLabel,checked:!!s.checked[id],date:s.dates[id]||''}
   })
   this.setData({rows,marked:rows.filter(r=>r.checked).length})
 },
 edit(e){
   const {id,delta}=e.currentTarget.dataset
   if(lib.edit(id,Number(delta)))this.onShow()
 },
 remove(e){
   const id=e.currentTarget.dataset.id
   wx.showModal({title:'移出行程',content:'移出「'+lib.byId(id).name+'」？已记录的票务核对信息会保留。',confirmText:'移出',success:r=>{
    if(r.confirm&&lib.edit(id,0))this.onShow()
   }})
 },
 listen(){lib.go('listen',{plan:1,play:1})},
 routes(){lib.go('routes')},
 place(e){lib.go('place',{id:e.currentTarget.dataset.id,route:'plan'})},
 pass(e){lib.go('pass',{plan:1,id:e.currentTarget.dataset.id})},
 explore(){
   const stack=getCurrentPages()
   for(let i=stack.length-2;i>=0;i--){
     if(stack[i].route==='travel/home/index')return wx.navigateBack({delta:stack.length-i-1})
   }
   lib.go('home')
 },
 copy(){
   lib.copy('延边行程\n'+this.data.rows.map((r,i)=>(i+1)+'. '+(r.date?r.date+' ':'')+r.name+'\n'+lib.byId(r.id).address).join('\n'))
 },
 gear(){
   return require('../../core/quick-list')(this,{stops:this.data.rows.map(p=>p.name)})
 }
})
