'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const engine = require('../miniprogram/core/campus-engine')
const { create } = require('../cloudfunctions/qichangCampus/service')

const DAY = 86400000
const START = Date.UTC(2026, 11, 19)
const event = {
  title: '测试校园书展', category: '社团', place: '测试教室',
  capacity: 1, review: true, deadline: START + DAY, start: START + DAY, end: START + 2 * DAY
}
const book = {
  title: '测试同学共享书', author: '测试作者', location: '测试书架',
  source: 'peer', days: 3, total: 2
}

function ok(reply) {
  assert.equal(reply.ok, true, reply.error)
  return reply.data
}
function rejected(reply, reason) {
  assert.equal(reply.ok, false)
  assert.equal(reply.status, 400)
  assert.match(reply.error, reason)
  assert.equal(reply.data, undefined)
}

// Independent handlers share only an in-memory row. Parallel reads see the same
// revision so the losing write must re-evaluate its business rules on retry.
async function campus() {
  let now = START, row = null, conflicts = 0
  const proof = 'test-owner'
  const config = {
    appid: 'test', env: 'test', secret: crypto.randomBytes(32).toString('hex'),
    ownerDigest: crypto.createHash('sha256').update(proof).digest('hex'), claimBefore: START + DAY
  }
  const store = {
    async read() { return row },
    async commit(version, next) {
      if ((row?.revision || 0) !== version) { conflicts++; return false }
      row = next
      return true
    }
  }
  const handler = () => create({ engine, store, config, now: () => now })
  function mini(id) {
    const send = handler()
    return (action = 'view', payload = {}) => send({ client: 'mini', action, payload }, id)
  }
  async function pair(user) {
    const send = handler()
    const { pairCode } = ok(await user('pairCode'))
    const login = await send({ client: 'web', action: 'pairLogin', payload: { code: pairCode } }, '')
    ok(login)
    return (action = 'view', payload = {}) => send({ client: 'web', action, payload, session: login.session }, '')
  }
  const owner = mini('test-owner-wx')
  ok(await owner('setupOwner', { proof }))
  const admin = await pair(owner)
  async function enroll(id, club) {
    const user = mini(id)
    const profile = ok(await user('profile', { school: '测试学校', number: 'S-' + id, name: '测试同学' + id })).me
    ok(await admin('verify', { userId: id, approve: true, applicationRevision: profile.profileRevision }))
    if (club) {
      const application = ok(await user('applyClub', { club })).me
      ok(await admin('verifyClub', { userId: id, approve: true, applicationRevision: application.clubRevision }))
    }
    return user
  }
  return { mini, owner, admin, enroll, pair, revision: () => row.revision, conflicts: () => conflicts, at: t => { now = t } }
}

test('两端同时批准同一学号时只认证一人，未通过者可修正学号再获批', async () => {
  const c = await campus()
  const users = [c.mini('A'), c.mini('B')]
  const profile = { school: '测试学校', name: '测试同学', number: 's-123' }
  const a = ok(await users[0]('profile', profile)).me
  const b = ok(await users[1]('profile', { ...profile, number: 'S-123' })).me
  const before = c.revision()
  const results = await Promise.all([c.owner, c.admin].map((review, i) => {
    const applicant = [a, b][i]
    return review('verify', { userId: applicant.id, approve: true, applicationRevision: applicant.profileRevision })
  }))
  assert.equal(c.conflicts(), 1)
  assert.equal(c.revision(), before + 1)
  assert.equal(results.filter(r => r.ok).length, 1)
  const loser = results.findIndex(r => !r.ok)
  rejected(results[loser], /学号已认证/)
  const retry = users[loser]
  assert.equal(ok(await retry()).me.status, 'pending')
  const updated = ok(await retry('profile', { ...profile, number: 'S-124' })).me
  const view = ok(await c.admin('verify', { userId: updated.id, approve: true, applicationRevision: updated.profileRevision }))
  assert.deepEqual(view.users.filter(u => u.role === 'student' && u.status === 'approved')
    .map(u => u.number).sort(), ['S-123', 'S-124'])
})

