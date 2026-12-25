'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const campus = require('../miniprogram/core/campus')
const engine = require('../miniprogram/core/campus-engine')
const study = require('../miniprogram/core/campus-study')

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, WEEK = 7 * DAY
const MON = Date.parse('2026-12-28T00:00:00+08:00')
const A = '软件 1 班', B = '软件 2 班'
const course = {
  kind: 'course', title: '高等数学', start: MON + 8 * HOUR, end: MON + 10 * HOUR,
  repeat: 2, until: MON + 4 * WEEK, place: '东楼 301', teacher: '赵老师', audience: A
}
const exam = {
  kind: 'exam', title: '大学英语', start: MON + 9 * HOUR, end: MON + 11 * HOUR,
  repeat: 0, until: 0, place: '西楼 302', note: '带学生证', audience: A
}
const tap = dataset => ({ currentTarget: { dataset } })
const input = value => ({ detail: { value } })

// Only the WeChat bridge, storage and clock are mocked. All reads, class changes
// and timetable writes pass through the same engine used by the cloud function.
function mount(t, actor = 'student', now = MON + 7 * HOUR, options = {}) {
  const before = { wx: global.wx, Page: global.Page }
  const store = new Map()
  let state = engine.seed(now), page
  const ctx = {
    actor, now, mode: 'cloud', messages: [], urls: [], mutations: [], stopped: 0,
    view(id = ctx.actor) { return { ...engine.view(state, id, ctx.now), mode: ctx.mode } },
    apply(id, action, payload) {
      state = engine.apply(state, id, action, payload, ctx.now)
      return ctx.view(id)
    },
    assign(id, className) {
      const user = ctx.view(id).me
      ctx.apply('admin', 'assignClass', { userId: id, className, classVersion: user.classVersion })
    },
    publish(row) {
      return ctx.apply('admin', 'publishSchedule', row).schoolSchedules.find(r => row.id ? r.id === row.id : r.title === row.title)
    },
    save(row, id = ctx.actor) { return ctx.apply(id, 'saveSchedule', row).schedules.find(r => r.scope === 'personal' && r.title === row.title) },
    tick(ms) { ctx.now += ms; t.mock.timers.tick(ms) },
    read(action, result) { return result }
  }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(Date, 'now', () => ctx.now)
  t.mock.method(campus, 'run', async (action = 'view', payload = {}) => {
    if (action !== 'view') ctx.mutations.push({ action, payload })
    const result = action === 'view' ? ctx.view() : ctx.apply(ctx.actor, action, payload)
    return ctx.read(action, result)
  })
  global.wx = {
    navigateTo(o) { ctx.urls.push(o.url) },
    showModal(o) { ctx.modal = o },
    hideShareMenu() {},
    showToast(o) { ctx.messages.push(o.title) },
    stopPullDownRefresh() { ctx.stopped++ },
    getStorageSync(key) { return store.get(key) },
    setStorageSync(key, value) { store.set(key, value) }
  }
  global.Page = p => { page = p }
  const file = require.resolve('../miniprogram/pages/campus-schedule/index')
  delete require.cache[file]
  t.after(() => {
    if (page) page.onUnload()
    global.wx = before.wx
    global.Page = before.Page
    delete require.cache[file]
  })
  require(file)
  page.setData = changes => Object.assign(page.data, changes)
  page.onLoad(options)
  ctx.assign('student', A)
  ctx.assign('peer', B)
  ctx.page = page
  return ctx
}

