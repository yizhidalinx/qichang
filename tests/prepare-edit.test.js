'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { create, apply, stats } = require('../miniprogram/core/domain')

const gear = { name: '相机', qty: 1, group: '器材包', role: 'gear' }
const supply = { name: '瓶装水', qty: 8, group: '补给点', role: 'supply' }
const data = { scene: 'campus', title: '活动物资', context: '礼堂', templateId: 'club', items: [gear, supply] }

function edit(task, changes) {
  return apply(task, { type: 'revise', input: { ...data, items: task.items, ...changes } })
}

function checked(task) {
  return task.items.reduce((t, item) => apply(t, { type: 'check', itemId: item.id, checked: true }), task)
}

test('编辑保留活动归属、历史、照片和异常，重排后勾选跟随原物品', () => {
  const original = { ...create(data), campusEvent: 'event1', campusOwner: 'organizer' }
  const withPhoto = apply(original, { type: 'shot', key: 'before', path: 'wxfile://before' })
  const task = checked(apply(withPhoto, { type: 'issue', text: '支架松动', photo: 'wxfile://issue' }))
  const before = structuredClone(task)
  const edited = edit(task, {
    id: 'new', scene: 'life', campusEvent: 'x', campusOwner: 'y', templateId: 'kit',
    title: '  活动物资清单 ', context: ' 后台 ', issues: [], shots: {},
    items: [task.items[1], { ...task.items[0], name: ' 相机 ', checked: false }]
  })
  assert.deepEqual(task, before)
  for (const key of ['id', 'scene', 'phase', 'templateId', 'campusEvent', 'campusOwner', 'issues', 'shots', 'createdAt']) {
    assert.deepEqual(edited[key], task[key])
  }
  assert.equal(edited.title, '活动物资清单')
  assert.equal(edited.context, '后台')
  assert.deepEqual(edited.items, task.items.slice().reverse())
  assert.equal(edited.version, task.version + 1)
  assert.deepEqual(edited.history.slice(1), task.history)
  assert.equal(edited.history[0].text, '修改清单')
})

test('名称、分组、类型或数量变化时只取消对应勾选，拒绝借还与发放字段注入', () => {
  const task = checked(create(data))
  for (const patch of [{ name: '云台' }, { group: '设备箱' }, { role: 'supply' }, { qty: 999 }]) {
    const updated = { ...task.items[0], ...patch, checked: true, issued: 2, loans: [{ qty: 2 }] }
    const result = edit(task, { items: [updated, task.items[1]] })
    assert.deepEqual(result.items[0], { ...task.items[0], ...patch, checked: false })
    assert.deepEqual(result.items[1], task.items[1])
    assert.equal(stats(result).checked, 1)
    assert.throws(() => apply(result, { type: 'start' }), /未核对/)
  }
})

test('新物品允许不同分组同名，替换时不复用旧编号', () => {
  const task = checked(create(data))
  const input = [{ ...gear, group: '备用箱', checked: true }, task.items[0], supply]
  const first = edit(task, { items: input })
  const second = edit(first, { items: input })
  assert.equal(first.items[1].id, task.items[0].id)
  assert.equal(first.items[0].checked, false)
  assert.equal(first.items[2].checked, false)
  const ids = [task.items[1].id, ...first.items.map(i => i.id), second.items[0].id, second.items[2].id]
  assert.equal(new Set(ids).size, ids.length)
  assert.throws(() => edit(first, { items: task.items }), /未找到/)
})

test('拒绝重复编号、同组重名、无效数量、空清单、过长清单和仅场地清单', () => {
  const task = create(data)
  const before = structuredClone(task)
  const thirty = Array.from({ length: 30 }, (_, i) => ({ ...gear, name: '相机' + i }))
  assert.equal(edit(task, { items: thirty }).items.length, 30)
  for (const items of [
    [], [null], [...thirty, supply], [{ ...gear, role: 'site' }], [{ ...gear, role: 'invalid' }],
    [task.items[0], { ...supply, id: task.items[0].id }],
    [gear, { ...gear, group: '器材包 ', name: ' 相机' }]
  ]) assert.throws(() => edit(task, { items }))
  for (const qty of [0, -2, 1000, 1.5, '3']) {
    assert.throws(() => edit(task, { items: [{ ...gear, qty }] }), /数量/)
  }
  assert.throws(() => edit(task, { title: ' ' }), /任务名称/)
  assert.deepEqual(task, before)
})

test('行程修改校验站点名称和数量，开始或结束后拒绝改动清单', () => {
  const trip = create({ ...data, scene: 'tour', stops: ['起点'] })
  for (const stops of [undefined, [], [' '], Array(13).fill('站')]) {
    assert.throws(() => edit(trip, { stops }), /站点/)
  }
  const names = Array.from({ length: 12 }, (_, i) => '站点' + i)
  const revised = edit(trip, { stops: names })
  assert.deepEqual(revised.stops.map(s => s.name), names)
  assert.equal(new Set(revised.stops.map(s => s.id)).size, 12)
  const active = apply(checked(create(data)), { type: 'start' })
  assert.throws(() => edit(active, {}), /准备/)
  const done = apply(checked(active), { type: 'finish' })
  assert.throws(() => edit(done, {}), /完成/)
})
