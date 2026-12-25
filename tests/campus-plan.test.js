'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const api = require('../miniprogram/core/campus')
const engine = require('../miniprogram/core/campus-engine')
const { toPayload } = require('../miniprogram/core/campus-study')
const { parseSchedule } = require('../miniprogram/core/campus-schedule-text')
const now = Date.parse('2026-12-19T08:00:00+08:00')
const example = '高等数学 2026年12月21日 08:00-09:40 教三楼201 张老师 每周 至2027年1月18日'
const course = toPayload(parseSchedule(example, now))

function mount(t) {
  const globals = { wx: global.wx, Page: global.Page, getCurrentPages: global.getCurrentPages }
  const file = require.resolve('../miniprogram/pages/campus-plan/index')
  let page, state = engine.seed(now)
  const ctx = {
    actor: 'student', confirm: false, modals: [], toasts: [], writes: [], events: [],
    apply(actor, action, payload) {
      state = engine.apply(state, actor, action, payload, now)
      return engine.view(state, actor, now)
    },
    school() {
      ctx.apply('admin', 'assignClass', { userId: 'student', className: '一班', classVersion: 0 })
      const v = ctx.apply('admin', 'publishSchedule', { ...course, audience: '一班' })
      return v.schoolSchedules[0]
    },
    async open(options) { page.onLoad(options); await page.onShow() },
    change(field, value) { page.change({ currentTarget: { dataset: { field, value } }, detail: { value } }) },
    async fill(text = example) { page.noticeInput({ detail: { value: text } }); await page.fill() }
  }
  t.mock.method(Date, 'now', () => now)
  t.mock.method(api, 'run', async (action, payload) => {
    if (action === 'view') return engine.view(state, ctx.actor, now)
    ctx.writes.push({ action, payload })
    return ctx.apply(ctx.actor, action, payload)
  })
  global.wx = {
    showToast(o) { ctx.toasts.push(o.title) },
    showModal(o) {
      ctx.modals.push(o.content)
      if (ctx.onModal) ctx.onModal()
      o.success({ confirm: ctx.confirm })
    },
    setNavigationBarTitle() {},
    navigateBack() { ctx.events.push('back') }
  }
  global.getCurrentPages = () => [{ afterSave(row) { ctx.saved = row; ctx.events.push('saved') } }, page]
  global.Page = p => { page = p }
  delete require.cache[file]
  t.after(() => { Object.assign(global, globals); delete require.cache[file] })
  require(file)
  page.setData = changes => Object.assign(page.data, changes)
  ctx.page = page
  return ctx
}

test('粘贴只填表，核对后连点保存只创建一条，再返回课表', async t => {
  const ctx = mount(t), p = ctx.page
  await ctx.open()
  await ctx.fill()
  assert.equal(ctx.writes.length, 0)
  assert.equal(p.data.weekday, '周一')
  assert.equal(p.data.count, 5)
  assert.equal(p.data.notice, '')
  ctx.change('repeat', 2)
  assert.equal(p.data.count, 3)
  await Promise.all([p.save(), p.save()])
  assert.deepEqual(ctx.writes, [{ action: 'saveSchedule', payload: { ...course, repeat: 2 } }])
  assert.equal(ctx.saved.scope, 'personal')
  assert.equal(ctx.saved.version, 1)
  assert.deepEqual(ctx.events, ['saved', 'back'])
})

test('手填课表并切换到考试，仅保留单次，地点和时间有误时不提交', async t => {
  const ctx = mount(t), p = ctx.page
  await ctx.open({ date: '2027-01-05' })
  ctx.change('title', '大学英语')
  ctx.change('repeat', 1)
  ctx.change('kind', 'exam')
  ctx.change('note', '座位 18')
  await p.save()
  ctx.change('place', '东教楼 301')
  ctx.change('startTime', '14:30')
  ctx.change('endTime', '12:30')
  await p.save()
  assert.equal(ctx.toasts.length, 2)
  assert.equal(ctx.writes.length, 0)
  ctx.change('endTime', '16:30')
  await p.save()
  assert.equal(ctx.saved.start, Date.parse('2027-01-05T14:30:00+08:00'))
  assert.equal(ctx.saved.repeat, 0)
  assert.equal(ctx.saved.until, 0)
  assert.equal(ctx.saved.note, '座位 18')
})

