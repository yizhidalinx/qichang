'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { create, apply, stats, expected, snapshot, reuse } = require('../miniprogram/core/domain')

function input(scene = 'campus') {
  return {
    scene, title: '社团活动交接', templateId: 'camera', context: '教学楼 201',
    items: [
      { name: '相机', qty: 3, role: 'gear', group: '器材包' },
      { name: '饮用水', qty: 10, role: 'supply' },
      { name: '桌椅复位', qty: 1, role: 'site' }
    ]
  }
}

function check(task, index, checked = true) {
  return apply(task, { type: 'check', itemId: task.items[index].id, checked })
}

function begin(task) {
  return apply(check(check(task, 0), 1), { type: 'start' })
}

function all(task) {
  return check(check(check(task, 0), 1), 2)
}

function invalid(task, action, pattern = /[\u4e00-\u9fff]/) {
  const before = JSON.stringify(task)
  assert.throws(() => apply(task, action), pattern)
  assert.equal(JSON.stringify(task), before)
}

test('四种场景均可完成任务，开始后重置勾选，场地仅在执行中核对', () => {
  for (const scene of ['campus', 'life', 'tour', 'public']) {
    const original = input(scene)
    const t = create(original)
    assert.equal(t.scene, scene)
    assert.equal(t.phase, 'prepare')
    assert.equal(t.createdAt, t.updatedAt)
    assert.equal(new Set(t.items.map(row => row.id)).size, 3)
    assert.deepEqual(t.shots, { before: '', after: '', check: '' })
    original.items[0].name = '更改模板'
    assert.equal(t.items[0].name, '相机')
    assert.equal(stats(t).total, 2)
    assert.equal(stats(check(t, 0)).progress, 50)
    assert.equal(stats(check(check(t, 0), 0, false)).checked, 0)
    invalid(t, { type: 'start' }, /未核对/)
    invalid(t, { type: 'finish' })
    invalid(t, { type: 'reopen' })
    invalid(t, { type: 'check', itemId: t.items[2].id, checked: true }, /场地/)
    const active = begin(t)
    assert.equal(active.phase, 'active')
    assert.equal(active.version, t.version + 3)
    assert.equal(active.history.length, t.history.length + 3)
    assert.equal(active.updatedAt, active.history[0].at)
    assert.equal(stats(active).checked, 0)
    assert.equal(stats(active).total, 3)
    assert.equal(stats(active).canAdvance, false)
    invalid(active, { type: 'start' })
    invalid(check(check(active, 0), 1), { type: 'finish' }, /未核对/)
    const ready = all(active)
    assert.equal(stats(ready).canAdvance, true)
    const done = apply(ready, { type: 'finish' })
    assert.equal(done.phase, 'done')
    assert.equal(stats(done).progress, 100)
    assert.equal(stats(done).canAdvance, false)
    invalid(done, { type: 'check', itemId: done.items[0].id, checked: false }, /重新打开/)
    assert.equal(apply(done, { type: 'reopen' }).phase, 'active')
    assert.ok(t.items.every(i => !i.checked))
    assert.equal(t.history.length, 1)
  }
})

test('仅场地任务可以直接开始，完成前仍须核对', () => {
  const data = input()
  data.items = [data.items[2]]
  const t = create(data)
  assert.equal(stats(t).canAdvance, true)
  const started = apply(t, { type: 'start' })
  assert.equal(stats(started).progress, 0)
  assert.equal(stats(check(started, 0)).canAdvance, true)
})

test('同一器材分人借出、分次归还，核对失效，历史版本和各笔欠数独立', () => {
  const t = create(input('campus'))
  const row = t.items[0]
  const lend = { type: 'lend', itemId: row.id, who: '甲', qty: 2 }
  invalid(t, lend)
  const ready = all(begin(t))
  const first = apply(ready, lend)
  assert.equal(first.items[0].checked, false)
  assert.equal(first.items[1].checked, true)
  assert.equal(expected(first, row), 1)
  invalid(first, lend, /超过/)
  const second = apply(first, { ...lend, who: '乙', qty: 1 })
  const [one, two] = second.items[0].loans
  assert.notEqual(one.id, two.id)
  assert.equal(stats(second).outstanding, 3)
  assert.equal(expected(second, row), 0)
  const checked = check(second, 0)
  invalid(checked, { type: 'finish' }, /未归还/)
  const ret = { type: 'return', itemId: row.id, loanId: one.id, qty: 1 }
  invalid(checked, { ...ret, qty: 3 }, /超过/)
  invalid(checked, { ...ret, loanId: '不存在' })
  const partial = apply(checked, ret)
  assert.equal(partial.items[0].checked, false)
  assert.equal(one.qty, 2)
  assert.deepEqual(partial.items[0].loans.map(l => l.qty), [1, 1])
  const remaining = apply(partial, ret)
  assert.deepEqual(remaining.items[0].loans, [two])
  invalid(remaining, ret)
  const returned = apply(remaining, { ...ret, loanId: two.id })
  assert.equal(expected(returned, row), 3)
  assert.equal(stats(returned).outstanding, 0)
  assert.equal(stats(check(returned, 0)).canAdvance, true)
})

