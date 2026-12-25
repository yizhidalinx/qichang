'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { seed, view, apply } = require('../miniprogram/core/campus-engine')
const NOW = Date.UTC(2026, 11, 19, 3)
const DAY = 86400000
const profile = { school: '示范大学', name: '张同学', number: 'S008' }
const event = {
  title: '旧书交换', category: '阅读', place: '书吧', capacity: 1, review: true,
  start: NOW + DAY, end: NOW + 2 * DAY, deadline: NOW + DAY, description: '每人一本'
}
const book = {
  title: '测试读本', author: '王老师', location: '书吧', source: 'peer', isbn: '',
  days: 7, total: 1, description: '请按时归还'
}

// Exercise state through the same public calls a persistence adapter uses.
function fixture(demo = true) {
  let state = seed(NOW, demo)
  let serial = 0
  const code = () => 'Q' + String(++serial).padStart(9, '0')
  const read = (who, now = NOW) => view(state, who, now)
  function run(who, action, payload, now = NOW, generate = code) {
    const old = JSON.stringify(state)
    const next = apply(state, who, action, payload, now, generate)
    assert.equal(JSON.stringify(state), old)
    assert.notEqual(next, state)
    state = JSON.parse(JSON.stringify(next))
    return read(who, now)
  }
  function reject(who, action, payload, reason = /[\u4e00-\u9fff]/, now = NOW, generate = code) {
    const old = JSON.stringify(state)
    assert.throws(() => apply(state, who, action, payload, now, generate), reason)
    assert.equal(JSON.stringify(state), old)
  }
  return { read, run, reject }
}

test('演示版有四类账号、四场活动和四本书。正式版无演示权限及业务数据', () => {
  const { read } = fixture()
  assert.equal(read('guest').me.status, 'none')
  assert.equal(read('student').me.status, 'approved')
  assert.equal(read('org').me.role, 'org')
  assert.equal(read('admin').me.role, 'admin')
  assert.equal(read('admin').events.length, 4)
  assert.equal(read('admin').books.length, 4)
  assert.deepEqual(read('org').events.map(e => e.canManage), [true, true, false, false])
  assert.equal(read('org').events[0].review, false)
  assert.equal(read('org').events[1].review, true)
  assert.ok(read('student').books.some(b => b.source === 'peer' && b.available > 0))
  const live = fixture(false)
  assert.deepEqual(live.read('admin').users.map(u => u.id), ['admin'])
  for (const name of ['student', 'org', 'guest', 'other']) {
    const v = live.read(name)
    assert.equal(v.me.status, 'none')
    for (const key of ['users', 'signups', 'loans', 'books', 'events']) assert.deepEqual(v[key], [])
  }
  live.reject('student', 'createBook', book, /认证/)
  live.reject('org', 'createEvent', event, /认证/)
  live.reject('', 'profile', profile, /登录/)
  live.reject('admin', 'unknown', {})
})

test('认证待审可修正、驳回后重提；管理员复审前校验学号冲突，忽略客户端伪造角色', () => {
  const { read, run, reject } = fixture(false)
  run('a', 'profile', { ...profile, name: '初次', role: 'admin', status: 'approved', id: 'admin' })
  assert.equal(read('a').me.role, 'student')
  assert.equal(read('a').me.status, 'pending')
  run('a', 'profile', profile)
  assert.equal(read('admin').users.length, 2)
  assert.equal(read('a').me.name, profile.name)
  reject('a', 'verify', { userId: 'a', approve: true, actorId: 'admin' }, /管理员/)
  reject('admin', 'verify', { userId: 'a', approve: 'false' })
  reject('a', 'applyClub', { club: '阅读社' }, /认证/)
  run('admin', 'verify', { userId: 'a', approve: false, applicationRevision: 2 })
  assert.equal(read('a').me.status, 'rejected')
  run('a', 'profile', profile)
  run('b', 'profile', { ...profile, number: 's008' })
  run('admin', 'verify', { userId: 'a', approve: true, applicationRevision: 3 })
  reject('admin', 'verify', { userId: 'a', approve: true, applicationRevision: 3 }, /待审核/)
  reject('admin', 'verify', { userId: 'b', approve: true, applicationRevision: 1 }, /学号/)
  reject('b', 'profile', profile, /学号/)
  reject('a', 'profile', { ...profile, number: 'S007' })
  reject('b', 'profile', { ...profile, number: '12345678901234567X' }, /身份证/)
  assert.equal(read('b').users.length, 0)
  assert.equal(read('a').me.status, 'approved')
})

