const test=require('node:test')
const assert=require('node:assert/strict')
const {templates,scenes,clone}=require('../miniprogram/core/catalog')
const {planLocal}=require('../miniprogram/core/planner')
const store=require('../miniprogram/core/store')
const domain=require('../miniprogram/core/domain')
const startList=require('../miniprogram/core/quick-list')
const db=new Map()
const forgotten=[]
global.wx={
 getStorageSync:key=>db.get(key)||'',
 setStorageSync:(key,v)=>db.set(key,clone(v)),
 getFileSystemManager:()=>({removeSavedFile:({filePath})=>forgotten.push(filePath)}),
 showToast(){},pageScrollTo(){},navigateTo({url}){this.url=url},
 showModal(args){args.success({confirm:true})}
}
function page(name,params){
 let obj
 global.Page=p=>{obj=p}
 const route=require.resolve('../miniprogram/pages/'+name+'/index.js')
 delete require.cache[route]
 require(route)
 obj.setData=patch=>Object.assign(obj.data,patch)
 if(obj.onLoad)obj.onLoad(params||{})
 if(obj.onShow)obj.onShow()
 return obj
}
const ev=(dataset,value)=>({currentTarget:{dataset},detail:{value}})
for(const t of templates){
 test(t.id+' 模板从创建、执行、复核到交接与复用',async()=>{
   await startList({},{template:t.id})
   assert.match(wx.url,/^\/pages\/detail\/index\?id=/)
   const id=wx.url.split('=')[1]
   const det=page('detail',{id})
   const initial=store.get(id)
   assert.equal(initial.title,t.title)
   assert.ok(initial.items.length)
   for(const i of initial.items.filter(item=>item.role!=='site'))det.toggleItem(ev({id:i.id}))
   det.advance()
   assert.equal(det.data.task.phase,'active')
   const gear=initial.items.find(i=>i.role==='gear')
   if(t.scene==='campus'){
     det.openSheet(ev({mode:'lend',id:gear.id}))
     det.inputField(ev({field:'who'},'校内测试员'))
     det.submitSheet()
     assert.equal(det.data.stat.outstanding,1)
     const loan=det.data.task.items.find(i=>i.id===gear.id).loans[0]
     det.openSheet(ev({mode:'return',id:gear.id,loan:loan.id}))
     det.submitSheet()
     assert.equal(det.data.stat.outstanding,0)
   }
   if(t.scene==='public'){
     const item=initial.items.find(i=>i.role==='supply')
     det.openSheet(ev({mode:'issueSupply',id:item.id}))
     det.submitSheet()
     assert.equal(det.data.supplyIssued,1)
   }
   if(t.scene==='life'){
     det.openSheet(ev({mode:'issue',id:gear.id}))
     det.inputField(ev({field:'note'},'物品缺失'))
     det.submitSheet()
     assert.equal(det.data.stat.unresolved,1)
     det.resolve(ev({id:det.data.task.issues[0].id}))
   }
   if(t.scene==='life')assert.ok(new Set(det.data.groups.map(g=>g.label)).size>=2)
   if(t.scene==='tour')assert.ok(initial.stops.length>=2)
   for(const stop of initial.stops)det.toggleStop(ev({id:stop.id}))
   for(const i of initial.items)det.toggleItem(ev({id:i.id}))
   det.advance()
   assert.equal(store.get(id).phase,'done')
   const r=page('report',{id})
   assert.equal(r.data.snapshot.progress,100)
   const payload=decodeURIComponent(r.onShareAppMessage().path)
   assert.ok(!payload.includes('校内测试员')&&!payload.includes(id)&&!payload.includes(t.title))
   await det.reuse()
   const fresh=store.get(wx.url.split('=')[1])
   assert.notEqual(fresh.id,id)
   assert.equal(fresh.items.some(i=>i.checked||i.issued||i.loans.length),false)
   assert.equal(fresh.phase,'prepare')
   assert.equal(fresh.issues.length,0)
   store.remove(fresh.id)
   store.remove(id)
   assert.equal(store.get(id),null)
 })
}
test('本地模板按人数和天气调整，保留原始模板',()=>{
 const fresh=planLocal('周末带20人去户外做志愿服务，可能下雨')
 assert.equal(fresh.id,'aid')
 assert.equal(fresh.items.find(i=>i.name==='瓶装水').qty,20)
 assert.ok(fresh.items.some(i=>i.name==='防晒帽'))
 assert.notEqual(templates.find(t=>t.id==='aid').items[0].qty,20)
 assert.equal(new Set(templates.map(t=>t.scene)).size,scenes.length)
})
test('旧版本、草稿与照片清理',()=>{
 const t=store.create(templates[0])
 const saved=store.act(t.id,{type:'shot',key:'baseline',path:'photo1'},1)
 assert.throws(()=>store.act(t.id,{type:'start'},1),/更新/)
 store.act(saved.id,{type:'shot',key:'baseline',path:'photo2'})
 assert.deepEqual(forgotten,['photo1'])
 store.remove(t.id)
 assert.deepEqual(forgotten,['photo1','photo2'])
 assert.equal(store.list().length,0)
})
