const lib=require('../lib')
const pins=lib.places.filter(p=>p.geo)
function markers(spot){
 return pins.map((p,i)=>{
   const active=spot===i
   return {id:i+1,latitude:p.geo.latitude,longitude:p.geo.longitude,
     iconPath:'/assets/yb/marker'+(active?'-active':'')+'.png',width:active?32:25,height:active?41:32,zIndex:active?8:2,
     callout:{content:p.geo.name,display:active?'ALWAYS':'BYCLICK',fontSize:13,padding:8,color:'#123d39',bgColor:'#ffffff',borderRadius:8}}
 })
}
Page({
 data:{pins:pins.map(p=>({id:p.id,name:p.name})),selected:0,spot:pins[0],markers:markers(0),
   latitude:pins[0].geo.latitude,longitude:pins[0].geo.longitude,scale:8,all:lib.places.length},
 onReady(){this.overview()},
 overview(){
  if(!wx.createMapContext)return
  wx.createMapContext('atlas',this).includePoints({points:pins.map(p=>({latitude:p.geo.latitude,longitude:p.geo.longitude})),padding:[70,46,42,46]})
 },
 tap(e){
  const id=e.detail&&e.detail.markerId
  this.select(Number(id==null?e.markerId:id)-1)
 },
 pick(e){this.select(Number(e.currentTarget.dataset.i))},
 select(i){
  const spot=pins[i]
  if(!spot)return
  // Change the map's centre directly. No access to the visitor's location.
  this.setData({selected:i,spot,latitude:spot.geo.latitude,longitude:spot.geo.longitude,scale:14,markers:markers(i)})
 },
 open(){lib.locate(this.data.spot)},
 detail(){lib.go('place',{id:this.data.spot.id})}
})