test('修改学号与旧审核同时提交，重试后不批准新资料，也不影响另一位学生', async () => {
  const c = await campus()
  const a = c.mini('A'), b = c.mini('B')
  const profile = { school: '测试学校', name: '初始姓名', number: 'SA' }
  ok(await a('profile', profile))
  ok(await b('profile', { ...profile, number: 'SB' }))
  const inbox = ok(await c.admin()).users
  const decision = id => ({
    userId: id, approve: true, applicationRevision: inbox.find(u => u.id === id).profileRevision
  })
  const before = c.revision()
  const [update, stale] = await Promise.all([
    a('profile', { ...profile, name: '修改姓名', number: 'SC', profileRevision: 1 }),
    c.admin('verify', decision('A'))
  ])
  assert.equal(ok(update).me.profileRevision, 2)
  assert.equal(c.conflicts(), 1)
  assert.equal(c.revision(), before + 1)
  rejected(stale, /申请已更新/)
  rejected(await c.owner('verify', { ...decision('A'), approve: false }), /申请已更新/)
  rejected(await c.owner('verify', { userId: 'A', approve: true }), /申请已更新/)
  const view = ok(await c.admin('verify', decision('B')))
  assert.equal(ok(await b()).me.status, 'approved')
  const current = view.users.find(u => u.id === 'A')
  assert.deepEqual([current.status, current.name, current.number], ['pending', '修改姓名', 'SC'])
  ok(await c.admin('verify', { userId: 'A', approve: true, applicationRevision: current.profileRevision }))
  assert.equal(ok(await a()).me.status, 'approved')
})

test('社团更名后旧审核不能授权或驳回，即使改回原名也需要重新核对', async () => {
  const c = await campus()
  const student = await c.enroll('A')
  const initial = ok(await student('applyClub', { club: '读书社' })).me
  const old = { userId: initial.id, approve: true, applicationRevision: initial.clubRevision }
  const [change, stale] = await Promise.all([
    student('applyClub', { club: '舞蹈社', clubRevision: 1 }), c.owner('verifyClub', old)
  ])
  assert.equal(ok(change).me.clubRevision, 2)
  assert.equal(c.conflicts(), 1)
  rejected(stale, /申请已更新/)
  const next = ok(await student('applyClub', { club: '读书社' })).me
  assert.equal(next.clubRevision, 3)
  assert.equal(next.profileRevision, initial.profileRevision)
  rejected(await c.admin('verifyClub', old), /申请已更新/)
  rejected(await c.admin('verifyClub', { ...old, approve: false }), /申请已更新/)
  assert.equal(ok(await student()).me.clubStatus, 'pending')
  assert.equal((await student('pairCode')).status, 403)
  ok(await c.admin('verifyClub', { ...old, applicationRevision: next.clubRevision }))
  assert.equal(ok(await student()).me.role, 'org')
})

test('社团与校管理员同时审核最后一席，取消后可递补，旧签到码失效', async () => {
  const c = await campus()
  const org = await c.pair(await c.enroll('O', '书友社'))
  const users = [await c.enroll('A'), await c.enroll('B')]
  const eventId = ok(await org('createEvent', event)).events[0].id
  const rows = []
  for (const user of users) rows.push(ok(await user('signup', { eventId })).signups[0])
  const before = c.revision()
  const review = (send, i) => send('reviewSignup', { signupId: rows[i].id, approve: true })
  const results = await Promise.all([review(org, 0), review(c.admin, 1)])
  assert.equal(c.conflicts(), 1)
  assert.equal(c.revision(), before + 1)
  assert.equal(results.filter(r => r.ok).length, 1)
  const winner = results.findIndex(r => r.ok), next = 1 - winner
  rejected(results[next], /名额已满/)
  const roster = ok(await org())
  assert.deepEqual([roster.events[0].joined, roster.events[0].pending], [1, 1])
  assert.ok(roster.signups.every(s => s.code === ''))
  const oldCode = ok(await users[winner]()).signups[0].code
  assert.match(oldCode, /^[A-Z0-9]{10}$/)
  assert.equal(ok(await users[next]()).signups[0].code, '')
  ok(await users[winner]('cancelSignup', { signupId: rows[winner].id }))
  ok(await review(org, next))
  rejected(await org('checkin', { eventId, code: oldCode }), /票码无效/)
  const code = ok(await users[next]()).signups[0].code
  const checked = ok(await org('checkin', { eventId, code }))
  assert.deepEqual([checked.events[0].joined, checked.events[0].pending], [1, 0])
  assert.equal(ok(await users[winner]()).signups[0].status, 'cancelled')
  assert.equal(ok(await users[next]()).signups[0].status, 'checked')
})

