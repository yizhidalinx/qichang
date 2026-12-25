'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const calendar = require('../miniprogram/core/campus-calendar')
const engine = require('../miniprogram/core/campus-engine')
const { createQueue } = require('../cloudfunctions/qichangReminder/queue')

const MINUTE = 60000, DAY = 1440 * MINUTE
const START = Date.UTC(2026, 11, 21, 2) // 10:00 in Beijing
const course = {
  kind: 'course', title: '高数', place: '一教', audience: '一班', teacher: '王老师',
  start: START, end: START + 90 * MINUTE, repeat: 2, until: calendar.dayStart(START) + 28 * DAY
}
const exam = { ...course, title: '英语考试', kind: 'exam', repeat: 0, until: 0 }
const owner = { actor: 'student', openid: 'student-identity' }
const other = { actor: 'peer', openid: 'peer-identity' }
const admin = { actor: 'admin', openid: 'manager-identity' }
const ids = { course: 'course-id', exam: 'exam-id' }
const copy = obj => JSON.parse(JSON.stringify(obj))
function payload(row, start = row.start) {
  return { id: row.id, version: row.version, start, templateId: ids[row.kind], envVersion: 'develop' }
}
function fixture() {
  const f = {
    now: START - 2 * DAY, campus: engine.seed(START), db: { revision: 0, jobs: [] }, calls: [],
    course: null, exam: null, templates: async () => ids, deliver: async () => ({ errCode: 0 }),
    reads: 0, admin(action, p) { f.campus = engine.apply(f.campus, 'admin', action, p, f.now) },
    setClass(userId, className) {
      const student = f.campus.users.find(u => u.id === userId)
      f.admin('assignClass', { userId, className, classVersion: student.classVersion || 0 })
    }
  }
  f.setClass('student', '一班')
  f.setClass('peer', '二班')
  f.admin('publishSchedule', course)
  f.course = payload(f.campus.schedules[0])
  f.admin('publishSchedule', exam)
  f.exam = payload(f.campus.schedules[0])
  f.worker = () => createQueue({
    calendar, now: () => f.now,
    readQueue: async () => copy(f.db),
    readCampus: async () => { f.reads++; return copy(f.campus) },
    commit: async (revision, jobs) => {
      if (revision !== f.db.revision) return false
      if (f.beforeCommit && f.beforeCommit(jobs) === false) return false
      f.db = { revision: revision + 1, jobs: copy(jobs) }
      if (f.afterCommit) f.afterCommit(jobs)
      return true
    },
    templates: () => f.templates(),
    send: async (job, entry) => {
      f.calls.push({ job: copy(job), entry: copy(entry) })
      return f.deliver(job, entry)
    }
  })
  const queue = f.worker()
  f.view = (identity = owner) => queue.user(identity, 'view')
  f.sub = (p, identity = owner) => queue.user(identity, 'subscribe', p)
  f.cancel = (p, identity = owner) => queue.user(identity, 'cancel', p)
  f.tick = queue.tick
  return f
}

test('只按真实课次投送，一次授权对应一节课或一场考试，不返回接收者标识', async () => {
  const f = fixture()
  await f.sub({ ...f.course, actor: 'peer', openid: other.openid, title: '伪造标题', due: 1, place: '伪造地址' })
  const result = await f.sub(f.exam)
  assert.deepEqual(result.templates, ids)
  assert.equal(result.jobs.length, 2)
  const job = result.jobs.find(j => j.id === f.course.id)
  assert.deepEqual(job, { id: f.course.id, version: 1, start: START, due: START - 15 * MINUTE, status: 'queued' })
  assert.equal(result.jobs.find(j => j.id === f.exam.id).due, START - 60 * MINUTE)
  assert.deepEqual((await f.view(other)).jobs, [])
  assert.deepEqual((await f.view(admin)).jobs, [])
  f.now = START - 60 * MINUTE - 1
  await f.tick()
  assert.equal(f.calls.length, 0)
  f.now++
  assert.equal((await f.tick()).sent, 1)
  assert.equal(f.calls[0].entry.title, exam.title)
  assert.equal(f.calls[0].job.templateId, ids.exam)
  f.now = START - 15 * MINUTE
  assert.equal((await f.tick()).sent, 1)
  assert.equal(f.calls[1].job.openid, owner.openid)
  assert.equal(f.calls[1].entry.place, course.place)
  assert.equal(f.calls[1].entry.title, course.title)
  assert.ok(!JSON.stringify(f.db).includes(owner.openid))
  assert.ok((await f.view()).jobs.every(j => j.status === 'sent'))
  f.now += 14 * DAY
  await f.tick()
  assert.equal(f.calls.length, 2)
  assert.deepEqual(f.db.jobs, [])
})

