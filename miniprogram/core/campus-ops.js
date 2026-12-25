'use strict'

// Shared by local demo and server. No names, contacts, invite codes or photos in
// the visit ledger. The identity and time are both supplied by campus-engine.
const { routes } = require('./yanbian-lite')
const dayOf = time => Math.floor((time + 8 * 3600000) / 86400000)
const channels = ['direct', 'share', 'team', 'assistant', 'feed']
const MAX_VISITS = 1000
const MAX_FOLLOWS = 300
const MAX_FEED = 24
const hostMatch = (a, b) => a.owner === b.owner && a.organizer === b.organizer
const accepted = row => row.status === 'approved' || row.status === 'checked'

function target(state, p) {
  if (p.eventId !== undefined && p.routeId !== undefined) throw Error('每次只可选择一个关注对象')
  if (p.eventId !== undefined) {
    const event = state.events.find(e => e.id === p.eventId)
    if (!event) throw Error('未找到活动')
    return { event }
  }
  if (p.routeId !== undefined) {
    const route = routes.find(r => r.id === p.routeId)
    if (!route) throw Error('未找到路线')
    return { route }
  }
  return {}
}

function visit(state, me, p, now) {
  const { event, route } = target(state, p)
  const day = dayOf(now)
  const visits = state.ops.visits || (state.ops.visits = [])
  const id = event ? event.id : route ? route.id : ''
  const type = event ? 'event' : route ? 'route' : 'home'
  const row = visits.find(v => v.u === me.id && v.id === id && v.t === type)
  if (row) {
    // Eight bits are sufficient for a D1/D7 report, including cross-event returns.
    const offset = day - row.d
    if (offset >= 0 && offset <= 7) row.days |= 1 << offset
    return
  }
  if (visits.length >= MAX_VISITS) return
  const previous = event && state.signups.some(s => s.eventId === id && s.userId === me.id)
  const channel = channels.includes(p.channel) ? p.channel : 'direct'
  visits.push({ u: me.id, t: type, id, d: day, days: 1, channel, prior: !!previous })
}

function follow(state, me, p) {
  const { event, route } = target(state, p)
  if ((!event && !route) || typeof p.follow !== 'boolean') throw Error('请选择关注或取消关注')
  const rows = state.ops.follows || (state.ops.follows = [])
  const row = rows.find(x => x.u === me.id)
  const ids = row ? (event ? row.events : row.routes) : []
  const index = event
    ? ids.findIndex(id => state.events.some(e => e.id === id && hostMatch(e, event)))
    : ids.indexOf(route.id)
  if (p.follow === (index >= 0)) return
  if (p.follow) {
    const count = r => r.events.length + r.routes.length
    if (row && count(row) >= 24) throw Error('已关注 24 项，请先整理关注')
    if (rows.reduce((n, r) => n + count(r), 0) >= MAX_FOLLOWS) throw Error('关注记录已达本学期容量上限')
    const own = row || { u: me.id, events: [], routes: [], seen: [] }
    if (!row) rows.push(own)
    if (event) own.events.unshift(event.id)
    else own.routes.unshift(route.id)
  } else {
    ids.splice(index, 1)
    if (!row.events.length && !row.routes.length) rows.splice(rows.indexOf(row), 1)
    else {
      const dropped = route ? [route.id] : state.events.filter(e => hostMatch(e, event)).map(e => e.id)
      row.seen = row.seen.filter(mark => !dropped.includes(mark.split(':')[1]))
    }
  }
}

function personal(state, me, now) {
  const row = ((state.ops || {}).follows || []).find(x => x.u === me.id) || { events: [], routes: [], seen: [] }
  const hosts = row.events.map(id => state.events.find(e => e.id === id)).filter(Boolean)
  const followed = state.events.filter(e => hosts.some(h => hostMatch(e, h)))
  const saved = row.routes.map(id => routes.find(r => r.id === id)).filter(Boolean)
  const registered = new Set()
  const joined = new Map()
  const attended = new Set()
  for (const s of state.signups) {
    if (accepted(s)) joined.set(s.eventId, (joined.get(s.eventId) || 0) + 1)
    if (s.userId !== me.id) continue
    if (accepted(s) || s.status === 'pending') registered.add(s.eventId)
    if (s.status === 'checked') attended.add(s.eventId)
  }
  const previous = state.events.filter(e => attended.has(e.id))
  const status = e => e.end <= now ? '已结束' : e.closed || e.deadline <= now ? '报名截止'
    : (joined.get(e.id) || 0) >= e.capacity ? '名额已满' : '报名中'
  const updates = followed.map(e => ({
    type: 'event', id: e.id, title: e.title, subtitle: e.organizer + ' · ' + status(e),
    mark: 'e:' + e.id + ':' + status(e)
  }))
  const trips = saved.map(r => ({
    type: 'route', id: r.id, title: r.name, subtitle: r.ids.length + ' 站 · ' + (r.note || '查看沿途景点'),
    mark: 'r:' + r.id + ':' + r.ids.join(',')
  }))
  // Reserve space for route updates even when one organizer publishes frequently.
  const feed = updates.slice(0, MAX_FEED - trips.length).concat(trips)
  for (const item of feed) item.read = row.seen.includes(item.mark)
  feed.sort((a, b) => Number(a.read) - Number(b.read))
  const suggestions = state.events.filter(e => status(e) === '报名中' && !registered.has(e.id)).map(e => {
    const rank = hosts.some(h => hostMatch(h, e)) ? 0 : previous.some(h => hostMatch(h, e)) ? 1
      : previous.some(h => h.category === e.category) ? 2 : 3
    return { e, rank }
  }).sort((a, b) => a.rank - b.rank || a.e.start - b.e.start)
  return {
    follows: hosts.map(e => ({ type: 'event', id: e.id, name: e.organizer }))
      .concat(saved.map(r => ({ type: 'route', id: r.id, name: r.name }))),
    followedEventIds: followed.map(e => e.id), followedRouteIds: saved.map(r => r.id),
    feed, unread: feed.filter(item => !item.read).length,
    recommendations: suggestions.slice(0, 4).map(({ e, rank }) => ({
      id: e.id, title: e.title, subtitle: ['关注的主办方', '参加过该主办方的活动', '同类活动', '近期可报名'][rank] + ' · ' + e.organizer
    }))
  }
}

