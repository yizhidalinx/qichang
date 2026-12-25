'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const engine = require('../miniprogram/core/campus-engine')
const { create } = require('../cloudfunctions/qichangCampus/service')

const DAY = 86400000
const HOUR = 3600000
const NOW = Date.UTC(2026, 11, 19, 4)
const MON = Date.UTC(2026, 11, 20, 16) // 北京时间 12 月 21 日零点
const A = '计科 1 班', B = '计科 2 班'
const course = {
  kind: 'course', title: '高等数学', start: MON + 8 * HOUR, end: MON + 10 * HOUR,
  repeat: 2, until: MON + 14 * DAY, teacher: '王老师', place: '东楼 203', audience: A
}
const exam = {
  kind: 'exam', title: '大学物理期末', start: MON + 14 * HOUR, end: MON + 16 * HOUR,
  repeat: 0, until: 0, place: '西楼 301', note: '带学生证', audience: B
}
const assign = (userId, className, classVersion = 0) => ({ userId, className, classVersion })

function fixture(state = engine.seed(NOW)) {
  let serial = 0
  const read = id => engine.view(state, id, NOW)
  const act = (id, action, payload) => {
    const before = JSON.stringify(state)
    const next = engine.apply(state, id, action, payload, NOW, () => String(++serial).padStart(10, '0'))
    assert.equal(JSON.stringify(state), before)
    state = JSON.parse(JSON.stringify(next))
    return read(id)
  }
  const reject = (id, action, payload, reason = /[\u4e00-\u9fff]/) => {
    const before = JSON.stringify(state)
    assert.throws(() => engine.apply(state, id, action, payload, NOW), reason)
    assert.equal(JSON.stringify(state), before)
  }
  return { read, act, reject }
}

test('旧版数据缺少班级和课表字段仍能读写，报名借阅和个人课表同时保留', () => {
  const legacy = engine.seed(NOW)
  delete legacy.schedules
  const { read, act } = fixture(legacy)
  assert.equal(read('student').me.className, '')
  assert.equal(read('student').me.classVersion, 0)
  assert.deepEqual(read('admin').schoolSchedules, [])
  assert.deepEqual(read('student').schedules, [])
  act('admin', 'assignClass', assign('student', A))
  act('admin', 'publishSchedule', course)
  const saved = act('student', 'saveSchedule', exam).schedules
  act('student', 'signup', { eventId: 'demoEvent0' })
  act('student', 'reserve', { bookId: 'demoBook0' })
  const view = read('student')
  assert.deepEqual(view.schedules, saved)
  assert.equal(view.me.className, A)
  assert.equal(view.signups[0].status, 'approved')
  assert.equal(view.loans[0].status, 'reserved')
  act('admin', 'withdrawSchedule', view.schoolSchedules[0])
  assert.equal(read('student').loans[0].code, view.loans[0].code)
  assert.equal(read('student').signups[0].code, view.signups[0].code)
})

test('按班发布、调课和撤回即时影响本班，换班或清空班级只更换教务安排', () => {
  const { read, act } = fixture()
  const first = act('admin', 'publishSchedule', course).schoolSchedules[0]
  const second = act('admin', 'publishSchedule', exam).schoolSchedules[0]
  const personal = act('student', 'saveSchedule', { ...exam, title: '个人测验' }).schedules[0]
  assert.deepEqual(read('student').schoolSchedules, [])
  act('admin', 'assignClass', assign('student', '  ' + A + '  '))
  act('admin', 'assignClass', assign('peer', B))
  assert.deepEqual(read('student').schoolSchedules, [first])
  assert.deepEqual(read('peer').schedules, [second])
  assert.deepEqual(read('admin').schedules, [])
  assert.equal(read('student').me.classVersion, 1)
  act('admin', 'publishSchedule', { ...first, place: '南楼 112' })
  const moved = { ...first, place: '南楼 112', version: first.version + 1 }
  assert.deepEqual(read('student').schoolSchedules, [moved])
  assert.deepEqual(read('peer').schedules, [second])
  act('admin', 'assignClass', assign('student', B, 1))
  assert.deepEqual(read('student').schoolSchedules, [second])
  assert.deepEqual(read('student').schedules.find(r => r.scope === 'personal'), personal)
  act('admin', 'assignClass', assign('peer', '', 1))
  assert.deepEqual(read('peer').schedules, [])
  act('admin', 'withdrawSchedule', second)
  assert.deepEqual(read('student').schedules, [personal])
  assert.deepEqual(read('admin').schoolSchedules, [moved])
})