test('删除请求慢返回时，切换微信后不能恢复上个账号的个人课表', async t => {
  const ctx = mount(t), p = ctx.page
  const deleted = ctx.save(exam)
  ctx.save({ ...course, title: '原账号个人安排' })
  const other = ctx.save({ ...exam, title: '新账号个人安排' }, 'peer')
  await p.onShow()
  p.open(tap(deleted))
  let release
  ctx.read = (action, result) => action === 'deleteSchedule'
    ? new Promise(resolve => { release = () => resolve(result) }) : result
  p.remove()
  const pending = ctx.modal.success({ confirm: true })
  p.onHide()
  ctx.actor = 'peer'
  await p.onShow()
  assert.equal(p.data.next.id, other.id)
  release()
  await pending
  assert.equal(p.data.next.id, other.id)
  assert.equal(p.data.className, B)
  assert.doesNotMatch(JSON.stringify(p.data), /原账号个人安排/)
})

test('学生周课表按班展示，隔周切换、日期筛选和跨年跳转使用实际课次', async t => {
  const ctx = mount(t), p = ctx.page
  const math = ctx.publish(course)
  ctx.publish(exam)
  ctx.publish({ ...course, audience: B, title: '其他班的课程' })
  ctx.save({ ...course, title: '选修', repeat: 0, until: 0, start: course.start + DAY, end: course.end + DAY })
  await p.onShow()
  assert.equal(p.data.className, A)
  assert.equal(p.data.count, 3)
  assert.deepEqual(p.data.week.days.map(d => d.count), [2, 1, 0, 0, 0, 0, 0])
  assert.equal(p.data.week.days[0].exam, true)
  assert.equal(p.data.week.days[0].today, true)
  assert.equal(p.data.week.courses, 2)
  assert.equal(p.data.week.exams, 1)
  const [first, second] = p.data.week.groups[0].rows
  assert.match(first.overlap, /大学英语/)
  assert.match(second.overlap, /高等数学/)
  assert.match(p.data.exams[0].overlap, /高等数学/)
  p.chooseDay(tap({ day: MON + DAY }))
  assert.deepEqual(p.data.week.groups.map(g => g.day), [MON + DAY])
  p.add()
  assert.match(ctx.urls.pop(), /kind=course&date=2026-12-29$/)
  p.chooseDay(tap({ day: MON + DAY }))
  assert.equal(p.data.week.groups.length, 2)
  p.shift(tap({ step: 1 }))
  assert.equal(p.data.anchor, '2027-01-04')
  assert.equal(p.data.week.groups.length, 0)
  p.jump(input('2027-01-11'))
  const occurrence = p.data.week.groups[0].rows[0]
  assert.equal(occurrence.id, math.id)
  assert.equal(occurrence.start, course.start + 2 * WEEK)
  assert.equal(occurrence.overlap, '')
  p.open(tap(occurrence))
  assert.match(p.data.focus.dayLabel, /1月11日/)
  assert.equal(p.data.focus.end, course.end + 2 * WEEK)
  assert.equal(p.data.focus.overlap, '')
  p.close()
  p.shift(tap({ step: 0 }))
  assert.equal(p.data.anchor, '2026-12-28')
  assert.equal(p.data.selected, 0)
})

test('前台分钟边界更新提醒，后台停止计时，重新进入后显示进行中和历史考试', async t => {
  const ctx = mount(t, 'student', exam.start - MIN - 1, { tab: 'exams' }), p = ctx.page
  const row = ctx.publish(exam)
  await p.onShow()
  assert.equal(p.data.tab, 'exams')
  assert.equal(p.data.next.progress, '2 分钟后开考')
  assert.equal(p.data.exams[0].countdown, '今天')
  p.open(tap(row))
  ctx.tick(1)
  assert.equal(p.data.focus.progress, '1 分钟后开考')
  ctx.tick(MIN)
  assert.equal(p.data.next.progress, '进行中')
  assert.equal(p.data.focus.countdown, '进行中')
  assert.equal(p.data.examCount, 1)
  p.onHide()
  ctx.tick(exam.end - exam.start)
  assert.equal(p.data.ready, false)
  await p.onShow()
  assert.equal(p.data.next, null)
  assert.equal(p.data.examCount, 0)
  assert.equal(p.data.pastCount, 1)
  assert.equal(p.data.exams.length, 0)
  p.close()
  p.togglePast()
  assert.equal(p.data.exams[0].countdown, '已结束')
  p.add()
  assert.match(ctx.urls.pop(), /kind=exam&date=2026-12-28$/)
})

