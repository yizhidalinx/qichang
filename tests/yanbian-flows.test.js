'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const lib=require('../miniprogram/travel/lib')
let state,msg,url,clip,call,map,zoom
const ev=(data,value)=>({currentTarget:{dataset:data},detail:{value}})
function page(name,opts={}){
 let page
 global.Page=p=>{page=p}
 const path=require.resolve('../miniprogram/travel/'+name+'/index')
 delete require.cache[path]
 require(path)
 page.setData=patch=>Object.assign(page.data,patch)
 if(page.onLoad)page.onLoad(opts)
 if(page.onShow)page.onShow()
 return page
}
test.beforeEach(()=>{
 state={}; msg=url=call=map=clip=zoom=null
 global.getCurrentPages=()=>[]
 global.wx={
   getStorageSync:k=>structuredClone(state[k]),setStorageSync:(k,v)=>{state[k]=structuredClone(v)},
   showToast:o=>{msg=o.title},showModal:o=>o.success({confirm:true}),setNavigationBarTitle(){},
   navigateTo:o=>{url=o.url},setClipboardData:o=>{clip=o.data},openLocation:o=>{map=o},
   makePhoneCall:o=>{call=o.phoneNumber},
   createMapContext:()=>({includePoints:o=>{zoom=o.points}})
 }
})
test('地名筛选、清空、加入行程后刷新，陈旧地点链接不跳转其他景区',()=>{
 const home=page('home')
 home.city(ev({v:'延吉市'}));home.search(ev({},' 参花街 '))
 assert.deepEqual(home.data.items.map(i=>i.id),['water'])
 home.add(ev({id:'water'}));assert.equal(home.data.count,1)
 home.add(ev({id:'water'}));assert.equal(url,'/travel/plan/index')
 home.reset();assert.equal(home.data.items.length,lib.places.length)
 const detail=page('place',{id:'not-here'})
 assert.equal(detail.data.p,null)
})
test('地图展示真实标点，点选南门，未标点的新水上市场只复制新址',()=>{
 const atlas=page('atlas')
 atlas.onReady()
 assert.equal(zoom.length,lib.places.filter(p=>p.geo).length)
 const i=atlas.data.pins.findIndex(p=>p.id==='folk')
 atlas.tap({detail:{markerId:i+1}})
 atlas.tap({markerId:1})
 assert.equal(atlas.data.selected,0)
 atlas.tap({detail:{},markerId:i+1})
 atlas.tap({detail:{markerId:90000}})
 atlas.open()
 assert.equal(map.name,lib.byId('folk').geo.name)
 assert.equal(map.latitude,lib.byId('folk').geo.latitude)
 map=null
 page('place',{id:'water'}).map()
 assert.match(clip,/参花街2599号/)
 assert.equal(map,null)
})
test('路线优先展示重合地点，追加去重且不打乱已有行程，支持调整与移出',()=>{
 lib.add(['market'])
 const r=page('routes',{route:'culture'})
 assert.equal(r.data.rows[0].id,'culture')
 r.append(ev({id:'culture'}));r.append(ev({id:'culture'}))
 assert.deepEqual(lib.read().plan,['market','museum','wall'])
 assert.equal(url,'/travel/plan/index')
 const plan=page('plan')
 plan.edit(ev({id:'market',delta:-1}))
 plan.edit(ev({id:'museum',delta:-1}))
 assert.deepEqual(lib.read().plan,['museum','market','wall'])
 plan.remove(ev({id:'wall'}))
 assert.deepEqual(lib.read().plan,['museum','market'])
 plan.copy()
 assert.ok(clip.indexOf('延边博物馆')<clip.indexOf('延吉西市场'))
 plan.listen()
 assert.match(url,/listen\/index\?plan=1&play=1$/)
})
test('三站完整带入物品清单，取消不落库，确认后直达详情且不修改模板',async()=>{
 const cat=require('../miniprogram/core/catalog')
 const initial=structuredClone(cat.pick('tour'))
 page('routes').append(ev({id:'yan'}))
 const plan=page('plan')
 wx.showModal=o=>o.success({confirm:false})
 await plan.gear()
 assert.deepEqual(Object.keys(state),['qc:yanbian:v1'])
 wx.showModal=o=>o.success({confirm:true})
 await plan.gear()
 const task=require('../miniprogram/core/store').get(url.split('=')[1])
 assert.equal(task.scene,'tour')
 assert.equal(task.stops.map(s=>s.name).join('、'),'延吉水上市场、延吉西市场、中国朝鲜族民俗园')
 assert.deepEqual(cat.pick('tour'),initial)
})
test('超出12站不会写入半条路线，存储失败不显示保存成功',()=>{
 lib.add(lib.places.slice(0,11).map(p=>p.id))
 const old=lib.read()
 assert.equal(lib.add(lib.places.slice(11,14).map(p=>p.id)),false)
 assert.deepEqual(lib.read(),old)
 assert.match(msg,/12/)
 wx.setStorageSync=()=>{throw Error('full')}
 assert.equal(lib.add([lib.places[11].id]),false)
 assert.deepEqual(lib.read(),old)
 assert.match(msg,/失败/)
})
test('票务只由用户触发咨询，修改日期后必须重新核对，行程同步',()=>{
 lib.add(['museum','liuding'])
 const p=page('pass',{id:'liuding',plan:'1'})
 assert.equal(p.data.rows.length,2)
 assert.equal(p.data.rows[0].id,'liuding')
 assert.equal(call,null)
 p.copy(ev({value:p.data.rows[0].keyword}))
 assert.equal(clip,'六鼎山文化旅游区')
 p.phone(ev({value:p.data.rows[0].ticket.phone}))
 assert.equal(call,lib.byId('liuding').ticket.phone)
 const a={id:'liuding'}
 p.date(ev(a,'2030-05-05'));p.toggle(ev(a))
 assert.equal(page('plan').data.marked,1)
 p.date(ev(a,'2030-05-06'))
 assert.equal(page('plan').data.marked,0)
 assert.equal(page('plan').data.rows[1].date,'2030-05-06')
 p.clear(ev(a));assert.equal(page('plan').data.rows[1].date,'')
})
test('文创按同城优先，往届展品复制时注明售点待核实',()=>{
 lib.add(['fangchuan'])
 const shop=page('shop')
 assert.equal(shop.data.rows[0].city,'珲春市')
 shop.search(ev({},'书签'))
 const result=shop.data.rows.find(g=>g.exhibit)
 shop.like(ev({id:result.id}));shop.saved()
 assert.equal(shop.data.rows.length,1)
 shop.exportList()
 assert.match(clip,/往届展品，售点待核实/)
 shop.like(ev({id:result.id}));assert.equal(shop.data.count,0)
 assert.deepEqual(lib.read().plan,['fangchuan'])
})
test('展开非首条的路线并加入行程时保持当前位置，再次进入按重合数量推荐',()=>{
 const r=page('routes')
 const index=r.data.rows.length-1
 const id=r.data.rows[index].id
 r.expand(ev({id}))
 r.append(ev({id}))
 assert.equal(r.data.rows[index].id,id)
 assert.equal(r.data.rows[index].match,r.data.rows[index].stops.length)
 assert.equal(page('routes').data.rows[0].match,2)
})
test('跨天返回票务页重算当地日期，过去的记录保留，选择器不倒退',t=>{
 const RealDate=Date
 let day=22
 global.Date=class extends RealDate{constructor(){super(2026,11,day,12)}}
 t.after(()=>{global.Date=RealDate})
 const p=page('pass',{id:'museum'})
 p.date(ev({id:'museum'},'2026-12-22'))
 day++
 p.onShow()
 assert.equal(p.data.today,'2026-12-23')
 assert.equal(p.data.rows[0].date,'2026-12-22')
 assert.equal(p.data.rows[0].pickerDay,'2026-12-23')
})