test('旧库中无修订号的两类申请按第 0 版审核，更新后必须提交最新版本', () => {
  const state = seed(NOW)
  const guest = state.users.find(u => u.id === 'guest')
  const student = state.users.find(u => u.id === 'student')
  Object.assign(guest, profile, { status: 'pending' })
  Object.assign(student, { club: '阅读社', clubStatus: 'pending' })
  for (const [user, kind, submit, form, field] of [
    [guest, 'verify', 'profile', profile, 'profileRevision'],
    [student, 'verifyClub', 'applyClub', { club: '阅读社' }, 'clubRevision']
  ]) {
    const decision = { userId: user.id, approve: true, applicationRevision: 0 }
    assert.equal(user[field], undefined)
    const accepted = apply(state, 'admin', kind, decision, NOW)
    assert.equal(view(accepted, user.id).me[kind === 'verify' ? 'status' : 'clubStatus'], 'approved')
    const changed = apply(state, user.id, submit, form, NOW)
    assert.equal(view(changed, user.id).me[field], 1)
    assert.throws(() => apply(changed, 'admin', kind, decision, NOW), /申请已更新/)
    assert.throws(() => apply(changed, 'admin', kind, { ...decision, applicationRevision: '1' }, NOW), /申请已更新/)
  }
})

test('社团审核通过后才有活动发布权。报名人和社团负责人只能操作本人的资源', () => {
  const { read, run, reject } = fixture()
  reject('student', 'createEvent', event, /负责人/)
  run('student', 'applyClub', { club: '阅读社' })
  reject('org', 'verifyClub', { userId: 'student', approve: true }, /管理员/)
  run('admin', 'verifyClub', { userId: 'student', approve: false, applicationRevision: 1 })
  assert.equal(read('student').me.clubStatus, 'rejected')
  run('student', 'applyClub', { club: '阅读社' })
  run('admin', 'verifyClub', { userId: 'student', approve: true, applicationRevision: 2 })
  assert.equal(read('student').me.role, 'org')
  const created = run('student', 'createEvent', { ...event, owner: 'admin', joined: 10 }).events[0]
  assert.equal(created.owner, 'student')
  assert.equal(created.organizer, '阅读社')
  assert.equal(created.joined, 0)
  assert.equal(read('org').events[0].canManage, false)
  reject('org', 'closeEvent', { eventId: created.id }, /权限/)
  run('admin', 'closeEvent', { eventId: created.id })
  assert.equal(read('student').events[0].closed, true)
})

test('首场可立即报名签到。签到码仅本人可见、按活动核销，评价以签到和结束为前提', () => {
  const { read, run, reject } = fixture()
  const [first, other] = read('guest').events
  const eventId = first.id
  reject('guest', 'signup', { eventId, actorId: 'student' }, /认证/)
  const signup = run('student', 'signup', { eventId, name: '不应出现', userId: 'admin' }).signups[0]
  assert.equal(signup.userId, 'student')
  assert.equal(signup.name, read('student').me.name)
  assert.match(signup.code, /^[A-Z0-9]{10}$/)
  assert.equal(read('peer').events[0].joined, 1)
  assert.equal(read('peer').signups.length, 0)
  for (const who of ['org', 'admin']) {
    assert.equal(read(who).signups[0].code, '')
    assert.equal(read(who).signups[0].number, read('student').me.number)
  }
  const check = { eventId, code: signup.code }
  const feedback = { signupId: signup.id, rating: 5, feedback: '很好' }
  reject('student', 'signup', { eventId }, /重复/)
  reject('student', 'checkin', check, /权限/)
  reject('org', 'checkin', { ...check, eventId: other.id })
  reject('org', 'cancelSignup', feedback, /本人/)
  reject('student', 'feedback', feedback, /签到/, first.end)
  run('org', 'checkin', { ...check, code: signup.code.toLowerCase() })
  assert.equal(read('student').signups[0].status, 'checked')
  assert.equal(read('org').events[0].joined, 1)
  reject('admin', 'checkin', check)
  reject('student', 'cancelSignup', feedback)
  reject('student', 'feedback', feedback, /结束/, first.end - 1)
  reject('student', 'feedback', { ...feedback, rating: 6 }, /评分/, first.end)
  reject('org', 'feedback', feedback, /本人/, first.end)
  run('student', 'feedback', feedback, first.end)
  assert.equal(read('org').signups[0].feedback, '很好')
  reject('student', 'feedback', feedback, /已评价/, first.end)
})

