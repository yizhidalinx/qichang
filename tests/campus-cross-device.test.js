'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { once } = require('node:events')
const { createCloudServer } = require('../campus-server/cloud-proxy')
const { create, wxIdentity } = require('../cloudfunctions/qichangCampus/service')
const engine = require('../miniprogram/core/campus-engine')

test('同一管理员跨端配对、网页发布、微信报名预约、网页核销归还和注销', async t => {
  // Two independent service instances share only the in-memory collection.
  const now = Date.UTC(2026, 11, 19, 4)
  const proof = crypto.randomBytes(32).toString('hex')
  const config = {
    appid: 'wx-test-campus', env: 'memory', secret: crypto.randomBytes(32).toString('hex'),
    ownerDigest: crypto.createHash('sha256').update(proof).digest('hex'), claimBefore: now + 60000
  }
  let row = null
  const store = {
    async read() { return row && { ...row } },
    async commit(version, next) {
      if ((row?.revision || 0) !== version) return false
      row = { ...next }
      return true
    }
  }
  const make = () => create({ engine, config, store, now: () => now })
  const phone = make(), desktop = make()
  const owner = wxIdentity({ environment: { WX_APPID: config.appid, WX_OPENID: 'test-owner' } }, config.appid)
  async function mini(action = 'view', payload = {}) {
    const result = await phone({ client: 'mini', action, payload }, owner)
    assert.equal(result.ok, true, result.error)
    return result.data
  }

  let session
  const server = createCloudServer({
    async invoke(event) {
      const result = await desktop({ ...event, client: 'web' }, '')
      if (result.session) session = result.session
      return result
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const origin = 'http://127.0.0.1:' + server.address().port
  let cookie = ''
  async function web(action, payload = {}, status = 200, sentCookie = cookie) {
    const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-Qichang': 'campus' }
    if (sentCookie) headers.Cookie = sentCookie
    const response = await fetch(origin + '/api/campus', {
      method: 'POST', headers, body: JSON.stringify({ action, payload }),
      redirect: 'error', signal: AbortSignal.timeout(5000)
    })
    const body = await response.json()
    assert.equal(response.status, status, action + ' ' + (body.error || ''))
    assert.equal(body.ok, status === 200)
    assert.equal(body.session, undefined)
    const set = response.headers.get('set-cookie')
    if (action === 'pairLogin' && body.ok) cookie = set.split(';')[0]
    if (action === 'logout') assert.match(set, /Max-Age=0/)
    return body.data
  }

  const admin = await mini('setupOwner', { proof })
  assert.equal(admin.me.role, 'admin')
  const { pairCode: code } = await mini('pairCode')
  const paired = await web('pairLogin', { code })
  assert.equal(paired.me.id, admin.me.id)
  assert.equal(paired.mode, 'cloud')
  assert.equal(paired.demo, false)
  // Another browser cannot reuse the code. The first browser stays logged in.
  await web('pairLogin', { code }, 401, '')
  const event = { title: '【测试】校园读书会', category: '阅读', place: '阅览室',
    deadline: now + 3600000, start: now + 7200000, end: now + 10800000, capacity: 1, review: false }
  const book = { title: '【测试】借阅样书', author: '测试作者', source: 'library', location: '测试书架', total: 1, days: 7 }
  await web('createEvent', event)
  await web('createBook', book)
  const catalog = await mini()
  assert.equal(catalog.events[0].title, event.title)
  assert.equal(catalog.books[0].title, book.title)
  const eventId = catalog.events[0].id, bookId = catalog.books[0].id
  const signup = (await mini('signup', { eventId })).signups[0]
  const loan = (await mini('reserve', { bookId })).loans[0]
  const pending = await web('view')
  assert.equal(pending.signups[0].status, 'approved')
  assert.equal(pending.events[0].joined, 1)
  assert.equal(pending.loans[0].status, 'reserved')
  assert.equal(pending.books[0].available, 0)

  await web('checkin', { eventId, code: signup.code })
  await web('checkout', { bookId, code: loan.code })
  const borrowed = await mini()
  assert.equal(borrowed.signups[0].status, 'checked')
  assert.equal(borrowed.signups[0].code, '')
  assert.equal(borrowed.loans[0].status, 'borrowed')
  assert.equal(borrowed.loans[0].code, '')
  assert.equal(borrowed.books[0].available, 0)
  const returned = await web('returnBook', { loanId: loan.id })
  assert.equal(returned.books[0].available, 1)
  const refreshed = await mini()
  assert.equal(refreshed.revision, returned.revision)
  assert.equal(refreshed.loans[0].status, 'returned')
  assert.equal(refreshed.books[0].available, 1)

  await web('logout')
  await web('view', {}, 401, cookie)
  assert.ok(session)
  assert.equal((await desktop({ client: 'web', session, action: 'view' }, '')).status, 401)
  assert.equal((await mini()).me.id, admin.me.id)
})
