'use strict'

const api = require('../../core/campus')
const { LIMIT } = require('../../core/campus-teams')
const ui = require('../campus-common')
const labels = { pending: '待审核', approved: '报名通过', checked: '已签到', rejected: '未通过', cancelled: '已取消' }
const consent = '队内用编号显示你的报名和签到进度。取消报名或审核未通过会自动离队，退队保留个人报名。'

function parseCode(value) {
  return typeof value === 'string' ? value.toUpperCase().replace(/[\s-]/g, '') : ''
}
function eventPath(id) {
  return '/pages/campus-events/index?id=' + encodeURIComponent(id) + '&channel=team'
}

Page({
  data: {
    id: '', ready: false, busy: false, error: '', limit: LIMIT, invite: '', joined: false,
    team: null, event: null, status: '', souvenir: false, closed: false, canRegister: false, enabled: false, local: false
  },
  onLoad(options) {
    const invite = parseCode(options.invite)
    this.setData({ id: options.id || '', invite: /^QD[A-Z0-9]{10}$/.test(invite) ? invite : '' })
  },
  onShow() { return this.refresh() },
  async onPullDownRefresh() {
    try { await this.refresh() } finally { wx.stopPullDownRefresh() }
  },
  refresh() { return ui.request(this) },
  render(v) {
    const now = Date.now()
    const id = this.data.id
    const event = v.events.find(e => e.id === id)
    const own = v.signups.find(s => s.eventId === id && s.userId === v.me.id)
    this.signupId = own && own.id
    const joined = !!own && ['pending', 'approved', 'checked'].includes(own.status)
    const enabled = Array.isArray(v.teams)
    const current = enabled && v.teams.find(t => t.eventId === id)
    const team = current ? {
      ...current,
      members: current.members.map(m => ({ ...m, label: labels[m.status] })),
      progress: Math.round(current.checked * 100 / current.total)
    } : null
    this.setData({
      ready: true, enabled, local: !!v.demo, team, joined, invite: team ? '' : this.data.invite,
      status: own ? labels[own.status] : '未报名', souvenir: !!own && own.status === 'checked',
      event: event ? { title: event.title, date: ui.stamp(event.start), place: event.place } : null,
      canRegister: !!event && !joined && !event.closed && now < event.deadline && event.joined < event.capacity,
      closed: !event || now >= event.start || !!(own && own.status === 'checked')
    })
  },
  activity() {
    if (!this.data.busy) wx.navigateTo({ url: eventPath(this.data.id) })
  },
  input(e) { this.setData({ invite: parseCode(e.detail.value) }) },
  confirmChange(action, title, content, success, extras = {}) {
    const { id, team, busy } = this.data
    if (busy || !this.signupId) return
    const payload = { eventId: id, signupId: this.signupId, ...extras }
    if (team) payload.teamId = team.id
    ui.confirm(this, title, content, action, payload, success)
  },
  create() {
    this.confirmChange('teamCreate', '创建我的队伍？', '你将成为队长，每队最多 ' + LIMIT + ' 人。' + consent, '已创建队伍')
  },
  join() {
    const invite = this.data.invite
    if (!/^QD[A-Z0-9]{10}$/.test(invite)) return api.toast('请输入 QD 开头的 12 位组队码')
    this.confirmChange('teamJoin', '确认加入这支队伍？', '组队码 ' + invite + '。' + consent, '已加入队伍', { invite })
  },
  renew() {
    const renew = this.data.team && this.data.team.invite
    this.confirmChange('teamRenew', renew ? '更换组队码？' : '生成组队码？',
      renew ? '原组队码和已分享的邀请会立即失效，已加入的成员保持不变。' : '仅向信任的同学分享组队码。', '组队码已生成')
  },
  transfer(e) {
    const seat = Number(e.currentTarget.dataset.seat)
    this.confirmChange('teamTransfer', '交接给 ' + seat + ' 号队员？',
      '你将成为普通队员，旧邀请立即失效。新队长可重新生成组队码。', '已交接队长', { seat })
  },
  leave() {
    const team = this.data.team
    if (!team) return
    const next = team.members.find(m => !m.self)
    const note = !next ? '最后一人退出后自动解散。' : team.leader ? next.seat + ' 号队员将接任队长，旧邀请失效。' : ''
    this.confirmChange('teamLeave', '退出队伍？', note + '退出后将看不到队伍进度，个人报名和签到记录保留。', '已退出队伍')
  },
  copy() {
    const team = this.data.team
    if (team && team.invite) wx.setClipboardData({ data: team.invite, fail: () => api.toast('复制失败，请手动输入') })
  },
  onShareAppMessage(e) {
    const { team, id, event, ready, local } = this.data
    const explicit = e && e.from === 'button' && e.target && e.target.dataset && e.target.dataset.invite
    const invite = ready && !local && explicit && team && team.leader && !team.full && team.invite
    const title = event ? event.title : '校园活动'
    return {
      title: invite ? '一起组队参加「' + title + '」' : title,
      path: invite ? '/pages/teams/index?id=' + encodeURIComponent(id) + '&invite=' + invite + '&channel=team'
        : local || !event ? '/pages/campus/index' : eventPath(id),
      // A default page capture could expose the members' progress and invite.
      imageUrl: '/assets/campus-event-0.png'
    }
  }
})