test('同一考试的准备清单在本机持久化，按账号、环境和考试版本隔离', async t => {
  const ctx = mount(t), p = ctx.page
  ctx.assign('peer', A)
  const row = ctx.publish(exam)
  await p.onShow()
  p.open(tap(row))
  p.toggleCheck(tap({ id: 1 }))
  p.close()
  p.open(tap(row))
  assert.deepEqual(p.data.prep.map(s => s.done), [false, true, false])
  for (const [actor, mode, done] of [['peer', 'cloud', false], ['student', 'local', false], ['student', 'cloud', true]]) {
    p.onHide()
    ctx.actor = actor
    ctx.mode = mode
    await p.onShow()
    p.open(tap(row))
    assert.equal(p.data.prep[1].done, done)
  }
  const changed = ctx.publish({ ...row, place: '北楼 405' })
  await p.onPullDownRefresh()
  assert.equal(p.data.focus, null)
  assert.deepEqual(p.data.prep, [])
  p.open(tap(changed))
  assert.equal(p.data.prep[1].done, false)
})

test('管理员预览只显示指定班级，不能在预览里编辑、删除或添加个人安排', async t => {
  const ctx = mount(t, 'admin'), p = ctx.page
  const own = ctx.save({ ...exam, title: '管理员个人安排' })
  const row = ctx.publish(exam)
  const second = ctx.publish({ ...course, audience: B })
  ctx.save({ ...exam, title: '学生个人安排' }, 'student')
  await p.onShow()
  assert.equal(p.data.admin, true)
  assert.equal(p.data.count, 1)
  assert.equal(p.data.next.id, own.id)
  p.classChange(input(p.data.classOptions.indexOf(A)))
  assert.equal(p.data.preview, true)
  assert.equal(p.data.count, 1)
  assert.equal(p.data.next.id, row.id)
  p.open(tap(row))
  p.toggleCheck(tap({ id: 0 }))
  assert.equal(p.data.prep[0].done, false)
  p.edit()
  p.remove()
  p.add()
  assert.equal(ctx.modal, undefined)
  assert.deepEqual(ctx.urls, [])
  p.classChange(input(p.data.classOptions.indexOf(B)))
  assert.equal(p.data.focus, null)
  assert.equal(p.data.next.id, second.id)
  p.classChange(input(0))
  assert.equal(p.data.preview, false)
  assert.equal(p.data.next.id, own.id)
})

test('班级内容只读，个人安排支持搜索、进入编辑、取消删除和确认整组删除', async t => {
  const ctx = mount(t), p = ctx.page
  const school = ctx.publish(exam)
  const own = ctx.save(course)
  await p.onShow()
  p.open(tap(school))
  p.edit()
  p.remove()
  assert.equal(ctx.modal, undefined)
  assert.deepEqual(ctx.urls, [])
  p.close()
  p.switchTab(tap({ tab: 'all' }))
  p.search(input('数学 东楼'))
  assert.deepEqual(p.data.all.map(r => r.id), [own.id])
  p.open(tap(own))
  p.edit()
  assert.equal(ctx.urls.pop(), '/pages/campus-plan/index?id=' + own.id)
  p.remove()
  assert.match(ctx.modal.content, /重复课次/)
  await ctx.modal.success({ confirm: false })
  assert.deepEqual(ctx.mutations, [])
  assert.equal(p.data.focus.id, own.id)
  p.remove()
  await ctx.modal.success({ confirm: true })
  assert.deepEqual(ctx.mutations, [{ action: 'deleteSchedule', payload: { id: own.id, version: own.version } }])
  assert.equal(p.data.focus, null)
  assert.equal(p.data.count, 1)
  assert.deepEqual(ctx.view().schedules, [school])
  assert.equal(p.data.week.courses, 0)
})