test('需审活动待审不占名额，手动关闭后仍可审核及签到，超额审批和无关社团被拒绝', () => {
  const { run, read, reject } = fixture()
  const eventId = run('admin', 'createEvent', event).events[0].id
  const a = run('student', 'signup', { eventId }).signups[0]
  const b = run('peer', 'signup', { eventId }).signups[0]
  assert.equal(a.code, '')
  assert.equal(read('admin').events[0].pending, 2)
  assert.equal(read('admin').events[0].joined, 0)
  assert.equal(read('org').signups.length, 0)
  run('admin', 'closeEvent', { eventId })
  reject('org', 'signup', { eventId }, /截止/)
  reject('org', 'reviewSignup', { signupId: a.id, approve: true }, /权限/)
  run('admin', 'reviewSignup', { signupId: a.id, approve: true })
  reject('admin', 'reviewSignup', { signupId: a.id, approve: true }, /待审核/)
  reject('admin', 'reviewSignup', { signupId: b.id, approve: true }, /已满/)
  run('admin', 'reviewSignup', { signupId: b.id, approve: false })
  assert.equal(read('peer').signups[0].status, 'rejected')
  assert.equal(read('admin').events[0].pending, 0)
  const code = read('student').signups[0].code
  run('admin', 'checkin', { eventId, code })
  assert.equal(read('student').signups[0].status, 'checked')
})

test('直接报名也有名额上限。取消释放名额，旧码失效，截止和结束时间取严格边界', () => {
  const { run, read, reject } = fixture()
  const eventId = run('org', 'createEvent', { ...event, review: false }).events[0].id
  const a = run('student', 'signup', { eventId }).signups[0]
  reject('peer', 'signup', { eventId }, /已满/)
  run('student', 'cancelSignup', { signupId: a.id })
  assert.equal(read('guest').events[0].joined, 0)
  reject('org', 'checkin', { eventId, code: a.code })
  reject('peer', 'signup', { eventId }, /截止/, event.deadline)
  const b = run('peer', 'signup', { eventId }, event.deadline - 1).signups[0]
  reject('org', 'checkin', { eventId, code: b.code }, /结束/, event.end)
})

test('馆藏仅管理员能建。共享书本人不能自借，暂停预约不影响办理旧预约', () => {
  const { read, run, reject } = fixture()
  reject('guest', 'createBook', book, /认证/)
  reject('student', 'createBook', { ...book, source: 'library' }, /管理员/)
  const lib = run('admin', 'createBook', { ...book, source: 'library' }).books[0]
  assert.equal(lib.owner, 'admin')
  const own = run('student', 'createBook', { ...book, owner: 'org', active: false }).books[0]
  assert.equal(own.owner, 'student')
  assert.equal(own.active, true)
  const bookId = own.id
  reject('student', 'reserve', { bookId }, /自己/)
  reject('org', 'toggleBook', { bookId }, /权限/)
  const loan = run('peer', 'reserve', { bookId }).loans[0]
  assert.equal(read('student').books[0].available, 0)
  assert.equal(read('org').loans.length, 0)
  for (const who of ['student', 'admin']) assert.equal(read(who).loans[0].code, '')
  reject('peer', 'reserve', { bookId }, /已有/)
  reject('org', 'reserve', { bookId }, /库存/)
  run('student', 'toggleBook', { bookId })
  reject('org', 'reserve', { bookId }, /暂停/)
  const check = { bookId, code: loan.code }
  reject('org', 'checkout', check, /权限/)
  reject('admin', 'checkout', { ...check, bookId: lib.id })
  run('student', 'checkout', check)
  reject('student', 'checkout', check)
  assert.equal(read('peer').loans[0].status, 'borrowed')
  reject('peer', 'returnBook', { loanId: loan.id }, /权限/)
  run('student', 'returnBook', { loanId: loan.id })
  reject('student', 'returnBook', { loanId: loan.id })
  assert.equal(read('org').books[0].available, 1)
  run('admin', 'toggleBook', { bookId })
  assert.equal(read('peer').books[0].active, true)
})