test('共享书两册独立计期，社团管理权不扩展到他人共享书，逾期与并发归还保持库存一致', async () => {
  const c = await campus()
  const lender = await c.enroll('L')
  const a = await c.enroll('A'), b = await c.enroll('B')
  const unrelated = await c.pair(await c.enroll('O', '书友社'))
  const bookId = ok(await lender('createBook', book)).books[0].id
  const first = ok(await a('reserve', { bookId })).loans[0]
  const second = ok(await b('reserve', { bookId })).loans[0]
  const ownerView = ok(await lender())
  assert.equal(ownerView.loans.length, 2)
  assert.ok(ownerView.loans.every(l => l.code === ''))
  assert.deepEqual(ok(await unrelated()).loans, [])
  const before = c.revision()
  rejected(await unrelated('checkout', { bookId, code: first.code }), /管理权限/)
  rejected(await unrelated('toggleBook', { bookId }), /管理权限/)
  assert.equal(c.revision(), before)
  ok(await lender('checkout', { bookId, code: first.code }))
  c.at(START + 60000)
  ok(await lender('checkout', { bookId, code: second.code }))
  const firstDue = START + book.days * DAY
  c.at(firstDue)
  rejected(await a('renew', { loanId: first.id }), /已到期/)
  const renewed = ok(await b('renew', { loanId: second.id }))
  assert.equal(renewed.loans.length, 1)
  assert.equal(renewed.loans[0].dueAt, START + 60000 + 2 * book.days * DAY)
  assert.equal(renewed.books[0].available, 0)
  const admin = await c.pair(c.owner)
  const revision = c.revision()
  const results = await Promise.all([admin, lender].map(send => send('returnBook', { loanId: first.id })))
  assert.equal(results.filter(r => r.ok).length, 1)
  rejected(results.find(r => !r.ok), /没有待归还/)
  assert.equal(c.revision(), revision + 1)
  assert.equal(ok(await lender()).books[0].available, 1)
  ok(await lender('returnBook', { loanId: second.id }))
  const final = ok(await admin())
  assert.equal(final.books[0].available, 2)
  assert.ok(final.loans.every(l => l.status === 'returned'))
})

test('不同端同时报名和预约时，重试保留两条记录，学生只看到自己的业务', async () => {
  const c = await campus()
  const a = await c.enroll('A'), b = await c.enroll('B'), lender = await c.enroll('L')
  const eventId = ok(await c.admin('createEvent', { ...event, review: false })).events[0].id
  const bookId = ok(await lender('createBook', { ...book, total: 1 })).books[0].id
  const before = c.revision()
  const results = await Promise.all([a('signup', { eventId }), b('reserve', { bookId })])
  results.forEach(ok)
  assert.equal(c.conflicts(), 1)
  const view = ok(await c.admin())
  assert.equal(view.revision, before + 2)
  assert.deepEqual([view.events[0].joined, view.books[0].available], [1, 0])
  assert.equal(view.signups[0].userId, 'A')
  assert.equal(view.loans[0].userId, 'B')
  assert.deepEqual(ok(await a()).loans, [])
  assert.deepEqual(ok(await b()).signups, [])
  assert.deepEqual(ok(await lender()).signups, [])
})
