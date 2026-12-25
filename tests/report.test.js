'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const domain = require('../miniprogram/core/domain')
const store = require('../miniprogram/core/store')

function loadPage(name) {
  let page
  global.Page = options => { page = options }
  try { require('../miniprogram/pages/' + name + '/index.js') } finally { delete global.Page }
  return () => ({ ...page, data: { ...page.data }, setData(values) { Object.assign(this.data, values) } })
}

const report = loadPage('report')
const share = loadPage('share')
function fixture() {
  return domain.create({
    title: '私密标题', context: '私人说明', scene: 'life',
    items: [{ name: '私人物品', qty: 2, role: 'gear' }]
  })
}

function activeTask() {
  let task = fixture()
  const itemId = task.items[0].id
  task = domain.apply(task, { type: 'check', itemId, checked: true })
  task = domain.apply(task, { type: 'start' })
  task = domain.apply(task, { type: 'lend', itemId, qty: 1, who: '借用人小王' })
  return domain.apply(task, { type: 'issue', text: '异常描述', photo: 'wxfile://usr/private.jpg' })
}

test('分享与复制排除标题、人员、照片、清单和本机编号，接收方不读本地任务', async t => {
  const task = activeTask()
  const get = t.mock.method(store, 'get', () => task)
  const local = report()
  local.onLoad({ id: task.id })
  local.onShow()
  let copied, url
  global.wx = {
    showModal: options => options.success({confirm:true}),
    setClipboardData: options => { copied = options.data },
    navigateTo: options => { url = options.url }
  }
  t.after(() => { delete global.wx })
  local.copySummary()
  const create = t.mock.method(store, 'create', input => domain.create(input))
  await local.reuse()
  assert.equal(url, '/pages/detail/index?id=' + create.mock.calls[0].result.id)
  assert.deepEqual(create.mock.calls[0].arguments[0], domain.reuse(task))
  const msg = local.onShareAppMessage()
  assert.equal(msg.imageUrl, '/assets/scene-life.png')
  assert.equal(msg.path, '/pages/report/index?scene=life&phase=active&total=1&checked=0&outstanding=1&unresolved=1')
  assert.doesNotMatch(JSON.stringify(msg) + copied, /私密标题|私人说明|私人物品|借用人小王|异常描述|wxfile/)
  assert.ok(!JSON.stringify(msg).includes(task.id) && !copied.includes(task.id))
  assert.match(copied, /无云同步/)
  const remote = report()
  remote.onLoad(Object.fromEntries(new URLSearchParams(msg.path.split('?')[1])))
  remote.onShow()
  remote.onShow()
  assert.equal(remote.data.remote, true)
  assert.equal(remote.data.title, '')
  assert.deepEqual(remote.data.snapshot, domain.snapshot(task))
  assert.deepEqual(remote.onShareAppMessage(), msg)
  await remote.reuse()
  assert.equal(get.mock.callCount(), 2)
  assert.equal(create.mock.callCount(), 1)
})

test('拒绝未知字段、混合本机编号、非法数量及阶段矛盾，不回退本机查询', t => {
  const get = t.mock.method(store, 'get', () => null)
  const query = { scene: 'life', phase: 'prepare', total: '1', checked: '0', outstanding: '0', unresolved: '0' }
  for (const invalid of [
    { scene: 'work' }, { scene: 'other' }, { scene: '__proto__' }, { phase: 'constructor' }, { checked: '2' },
    { checked: '-1' }, { total: '1.5' }, { total: '1e3' }, { title: 'extra' }, { total: '999999999999' },
    { id: fixture().id }, { phase: 'done' }, { outstanding: '1' }, { phase: 'active', total: '0' }
  ]) {
    const page = report()
    page.onLoad({ ...query, ...invalid })
    assert.ok(page.data.error)
    assert.equal(page.data.snapshot, null)
    assert.equal(page.onShareAppMessage().path, '/pages/home/index')
  }
  assert.equal(get.mock.callCount(), 0)
})

test('纯场地准备阶段和已完成回执支持静态查看', () => {
  for (const [phase, count] of [['prepare', '0'], ['done', '1']]) {
    const page = report()
    page.onLoad({ scene: 'campus', phase, total: count, checked: count, outstanding: '0', unresolved: '0' })
    assert.equal(page.data.snapshot.progress, 100)
  }
})

test('本机回执在返回时重新读取，已删除任务清空摘要', t => {
  const task = fixture()
  const page = report()
  let local = task
  t.mock.method(store, 'get', () => local)
  page.onLoad({ id: task.id })
  page.onShow()
  assert.equal(page.data.snapshot.phase, 'prepare')
  local = null
  page.onShow()
  assert.ok(page.data.error)
  assert.equal(page.data.snapshot, null)
})

test('协作页只把借还和异常列为待办，最近五条可进回执，空状态可直接选清单', async t => {
  const pending = activeTask()
  let rows = [pending, ...Array.from({ length: 5 }, fixture)]
  t.mock.method(store, 'list', () => rows)
  let url
  global.wx = { navigateTo: options => { url = options.url } }
  t.after(() => { delete global.wx })
  const tab = share()
  tab.onShow()
  assert.equal(tab.data.pending.length, 1)
  assert.equal(tab.data.outstanding, 1)
  assert.equal(tab.data.unresolved, 1)
  assert.equal(tab.data.recent.length, 5)
  const event = { currentTarget: { dataset: { id: pending.id } } }
  tab.openDetail(event)
  assert.equal(url, '/pages/detail/index?id=' + pending.id)
  tab.openReport(event)
  assert.equal(url, '/pages/report/index?id=' + pending.id)
  rows = []
  tab.onShow()
  assert.equal(tab.data.total, 0)
  assert.equal(tab.data.pending.length, 0)
  wx.showActionSheet = args => args.success({tapIndex: 0})
  const create = t.mock.method(store, 'create', input => domain.create(input))
  await tab.createTask()
  assert.equal(url, '/pages/detail/index?id=' + create.mock.calls[0].result.id)
})
