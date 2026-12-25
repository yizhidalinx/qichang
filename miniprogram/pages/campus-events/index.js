const api = require('../../core/campus')
const reminders = require('../../core/campus-reminder')
const calendar = require('../../core/campus-calendar')
const {go} = require('../../core/view')
const ui = require('../campus-common')

const labels = { pending: '待审核', approved: '已报名', rejected: '未通过', cancelled: '已取消', checked: '已签到' }
const colors = { pending: 'warning', approved: '', checked: 'success', rejected: 'quiet', cancelled: 'quiet' }
const tabs = [{ id: 'discover', name: '发现活动' }, { id: 'mine', name: '我的报名' }, { id: 'manage', name: '活动管理' }]
function conflictHint(detail, schedules) {
  if (!Array.isArray(schedules) || !schedules.length) return {note:'课表中暂无安排，请自行核对时间。'}
  const rows = calendar.occurrences(schedules, detail.start, detail.end)
  const note = '仅核对齐场课表中已有的课程和考试。'
  if (!rows.length) return {note:'未发现时间冲突。' + note}
  const first = rows[0]
  return {note, warning:'与「' + first.title + '」' + (rows.length > 1 ? '等 ' + rows.length + ' 项安排' : '') +
    '时间重叠，' + ui.stamp(first.start) + ' 至 ' + calendar.clock(first.end)}
}
function eventRow(detail) {
  return {kind:'event', id:detail.id, version:detail.version || 1, start:detail.start, signupId:detail.own.id}
}
function summary(event, index, signup, now) {
  const ended = event.end <= now
  const closed = event.closed || event.deadline <= now || ended
  const full = event.joined >= event.capacity
  const status = ended ? '已结束' : closed ? '已截止' : full ? '已满员' : '报名中'
  const own = signup && Object.assign({}, signup, { label: labels[signup.status], color: colors[signup.status] })
  return Object.assign({}, event, {
    poster: event.poster || '/assets/campus-event-' + (index % 4) + '.png',
    date: ui.stamp(event.start), ending: ui.stamp(event.end), cutoff: ui.stamp(event.deadline),
    status, color: closed ? 'quiet' : full ? 'warning' : 'success',
    ended, own: own || null, free: Math.max(0, event.capacity - event.joined),
    fill: Math.min(100, Math.round(event.joined * 100 / event.capacity)),
    canJoin: !closed && !full && (!own || own.status === 'cancelled' || own.status === 'rejected'),
    canCancel: !ended && !!own && ['approved', 'pending'].includes(own.status)
  })
}
function local(method, target, args) {
  return new Promise((resolve, reject) => target[method](Object.assign({}, args, { success: resolve, fail: reject })))
}
async function posterData() {
  const media = await local('chooseMedia', wx, { count: 1, mediaType: ['image'], sourceType: ['album'], sizeType: ['compressed'] })
  const src = media.tempFiles[0].tempFilePath
  const fs = wx.getFileSystemManager()
  for (const width of [960, 640, 420, 280]) {
    const scaled = await local('compressImage', wx, { src, compressedWidth: width, quality: width >= 640 ? 70 : 52 })
    const filePath = scaled.tempFilePath
    const info = await local('getFileInfo', fs, { filePath })
    if (!info.size || info.size > 100 * 1024) continue
    const file = await local('readFile', fs, { filePath, encoding: 'base64' })
    const type = file.data.startsWith('/9j/') ? 'jpeg' : file.data.startsWith('iVBORw0KGgo') ? 'png' : ''
    if (type) return 'data:image/' + type + ';base64,' + file.data
  }
  throw new Error('请换用较小的 JPG 或 PNG 图片')
}

