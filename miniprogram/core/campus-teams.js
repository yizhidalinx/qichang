'use strict'

// Membership is bound to a specific signup. A new signup never inherits a
// previous invitation, role or seat. Only the activity engine can check in.
const LIMIT = 8
const ACTIVE = ['pending', 'approved', 'checked']

function ensure(ok, message) {
  if (!ok) throw new Error(message)
}
function registrations(state) {
  const index = new Map()
  for (const row of state.signups) {
    if (ACTIVE.includes(row.status)) index.set(row.id, row)
  }
  return index
}
function compact(team) {
  if (!team.members.some(m => m.seat === team.captain) && team.members.length) {
    team.captain = team.members[0].seat
    team.invite = ''
  }
  return team.members.length > 0
}
function prune(state) {
  if (!state.teams || !state.teams.length) return
  const index = registrations(state)
  state.teams = state.teams.filter(team => {
    team.members = team.members.filter(m => index.has(m.signupId))
    return compact(team)
  })
}
function issue(state, newCode) {
  ensure(typeof newCode === 'function', '缺少组队码生成服务')
  for (let i = 0; i < 5; i++) {
    const code = newCode()
    ensure(typeof code === 'string' && /^[A-Z0-9]{10}$/.test(code), '组队码生成失败')
    const invite = 'QD' + code
    if (state.teams.some(t => t.invite === invite)) continue
    if (state.signups.some(s => s.code === code) || state.loans.some(l => l.code === code)) continue
    return invite
  }
  throw new Error('组队码重复，请重试')
}
function apply(next, me, action, p, now, newCode) {
  ensure(me.status === 'approved', '请先完成校园身份认证')
  const event = next.events.find(e => e.id === p.eventId)
  ensure(event, '未找到活动')
  const own = next.signups.find(s => s.eventId === event.id && s.userId === me.id && ACTIVE.includes(s.status))
  ensure(own && p.signupId === own.id, '请先确认本人的有效报名')
  const rows = next.teams
  const team = rows.find(t => t.eventId === event.id && t.members.some(m => m.signupId === own.id))
  if (action === 'teamCreate' || action === 'teamJoin') {
    ensure(!team, '你已经加入一支队伍')
    ensure(now < event.start && own.status !== 'checked', '请在活动开始和签到前组队')
    if (action === 'teamCreate') {
      const invite = issue(next, newCode)
      rows.push({ id: 'team' + next.nextId++, eventId: event.id, invite, captain: 1, nextSeat: 2,
        members: [{ seat: 1, signupId: own.id }] })
    } else {
      const invite = typeof p.invite === 'string' ? p.invite.trim().toUpperCase() : ''
      ensure(/^QD[A-Z0-9]{10}$/.test(invite), '请填写 QD 开头的 12 位组队码')
      const target = rows.find(t => t.eventId === event.id && t.invite === invite)
      ensure(target, '组队码无效或已更新，请联系队长')
      ensure(target.members.length < LIMIT, '队伍已满，你的个人报名仍然有效')
      target.members.push({ seat: target.nextSeat++, signupId: own.id })
    }
    return
  }
  ensure(team && team.id === p.teamId, '队伍已变化，请刷新')
  const member = team.members.find(m => m.signupId === own.id)
  if (action === 'teamLeave') {
    team.members = team.members.filter(m => m !== member)
    if (!compact(team)) rows.splice(rows.indexOf(team), 1)
    return
  }
  ensure(member.seat === team.captain, '仅队长可以操作')
  ensure(now < event.start, '活动开始后组队已截止')
  if (action === 'teamTransfer') {
    ensure(p.seat !== team.captain && team.members.some(m => m.seat === p.seat), '请重新选择接任队员')
    team.captain = p.seat
    team.invite = ''
  } else if (action === 'teamRenew') {
    team.invite = issue(next, newCode)
  } else throw new Error('不支持该组队操作')
}
function view(state, me, now) {
  if (me.status !== 'approved' || !state.teams || !state.teams.length) return []
  const index = registrations(state)
  const mine = []
  for (const team of state.teams) {
    const self = team.members.find(m => {
      const entry = index.get(m.signupId)
      return entry && entry.userId === me.id
    })
    if (!self) continue
    const event = state.events.find(e => e.id === team.eventId)
    if (!event) continue
    const members = team.members.filter(m => index.has(m.signupId)).map(m => ({
      seat: m.seat, leader: m.seat === team.captain, self: m === self, status: index.get(m.signupId).status
    }))
    const leader = self.seat === team.captain
    const pending = members.filter(m => m.status === 'pending').length
    const checked = members.filter(m => m.status === 'checked').length
    const open = now < event.start
    mine.push({
      id: team.id, eventId: team.eventId, leader, invite: leader && open ? team.invite : '',
      total: members.length, approved: members.length - pending, pending, checked, members, open,
      full: members.length >= LIMIT, souvenir: index.get(self.signupId).status === 'checked'
    })
  }
  return mine
}

module.exports = { apply, view, prune, LIMIT }
