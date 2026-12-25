'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const { createCampusServer } = require('../campus-server/server')

// All identities are synthetic. The production branch always receives a fake
// exchange function, so even a failed login makes no requests to WeChat.
const env = {
  QICHANG_MODE: 'production',
  WX_APP_ID: 'test-only-app',
  WX_APP_SECRET: 'unused-in-tests',
  QICHANG_ADMIN_PASSWORD: 'mock-only-admin-password',
  QICHANG_ADMIN_OPENID: 'test-only-administrator'
}
const profiles = new Map([
  ['loginA', 'test-only-student-a'], ['loginB', 'test-only-student-b'],
  ['loginAdmin', env.QICHANG_ADMIN_OPENID]
])

async function start(t, demo = true) {
  const options = demo ? { demo: true } : { env, exchange: async code => profiles.get(code) }
  const server = createCampusServer({ ...options, database: ':memory:' })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const port = server.address().port

  function request(headers, action, payload) {
    return new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, method: 'POST', path: '/api/campus', agent: false,
        headers: { 'Content-Type': 'application/json', ...headers }
      }, res => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', chunk => { text += chunk })
        res.on('error', reject)
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(text), headers: res.headers })
          } catch (err) { reject(err) }
        })
      })
      req.setTimeout(5000, () => req.destroy(new Error('本机接口超时')))
      req.on('error', reject)
      req.end(JSON.stringify({ action, payload }))
    })
  }

  // Each client maintains its own mini-program bearer token or browser cookie.
  function client(kind) {
    const mini = kind === 'mini'
    const headers = { 'X-Qichang': kind }
    if (!mini) headers.Origin = 'http://127.0.0.1:' + port
    async function send(action = 'view', payload = {}) {
      const r = await request(headers, action, payload)
      assert.equal(r.headers['cache-control'], 'no-store')
      if (r.body.ok && r.body.data.token) {
        assert.ok(mini)
        headers.Authorization = 'Bearer ' + r.body.data.token
      }
      if (r.headers['set-cookie']) {
        assert.ok(!mini)
        const cookie = r.headers['set-cookie'][0]
        assert.match(cookie, /HttpOnly/i)
        assert.match(cookie, /SameSite=Strict/i)
        if (!demo) assert.match(cookie, /; Secure/i)
        headers.Cookie = cookie.split(';')[0]
      }
      return r
    }
    async function run(action = 'view', payload = {}) {
      const r = await send(action, payload)
      assert.equal(r.status, 200, action + ': ' + (r.body.error || r.status))
      assert.equal(r.body.ok, true)
      if (action !== 'logout') {
        assert.equal(r.body.data.mode, 'server')
        assert.equal(r.body.data.demo, demo)
      }
      return r.body.data
    }
    async function denied(action, payload, status = 400) {
      const r = await send(action, payload)
      assert.equal(r.status, status, action)
      assert.equal(r.body.ok, false)
      assert.ok(r.body.error)
      assert.equal(r.body.data, undefined)
    }
    return { run, denied, send }
  }
  return { mini: () => client('mini'), web: () => client('campus') }
}

function newEvent(review = false) {
  const now = Date.now()
  return {
    title: '联调读书会', category: '阅读', description: '测试活动', place: '阅览室',
    start: now + 7200000, end: now + 10800000, deadline: now + 3600000, capacity: 1, review
  }
}

test('演示环境中小程序学生报名，网页管理员审核，活动负责人核销，票码仅学生可见', async t => {
  const server = await start(t)
  const student = server.mini()
  const web = server.web()
  const org = server.web()
  const guest = server.mini()
  const initial = await student.run()
  assert.equal(initial.actor, 'student')
  assert.equal((await web.run()).actor, 'admin')
  await org.run('switchActor', { actor: 'org' })
  await guest.run('switchActor', { actor: 'guest' })
  const eventId = initial.events[1].id
  await guest.denied('signup', { eventId })
  const pending = await student.run('signup', { eventId })
  assert.equal(pending.signups[0].status, 'pending')
  const signupId = pending.signups[0].id
  assert.equal((await org.run()).events[1].pending, 1)
  assert.equal((await guest.run()).signups.length, 0)
  await student.denied('reviewSignup', { signupId, approve: true })
  const reviewed = await web.run('reviewSignup', { signupId, approve: true })
  assert.equal(reviewed.signups[0].code, '')
  assert.equal(reviewed.events[1].joined, 1)
  assert.equal((await org.run()).signups[0].code, '')
  const code = (await student.run()).signups[0].code
  assert.match(code, /^[A-Z0-9]{10}$/)
  await student.denied('checkin', { eventId, code })
  await org.run('checkin', { eventId, code })
  await web.denied('checkin', { eventId, code })
  assert.equal((await student.run()).signups[0].status, 'checked')
  assert.equal((await web.run()).actor, 'admin')
  await org.denied('pairCode', {}, 403)
})

