'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const startList = require('../miniprogram/core/quick-list')
const store = require('../miniprogram/core/store')
const catalog = require('../miniprogram/core/catalog')
const domain = require('../miniprogram/core/domain')

function fixture(t) {
  const state = { tasks: [], urls: [], notes: [], popups: [] }
  global.wx = {
    getStorageSync: () => structuredClone(state.tasks),
    setStorageSync: (key, value) => { state.tasks = structuredClone(value) },
    navigateTo: ({url}) => state.urls.push(url),
    showModal: options => state.popups.push(options),
    showActionSheet: options => state.popups.push(options),
    showToast: ({title}) => state.notes.push(title)
  }
  t.after(() => {delete global.wx;delete global.getCurrentPages})
  return state
}

test('删除独立创建路由及所有静态跳转和动态按钮',()=>{
  const root = path.resolve(__dirname,'../miniprogram')
  const old = ['pages','create','index'].join('/')
  assert.equal(require('../miniprogram/app.json').pages.includes(old),false)
  for(const file of fs.readdirSync(root,{recursive:true}).filter(f=>/\.(js|json|wxml|wxss)$/.test(f))){
    assert.ok(!file.split(path.sep).join('/').startsWith(old+'.'),file)
    const source = fs.readFileSync(path.join(root,file),'utf8')
    assert.ok(!source.includes('/'+old) && !source.includes('data-page="create"'),file)
  }
})
test('旧场景与旧模板不能新建、复用或转发，清单与本地识别同步下线', async t=>{
  const s=fixture(t)
  assert.deepEqual(catalog.templates.map(row=>row.id),['club','class','trip','kit','camp','tour','aid','fair'])
  assert.deepEqual(Object.keys(require('../miniprogram/core/samples')),catalog.templates.map(row=>row.id))
  await startList({},{scene:'work'})
  for(const id of ['shift','tools']){
    assert.equal(catalog.pick(id),undefined)
    await startList({},{template:id})
    const task={...catalog.pick('club'),templateId:id}
    assert.throws(()=>store.create(task),/下线/)
    assert.throws(()=>domain.reuse(task),/下线/)
    assert.throws(()=>domain.snapshot(task),/下线/)
  }
  assert.throws(()=>store.create({...catalog.pick('club'),scene:'work'}),/场景/)
  assert.equal(s.notes.length,3)
  assert.deepEqual(s.popups,[])
  assert.deepEqual(s.tasks,[])
  assert.deepEqual(s.urls,[])
})
test('一句话不再为旧模板自动生成校园清单，只提供四个可用场景',async t=>{
  const s=fixture(t)
  for(const content of ['工位交接','工具巡检']){
    assert.equal(catalog.suggest(content),'')
    const run=startList({},{describe:true})
    s.popups.shift().success({confirm:true,content})
    await new Promise(resolve=>setImmediate(resolve))
    const choice=s.popups.shift()
    assert.deepEqual(choice.itemList,['校园生活','数字生活','文旅服务','公共服务'])
    choice.fail({errMsg:'showActionSheet:fail cancel'})
    await run
  }
  assert.deepEqual(s.tasks,[])
  assert.deepEqual(s.urls,[])
})
test('未识别描述由用户选模板，保留原说明、数量和排除项',async t=>{
  const s=fixture(t)
  const content='带3把剪刀，不带音箱'
  const run=startList({},{describe:true})
  s.popups.shift().success({confirm:true,content})
  await new Promise(resolve=>setImmediate(resolve))
  s.popups.shift().success({tapIndex:0})
  await new Promise(resolve=>setImmediate(resolve))
  s.popups.shift().success({tapIndex:0})
  await run
  assert.equal(s.tasks[0].context,content)
  assert.equal(s.tasks[0].items.find(i=>i.name==='剪刀').qty,3)
  assert.ok(!s.tasks[0].items.some(i=>i.name==='便携音箱'))
})
test('旧记录按标识清理，保留其他记录和共用照片，重复读取不再写入',async t=>{
  const s=fixture(t)
  const kept=domain.create({...catalog.pick('club'),title:'工具整理'})
  kept.shots.before='shared'
  const old=[
    {id:'a',scene:'work',phase:'prepare',shots:{after:'a',before:'shared'}},
    {id:'b',templateId:'tools',phase:'active',shots:{baseline:'a'},issues:[{photo:'b'}]},
    {id:'c',templateId:'shift',phase:'done',issues:[{photo:'shared'}]}
  ]
  s.tasks=[old[0],kept,old[1],old[2]]
  const removed=[]
  wx.getFileSystemManager=()=>({removeSavedFile:({filePath})=>removed.push(filePath)})
  const write=t.mock.method(wx,'setStorageSync')
  await startList({},{from:'a'})
  assert.deepEqual(s.tasks,[kept])
  assert.deepEqual(removed,['a','b'])
  assert.equal(store.get('b'),null)
  assert.equal(store.get('c'),null)
  assert.throws(()=>store.act('a',{type:'start'}),/不存在/)
  assert.deepEqual(store.list(),[kept])
  assert.equal(write.mock.callCount(),1)
  assert.equal(write.mock.calls[0].arguments[0],'qichang.v1.cards')
  assert.deepEqual(s.popups,[])
  assert.deepEqual(s.urls,[])
})
test('清理写入失败保留原任务与照片，下次读取自动重试', t=>{
  const s=fixture(t)
  s.tasks=[{id:'a',scene:'work',shots:{check:'old'}}]
  const removed=[]
  wx.getFileSystemManager=()=>({removeSavedFile:({filePath})=>removed.push(filePath)})
  const write=wx.setStorageSync
  wx.setStorageSync=()=>{throw Error('storage full')}
  assert.throws(()=>store.list(),/保存失败/)
  assert.equal(s.tasks.length,1)
  assert.deepEqual(removed,[])
  wx.setStorageSync=write
  assert.deepEqual(store.list(),[])
  assert.deepEqual(s.tasks,[])
  assert.deepEqual(removed,['old'])
})
test('公共服务和文旅就地选清单，取消或重复点击均不产生多余任务', async t=>{
  const s = fixture(t)
  const page = {}
  const open = startList(page,{scene:'public'})
  await startList(page,{scene:'public'})
  assert.equal(s.popups.length,1)
  assert.match(s.popups[0].itemList[0],/志愿服务/)
  assert.match(s.popups[0].itemList[1],/公益集市/)
  s.popups.shift().fail({errMsg:'showActionSheet:fail cancel'})
  await open
  assert.deepEqual(s.tasks,[])
  assert.deepEqual(s.urls,[])
  for(const [scene,expected] of [['tour','tour'],['public','fair']]){
    const ready = startList(page,{scene})
    s.popups.shift().success({tapIndex:1})
    await ready
    assert.equal(s.tasks[0].templateId,expected)
    assert.equal(s.urls.at(-1),'/pages/detail/index?id='+s.tasks[0].id)
  }
  assert.equal(s.tasks.length,2)
})
test('首页一句话保留数量与排除语义，明确确认才进入详情',async t=>{
  const s=fixture(t)
  const run=startList({},{describe:true})
  const dialog=s.popups.shift()
  assert.equal(dialog.editable,true)
  dialog.success({confirm:true,content:'明天社团路演，3支话筒，两根数据线，不带音响'})
  await new Promise(resolve=>setImmediate(resolve))
  const prompt=s.popups.shift()
  assert.equal(store.list().length,0)
  prompt.success({confirm:true})
  await run
  const row=store.list()[0]
  assert.equal(row.items.find(i=>i.name==='无线麦克风').qty,3)
  assert.equal(row.items.find(i=>i.name==='数据线').qty,2)
  assert.ok(!row.items.find(i=>i.name==='便携音箱'))
})
test('原任务已删、模板失效或离开页面后不生成其他场景清单', async t=>{
  const s=fixture(t), page={}
  await startList(page,{from:'missing'})
  await startList(page,{template:'bad'})
  assert.equal(s.notes.length,2)
  const run=startList(page,{template:'trip'})
  global.getCurrentPages=()=>[{}]
  s.popups.shift().success({confirm:true})
  await run
  assert.deepEqual(s.tasks,[])
  assert.deepEqual(s.urls,[])
})
