'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const api = require('../miniprogram/core/campus')
const config = require('../miniprogram/core/campus-config')

const sample = (me = {}) => ({
  mode: 'cloud', demo: false,
  me: Object.assign({
    id: 'user1', school: '', name: '', number: '',
    role: 'student', status: 'none', club: '', clubStatus: 'none'
  }, me),
  users: [], loans: [], signups: [], books: [], events: []
})

function mount(t, run, name = 'campus-identity') {
  const old = { wx: global.wx, Page: global.Page, demo: config.demo, env: config.cloudEnv }
  const messages = []
  let page
  config.demo = false
  config.cloudEnv = 'test-only'
  t.mock.method(api, 'run', run)
  global.wx = {
    hideShareMenu() {}, stopPullDownRefresh() {},
    showToast(o) { messages.push(o.title) },
    showModal(o) { o.success({ confirm: true }) }
  }
  global.Page = definition => { page = definition }
  const file = require.resolve('../miniprogram/pages/' + name + '/index')
  delete require.cache[file]
  require(file)
  page.setData = patch => Object.assign(page.data, patch)
  page.messages = messages
  t.after(() => {
    page.onUnload()
    global.wx = old.wx
    global.Page = old.Page
    config.demo = old.demo
    config.cloudEnv = old.env
    delete require.cache[file]
  })
  return page
}

function edit(page, key, value) {
  page.field({ currentTarget: { dataset: { key } }, detail: { value } })
}

test('首次微信登录后申请校园身份，下拉与切回保持未提交输入，审核通过后改用校方信息', async t => {
  let view = sample()
  const page = mount(t, async (action, payload) => {
    if (action === 'profile') {
      view = sample(Object.assign({}, payload, { status: 'pending' }))
    }
    return view
  })
  await page.onShow()
  assert.equal(page.data.cloud, true)
  assert.equal(page.data.demo, false)
  assert.equal(page.data.manager, false)
  assert.equal(page.data.role, '微信用户')
  edit(page, 'name', '小林')
  edit(page, 'school', '示例学院')
  edit(page, 'number', 'S001')
  await page.onPullDownRefresh()
  page.onHide()
  await page.onShow()
  assert.equal(page.data.name, '小林')
  assert.equal(page.data.school, '示例学院')
  page.submit()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.data.me.status, 'pending')
  edit(page, 'number', 'S002')
  await page.onPullDownRefresh()
  assert.equal(page.data.number, 'S002')
  view = sample({ status: 'approved', number: 'S001', name: '小林' })
  await page.retry()
  assert.equal(page.data.number, 'S001')
  assert.equal(page.data.role, '学生')
  edit(page, 'club', '读书会')
  await page.onPullDownRefresh()
  assert.equal(page.data.club, '读书会')
  view = sample({ id: 'anotherUser' })
  await page.onShow()
  assert.equal(page.data.club, '')
})

test('云服务异常只提示重试，学生无法通过页面发起配对或切换身份', async t => {
  const calls = []
  const page = mount(t, async action => {
    calls.push(action)
    if (calls.length === 1) throw new Error('未配置云环境')
    return sample({ status: 'approved' })
  })
  await page.onShow()
  assert.match(page.data.error, /未配置/)
  assert.equal(page.data.ready, false)
  assert.equal(page.data.canLocal, false)
  await page.retry()
  await page.pairing()
  page.switchRole({ currentTarget: { dataset: { actor: 'admin' } } })
  assert.equal(page.data.ready, true)
  assert.deepEqual(calls, ['view', 'view'])
})

test('微信审核弹窗提交打开时的修订号，刷新列表后不自动接受新申请', async t => {
  const v = sample({ role: 'admin', status: 'approved' })
  v.users = [
    { id: 'A', name: '同学甲', status: 'pending', profileRevision: 2 },
    { id: 'B', name: '同学乙', status: 'approved', clubStatus: 'pending', profileRevision: 2, clubRevision: 3 },
    { id: 'C', name: '同学丙', status: 'pending' }
  ]
  const calls = []
  const page = mount(t, async (action, payload) => {
    if (action !== 'view') calls.push([action, payload])
    return v
  })
  let confirm
  wx.showModal = o => { confirm = () => o.success({ confirm: true }) }
  await page.onShow()
  for (const [key, approve] of [['A-s', true], ['B-c', false], ['C-s', true]]) {
    page.review({ currentTarget: { dataset: { key, approve } } })
    Object.assign(v.users.find(u => u.id === key[0]), { profileRevision: 9, clubRevision: 10 })
    await page.onPullDownRefresh()
    confirm()
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.deepEqual(calls, [
    ['verify', { userId: 'A', approve: true, applicationRevision: 2 }],
    ['verifyClub', { userId: 'B', approve: false, applicationRevision: 3 }],
    ['verify', { userId: 'C', approve: true, applicationRevision: 0 }]
  ])
})

test('管理员配对码只在主动请求时显示，遵循服务端到期时间和两分钟上限', async t => {
  let now = 1900000000000
  t.mock.method(Date, 'now', () => now)
  let requests = 0
  const page = mount(t, async action => {
    const v = sample({ role: 'admin', status: 'approved' })
    if (action === 'pairCode') {
      requests++
      v.pairCode = 'ABCDE23456'
      if (requests === 1) v.pairExpiresAt = now + 5000
    }
    return v
  })
  await page.onShow()
  assert.equal(page.data.pairCode, '')
  await page.pairing()
  await page.pairing()
  assert.equal(requests, 1)
  assert.equal(page.data.pairCode, 'ABCDE23456')
  assert.equal(page.data.pairSeconds, 5)
  now += 5000
  page.countDown()
  assert.equal(page.data.expired, true)
  assert.equal(page.data.pairCode, '')
  await page.pairing()
  assert.equal(page.data.pairSeconds, 120)
  page.onHide()
  assert.equal(page.data.pairCode, '')
  assert.equal(page._timer, null)
  assert.deepEqual(page.messages, [])
})

test('切出后才返回的配对响应不能重新显示旧码或覆盖新角色', async t => {
  let resolveCode
  let current = sample({ role: 'org', status: 'approved' })
  const page = mount(t, action => action === 'pairCode'
    ? new Promise(resolve => { resolveCode = resolve }) : Promise.resolve(current))
  await page.onShow()
  const pending = page.pairing()
  page.onHide()
  current = sample({ status: 'approved' })
  await page.onShow()
  resolveCode(Object.assign(sample({ role: 'org', status: 'approved' }), { pairCode: 'ABCDEF2345' }))
  await pending
  assert.equal(page.data.manager, false)
  assert.equal(page.data.pairCode, '')
  assert.equal(page._timer, null)
})

test('校园大厅回到前台并下拉刷新，展示电脑端更新的角色与待审核数', async t => {
  let v = sample()
  const hall = mount(t, async () => v, 'campus')
  await hall.onShow()
  assert.equal(hall.data.cloud, true)
  assert.equal(hall.data.verified, false)
  assert.equal(hall.data.status, '申请校园认证')
  hall.onHide()
  v = sample({ role: 'admin', status: 'approved' })
  await hall.onShow()
  assert.equal(hall.data.manager, true)
  v.users = [{ status: 'pending' }]
  await hall.onPullDownRefresh()
  assert.equal(hall.data.review, 1)
})
