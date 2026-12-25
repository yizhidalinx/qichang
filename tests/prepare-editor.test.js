'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const domain = require('../miniprogram/core/domain')
const {pick} = require('../miniprogram/core/catalog')
const ai = require('../miniprogram/core/ai')
let component
global.Component = spec => { component = spec }
require('../miniprogram/components/prepare-editor/index')
delete global.Component

const event = (dataset, value) => ({currentTarget:{dataset},detail:{value}})
function mount(id = 'trip', confirmations = []) {
  const events = []
  global.wx = {
    showModal(opts) { opts.success({confirm: confirmations.shift()}) },
    showToast() {}
  }
  return {
    ...component.methods,
    events,
    data: {...structuredClone(component.data), task: domain.create(pick(id))},
    setData(patch) {
      for (const [k,v] of Object.entries(patch)) {
        if (k.startsWith('form.')) this.data.form[k.slice(5)] = v
        else this.data[k] = v
      }
    },
    triggerEvent(name, detail) {
      assert.equal(name, 'revise')
      assert.equal(detail.version, this.data.task.version)
      this.events.push(detail)
      this.data.task = domain.apply(this.data.task, {type:'revise', input:detail.input})
      component.observers['task.id, task.version'].call(this)
    }
  }
}
test('志愿服务初次进入即可直接检查漏项，双击只生成一次，原照片保留', async t => {
  const c = mount('aid',[true,true])
  t.mock.method(ai,'enabled',()=>true)
  const extra = {name:'分发登记表',group:'服务点',qty:1,role:'gear'}
  const plan = t.mock.method(ai,'plan',async () => [extra,extra])
  c.data.task.shots.check = 'wxfile://sample.jpg'
  component.lifetimes.attached.call(c)
  assert.ok(c.data.aiReady)
  assert.equal(c.data.mode,'')
  await Promise.all([c.suggest(),c.suggest()])
  assert.equal(c.events.length,1)
  assert.equal(c.data.task.items.length,6)
  assert.equal(c.data.task.shots.check,'wxfile://sample.jpg')
  assert.equal(plan.mock.callCount(),1)
  assert.equal(c.data.busy,false)
  assert.equal(c.data.mode,'')
  assert.equal(c.session,null)
})
test('准备阶段从折叠入口编辑单项，保留编号并避免传递任务运行字段', () => {
  const c = mount()
  assert.equal(c.data.mode,'')
  const start = structuredClone(c.data.task)
  c.toggle()
  c.edit(event({index:0}))
  c.change(event({field:'qty'},'8'))
  c.back()
  assert.deepEqual(c.data.task,start)
  c.edit(event({index:0}))
  c.change(event({field:'name'},'随身证件袋'))
  c.change(event({field:'qty'},'3'))
  c.change(event({field:'group'},'出门用品'))
  c.change(event({field:'type'},'2'))
  c.save()
  assert.equal(c.data.mode,'')
  const item = c.events[0].input.items[0]
  assert.deepEqual(item,{id:start.items[0].id,name:'随身证件袋',qty:3,group:'出门用品',role:'supply'})
  assert.equal(c.data.task.items[1].id,start.items[1].id)
  c.data.task.phase='active'
  c.toggle()
  assert.equal(c.data.mode,'')
})
test('添加后可单独移除，取消确认保留原物品', async () => {
  const c = mount('kit',[false,true])
  const size = c.data.task.items.length
  c.toggle()
  c.edit(event({action:'add'}))
  c.change(event({field:'name'},'收纳夹'))
  c.save()
  assert.equal(c.data.task.items.length,size+1)
  assert.equal(c.events[0].input.items[size].id,undefined)
  c.toggle()
  c.edit(event({index:size}))
  await c.remove()
  assert.equal(c.events.length,1)
  await c.remove()
  assert.equal(c.data.task.items.length,size)
})
test('行程可编辑站点和说明，保持顺序', () => {
  const c = mount('tour')
  c.toggle()
  c.edit(event({action:'info'}))
  c.change(event({field:'title'},'  延边散步  '))
  c.change(event({field:'context'},'早上集合'))
  c.change(event({field:'stops'},'甲地 → 乙地、丙地'))
  c.save()
  assert.equal(c.data.task.title,'延边散步')
  assert.equal(c.data.task.context,'早上集合')
  assert.deepEqual(c.events[0].input.stops,['甲地','乙地','丙地'])
})
test('AI 经两次确认后才加入去重建议，关闭或版本变化时丢弃延迟结果', async t => {
  const c = mount('trip',[false,true,false,true,true,true])
  t.mock.method(ai,'enabled',()=>true)
  const extra = {name:'额外用品',group:'随身物资',qty:1,role:'gear'}
  const plan = t.mock.method(ai,'plan',async () => [c.data.task.items[0],extra,extra])
  c.toggle()
  await c.suggest()
  assert.equal(plan.mock.callCount(),0)
  assert.equal(c.events.length,0)
  await c.suggest()
  assert.equal(c.events.length,0)
  const count = c.data.task.items.length
  await c.suggest()
  assert.equal(c.data.task.items.length,count+1)
  assert.deepEqual(Object.keys(plan.mock.calls[0].arguments[0].items[0]).sort(),['name','qty'])
  c.toggle()
  plan.mock.mockImplementation(async()=>{c.data.task.version++;return [{...extra,name:'延迟结果'}]})
  await c.suggest()
  assert.equal(c.events.length,1)
})