test('个人安排编辑保留版本，不与原记录冲突，取消粘贴不覆盖笔记', async t => {
  const ctx = mount(t), p = ctx.page
  const saved = ctx.apply('student', 'saveSchedule', course).schedules[0]
  await ctx.open({ id: saved.id })
  ctx.change('note', '带实验报告')
  await ctx.fill('线代考试 1月3日 08:30-10:00 东教楼302')
  assert.equal(p.data.form.note, '带实验报告')
  await p.save()
  assert.equal(ctx.modals.length, 1)
  assert.equal(ctx.writes[0].payload.version, 1)
  assert.equal(ctx.saved.id, saved.id)
  assert.equal(ctx.saved.version, 2)
  assert.equal(ctx.saved.note, '带实验报告')
})

test('跨周课堂与考试冲突，展示冲突日期和具体课程，可取消或继续', async t => {
  const ctx = mount(t), p = ctx.page
  ctx.school()
  await ctx.open({ kind: 'exam' })
  await ctx.fill('英语考试 2027年1月4日 09:00-11:00 东教楼302')
  await p.save()
  assert.equal(ctx.writes.length, 0)
  assert.match(ctx.modals[0], /2027-01-04.*08:00.*高等数学/)
  ctx.confirm = true
  await p.save()
  assert.equal(ctx.saved.title, '英语考试')
  assert.equal(ctx.saved.scope, 'personal')
})

test('个人编辑器拒绝修改班级课表', async t => {
  const ctx = mount(t), p = ctx.page
  await ctx.open({ id: ctx.school().id })
  assert.equal(p.data.ready, false)
  assert.equal(p.data.blocked, true)
  await p.save()
  assert.equal(ctx.writes.length, 0)
})

test('尚未认证的身份无权添加个人课表', async t => {
  const ctx = mount(t)
  ctx.actor = 'guest'
  await ctx.open()
  assert.equal(ctx.page.data.blocked, true)
  assert.match(ctx.page.data.error, /校园认证/)
  await ctx.page.save()
  assert.equal(ctx.writes.length, 0)
})

test('前台恢复保留本人草稿，切换账号则立刻清理', async t => {
  const ctx = mount(t), p = ctx.page
  await ctx.open()
  await ctx.fill()
  p.onHide()
  await p.onShow()
  assert.equal(p.data.form.title, '高等数学')
  p.onHide()
  ctx.actor = 'peer'
  await p.onShow()
  assert.equal(p.data.form, null)
  assert.equal(p.data.ready, false)
  await p.save()
  assert.equal(ctx.writes.length, 0)
})

test('冲突弹窗期间账号更换，原操作不得写入新身份', async t => {
  const ctx = mount(t), p = ctx.page
  ctx.school()
  await ctx.open()
  await ctx.fill()
  ctx.confirm = true
  ctx.onModal = () => { ctx.actor = 'peer' }
  await p.save()
  assert.equal(ctx.writes.length, 0)
  assert.equal(p.data.blocked, true)
})

test('冲突弹窗期间教务更改课程，不替用户确认新冲突', async t => {
  const ctx = mount(t), p = ctx.page
  const published = ctx.school()
  await ctx.open()
  await ctx.fill()
  ctx.confirm = true
  ctx.onModal = () => { ctx.apply('admin', 'publishSchedule', { ...published, title: '新课程' }) }
  await p.save()
  assert.equal(ctx.writes.length, 0)
  assert.equal(p.data.ready, true)
  assert.match(ctx.toasts[0], /重新核对/)
})

test('其他设备已修改同一条记录，旧表单保存前拦截', async t => {
  const ctx = mount(t), p = ctx.page
  const row = ctx.apply('student', 'saveSchedule', course).schedules[0]
  await ctx.open({ id: row.id })
  ctx.apply('student', 'saveSchedule', { ...row, note: '另一个设备先更新' })
  await p.save()
  assert.equal(ctx.writes.length, 0)
  assert.equal(p.data.blocked, true)
})
