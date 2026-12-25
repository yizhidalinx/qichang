const lib=require('../lib')
// Each prompt refers to the place's existing published sources, not to a simulated view.
const observation={
 guangdong:'先看稻田的田埂和水渠，再找田间小火车的轨道。走到不同高度，观察田块怎样连成一幅图。农事体验随季节调整。',
 jindalai:'先从村口的彩虹桥望向景观大门，再看民俗风情园里的传统民居。山上的长寿亭还有另一个视角，可以俯看村庄的布局。',
 laolike:'从开放步道留意林地和湿地交界处。苔藓下面的泥炭会保存过去水位的线索，听讲解了解研究人员怎样读出这些变化。',
 xiaowangqing:'在纪念碑前留意“金锦女”三个字。再听一听，一名退伍军人怎样用了三年多，才拼起这位儿童团小歌手的故事。',
 dunhua:'参观时找一找展板上的战壕、瞭望哨和菜窖，看它们与山坡、水源的关系。遗址范围请以现场开放标识为准。',
 antu:'从河岸开放观景点看水中倒伏的树干，注意倒影和水流的方向。晨雾、雾凇都与天气有关，到访时未必能看到。'
}
function sequence(p,from,plan){
 const manual=from==='plan'&&plan.includes(p.id)
 const matches=lib.routes.filter(r=>r.stops.some(s=>s.id===p.id))
 const line=matches.find(r=>r.id===from)||matches[0]
 if(!manual&&!line)return null
 const stops=manual?plan.map(id=>({id})):line.stops
 const i=stops.findIndex(s=>s.id===p.id)
 const stop=j=>{
   const row=stops[j]
   if(!row)return null
   return {id:row.id,name:lib.byId(row.id).name,day:row.day&&row.day!==stops[i].day?'第'+row.day+'天 · ':''}
 }
 return {id:manual?'plan':line.id,name:manual?'我的行程':line.name,position:i+1,total:stops.length,prev:stop(i-1),next:stop(i+1)}
}
Page({
 data:{p:null,lines:[],goods:0,saved:false,observation:'',path:null},
 onLoad(q){
  this.from=q.route
  this.showPlace(q.id)
 },
 showPlace(id){
  const p=lib.byId(id)
  if(!p)return
  this.frameKey=''
  this.point=0
  this.setData({p,observation:observation[p.id]||'',lines:lib.routes.filter(r=>r.stops.some(s=>s.id===p.id)).map(r=>({id:r.id,name:r.name,excerpt:r.excerpt})),goods:lib.goods.filter(g=>g.city===p.city&&!g.exhibit).length})
  this.sync()
  wx.setNavigationBarTitle({title:p.name})
 },
 onShow(){this.sync()},
 sync(){
  const p=this.data.p
  if(!p)return
  const ids=lib.read().plan
  this.setData({saved:ids.includes(p.id),path:sequence(p,this.from,ids)})
 },
 move(e){
  const {path}=this.data
  const dir=e.currentTarget.dataset.dir
  if(!path||!['prev','next'].includes(dir)||!path[dir])return
  this.from=path.id
  this.showPlace(path[dir].id)
  if(wx.pageScrollTo)wx.pageScrollTo({scrollTop:0,duration:0})
 },
 frame(e){
  if(!this.data.p||this.data.p.id!==e.detail.site)return
  this.frameKey=e.detail.key
  this.point=e.detail.point||0
 },
 copy(e){lib.copy(e.currentTarget.dataset.value)},
 map(){lib.locate(this.data.p)},
 listen(){lib.go('listen',{id:this.data.p.id,play:1,plan:this.data.path&&this.data.path.id==='plan'?1:0,photo:this.frameKey,point:this.point})},
 tickets(){lib.go('pass',{id:this.data.p.id})},
 openRoute(e){lib.go('routes',{route:e.currentTarget.dataset.id})},
 shop(){lib.go('shop',{city:this.data.p.city})},
 plan(){lib.go('plan')},
 add(){if(this.data.saved)return this.plan()
  if(lib.add([this.data.p.id]))this.onShow()
 }
})
