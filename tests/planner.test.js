'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { planLocal } = require('../miniprogram/core/planner')
const { suggest, pick } = require('../miniprogram/core/catalog')
const corpus = require('../miniprogram/core/samples')
const queries = {
  "club": "下周学校社团招新，借麦克风办一场路演",
  "class": "周一要开班会，散场后恢复教室",
  "trip": "坐高铁出差需要带上笔记本电脑",
  "kit": "把电脑、鼠标、耳机和扩展坞分袋装好",
  "camp": "周日去湖边露营，要带帐篷",
  "tour": "带18名学生去博物馆研学",
  "aid": "20人去户外做志愿服务，可能下雨",
  "fair": "为爱心义卖摆摊准备物品"
}
for(const [id, query] of Object.entries(queries)){
  test('一句话匹配 · '+pick(id).title,()=>{
    assert.ok(!Object.values(corpus).flat().includes(query))
    const t=planLocal(query)
    assert.equal(t.id,id)
    assert.equal(t.scene,pick(id).scene)
    assert.ok(t.items.every(i=>i.qty>=1&&i.qty<=999))
  })
}
test('校园明确数量和不带的物品优先，原始清单保持不变',()=>{
  const plan=planLocal('明天社团路演，3支话筒，两根数据线，不带音响')
  assert.equal(plan.items.find(i=>i.name==='无线麦克风').qty,3)
  assert.equal(plan.items.find(i=>i.name==='数据线').qty,2)
  assert.ok(!plan.items.some(i=>i.name.includes('音箱')))
  assert.equal(pick('club').items[0].qty,2)
  assert.equal(planLocal('老师去上课带4支白板笔').items.find(i=>i.name==='白板笔').qty,4)
})
test('数码配件别名归并且分组保留',()=>{
  const plan=planLocal('数码套装，3根充电线，带电脑、两副耳机，不要带鼠标')
  assert.equal(plan.id,'kit')
  assert.deepEqual(plan.items.filter(i=>i.name.includes('数据线')).map(i=>[i.qty,i.group]),[[3,'配件袋']])
  assert.equal(plan.items.find(i=>i.name==='耳机').qty,2)
  assert.ok(!plan.items.some(i=>i.name.includes('鼠标')))
  assert.equal(planLocal(queries.trip).items.filter(i=>i.name==='笔记本电脑').length,1)
})
test('露营补帐篷，研学按人数配发讲解器',()=>{
  assert.equal(planLocal('周末去露营，带2顶帐篷').items.find(i=>i.name==='帐篷').qty,2)
  assert.equal(planLocal(queries.tour).items.find(i=>i.name==='无线讲解器').qty,18)
})
test('明天不应单独触发旅行，未识别则尊重当前的模板',()=>{
  assert.equal(suggest('明天我要整理资料'),'')
  assert.equal(planLocal('明天我要整理资料','class').id,'class')
})