Page({
  data: {
    tabs, tab: 'discover', id: '', editing: false, ready: false, busy: false, error: '',
    rows: [], keyword: '', limit: 5, detail: null, form: {}, code: '', rating: 5, feedback: '',
    stars: [1, 2, 3, 4, 5], rosterFilter: 'all', picking: false, reminder: null, conflict: null, changing: false,
    times: [{ id: 'deadline', name: '报名截止' }, { id: 'start', name: '活动开始' }, { id: 'end', name: '活动结束' }]
  },
  onLoad(options) {
    ui.init(this, options)
    this.channel = ['team','share','assistant','feed'].includes(options.channel) ? options.channel : 'direct'
    if (this.data.editing) {
      const start = Date.now() + 24 * 3600000
      this.setData({ form: {
        title: '', category: '', place: '', description: '', capacity: '30', review: false, poster: '',
        start: ui.dateFields(start), end: ui.dateFields(start + 7200000), deadline: ui.dateFields(start - 3600000)
      } })
      wx.setNavigationBarTitle({ title: '发布活动' })
    } else if (this.data.id) wx.setNavigationBarTitle({ title: '活动详情' })
  },
  onShow() { this._visible = true; return this.refresh() },
  onHide() { this._visible = false; this._reminderRequest = null },
  onUnload() { this.onHide() },
  async onPullDownRefresh() {
    try { await this.refresh() } finally { wx.stopPullDownRefresh() }
  },
  refresh() {
    if (!this._visible || this.data.busy || (this.data.changing && this._reminderRequest)) return
    this._reminderRequest = null
    this.setData({changing:false, reminder:null})
    return ui.request(this)
  },
  render(v) {
    const now = Date.now()
    const { id, tab, keyword, rosterFilter } = this.data
    const verified = v.me.status === 'approved'
    const canPublish = v.me.role === 'admin' || (verified && v.me.role === 'org')
    const mine = {}
    v.signups.filter(s => s.userId === v.me.id).forEach(s => {
      if (!mine[s.eventId]) mine[s.eventId] = s
    })
    const all = v.events.map((e, i) => summary(e, i, mine[e.id], now))
    const detail = all.find(e => e.id === id) || null
    const filtered = id || this.data.editing ? [] : all.filter(e =>
      (tab === 'discover' || (tab === 'mine' ? e.own : e.canManage)) &&
      ui.matches([e.title, e.category, e.place, e.organizer], keyword))
    const managing = !!(detail && detail.canManage && tab === 'manage')
    const signups = managing ? v.signups.filter(s => s.eventId === id) : []
    const checked = signups.filter(s => s.status === 'checked').length
    const roster = signups.filter(s => rosterFilter === 'all' || s.status === rosterFilter)
      .map(s => Object.assign({}, s, { label: labels[s.status], color: colors[s.status] }))
    this.filtered = filtered
    const personal = detail && !managing && !this.data.editing
    const conflict = personal && verified && detail.canJoin ? conflictHint(detail,v.schedules) : null
    const approved = personal && detail.own && detail.own.status === 'approved' && !detail.ended
    const row = approved && reminders.available(v) ? eventRow(detail) : null
    const following = !!(personal && v.ops && v.ops.followedEventIds && v.ops.followedEventIds.includes(detail.id))
    this._reminderRequest = this._reminders = null
    this.setData({
      ready: true, verified, canPublish, managing, detail, checked, roster, conflict, following, localSample:!!v.demo,
      reminder:null, changing:false, pendingReminder:!!(personal && detail.own && detail.own.status === 'pending' && detail.start > now),
      me: { name: v.me.name, school: v.me.school, number: v.me.number }, total: filtered.length, rows: filtered.slice(0, 5), limit: 5
    })
    if (personal && v.ops && !this._visited) {
      this._visited = true
      api.visit({eventId:detail.id, channel:this.channel},v)
    }
    if (row && this._visible) this.updateReminder('view',row)
    if (approved && v.demo && api.isRehearsing()) {
      try { this.setData({reminder:reminders.rehearsalEvent(v,eventRow(detail),now)}) }
      catch (_) { api.toast('无法读取本机演示提醒') }
    }
  },
  async rehearseReminder(row,action) {
    if (!api.isRehearsing()) return this.refresh()
    const request = this._reminderRequest = {}
    this.setData({changing:true})
    try {
      const v = await api.run()
      if (request !== this._reminderRequest || !api.isRehearsing()) return
      const reminder = v.me.id === this.view.me.id && reminders.rehearsalEvent(v,row,Date.now(),action)
      if (!reminder) {
        api.toast('活动或报名已变化，请刷新确认')
        this.setData({reminder:null})
      } else this.setData({reminder})
    } catch (e) {
      if (request === this._reminderRequest) api.toast(e)
    } finally {
      if (request === this._reminderRequest) {
        this._reminderRequest = null
        this.setData({changing:false})
      }
    }
  },
  async updateReminder(action, row) {
    const request = this._reminderRequest = {}
    const current = () => this._visible && this._reminderRequest === request
    const options = {}
    if (action === 'view') this.setData({reminder:reminders.panel({pending:true},row,Date.now())})
    else this.setData({changing:true})
    try {
      if (action === 'subscribe') {
        options.templateId = this._reminders.templates.event
        options.envVersion = reminders.environment()
        await reminders.authorize(options.templateId)
        if (!current()) return
        if (Date.now() >= row.start) return api.toast('活动已开始，未设置提醒')
      }
      const state = await reminders.call(action,row,options)
      if (!current()) return
      this._reminders = state
      const job = reminders.find(state,row)
      if (action === 'cancel' && !job) api.toast('已取消本次提醒')
      if (action === 'subscribe') {
        if (!job) this._reminders = {error:'请刷新确认本次提醒状态'}
        else if (job.status === 'queued') api.toast('已订阅本次提醒')
      }
    } catch (error) {
      if (!current()) return
      if (action === 'view' || error.uncertain) this._reminders = {error:error.message}
      else api.toast(error)
    } finally {
      if (current()) {
        this._reminderRequest = null
        this.setData({changing:false, reminder:reminders.panel(this._reminders,row,Date.now())})
      }
    }
  },
  changeReminder() {
    const {detail, reminder, busy, changing, ready, managing} = this.data
    if (busy || changing || !ready || !this._visible || managing || this._reminderRequest || !reminder ||
        !detail || !detail.own || detail.own.status !== 'approved') return
    const row = eventRow(detail)
    if (reminder.demo) return this.rehearseReminder(row,reminder.action)
    if (!reminders.available(this.view) || api.isRehearsing()) return
    const panel = reminders.panel(this._reminders,row,Date.now())
    if (!panel || panel.late !== reminder.late || panel.action !== reminder.action) {
      this.setData({reminder:panel})
      return api.toast('时间或状态已改变，请重新确认')
    }
    if (panel.action === 'refresh') return this.refresh()
    if (['subscribe','cancel'].includes(panel.action)) return this.updateReminder(panel.action,row)
  },
  teams() { go('/pages/teams/index?id=' + encodeURIComponent(this.data.detail.id)) },
  follow() { go('/pages/member/index?event=' + encodeURIComponent(this.data.detail.id)) },
  assistant() { go('/pages/assistant/index?scene=campus&id=' + encodeURIComponent(this.data.detail.id)) },
  previewInvite() {
    if (!this.data.localSample || !this.data.detail) return
    wx.showModal({ title:'本机演示 · 邀请预览', showCancel:false, confirmText:'知道了',
      content:'一起参加「'+this.data.detail.title+'」吧！请自行报名。\n\n演示活动不会转发给微信好友。可创建小队，复制组队码，再切换另一名演示学生加入。' })
  },
  onShareAppMessage() {
    const detail = this.view && this.view.demo ? null : this.data.detail
    // Always specify a public cover so a screen preview cannot expose a roster or ticket.
    const path = '/pages/campus-events/index'
    return {
      title:detail ? detail.title : '齐场 · 校园活动', imageUrl:'/assets/campus-event-0.png',
      path:detail ? path + '?id=' + encodeURIComponent(detail.id) + '&channel=share' : path
    }
  },
  changeTab(e) {
    this.setData({ tab: e.currentTarget.dataset.id, keyword: '', limit: 5 })
    this.render(this.view)
  },
  search(e) {
    this.setData({ keyword: e.detail.value || '', limit: 5 })
    this.render(this.view)
  },
  more() {
    if (this.data.limit >= this.data.total) return
    const start = this.data.limit
    const patch = { limit: start + 5 }
    this.filtered.slice(start, start + 5).forEach((event, i) => { patch['rows[' + (start + i) + ']'] = event })
    this.setData(patch)
  },
  filterRoster(e) {
    this.setData({ rosterFilter: e.currentTarget.dataset.id })
    this.render(this.view)
  },
  open(e) {
    ui.open(this, 'campus-events', 'id=' + encodeURIComponent(e.currentTarget.dataset.id))
  },
  manage() {
    this.setData({ tab: 'manage' })
    this.render(this.view)
  },
  publish() { ui.open(this, 'campus-events', 'edit=1') },
  identity() { ui.identity() },
  materials() { api.materials(this.data.detail) },
  register() {
    if (!this.data.verified) return this.identity()
    const { detail, me, conflict } = this.data
    const warning = conflict && conflict.warning
    ui.confirm(this, warning ? '时间冲突，仍要报名？' : '确认报名',
      (warning ? warning + '\n' : '') + [me.school, me.name, me.number].filter(Boolean).join(' · ') + '\n' + detail.title + '\n' + detail.date + ' · ' + detail.place,
      'signup', { eventId: detail.id }, detail.review ? '已提交审核' : '报名成功')
  },
  cancel() {
    if (this.data.changing) return
    const reminder = this.data.reminder
    ui.confirm(this, '取消报名？', this.data.detail.title + (reminder && !reminder.demo && reminder.action === 'cancel' ? '\n取消后不再发送本次尚未处理的微信提醒。' : ''),
      'cancelSignup', { signupId: this.data.detail.own.id }, '已取消报名')
  },
  ticket() {
    const { own, title } = this.data.detail
    if (own && own.code) api.ticket(own.code, title, own.id)
  },
  close() {
    ui.confirm(this, '停止新报名？', '停止后仍可审核和签到，无法恢复报名。', 'closeEvent', { eventId: this.data.id }, '已停止报名')
  },
  review(e) {
    const { id, value } = e.currentTarget.dataset
    const signup = this.data.roster.find(r => r.id === id)
    if (!signup) return
    const approve = value === 'yes'
    ui.confirm(this, approve ? '通过报名？' : '驳回报名？', signup.name + ' · ' + signup.number,
      'reviewSignup', { signupId: id, approve }, '已处理')
  },
  scan() { return ui.scan(this) },
  async checkin() {
    const code = ui.checkCode(this)
    if (code && await ui.request(this, 'checkin', { eventId: this.data.id, code }, '签到成功')) this.setData({ code: '' })
  },
  input(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }) },
  rate(e) { this.setData({ rating: Number(e.currentTarget.dataset.n) }) },
  submitFeedback() {
    const { feedback, rating, detail } = this.data
    return ui.request(this, 'feedback', { signupId: detail.own.id, rating, feedback: feedback.trim() }, '感谢评价')
  },
  async choosePoster() {
    if (this.data.picking) return
    this.setData({ picking: true })
    try { this.setData({ 'form.poster': await posterData() }) }
    catch (err) {
      if (!/cancel/i.test(err.errMsg || '')) api.toast(err.message || '读取海报失败，请重新选择')
    } finally { this.setData({ picking: false }) }
  },
  removePoster() { this.setData({ 'form.poster': '' }) },
  async save() {
    if (this.data.picking || this.data.busy) return
    const f = this.data.form
    const payload = {
      title: f.title.trim(), category: f.category.trim(), place: f.place.trim(),
      description: f.description.trim(), review: f.review, capacity: Number(f.capacity),
      start: ui.timestamp(f.start), end: ui.timestamp(f.end), deadline: ui.timestamp(f.deadline)
    }
    if (!payload.title || !payload.place || !payload.category) return api.toast('请补全名称、类型和地点')
    if (!Number.isInteger(payload.capacity) || payload.capacity < 1 || payload.capacity > 9999) return api.toast('名额须为 1 至 9999 人')
    if (payload.deadline <= Date.now()) return api.toast('截止时间需要晚于当前时间')
    if (payload.end <= payload.start || payload.deadline > payload.start) return api.toast('请检查截止、开始与结束时间')
    if (f.poster) payload.poster = f.poster
    if (await ui.request(this, 'createEvent', payload, '活动已发布')) wx.navigateBack()
  }
})