test('拒绝跨班、管理员预览、未认证、伪造版本、错误模板和非实际开课时间', async () => {
  const f = fixture()
  for (const identity of [null, {}, other, admin, { actor: 'guest', openid: 'guest-identity' }]) {
    await assert.rejects(f.sub(f.course, identity), /微信|认证|无权/)
  }
  for (const change of [
    { version: 2 }, { id: 'not-my-course' }, { start: START + MINUTE }, { start: START + 7 * DAY },
    { start: START + 42 * DAY }, { start: 'time' }, { envVersion: 'bad' }, { templateId: ids.exam }
  ]) await assert.rejects(f.sub({ ...f.course, ...change }), /课次|变更|模板|版本/)
  f.templates = async () => ({ course: '' })
  await assert.rejects(f.sub({ ...f.course, templateId: '' }), /模板/)
  await assert.rejects(f.worker().user(owner, 'tick'), /无效/)
  assert.equal(f.db.revision, 0)
})

test('隔周课程最后一次可订阅，晚订阅在开始前最近一次扫描触发，过时不补发', async () => {
  const f = fixture()
  const selected = { ...f.course, start: START + 28 * DAY }
  f.now = selected.start - MINUTE
  await f.sub(selected)
  assert.equal((await f.tick()).sent, 1)
  assert.equal(f.calls[0].entry.start, selected.start)
  assert.equal(f.calls[0].entry.end, selected.start + 90 * MINUTE)
  f.now = selected.start
  await assert.rejects(f.sub(selected), /尚未开始/)
  const g = fixture()
  await g.sub(g.exam)
  g.now = START
  assert.equal((await g.tick()).skipped, 1)
  assert.equal(g.calls.length, 0)
  assert.deepEqual(g.db.jobs, [])
})

test('取消仅影响本人，模板查询异常仍可查看、取消，不可新增', async () => {
  const f = fixture()
  f.setClass('peer', '一班')
  await f.sub(f.course)
  await f.sub(f.course, other)
  f.templates = async () => { throw Error('catalogue offline') }
  assert.deepEqual((await f.view()).templates, { course: '', exam: '' })
  assert.equal((await f.view()).jobs.length, 1)
  await assert.rejects(f.sub(f.exam), /模板/)
  assert.deepEqual((await f.cancel(f.course, other)).jobs, [])
  assert.equal((await f.view()).jobs.length, 1)
  f.now = START - 2 * MINUTE
  assert.equal((await f.tick()).deferred, 1)
  assert.equal(f.db.jobs[0].status, 'queued')
  f.templates = async () => ids
  assert.equal((await f.tick()).sent, 1)
  assert.equal(f.calls[0].job.openid, owner.openid)
  await assert.rejects(f.cancel(f.course), /已处理/)
})

test('更换班级再转回、撤回、调课和认证失效都会废弃旧订阅，即使变化发生在领取任务后', async () => {
  for (const change of [
    f => { f.setClass('student', '二班'); f.setClass('student', '一班') },
    f => f.admin('withdrawSchedule', f.course),
    f => f.admin('publishSchedule', { ...course, ...f.course, place: '二教' }),
    f => { f.campus.users.find(u => u.id === 'student').status = 'rejected' }
  ]) {
    const f = fixture()
    await f.sub(f.course)
    f.afterCommit = jobs => { if (jobs.some(j => j.status === 'sending')) change(f) }
    f.now = START - 4 * MINUTE
    assert.equal((await f.tick()).skipped, 1)
    assert.equal(f.calls.length, 0)
    assert.deepEqual(f.db.jobs, [])
  }
})