test('两端同时预约最后一本共享书只有一人成功，借还全过程守恒', async t => {
  const server = await start(t)
  const a = server.mini()
  const b = server.web()
  const admin = server.web()
  const book = (await a.run()).books.find(row => row.source === 'peer' && row.available === 1)
  const bookId = book.id
  await b.run('switchActor', { actor: 'org' })
  await admin.run()
  const clients = [a, b]
  const responses = await Promise.all(clients.map(c => c.send('reserve', { bookId })))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 400])
  const won = responses.findIndex(r => r.body.ok)
  const winner = clients[won]
  const other = clients[1 - won]
  const hold = (await winner.run()).loans[0]
  assert.equal(hold.status, 'reserved')
  const after = await other.run()
  assert.equal(after.books.find(b => b.id === bookId).available, 0)
  assert.equal(after.loans.length, 0)
  assert.equal((await admin.run()).loans[0].code, '')
  await other.denied('cancelLoan', { loanId: hold.id })
  await winner.denied('checkout', { bookId, code: hold.code })
  await admin.run('checkout', { bookId, code: hold.code })
  await admin.denied('checkout', { bookId, code: hold.code })
  await other.denied('renew', { loanId: hold.id })
  const extended = await winner.run('renew', { loanId: hold.id })
  assert.equal(extended.loans[0].renewed, true)
  await winner.denied('renew', { loanId: hold.id })
  await winner.denied('returnBook', { loanId: hold.id })
  await admin.run('returnBook', { loanId: hold.id })
  await admin.denied('returnBook', { loanId: hold.id })
  assert.equal((await winner.run()).loans[0].status, 'returned')
  assert.equal((await other.run()).books.find(b => b.id === bookId).available, 1)
  await other.run('reserve', { bookId })
  assert.equal((await admin.run()).loans.length, 2)
})

test('并发抢最后一席仅有一条报名记录，取消后另一端可重新报名', async t => {
  const server = await start(t)
  const web = server.web()
  const a = server.mini()
  const b = server.mini()
  await web.run()
  await a.run()
  await b.run('switchActor', { actor: 'org' })
  const eventId = (await web.run('createEvent', newEvent())).events[0].id
  const clients = [a, b]
  const rs = await Promise.all(clients.map(c => c.send('signup', { eventId })))
  assert.deepEqual(rs.map(r => r.status).sort(), [200, 400])
  const won = rs.findIndex(r => r.body.ok)
  const initial = await web.run()
  assert.equal(initial.signups.length, 1)
  assert.equal(initial.events[0].joined, 1)
  const signupId = initial.signups[0].id
  await clients[1 - won].denied('cancelSignup', { signupId })
  await clients[won].run('cancelSignup', { signupId })
  await clients[1 - won].run('signup', { eventId })
  assert.equal((await web.run()).events[0].joined, 1)
})

test('正式模式只接受已登录身份，微信模拟换取身份与管理密码会话互不串号，退出后失效', async t => {
  const server = await start(t, false)
  const wx = server.mini()
  const web = server.web()
  await web.denied('view', {}, 401)
  await wx.denied('view', {}, 401)
  await wx.denied('wxLogin', { code: 'invalid' }, 401)
  await web.denied('adminLogin', { password: 'incorrect' }, 401)
  const user = await wx.run('wxLogin', { code: 'loginA' })
  assert.equal(user.me.status, 'none')
  assert.ok(user.token)
  assert.equal(user.users.length, 0)
  assert.equal(user.events.length, 0)
  assert.doesNotMatch(JSON.stringify(user), /test-only-student-a/)
  await wx.denied('switchActor', { actor: 'admin' }, 403)
  await wx.denied('pairCode', {}, 403)
  const admin = await web.run('adminLogin', { password: env.QICHANG_ADMIN_PASSWORD })
  assert.equal(admin.actor, 'admin')
  assert.equal(admin.users.length, 1)
  assert.equal(admin.token, undefined)
  await web.denied('switchActor', { actor: 'student' }, 403)
  await web.denied('pairCode', {}, 403)
  await wx.run('profile', { name: '测试学生', school: '示范大学', number: 'S1001' })
  const inbox = await web.run()
  assert.equal(inbox.users.find(row => row.id === user.actor).status, 'pending')
  await wx.denied('verify', { userId: user.actor, approve: true })
  await web.run('verify', { userId: user.actor, approve: true, applicationRevision: inbox.users.find(row => row.id === user.actor).profileRevision })
  assert.equal((await wx.run()).me.status, 'approved')
  await wx.denied('pairCode', {}, 403)
  const adminWx = server.mini()
  const adminUser = await adminWx.run('wxLogin', { code: 'loginAdmin' })
  assert.equal(adminUser.me.role, 'admin')
  assert.equal((await wx.run()).me.role, 'student')
  await web.run('logout')
  await web.denied('view', {}, 401)
  assert.equal((await adminWx.run()).actor, 'admin')
  await wx.run('logout')
  await wx.denied('view', {}, 401)
  assert.equal((await wx.run('wxLogin', { code: 'loginA' })).me.status, 'approved')
})

