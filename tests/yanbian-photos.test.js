'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const lib=require('../miniprogram/travel/lib')
const {photosFor}=require('../miniprogram/core/yanbian-photos')
const credits=require('../miniprogram/core/yanbian-credits')
const root=path.join(__dirname,'../miniprogram')
const tap=dataset=>({currentTarget:{dataset}})
let state,url,clipboard
function recordPage(name,params={}){
 let p
 global.Page=def=>{p=def}
 const file=require.resolve('../miniprogram/'+name+'/index.js')
 delete require.cache[file]
 require(file)
 delete global.Page
 p.setData=(patch,done)=>{Object.assign(p.data,patch);if(done)done()}
 if(p.onLoad)p.onLoad(params)
 if(p.onShow)p.onShow()
 return p
}
function field(id,key,point){
 let options
 global.Component=def=>{options=def}
 const file=require.resolve('../miniprogram/travel/field/index')
 delete require.cache[file]
 require(file)
 delete global.Component
 const c={...options.methods,data:{...options.data,site:id},setData(patch,done){Object.assign(this.data,patch);if(done)done()},triggerEvent(name,detail){this.event={name,detail}}}
 options.observers['site,opening,point'].call(c,id,key,point)
 return c
}
test.beforeEach(()=>{
 state={};url=clipboard=null
 global.getCurrentPages=()=>[]
 global.wx={
  getStorageSync:k=>structuredClone(state[k]),setStorageSync:(k,v)=>{state[k]=structuredClone(v)},
  getWindowInfo:()=>({windowWidth:375,windowHeight:812,statusBarHeight:27}),
  navigateTo:o=>{url=o.url},showToast(){},setNavigationBarTitle(){},
  showModal:o=>o.success({confirm:true}),setClipboardData:o=>{clipboard=o.data}
 }
})
function ratio(src){
 const data=fs.readFileSync(path.join(root,src))
 assert.equal(data.readUInt16BE(0),0xffd8)
 assert.equal(data.readUInt16BE(data.length-2),0xffd9)
 let i=2
 while(i<data.length-8){
  const marker=data.readUInt16BE(i)
  if(marker===0xffc0||marker===0xffc2)return data.readUInt16BE(i+7)/data.readUInt16BE(i+5)
  i+=2+data.readUInt16BE(i+2)
 }
 assert.fail('invalid JPEG '+src)
}
test('实拍全集逐张校验署名、拍摄年份、双份 JPEG 比例和图中看点',()=>{
 const names=new Set()
 let count=0
 for(const p of lib.places){
  const views=photosFor(p.id)
  assert.equal(p.photoCount,views.length)
  if(!views.length){
   assert.equal(p.artLabel,'主题插画')
   const info=recordPage('travel/place',{id:p.id})
   assert.ok(info.data.observation.length>15)
   assert.ok(p.sources.some(s=>s.url===p.report.url))
   info.copy(tap({value:p.report.url}))
   assert.equal(clipboard,p.report.url)
   continue
  }
  count++
  assert.equal(p.report,null)
  assert.equal(p.art,views[0].src)
  for(const view of views){
   assert.ok(!names.has(view.key))
   names.add(view.key)
   assert.match(view.url,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/)
   assert.equal(decodeURIComponent(view.url.split('File:')[1]).replace(/_/g,' '),view.file)
   assert.ok(view.author&&view.year.match(/^20\d{2}$/)&&view.license.startsWith('CC BY'))
   assert.match(view.licenseUrl,/^https:\/\/creativecommons\.org\/licenses\//)
   for(const src of [view.src,view.full])assert.ok(Math.abs(ratio(src)-view.ratio)<.015,src)
   assert.ok(view.points.length>=2)
   for(const point of view.points)assert.ok(point.x>0&&point.x<100&&point.y>0&&point.y<100&&point.label&&point.text)
  }
 }
 assert.equal(count,14)
 assert.equal(names.size,24)
 assert.deepEqual(names,new Set(Object.keys(credits)))
 assert.deepEqual(photosFor('__proto__'),[])
 assert.deepEqual(photosFor('bad'),[])
 assert.match(lib.byId('water').artLabel,/旧址/)
})
test('仅看实拍与地名、关键词筛选可叠加，重置后恢复全部地点',()=>{
 const home=recordPage('travel/home')
 home.photos()
 assert.equal(home.data.items.length,14)
 home.city(tap({v:'和龙市'}))
 assert.deepEqual(home.data.items,[])
 home.reset()
 assert.equal(home.data.items.length,20)
 home.photos()
 home.search({detail:{value:'参花街'}})
 assert.deepEqual(home.data.items.map(x=>x.id),['water'])
})
test('防川宽幅可以点看江湾远岸，切图重置，出处与大图保持同一张',()=>{
 const c=field('fangchuan')
 assert.ok(c.data.wide)
 c.focus(tap({n:2}))
 assert.ok(c.data.left>300)
 c.change(tap({n:1}))
 assert.equal(c.data.photo.key,'bridge')
 assert.equal(c.data.active,0)
 assert.equal(c.data.left,0)
 c.photoError(tap({key:'river'}))
 assert.equal(c.data.broken,false)
 c.focus(tap({n:200})); c.change(tap({n:-1}))
 assert.equal(c.data.photo.key,'bridge')
 c.credit()
 assert.ok(clipboard.includes(c.data.photo.licenseUrl)&&clipboard.includes(c.data.photo.url))
 c.zoom()
 assert.equal(url,'/travelView/full/index?id=fangchuan&key=bridge')
})
test('从景点切换视角后收听同一景点，跳到下一站清除旧图和路线外数据',()=>{
 const page=recordPage('travel/place',{id:'museum',route:'study'})
 page.frame({detail:{site:'museum',key:'tomb'}})
 page.listen()
 assert.equal(url,'/travel/listen/index?id=museum&play=1&photo=tomb')
 assert.equal(field('museum','tomb').data.photo.key,'tomb')
 page.frame({detail:{site:'museum',key:'tomb',point:1}})
 page.listen()
 assert.equal(url,'/travel/listen/index?id=museum&play=1&photo=tomb&point=1')
 assert.equal(field('museum','tomb',1).data.active,1)
 assert.equal(field('museum','tomb',200).data.active,0)
 page.move(tap({dir:'next'}))
 assert.equal(page.data.p.id,'folk')
 assert.equal(page.data.path.id,'study')
 page.frame({detail:{site:'museum',key:'facade'}})
 page.listen()
 assert.equal(url,'/travel/listen/index?id=folk&play=1')
 page.move(tap({dir:'next'}))
 assert.equal(page.data.p.id,'xiaowangqing')
 assert.ok(page.data.observation)
 assert.equal(page.data.path.next,null)
 page.move(tap({dir:'next'}))
 assert.equal(page.data.p.id,'xiaowangqing')
})
test('尊重跨天路线与自排顺序，返回时重新读取当前行程',()=>{
 const route=recordPage('travel/place',{id:'hunchun',route:'frontier'})
 assert.equal(route.data.path.next.day,'第2天 · ')
 lib.add(['tumen','museum','market'])
 const plan=recordPage('travel/place',{id:'museum',route:'plan'})
 assert.equal(plan.data.path.prev.id,'tumen')
 assert.equal(plan.data.path.next.id,'market')
 lib.edit('market',-1)
 plan.onShow()
 assert.equal(plan.data.path.prev.id,'market')
 assert.equal(plan.data.path.next,null)
 plan.listen()
 assert.match(url,/plan=1/)
})
test('大图支持适高、还原、切图及降级，旧图片回调不影响新图片',()=>{
 const page=recordPage('travelView/full',{id:'fangchuan',key:'river'})
 page.fit()
 assert.ok(page.data.percent>800)
 page.reset()
 assert.equal(page.data.percent,100)
 page.zoomIn()
 assert.equal(page.data.percent,150)
 const old=page.serial
 page.next()
 page.imageError(tap({serial:old}))
 assert.equal(page.data.preview,false)
 assert.equal(page.data.photo.key,'bridge')
 page.imageError(tap({serial:page.serial}))
 assert.equal(page.data.preview,true)
 assert.equal(page.data.frames[0].src,page.data.photo.src)
 page.imageError(tap({serial:page.serial}))
 assert.equal(page.data.frames.length,0)
 page.retry()
 assert.equal(page.data.frames[0].src,page.data.photo.full)
 assert.equal(recordPage('travelView/full',{id:'museum',key:'../invalid'}).data.photo,null)
})
test('实景分包和主包分别控制体积，常规导览不预加载大图',()=>{
 const app=require('../miniprogram/app.json')
 const dirs=app.subPackages.map(p=>p.root)
 assert.ok(dirs.includes('travelView'))
 const sizes={}
 for(const file of fs.readdirSync(root,{recursive:true})){
  const s=fs.statSync(path.join(root,file))
  if(!s.isFile())continue
  const dir=file.split(path.sep)[0]
  const pkg=dirs.includes(dir)?dir:'main'
  sizes[pkg]=(sizes[pkg]||0)+s.size
 }
 for(const pkg of ['main','travelView','travel'])assert.ok(sizes[pkg]<1800*1024,pkg+' '+sizes[pkg])
 assert.ok(!JSON.stringify(app.preloadRule).includes('travelView'))
})