test('个人安排归属本人，分班变化保留，删除后不再提醒', async () => {
  const f = fixture()
  f.campus = engine.apply(f.campus, 'student', 'saveSchedule', course, f.now)
  const personal = payload(f.campus.schedules[0])
  await assert.rejects(f.sub(personal, other), /无权/)
  await assert.rejects(f.sub(personal, admin), /无权/)
  await f.sub(personal)
  await f.sub({ ...personal, start: START + 14 * DAY })
  f.setClass('student', '二班')
  f.now = START - MINUTE
  assert.equal((await f.tick()).sent, 1)
  f.campus = engine.apply(f.campus, 'student', 'deleteSchedule', personal, f.now)
  f.now += 14 * DAY
  assert.equal((await f.tick()).skipped, 1)
  assert.equal(f.calls.length, 1)
})

test('两设备并发订阅与多次定时触发，提交失败重试也只发送一次', async () => {
  const f = fixture()
  await Promise.all([f.sub(f.exam), f.sub(f.exam), f.sub(f.course)])
  assert.equal(f.db.jobs.length, 2)
  f.now = START - 45 * MINUTE
  let conflict = true
  f.beforeCommit = jobs => {
    if (conflict && jobs.some(j => j.status === 'sent')) {
      conflict = false
      return false
    }
  }
  await Promise.all([f.worker().tick(), f.tick(), f.tick()])
  assert.equal(f.calls.length, 1)
  assert.equal(conflict, false)
  await f.sub(f.exam)
  await f.tick()
  assert.equal(f.calls.length, 1)
  assert.equal(f.db.jobs.filter(j => j.status === 'sent').length, 1)
})

test('投递中的课次不可取消或重复领取，其他订阅不被旧响应覆盖', async () => {
  const f = fixture()
  await f.sub(f.exam)
  f.now = START - 55 * MINUTE
  let enter, release
  const started = new Promise(resolve => { enter = resolve })
  f.deliver = () => new Promise(resolve => { release = resolve; enter() })
  const pending = f.tick()
  await started
  await assert.rejects(f.cancel(f.exam), /已处理/)
  await f.sub(f.exam)
  await f.sub(f.course)
  await f.worker().tick()
  release({ errCode: 0 })
  await pending
  assert.equal(f.calls.length, 1)
  assert.equal(f.db.jobs.find(j => j.id === f.exam.id).status, 'sent')
  assert.equal(f.db.jobs.find(j => j.id === f.course.id).status, 'queued')
})

test('明确拒绝可重新授权，网络超时与未知回执保持未知且不重发', async () => {
  const f = fixture()
  await f.sub(f.course)
  await f.sub(f.exam)
  f.now = START - 12 * MINUTE
  f.deliver = async j => {
    if (j.id === f.exam.id) throw Error('timeout')
    return { errCode: 43101, errMsg: 'private details' }
  }
  const result = await f.tick()
  assert.equal(result.failed, 1)
  assert.equal(result.unknown, 1)
  const view = await f.view()
  assert.equal(view.jobs.find(j => j.id === f.course.id).code, 43101)
  assert.ok(!JSON.stringify(view).includes('private details'))
  await f.tick()
  assert.equal(f.calls.length, 2)
  f.deliver = async () => ({ errCode: 0 })
  await f.sub(f.exam)
  await f.sub(f.course)
  assert.equal((await f.tick()).sent, 1)
  assert.equal(f.calls.length, 3)
  assert.equal(f.calls[2].job.id, f.course.id)
})

test('投递后写回失败，后续任务超时转未知且不重复发送', async () => {
  const f = fixture()
  await f.sub(f.course)
  f.now = START - 12 * MINUTE
  f.beforeCommit = jobs => !jobs.some(j => j.status === 'sent')
  await assert.rejects(f.tick(), /记录有变化/)
  f.beforeCommit = null
  f.now += 3 * MINUTE
  assert.equal((await f.tick()).unknown, 1)
  assert.equal(f.db.jobs[0].status, 'unknown')
  assert.equal(f.calls.length, 1)
  await f.sub(f.course)
  await f.tick()
  assert.equal(f.calls.length, 1)
})

test('无任务或未到提醒时间仅查队列，不额外读校园或访问模板服务', async () => {
  const f = fixture()
  await f.tick()
  assert.equal(f.reads, 0)
  await f.sub(f.course)
  let lookups = 0
  f.templates = async () => { lookups++; return ids }
  const { reads, db } = f
  await f.tick()
  assert.equal(f.reads, reads)
  assert.equal(f.db, db)
  assert.equal(lookups, 0)
})
