'use strict'
const api = require('../../core/campus')
const cal = require('../../core/campus-calendar')
const study = require('../../core/campus-study')
const { parseSchedule } = require('../../core/campus-schedule-text')

const fields = ['title', 'place', 'teacher', 'note', 'date', 'startTime', 'endTime', 'untilDate']
const lastDay = '2099-12-31'
function fromRow(row) {
  return {
    kind: row.kind, title: row.title, place: row.place, teacher: row.teacher || '', note: row.note || '',
    date: cal.dateKey(row.start), startTime: cal.clock(row.start), endTime: cal.clock(row.end),
    repeat: row.repeat, untilDate: row.repeat ? cal.dateKey(row.until) : ''
  }
}
function formData(form) {
  const start = study.toTime(form.date, '00:00')
  const hasDate = Number.isFinite(start)
  const base = hasDate ? start : cal.dayStart(Date.now())
  const weekday = hasDate ? '周' + '一二三四五六日'[(start - cal.weekStart(start)) / study.DAY] : ''
  const min = cal.dateKey(base + form.repeat * 7 * study.DAY)
  const max = cal.dateKey(base + 366 * study.DAY)
  const last = study.toTime(form.untilDate, '00:00')
  const count = form.repeat ? 1 + Math.floor((last - start) / (7 * form.repeat * study.DAY)) : 1
  return {
    form, weekday, pickerDate: cal.dateKey(base),
    minUntil: min > lastDay ? lastDay : min, maxUntil: max > lastDay ? lastDay : max,
    count: count > 1 && last - start <= 366 * study.DAY ? count : 0
  }
}
function confirm(title, content, confirmText, cancelText) {
  return new Promise(resolve => wx.showModal({
    title, content, confirmText, cancelText, confirmColor: '#3659ed',
    success: result => resolve(result.confirm), fail: () => resolve(false)
  }))
}
function describeClashes(rows) {
  const summary = rows.slice(0, 2).map(item =>
    cal.dateKey(item.start) + ' ' + study.times(item) + '「' + item.title + '」').join('\n')
  return (rows.length > 2 ? '共 ' + rows.length + ' 项时间重叠，前两项为\n' : '') +
    summary + '\n仍要保存这条安排吗？'
}

Page({
  data: {
    ready: false, loading: false, busy: false, editing: false, error: '', blocked: false,
    showPaste: false, notice: '', filled: false, form: null, repeatOptions: ['单次', '每周', '隔周']
  },
  onLoad(options = {}) {
    if (wx.hideShareMenu) wx.hideShareMenu()
    this.id = options.id || ''
    const form = parseSchedule('')
    form.kind = options.kind === 'exam' ? 'exam' : 'course'
    form.date = Number.isFinite(study.toTime(options.date, '00:00')) ? options.date : cal.dateKey(Date.now())
    this.setData({ editing: !!this.id, ...formData(form) })
    if (this.id) wx.setNavigationBarTitle({ title: '编辑个人安排' })
  },
  onShow() { return this.load() },
  onHide() {
    this.request = null
    this.setData({ ready: false, loading: false })
  },
  onUnload() { this.request = null },
  block(message) {
    this.setData({ ready: false, blocked: true, form: null, notice: '', error: message })
  },
  checkView(view) {
    if (this.account && this.account !== view.me.id) {
      this.block('登录账号已变化，请返回课表重新打开。')
      return false
    }
    if (view.me.status !== 'approved') {
      this.block('请先在校园服务大厅完成校园认证。')
      return false
    }
    if (!Array.isArray(view.schedules)) {
      this.block('校园服务暂未开通课表，请稍后再试。')
      return false
    }
    if (this.id) {
      const row = view.schedules.find(i => i.id === this.id && i.scope === 'personal')
      if (!row || (this.account && row.version !== this.version)) {
        this.block('仅可编辑本人的最新个人安排，请返回课表刷新。')
        return false
      }
      if (!this.account) {
        this.version = row.version
        this.setData(formData(fromRow(row)))
      }
    }
    this.account = view.me.id
    return true
  },
  async load() {
    if (this.data.loading || this.data.blocked) return
    const request = this.request = {}
    this.setData({ loading: true, error: '' })
    try {
      const view = await api.run('view')
      if (request === this.request && this.checkView(view)) this.setData({ ready: true })
    } catch (e) {
      if (request === this.request) this.setData({ error: e.message || '课表暂时无法读取' })
    } finally {
      if (request === this.request) this.setData({ loading: false })
    }
  },
  change(e) {
    if (!this.data.ready || this.data.busy) return
    const { field, value } = e.currentTarget.dataset
    const form = { ...this.data.form }
    if (field === 'kind' && (value === 'course' || value === 'exam')) {
      form.kind = value
      if (value === 'exam') form.repeat = 0
    } else if (field === 'repeat' && form.kind === 'course') {
      form.repeat = Number(value)
    } else if (fields.includes(field)) form[field] = e.detail.value
    else return
    this.touched = true
    this.setData(formData(form))
  },
  togglePaste() { if (!this.data.busy) this.setData({ showPaste: !this.data.showPaste }) },
  noticeInput(e) { this.setData({ notice: e.detail.value }) },
  async fill() {
    if (!this.data.ready || this.data.busy) return
    const form = parseSchedule(this.data.notice)
    if (!form.title && !form.place && !form.date && !form.startTime) return api.toast('请粘贴一条包含名称和时间的通知')
    const request = this.request
    if (this.touched || this.id) {
      const ok = await confirm('替换当前表单？', '识别结果将替换已填写的内容，核对后再保存。', '替换', '取消')
      if (!ok || request !== this.request) return
    }
    this.touched = true
    this.setData({ ...formData(form), filled: true, showPaste: false, notice: '' })
  },
  async save() {
    if (!this.data.ready || this.data.busy) return
    const request = this.request
    this.setData({ busy: true })
    try {
      const payload = study.toPayload(this.data.form)
      if (this.id) Object.assign(payload, { id: this.id, version: this.version })
      let view = await api.run('view')
      if (request !== this.request || !this.checkView(view)) return
      const matches = cal.conflicts(payload, view.schedules)
      if (matches.length) {
        const ok = await confirm('时间冲突', describeClashes(matches), '仍然保存', '修改时间')
        if (!ok || request !== this.request) return
        view = await api.run('view')
        if (request !== this.request || !this.checkView(view)) return
        const latest = cal.conflicts(payload, view.schedules)
        if (latest.some(row => !matches.some(old => old.id === row.id && old.version === row.version))) {
          return api.toast('课表已更新，请重新核对时间冲突')
        }
      }
      const before = new Set(view.schedules.map(i => i.id))
      const result = await api.run('saveSchedule', payload)
      if (request !== this.request) return
      if (result.me.id !== this.account) return this.block('登录账号已变化，请返回课表确认保存结果。')
      const saved = result.schedules.find(row => row.scope === 'personal' &&
        (this.id ? row.id === this.id : !before.has(row.id) && row.title === payload.title &&
          row.kind === payload.kind && row.place === payload.place && row.start === payload.start && row.end === payload.end))
      this.block('已保存，请返回课表查看。')
      const pages = getCurrentPages()
      const previous = pages[pages.length - 2]
      if (saved && previous && typeof previous.afterSave === 'function') previous.afterSave(saved)
      wx.navigateBack()
    } catch (e) {
      if (request === this.request) api.toast(e)
    } finally {
      this.setData({ busy: false })
    }
  },
  back() {
    wx.navigateBack({ fail: () => wx.redirectTo({ url: '/pages/campus/index' }) })
  }
})