test('未认证用户、学生和社团负责人不能代替学校分班或管理教务安排', () => {
  const { act, reject, read } = fixture()
  for (const id of ['guest', 'admin']) reject('admin', 'assignClass', assign(id, A), /已认证学生/)
  reject('guest', 'saveSchedule', exam, /身份认证/)
  const row = act('admin', 'publishSchedule', course).schoolSchedules[0]
  for (const id of ['guest', 'student', 'org']) {
    reject(id, 'assignClass', assign('student', A))
    reject(id, 'publishSchedule', exam)
    reject(id, 'withdrawSchedule', row)
    reject(id, 'saveSchedule', row)
    reject(id, 'deleteSchedule', row)
  }
  act('admin', 'assignClass', assign('org', A))
  assert.deepEqual(read('org').schedules, [row])
  assert.deepEqual(read('org').users, [])
  assert.deepEqual(read('guest').schedules, [])
})

test('个人安排仅本人可读写，载荷中的归属、角色和班级不改变权限', () => {
  const { act, read, reject } = fixture()
  const users = ['student', 'peer', 'admin']
  for (const id of users) {
    const title = id + ' 的复习计划'
    const row = act(id, 'saveSchedule', { ...exam, title, scope: 'school', owner: 'peer', userId: 'admin' }).schedules[0]
    assert.equal(row.scope, 'personal')
    assert.equal(row.audience, '')
    assert.equal('owner' in row, false)
    for (const other of users.filter(u => u !== id)) {
      assert.equal(JSON.stringify(read(other)).includes(title), false)
      reject(other, 'saveSchedule', { ...row, title: '改动' }, /不存在/)
      reject(other, 'deleteSchedule', row, /不存在/)
    }
    reject('admin', 'withdrawSchedule', row, /不存在/)
    reject('admin', 'publishSchedule', { ...row, audience: A }, /不存在/)
    assert.equal(read(id).schedules.length, 1)
  }
  for (const id of users) {
    const own = read(id).schedules[0]
    const edited = act(id, 'saveSchedule', { ...own, place: '自习室' }).schedules[0]
    assert.equal(edited.place, '自习室')
    assert.equal(edited.version, own.version + 1)
    assert.deepEqual(act(id, 'deleteSchedule', edited).schedules, [])
  }
})

test('拒绝过时的分班、修改、删除与撤回，旧窗口不能覆盖新安排', () => {
  const { act, reject, read } = fixture()
  act('admin', 'assignClass', assign('student', A))
  reject('admin', 'assignClass', assign('student', B), /已更新/)
  assert.equal(read('student').me.className, A)
  for (const [actor, write, remove, key] of [
    ['admin', 'publishSchedule', 'withdrawSchedule', 'schoolSchedules'],
    ['peer', 'saveSchedule', 'deleteSchedule', 'schedules']
  ]) {
    const old = act(actor, write, course)[key][0]
    reject(actor, write, course, /重复/)
    const changed = act(actor, write, { ...old, teacher: '新老师' })[key][0]
    reject(actor, write, { ...old, place: '另一教室' }, /已更新/)
    reject(actor, remove, old, /已更新/)
    reject(actor, remove, { id: old.id }, /已更新/)
    assert.deepEqual(read(actor)[key], [changed])
    act(actor, remove, changed)
    reject(actor, write, changed, /不存在/)
  }
})

test('班级、必填字段、北京时间起止和重复范围均在引擎校验', () => {
  const { reject, act } = fixture()
  for (const className of [null, '班\n级', '甲'.repeat(49)]) {
    reject('admin', 'assignClass', assign('student', className))
  }
  for (const patch of [
    { audience: ' ' }, { audience: '甲\t乙' }, { kind: 'event' }, { title: '' }, { place: ' ' },
    { title: '课'.repeat(61) }, { teacher: '师'.repeat(33) }, { note: '注'.repeat(181) },
    { start: course.end }, { end: MON + DAY }, { start: MON + 1 }, { start: NaN }, { repeat: 3 },
    { repeat: '2' }, { kind: 'exam' }, { repeat: 0 }, { until: MON + 13 * DAY },
    { until: MON + 367 * DAY }, { until: MON + 14 * DAY + 60000 }
  ]) reject('admin', 'publishSchedule', { ...course, ...patch })
  act('admin', 'publishSchedule', { ...course, repeat: 1, until: MON + 7 * DAY })
  act('admin', 'publishSchedule', { ...course, audience: B, until: MON + 366 * DAY })
})