test('正式社团账号授权网页，换码使旧码失效，同一授权码并发只用一次，仅能管理本社团', async t => {
  const server = await start(t, false)
  const wx = server.mini()
  const admin = server.web()
  const other = server.mini()
  const org = await wx.run('wxLogin', { code: 'loginA' })
  const student = await other.run('wxLogin', { code: 'loginB' })
  await admin.run('adminLogin', { password: env.QICHANG_ADMIN_PASSWORD })
  for (const [client, user, number] of [[wx, org, 'S101'], [other, student, 'S102']]) {
    const profile = await client.run('profile', { name: '同学' + number, school: '示范大学', number })
    await admin.run('verify', { userId: user.actor, approve: true, applicationRevision: profile.me.profileRevision })
  }
  const application = await wx.run('applyClub', { club: '读书社' })
  await wx.denied('pairCode', {}, 403)
  await admin.run('verifyClub', { userId: org.actor, approve: true, applicationRevision: application.me.clubRevision })
  const previous = (await wx.run('pairCode')).pairCode
  const code = (await wx.run('pairCode')).pairCode
  assert.match(code, /^[A-Z0-9]{10}$/)
  await server.web().denied('pairLogin', { code: previous }, 401)
  const browsers = [server.web(), server.web()]
  const replies = await Promise.all(browsers.map(browser => browser.send('pairLogin', { code })))
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 401])
  const paired = browsers[replies.findIndex(r => r.body.ok)]
  const current = await paired.run()
  assert.equal(current.actor, org.actor)
  assert.equal(current.me.role, 'org')
  assert.equal(current.users.length, 0)
  assert.equal(current.pairCode, undefined)
  await paired.denied('verify', { userId: student.actor, approve: true })
  const foreignId = (await admin.run('createEvent', newEvent())).events[0].id
  await paired.denied('closeEvent', { eventId: foreignId })
  await other.run('signup', { eventId: foreignId })
  assert.equal((await paired.run()).signups.length, 0)
  const eventId = (await paired.run('createEvent', newEvent(true))).events[0].id
  const pending = (await other.run('signup', { eventId })).signups.find(row => row.eventId === eventId)
  assert.equal((await wx.run()).signups.length, 1)
  await paired.run('reviewSignup', { signupId: pending.id, approve: true })
  const approved = (await other.run()).signups.find(row => row.id === pending.id)
  assert.ok(approved.code)
  assert.equal((await wx.run()).signups[0].code, '')
  await paired.run('checkin', { eventId, code: approved.code })
  assert.equal((await wx.run()).signups[0].status, 'checked')
  await paired.run('logout')
  await paired.denied('view', {}, 401)
  await server.web().denied('pairLogin', { code }, 401)
})

test('正式模式配对码满两分钟失效，登录会话按各自签发时间满八小时失效', async t => {
  const issued = Date.UTC(2026, 11, 19, 4)
  t.mock.timers.enable({ apis: ['Date'], now: issued })
  const server = await start(t, false)
  const wx = server.mini()
  await wx.run('wxLogin', { code: 'loginAdmin' })
  const first = (await wx.run('pairCode')).pairCode
  t.mock.timers.setTime(issued + 120000)
  const web = server.web()
  await web.denied('pairLogin', { code: first }, 401)
  const second = (await wx.run('pairCode')).pairCode
  const pairedAt = issued + 120000 + 119999
  t.mock.timers.setTime(pairedAt)
  assert.equal((await web.run('pairLogin', { code: second })).actor, 'admin')
  const ttl = 8 * 3600000
  t.mock.timers.setTime(issued + ttl)
  await wx.denied('view', {}, 401)
  assert.equal((await web.run()).actor, 'admin')
  t.mock.timers.setTime(pairedAt + ttl)
  await web.denied('view', {}, 401)
})