function apply(next, me, action, p, now) {
  if (!next.ops) next.ops = {}
  if (action === 'opsVisit') return visit(next, me, p, now)
  if (action === 'opsFollow') return follow(next, me, p)
  if (action !== 'opsRead') throw Error('不支持该运营操作')
  const { feed } = personal(next, me, now)
  if (p.all !== true && !feed.some(f => f.id === p.id)) throw Error('未找到本人关注动态')
  const row = (next.ops.follows || []).find(x => x.u === me.id)
  if (row) row.seen = feed.filter(f => f.read || p.all === true || f.id === p.id).map(f => f.mark)
}

function retention(visits, today) {
  const people = new Map()
  for (const v of visits) {
    const cohort = people.get(v.u) || { first: v.d, rows: [] }
    cohort.first = Math.min(cohort.first, v.d)
    cohort.rows.push(v)
    people.set(v.u, cohort)
  }
  function measure(after) {
    let eligible = 0, returned = 0
    for (const cohort of people.values()) {
      const targetDay = cohort.first + after
      // Do not report a partial day as no return.
      if (targetDay >= today) continue
      eligible++
      if (cohort.rows.some(v => v.d <= targetDay && (v.days & (1 << (targetDay - v.d))))) returned++
    }
    return { eligible, returned, rate: eligible ? Math.round(1000 * returned / eligible) / 10 : null }
  }
  return { people: people.size, d1: measure(1), d7: measure(7) }
}

function stats(state, me, now) {
  const admin = me.role === 'admin'
  if (me.status !== 'approved' || !(admin || (me.role === 'org' && me.clubStatus === 'approved'))) return null
  const events = state.events.filter(e => admin || e.owner === me.id)
  const ids = new Set(events.map(e => e.id))
  const { visits = [], follows = [] } = state.ops || {}
  const scoped = visits.filter(v => admin || (v.t === 'event' && ids.has(v.id)))
  const signups = state.signups.filter(s => ids.has(s.eventId))
  const submitted = new Set(), active = new Set(), checked = new Set(), attendees = new Map()
  const key = (id, user) => JSON.stringify([id, user])
  const counters = () => ({ viewed: 0, submitted: 0, approved: 0, checked: 0 })
  const eventStats = new Map(events.map(e => [e.id, { id: e.id, ...counters() }]))
  for (const s of signups) {
    const id = key(s.eventId, s.userId)
    const row = eventStats.get(s.eventId)
    if (!submitted.has(id)) { submitted.add(id); row.submitted++ }
    if (accepted(s) && !active.has(id)) { active.add(id); row.approved++ }
    if (s.status === 'checked' && !checked.has(id)) {
      checked.add(id)
      row.checked++
      attendees.set(s.userId, (attendees.get(s.userId) || 0) + 1)
    }
  }
  const byChannel = channels.map(channel => ({ channel, ...counters() }))
  for (const v of scoped) {
    if (v.t !== 'event' || !ids.has(v.id)) continue
    const id = key(v.id, v.u)
    eventStats.get(v.id).viewed++
    // A first view *after* a signup must not be credited for that signup.
    if (v.prior) continue
    const channel = byChannel.find(c => c.channel === v.channel)
    channel.viewed++
    if (submitted.has(id)) channel.submitted++
    if (active.has(id)) channel.approved++
    if (checked.has(id)) channel.checked++
  }
  return {
    events: Array.from(eventStats.values()), channels: byChannel,
    followers: follows.filter(row => row.events.some(id => ids.has(id))).length,
    attendees: attendees.size, repeat: Array.from(attendees.values()).filter(n => n >= 2).length,
    retention: retention(scoped, dayOf(now)),
    // Do not expose an unrelated organization's traffic via a quota indicator.
    saturated: admin && visits.length >= MAX_VISITS,
    followsFull: admin && follows.reduce((sum,r)=>sum+r.events.length+r.routes.length,0)>=MAX_FOLLOWS,
    routes: admin ? routes.map(r => ({
      name: r.name, followed: follows.filter(row => row.routes.includes(r.id)).length,
      viewed: scoped.filter(v => v.t === 'route' && v.id === r.id).length
    })).filter(r => r.viewed || r.followed) : []
  }
}

function view(state, me, now) {
  const own = personal(state, me, now)
  own.feed = own.feed.map(({ mark, ...item }) => item)
  return { ...own, stats: stats(state, me, now) }
}
module.exports = { apply, view }