// Only the real service module and a fresh in-memory compare-and-swap store are used.
async function pairedCampus() {
  let row = null
  const proof = 'memory-schedule-fixture'
  const handle = create({
    engine, now: () => NOW,
    config: {
      appid: 'synthetic-app', env: 'memory-only', claimBefore: NOW + DAY,
      secret: crypto.randomBytes(32).toString('hex'),
      ownerDigest: crypto.createHash('sha256').update(proof).digest('hex')
    },
    store: {
      async read() { return row && { ...row } },
      async commit(version, next) {
        if ((row ? row.revision : 0) !== version) return false
        row = { ...next }
        return true
      }
    }
  })
  const mini = (id, action = 'view', payload = {}) => handle({ client: 'mini', action, payload }, id)
  success(await mini('owner', 'setupOwner', { proof }))
  for (const id of ['one', 'two']) {
    const { me } = success(await mini(id, 'profile', { name: id, number: 'TEST-' + id, school: '测试大学' }))
    success(await mini('owner', 'verify', { userId: me.id, approve: true, applicationRevision: me.profileRevision }))
  }
  for (const id of ['owner', 'one', 'two']) {
    success(await mini(id, 'saveSchedule', { ...exam, title: '仅本人可见-' + id }))
  }
  const { pairCode } = success(await mini('owner', 'pairCode'))
  const login = await handle({ client: 'web', action: 'pairLogin', payload: { code: pairCode } }, '')
  success(login)
  const web = (action = 'view', payload = {}) => handle({ client: 'web', session: login.session, action, payload }, '')
  return { mini, web, login }
}

function success(response) {
  assert.equal(response.ok, true, response.error)
  return response.data
}

test('内存云端配对、发布和查询均不下发私人安排，电脑无法编辑个人课表', async () => {
  const { web, mini, login } = await pairedCampus()
  const published = await web('publishSchedule', course)
  const row = success(published).schoolSchedules[0]
  const assigned = await web('assignClass', assign('one', A))
  for (const response of [login, published, assigned, await web()]) {
    assert.deepEqual(success(response).schedules, [])
    assert.doesNotMatch(JSON.stringify(response), /仅本人可见/)
  }
  for (const id of ['owner', 'one', 'two']) {
    const view = success(await mini(id))
    const own = view.schedules.filter(r => r.scope === 'personal')
    assert.deepEqual(own.map(r => r.title), ['仅本人可见-' + id])
    assert.equal(view.schedules.some(r => r.id === row.id), id === 'one')
    for (const action of ['saveSchedule', 'deleteSchedule']) {
      const denied = await web(action, own[0])
      assert.equal(denied.status, 403)
      assert.equal(denied.data, undefined)
    }
  }
  assert.equal(success(await web()).revision, assigned.data.revision)
  success(await web('withdrawSchedule', row))
  assert.deepEqual(success(await mini('one')).schedules.map(r => r.title), ['仅本人可见-one'])
})

test('云端并发调课只允许一个旧版本提交，重试后学生读取胜出的版本', async () => {
  const { web, mini } = await pairedCampus()
  success(await web('assignClass', assign('one', A)))
  const old = success(await web('publishSchedule', course)).schoolSchedules[0]
  const responses = await Promise.all(['实验楼', '教学楼'].map(place => web('publishSchedule', { ...old, place })))
  assert.equal(responses.filter(r => r.ok).length, 1)
  assert.match(responses.find(r => !r.ok).error, /已更新/)
  const latest = success(responses.find(r => r.ok)).schoolSchedules[0]
  assert.equal(latest.version, old.version + 1)
  assert.deepEqual(success(await mini('one')).schoolSchedules, [latest])
  assert.deepEqual(success(await mini('two')).schoolSchedules, [])
})