test('预约取消、准点到期与旧码重放不多还库存。过期处理无需定时任务', () => {
  const { read, run, reject } = fixture()
  const bookId = read('student').books[1].id
  const a = run('student', 'reserve', { bookId }).loans[0]
  reject('org', 'cancelLoan', { loanId: a.id }, /本人/)
  run('student', 'cancelLoan', { loanId: a.id })
  assert.equal(read('guest').books[1].available, 1)
  reject('admin', 'checkout', { bookId, code: a.code })
  const b = run('student', 'reserve', { bookId }).loans[0]
  assert.equal(b.expiresAt, NOW + DAY)
  assert.equal(read('guest', b.expiresAt - 1).books[1].available, 0)
  assert.equal(read('student', b.expiresAt).loans[0].status, 'expired')
  assert.equal(read('guest', b.expiresAt).books[1].available, 1)
  assert.equal(read('student', b.expiresAt).loans[0].code, '')
  reject('admin', 'checkout', { bookId, code: b.code }, /过期/, b.expiresAt)
  reject('student', 'cancelLoan', { loanId: b.id }, /有效预约/, b.expiresAt)
  run('org', 'reserve', { bookId }, b.expiresAt)
  assert.equal(read('guest', b.expiresAt).books[1].available, 0)
})

test('借阅期从取书算起。本人一次续借延长原到期日，逾期未归还仍占库存', () => {
  const { run, read, reject } = fixture()
  const library = read('student').books[0]
  const bookId = library.id
  const loan = run('student', 'reserve', { bookId }).loans[0]
  const query = { loanId: loan.id }
  reject('student', 'renew', query, /取书/)
  const taken = NOW + DAY - 1
  run('admin', 'checkout', { bookId, code: loan.code }, taken)
  const due = taken + library.days * DAY
  assert.equal(read('student', taken).loans[0].dueAt, due)
  reject('student', 'cancelLoan', query, /有效预约/, taken)
  reject('admin', 'renew', query, /本人/, due - 1)
  reject('student', 'renew', query, /到期/, due)
  const extended = run('student', 'renew', query, due - 1).loans[0]
  assert.equal(extended.dueAt, due + library.days * DAY)
  assert.equal(extended.renewed, true)
  reject('student', 'renew', query, /一次/, due + 1)
  assert.equal(read('guest', extended.dueAt + 1).books[0].available, library.total - 1)
  run('admin', 'returnBook', query, extended.dueAt + 2)
  assert.equal(read('guest', extended.dueAt + 2).books[0].available, library.total)
})

test('票码在借阅及活动间去重，失败回滚，票码仅由可信生成器决定', () => {
  const { run, read, reject } = fixture()
  const eventId = read('student').events[0].id
  const bookId = read('student').books[0].id
  reject('student', 'signup', { eventId }, /票码/, NOW, () => 'bad')
  const row = run('student', 'signup', { eventId, code: 'BADBAD0000' }).signups[0]
  assert.notEqual(row.code, 'BADBAD0000')
  reject('student', 'reserve', { bookId }, /重复/, NOW, () => row.code)
  const codes = [row.code, 'VALID00000']
  const loan = run('student', 'reserve', { bookId }, NOW, () => codes.shift()).loans[0]
  assert.equal(loan.code, 'VALID00000')
  reject('admin', 'checkin', { eventId, code: loan.code })
  reject('admin', 'checkout', { bookId, code: row.code })
})

test('校验数量、时间、海报类型和大小，不接受伪造的计算字段，读取副本与原状态隔离', () => {
  const { run, reject } = fixture()
  for (const invalid of [{ capacity: 0 }, { capacity: 1.5 }, { review: 'yes' }, { title: ' ' },
    { deadline: NOW }, { end: event.start }, { start: NOW }, { start: '1234' },
    { poster: 'https://example.org/test' }, { poster: 'data:image/png;base64,ZmFrZQ==' },
    { poster: 'data:image/jpeg;base64,/9j/' + 'AAAA'.repeat(34200) }]) {
    reject('admin', 'createEvent', { ...event, ...invalid })
  }
  const poster = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  assert.equal(run('admin', 'createEvent', { ...event, poster }).events[0].poster, poster)
  for (const invalid of [{ total: -1 }, { total: '2' }, { days: Infinity }, { days: 366 }, { source: 'invalid' }]) {
    reject('admin', 'createBook', { ...book, ...invalid })
  }
  const original = seed(NOW)
  const v = view(original, 'admin', NOW)
  v.me.id = 'other'
  v.events[0].closed = true
  v.users[0].role = 'org'
  v.books[0].total = 0
  assert.deepEqual(original, seed(NOW))
})