test('学生下拉获取调课、撤回和换班，已打开的旧详情自动收起，个人安排保留', async t => {
  const ctx = mount(t), p = ctx.page
  const row = ctx.publish(course)
  const other = ctx.publish({ ...course, title: '下一个班的课程', audience: B })
  const own = ctx.save(exam)
  await p.onShow()
  p.open(tap(row))
  const moved = ctx.publish({ ...row, start: course.start + DAY, end: course.end + DAY })
  await p.onPullDownRefresh()
  assert.equal(p.data.focus, null)
  assert.match(ctx.messages.at(-1), /变化/)
  assert.equal(p.data.exams[0].overlap, '')
  assert.equal(p.data.week.days[1].count, 1)
  p.open(tap(moved))
  ctx.apply('admin', 'withdrawSchedule', moved)
  await p.onPullDownRefresh()
  assert.equal(p.data.focus, null)
  assert.equal(p.data.week.days[1].count, 0)
  assert.equal(p.data.next.id, own.id)
  ctx.assign('student', B)
  await p.onPullDownRefresh()
  assert.equal(p.data.className, B)
  assert.equal(p.data.next.id, other.id)
  assert.equal(p.data.exams[0].id, own.id)
  assert.equal(ctx.stopped, 3)
})

test('保存后跳转到新课所在周，旧版响应和断网显示错误，重试恢复', async t => {
  const ctx = mount(t), p = ctx.page
  await p.onShow()
  p.onHide()
  const saved = ctx.save({ ...course, start: course.start + WEEK, end: course.end + WEEK })
  p.afterSave(saved)
  await p.onShow()
  assert.equal(p.data.anchor, '2027-01-04')
  assert.equal(p.data.week.groups[0].rows[0].id, saved.id)
  ctx.read = () => ({ me: { id: 'student' } })
  await p.onPullDownRefresh()
  assert.equal(p.data.ready, false)
  assert.match(p.data.error, /服务尚未更新/)
  ctx.read = () => { throw Error('网络中断') }
  await p.onPullDownRefresh()
  assert.equal(p.data.ready, false)
  assert.equal(p.data.busy, false)
  assert.equal(p.data.error, '网络中断')
  ctx.read = (action, result) => result
  await p.refresh()
  assert.equal(p.data.ready, true)
  assert.equal(p.data.error, '')
})

test('时间格式与大厅摘要按北京时间处理，提醒使用分钟和考试自然日', () => {
  assert.equal(study.toTime('2026-12-28', '08:00'), course.start)
  for (const [date, time] of [['2027-02-29', '00:00'], ['2028-02-29', '24:00'], ['2028-02-29', '00:60']]) {
    assert.ok(Number.isNaN(study.toTime(date, time)))
  }
  assert.deepEqual(study.brief([course, exam], course.start - 60 * MIN), {
    next: '60 分钟后上课 · 08:00 高等数学', exam: '大学英语 · 今天'
  })
  assert.deepEqual(study.brief([], MON), { next: '', exam: '' })
  assert.equal(study.reminder(course, MON - 1), '明天')
  assert.equal(study.reminder(course, course.start - 60 * MIN - 1), '今天')
  const form = {
    title: ' 高等数学 ', place: ' 东楼 301 ', teacher: ' 赵老师 ', note: ' ',
    kind: 'course', date: '2026-12-28', startTime: '08:00', endTime: '10:00',
    repeat: '2', untilDate: '2027-01-11'
  }
  const { audience, ...fields } = course
  assert.deepEqual(study.toPayload(form), { ...fields, note: '', until: MON + 2 * WEEK })
  assert.throws(() => study.toPayload({ ...form, untilDate: '2027-01-10' }), /截止日/)
  assert.throws(() => study.toPayload({ ...form, endTime: '08:00' }), /结束时间/)
  assert.equal(study.toPayload({ ...form, kind: 'exam' }).repeat, 0)
})
