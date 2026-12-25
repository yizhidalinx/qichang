'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
// Exercise the offline developer fixture independently of the deployed configuration.
require('../miniprogram/core/campus-config').demo=true
const api=require('../miniprogram/core/campus')
const storage=new Map()
const enter=(actor)=>api.run('switchActor',{actor})
let url='',info='',scanText=''
global.wx={
  getDeviceInfo(){return {platform:'ios'}},
  getAccountInfoSync(){return {miniProgram:{envVersion:'develop'}}},
  getStorageSync(k){return storage.has(k)?structuredClone(storage.get(k)):''},
  setStorageSync(k,v){storage.set(k,structuredClone(v))},
  navigateTo(o){url=o.url},redirectTo(o){url=o.url},navigateBack(){},
  showToast(o){info=o.title},scanCode(o){o.success({result:scanText})},
  setNavigationBarTitle(){},showModal(o){o.success({confirm:true})}
}
async function page(name,options={}){
 let p
 global.Page=obj=>{p=obj}
 const key=require.resolve('../miniprogram/pages/'+name+'/index')
 delete require.cache[key]
 require(key)
 p.setData=patch=>{
   for(const [k,v] of Object.entries(patch)){
     const parts=k.split('.')
     const end=parts.pop()
     let item=p.data
     for(const part of parts)item=item[part]
     item[end]=v
   }
 }
 if(p.onLoad)await p.onLoad(options)
 if(p.onShow)await p.onShow()
 return p
}
const ev=dataset=>({currentTarget:{dataset}})
const settle=()=>new Promise(resolve=>setImmediate(resolve))
test('首页四个大厅、公益清单确认和旅行快捷入口均可达',async()=>{
 wx.getWindowInfo=()=>({statusBarHeight:22})
 wx.getMenuButtonBoundingClientRect=()=>({height:30,top:26})
 const home=await page('home')
 assert.deepEqual(home.data.scenes.map(s=>s.id),['campus','life','tour','public'])
 home.start(ev({scene:'campus'}))
 assert.equal(url,'/pages/campus/index')
 home.start(ev({scene:'tour'}))
 assert.equal(url,'/travel/home/index')
 home.start(ev({scene:'life'}))
 assert.equal(url,'/life/home/index')
 wx.showActionSheet=o=>o.success({tapIndex:0})
 await home.start(ev({scene:'public'}))
 assert.equal(url,'/pages/community/index')
 const community=await page('community',{tpl:'fair'})
 assert.equal(community.data.selected.id,'fair')
 await community.prepare()
 assert.match(url,/^\/pages\/detail\/index\?id=/)
 assert.equal(require('../miniprogram/core/store').get(url.split('=')[1]).scene,'public')
 await home.start(ev({tpl:'trip'}))
 assert.equal(require('../miniprogram/core/store').get(url.split('=')[1]).templateId,'trip')
})
test('学生提交、学校核实、负责人审核、发布资格变化',async()=>{
 await enter('guest')
 const form=await page('campus-identity')
 form.setData({school:'测试学院',name:'测试同学',number:'mock-10'})
 form.submit();await settle()
 assert.equal(form.data.me.status,'pending')
 await enter('admin')
 const admin=await page('campus-identity')
 const review=admin.data.applications.find(x=>x.id==='guest')
 admin.review(ev({key:review.key,approve:true}));await settle()
 await enter('guest')
 await form.onShow()
 form.setData({club:'演示社'});form.club();await settle()
 assert.equal(form.data.me.clubStatus,'pending')
 await enter('admin');await admin.onShow()
 admin.review(ev({key:'guest-c',approve:true}));await settle()
 await enter('guest')
 const events=await page('campus-events',{tab:'manage'})
 assert.equal(events.data.canPublish,true)
})
test('小程序报名、二维码出示、负责人核销、学生回看，重复展示失效',async()=>{
 await enter('student')
 const student=await page('campus-events',{id:'demoEvent0'})
 student.register();await settle()
 const code=student.data.detail.own.code
 student.ticket();assert.ok(url.endsWith('campus-ticket/index'))
 const ticket=await page('campus-ticket')
 assert.equal(ticket.data.rows.length,21);assert.equal(ticket.data.code,code)
 await enter('org')
 const owner=await page('campus-events',{id:'demoEvent0',tab:'manage'})
 scanText=code;await owner.scan()
 await owner.checkin()
 assert.equal(owner.data.checked,1)
 await enter('student')
 await ticket.onShow();assert.equal(ticket.data.ready,false)
 const hall=await page('campus')
 assert.equal(hall.data.joined,1)
})
test('学生发布共享书、扫码匹配校内 ISBN、预借、核销与归还',async()=>{
 await enter('student')
 const b=await page('campus-books',{tab:'manage',edit:'1'})
 b.setData({form:{title:'自测样书',author:'虚构作者',isbn:'978-0-306-40615-7',days:'8',total:'1',location:'一楼',description:'借用测试',source:'peer'}})
 await b.save()
 const book=(await api.run()).books.find(i=>i.title==='自测样书')
 assert.ok(book)
 await enter('guest')
 const shelf=await page('campus-books')
 scanText='9780306406157'
 shelf.scanISBN()
 assert.equal(shelf.data.rows.length,1)
 const add=await page('campus-books',{tab:'manage',edit:'1'})
 add.scanISBN()
 assert.equal(add.data.form.title,'自测样书')
 scanText='9780306406150';add.scanISBN();assert.match(info,/ISBN/)
 assert.equal(add.data.form.isbn,'9780306406157')
 const borrower=await page('campus-books',{id:book.id})
 borrower.reserve();await settle()
 const code=borrower.data.detail.activeLoan.code
 assert.ok(code)
 await enter('student')
 const owner=await page('campus-books',{tab:'manage',id:book.id})
 owner.setData({code})
 await owner.checkout()
 assert.equal(owner.data.detail.borrowed,1)
 const loan=owner.data.records[0]
 owner.receive(ev({id:loan.id}));await settle()
 assert.equal(owner.data.detail.available,1)
})
test('主办方物资清单关联所选活动，学生进入同一入口时拒绝创建',async()=>{
 await enter('org')
 const list=await page('campus-materials',{id:'demoEvent0'})
 await list.create()
 await list.onShow()
 assert.equal(list.data.rows.length,1)
 assert.ok(list.data.rows[0].title.includes('创意市集'))
 const before=require('../miniprogram/core/store').list().length
 await enter('student')
 await list.create()
 assert.equal(require('../miniprogram/core/store').list().length,before)
 await list.onShow()
 assert.equal(list.data.event,null)
 assert.equal(list.data.rows.length,0)
 assert.match(list.data.error,/主办方/)
})
test('正式发布环境拒绝演示角色',async()=>{
 const old=wx.getAccountInfoSync
 wx.getAccountInfoSync=()=>({miniProgram:{envVersion:'release'}})
 try{await assert.rejects(enter('admin'),/正式版/)}finally{wx.getAccountInfoSync=old}
})
