const lib=require('../lib')
Page({
 data:{q:'',tag:'全部',categories:['全部','手作','文具','日用','纪念品','其他'],rows:[],city:'',saved:false,count:0,active:''},
 onLoad(q){if(lib.goods.some(g=>g.city===q.city))this.setData({city:q.city})},
 onShow(){this.refresh()},
 refresh(){
   const likes=lib.read().likes
   const {city,q,saved,tag}=this.data,query=q.trim()
   const towns=lib.getPlan().map(p=>p.city)
   const rows=lib.goods.filter(g=>(!saved||likes.includes(g.id))&&(!city||city===g.city)&&(tag==='全部'||tag===g.category)&&
     [g.name,g.city,g.story,g.shop,g.address,g.category].join(' ').includes(query)).map(g=>({...g,liked:likes.includes(g.id),near:towns.includes(g.city)&&!g.exhibit}))
   rows.sort((a,b)=>Number(a.exhibit)-Number(b.exhibit)||Number(b.near)-Number(a.near))
   this.setData({rows,count:likes.length})
 },
 expand(e){const id=e.currentTarget.dataset.id;this.setData({active:this.data.active===id?'':id})},
 search(e){this.setData({q:e.detail.value});this.refresh()},
 filter(e){this.setData({tag:e.currentTarget.dataset.v,active:''});this.refresh()},
 all(){this.setData({city:'',q:'',tag:'全部',saved:false,active:''});this.refresh()},
 saved(){this.setData({city:'',q:'',tag:'全部',saved:!this.data.saved,active:''});this.refresh()},
 like(e){if(lib.like(e.currentTarget.dataset.id))this.refresh()},
 copy(e){lib.copy(e.currentTarget.dataset.value)},
 exportList(){
   const likes=lib.read().likes
   if(!likes.length)return
   const text=lib.goods.filter(g=>likes.includes(g.id)).map(g=>g.name+' · '+(g.exhibit?'往届展品，售点待核实':g.shop+' / '+g.address))
   lib.copy(['延边文创心愿单（到店请先核实在售情况）',...text].join('\n'))
 }
})