test('发放和撤回双向校验库存，禁止跨类型操作与越界数量', () => {
  const original = create(input('public'))
  const [gear, supply, site] = original.items
  const issue = { type: 'issueSupply', itemId: supply.id, qty: 10 }
  invalid(original, issue)
  const t = all(begin(original))
  for (const other of [gear, site]) invalid(t, { ...issue, itemId: other.id })
  for (const other of [supply, site]) {
    invalid(t, { type: 'lend', itemId: other.id, qty: 1, who: '甲' })
    invalid(t, { type: 'return', itemId: other.id, qty: 1, loanId: '缺失' })
  }
  for (const qty of [-1, 0, 1.2, Infinity, NaN, '1', 11]) invalid(t, { ...issue, qty })
  const issued = apply(t, issue)
  assert.equal(issued.items[1].checked, false)
  assert.equal(expected(issued, supply), 0)
  invalid(issued, { ...issue, qty: 1 })
  invalid(issued, { ...issue, qty: -11 })
  const back = apply(check(issued, 1), { ...issue, qty: -4 })
  assert.equal(back.items[1].checked, false)
  assert.equal(back.items[1].issued, 6)
  assert.equal(expected(back, supply), 4)
  assert.equal(stats(check(back, 1)).canAdvance, true)
})

test('站点完成可撤回，异常可拍照和处理，两个条件独立阻止完成', () => {
  const data = input('tour')
  data.stops = ['集合点', '景区出口']
  const t = create(data)
  const noted = apply(t, { type: 'issue', text: '少一根线', photo: 'wxfile://issue' })
  const active = all(begin(noted))
  assert.equal(stats(active).unresolved, 1)
  assert.equal(stats(active).blockers.length, 2)
  assert.equal(active.issues[0].photo, 'wxfile://issue')
  const resolve = { type: 'resolve', issueId: active.issues[0].id }
  const fixed = apply(active, resolve)
  assert.equal(stats(fixed).unresolved, 0)
  invalid(fixed, resolve)
  invalid(fixed, { type: 'finish' }, /站点/)
  const visit = { type: 'stop', stopId: t.stops[0].id, done: true }
  const visited = apply(apply(fixed, visit), { ...visit, stopId: t.stops[1].id })
  assert.equal(stats(visited).canAdvance, true)
  assert.equal(stats(apply(visited, { ...visit, done: false })).canAdvance, false)
  invalid(apply(visited, { type: 'issue', text: '漏查' }), { type: 'finish' }, /异常/)
  assert.equal(apply(visited, { type: 'finish' }).phase, 'done')
})

test('照片、借用人和异常不会进入快照或新任务', () => {
  const data = input('life')
  data.stops = ['行前']
  let t = begin(create(data))
  for (const key of ['before', 'after', 'check']) {
    t = apply(t, { type: 'shot', key, path: 'wxfile://' + key })
    assert.equal(t.shots[key], 'wxfile://' + key)
  }
  t = apply(t, { type: 'lend', who: '甲', qty: 1, itemId: t.items[0].id })
  t = apply(t, { type: 'issueSupply', qty: 3, itemId: t.items[1].id })
  t = apply(t, { type: 'issue', text: '检查票据' })
  t = apply(t, { type: 'stop', stopId: t.stops[0].id, done: true })
  assert.deepEqual(snapshot(t), {
    scene: 'life', phase: 'active', total: 3, checked: 0, progress: 0, outstanding: 1, unresolved: 1
  })
  const template = reuse(t)
  assert.deepEqual(template.items[0], data.items[0])
  assert.deepEqual(template.stops, data.stops)
  const fresh = create(template)
  assert.notEqual(fresh.id, t.id)
  assert.equal(fresh.phase, 'prepare')
  assert.equal(fresh.context, t.context)
  assert.equal(fresh.stops[0].done, false)
  assert.equal(fresh.items[0].loans.length, 0)
  assert.equal(fresh.items[1].issued, 0)
  assert.equal(fresh.issues.length, 0)
  assert.equal(fresh.history.length, 1)
  assert.deepEqual(fresh.shots, { before: '', after: '', check: '' })
  template.items[0].name = '新名称'
  assert.equal(t.items[0].name, '相机')
})

test('拒绝无效模板、标识、照片键和标签，操作失败不改变任务', () => {
  for (const bad of [null, {}, input('other'), { ...input(), items: [] },
    { ...input(), title: ' ' }, { ...input(), stops: [''] }]) {
    assert.throws(() => create(bad), /[\u4e00-\u9fff]/)
  }
  for (const bad of [{ role: 'food' }, { name: '' }, { qty: 0 }, { qty: 1.5 }, { qty: -1 }]) {
    assert.throws(() => create({ ...input(), items: [{ ...input().items[0], ...bad }] }))
  }
  const task = begin(create(input()))
  const itemId = task.items[0].id
  for (const action of [
    null, { type: 'delete' }, { type: 'check', itemId, checked: 'false' },
    { type: 'check', itemId: 'X', checked: true }, { type: 'issue', text: '  ' },
    { type: 'shot', key: '__proto__', path: 'x' }, { type: 'shot', key: 'after', path: '' },
    { type: 'lend', who: ' ', qty: 1, itemId }, { type: 'lend', who: '甲', qty: -1, itemId },
    { type: 'stop', stopId: 'X', done: true }, { type: 'resolve', issueId: 'X' }
  ]) invalid(task, action)
})
