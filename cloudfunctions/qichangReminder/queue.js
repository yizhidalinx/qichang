'use strict'

const MINUTE = 60000
const DAY = 1440 * MINUTE
const LEAD = { course: 15 * MINUTE, exam: 60 * MINUTE, event: 30 * MINUTE }
const MAX_BATCH = 20
const MAX_PERSONAL = 50
const MAX_JOBS = 1000

function requireThat(ok, message) {
  if (!ok) throw Error(message)
}

function sameOccurrence(a, b) {
  return a.id === b.id && a.version === b.version && a.start === b.start && a.signupId === b.signupId
}

// Only allow fields needed by the UI to cross the function boundary.
function publicJob(job) {
  const { id, version, start, due, status, code } = job
  const result = { id, version, start, due, status }
  if (job.kind === 'event') Object.assign(result, {kind:'event', signupId:job.signupId})
  if (Number.isSafeInteger(code)) result.code = code
  return result
}

// No recipient OpenID or message contents need to survive the delivery attempt.
function finished(job, status, code) {
  return { ...publicJob(job), actor: job.actor, classVersion: job.classVersion, status, code }
}

function prune(jobs, time) {
  const kept = []
  let skipped = 0, unknown = 0
  for (const job of jobs) {
    if (job.status === 'queued' && job.start <= time) {
      skipped++
    } else if (job.start + DAY <= time) {
      continue
    } else if (job.status === 'sending' && job.claimedAt + 2 * MINUTE <= time) {
      // A worker may have died after WeChat accepted the send. Never replay it.
      kept.push(finished(job, 'unknown'))
      unknown++
    } else kept.push(job)
  }
  return { jobs: kept, changed: kept.length !== jobs.length || unknown > 0, skipped, unknown }
}

function createQueue({ calendar, readCampus, readQueue, commit, now = Date.now, send, templates }) {
  async function update(operation) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const { revision, jobs } = await readQueue()
      const result = await operation(jobs, revision)
      if (!result.next || await commit(revision, result.next)) return result.value
    }
    throw Error('提醒记录有变化，请刷新后重试')
  }

  async function configured() {
    const ids = await templates()
    const valid = key => ids && typeof ids[key] === 'string' && ids[key].length <= 128 ? ids[key].trim() : ''
    const result = { course: valid('course'), exam: valid('exam') }
    if (valid('event')) result.event = valid('event')
    return result
  }

  function occurrence(campus, member, target) {
    if (!member || member.status !== 'approved') return null
    if (target.kind === 'event') {
      // A closed registration window does not cancel the activity. A new
      // signup after cancellation must never reactivate the old consent.
      const event = (campus.events || []).find(e => e.id === target.id)
      if (!event || event.cancelled || event.status === 'cancelled' || event.start !== target.start ||
          (event.version || 1) !== target.version || event.end <= event.start) return null
      const current = (campus.signups || []).some(s => s.id === target.signupId && s.eventId === event.id &&
        s.userId === member.id && s.status === 'approved')
      if (!current) return null
      return { kind:'event', id:event.id, version:target.version, start:event.start, end:event.end,
        title:event.title, place:event.place }
    }
    const row = (campus.schedules || []).find(r => r.id === target.id && r.version === target.version)
    if (!row) return null
    if (row.scope === 'school') {
      if (member.role === 'admin' || !member.className || member.className !== row.audience ||
          target.classVersion !== (member.classVersion || 0)) return null
    } else if (row.scope !== 'personal' || row.owner !== member.id) return null
    // A time inside a lesson is not the start of that lesson.
    return calendar.occurrences([row], target.start, target.start + 1).find(r => r.start === target.start)
  }

  async function user(identity, action, payload = {}) {
    const { actor, openid } = identity || {}
    requireThat(typeof actor === 'string' && actor && typeof openid === 'string' && openid, '请先登录微信')
    requireThat(['view', 'subscribe', 'cancel'].includes(action), '无效的提醒操作')
    requireThat(payload && typeof payload === 'object' && !Array.isArray(payload), '请刷新课表后重试')
    // Listing and cancelling an existing job must work even if the remote
    // template catalogue is unavailable. New subscriptions fail closed.
    const ids = await configured().catch(() => ({ course: '', exam: '' }))
    return update(async jobs => {
      const campus = await readCampus()
      const member = campus.users.find(u => u.id === actor)
      requireThat(member && member.status === 'approved', '请先完成校园认证')
      const time = now()
      const mine = j => j.actor === actor
      const valid = j => occurrence(campus, member, j)
      const response = rows => ({
        templates: ids,
        jobs: rows.filter(j => mine(j) && valid(j)).map(publicJob).sort((a, b) => a.start - b.start)
      })
      const clean = prune(jobs, time)
      if (action === 'view') return { value: response(clean.jobs) }
      const { id, version, start, templateId, envVersion } = payload
      requireThat(typeof id === 'string' && id && Number.isSafeInteger(version) && Number.isSafeInteger(start),
        '请重新选择课次或考试')
      const key = { id, version, start, classVersion: member.classVersion || 0 }
      if (payload.kind === 'event') {
        requireThat(typeof payload.signupId === 'string' && payload.signupId.length > 0 && payload.signupId.length <= 80,
          '请刷新活动后重试')
        key.kind = 'event'
        key.signupId = payload.signupId
      }
      const row = valid(key)
      requireThat(row, key.kind === 'event' ? '活动或报名状态已变更，请刷新活动' : '该安排已变更或无权查看，请刷新课表')
      const current = clean.jobs.filter(j => !(mine(j) && j.status === 'queued' && !valid(j)))
      const old = current.find(j => mine(j) && sameOccurrence(j, key))
      if (action === 'cancel') {
        requireThat(!old || old.status === 'queued', '该提醒已处理，无法取消')
        const next = current.filter(j => j !== old)
        return { next: next.length !== jobs.length || clean.changed ? next : null, value: response(next) }
      }
      requireThat(start > time && start <= time + 366 * DAY, '只能订阅未来 366 天内尚未开始的安排')
      requireThat(ids[row.kind] && ids[row.kind] === templateId, '提醒模板未配置或已更新，请刷新后重试')
      requireThat(['develop', 'trial', 'release'].includes(envVersion), '小程序版本无效，请重新打开')
      if (old && old.status !== 'failed') {
        requireThat(valid(old), '该课次已有投递记录，请勿重复订阅')
        return { value: response(current) }
      }
      const next = current.filter(j => j !== old)
      requireThat(next.filter(j => mine(j) && j.status === 'queued').length < MAX_PERSONAL,
        '最多可同时等待 50 条提醒，请先取消不需要的提醒')
      requireThat(next.length < MAX_JOBS, '提醒队列暂满，请稍后重试')
      next.push({
        ...key, actor, openid, templateId, envVersion,
        due: start - LEAD[row.kind], status: 'queued'
      })
      return { next, value: response(next) }
    })
  }

  async function tick() {
    // A single conditional commit owns all selected deliveries. No calls to
    // WeChat occur inside a compare-and-swap retry.
    const { batch, counts } = await update(async (jobs, revision) => {
      const time = now()
      const clean = prune(jobs, time)
      const counts = { sent: 0, failed: 0, unknown: clean.unknown, skipped: clean.skipped }
      const ready = clean.jobs.filter(j => j.status === 'queued' && j.due <= time)
        .sort((a, b) => a.start - b.start).slice(0, MAX_BATCH)
      if (!ready.length) return { next: clean.changed ? clean.jobs : null, value: { batch: [], counts } }
      const batch = ready.map((j, i) => ({
        ...j, status: 'sending', claimedAt: time, claim: (revision + 1) + '-' + i
      }))
      return { next: clean.jobs.filter(j => !ready.includes(j)).concat(batch), value: { batch, counts } }
    })
    if (!batch.length) return counts
    // Read the latest timetable *after* the claim, including class transfers
    // and withdrawals while notifications were queued.
    let campus, ids
    try {
      ;[campus, ids] = await Promise.all([readCampus(), configured()])
    } catch {
      // No send has been attempted. Release only this batch's claims, leaving
      // concurrent subscriptions and other workers' deliveries untouched.
      const claims = new Set(batch.map(j => j.claim))
      await update(jobs => ({
        next: jobs.map(j => {
          if (j.status !== 'sending' || !claims.has(j.claim)) return j
          const { claim, claimedAt, ...row } = j
          return { ...row, status: 'queued' }
        })
      }))
      return { ...counts, deferred: batch.length }
    }
    const outcomes = new Map()
    await Promise.all(batch.map(async job => {
      const member = campus.users.find(u => u.id === job.actor)
      const entry = occurrence(campus, member, job)
      if (!entry || job.start <= now()) {
        counts.skipped++
        return
      }
      let status = 'unknown', code
      if (!ids[entry.kind] || ids[entry.kind] !== job.templateId) {
        status = 'failed'
      } else {
        try {
          const result = await send({ ...job }, entry)
          if (result && result.errCode === 0) status = 'sent'
          else if (result && Number.isSafeInteger(result.errCode) && result.errCode > 0) {
            status = 'failed'
            code = result.errCode
          }
        } catch {
          // An unknown network outcome must never become an automatic retry.
        }
      }
      counts[status]++
      outcomes.set(job.claim, finished(job, status, code))
    }))
    const claims = new Set(batch.map(j => j.claim))
    await update(jobs => {
      const next = []
      for (const j of jobs) {
        if (j.status !== 'sending' || !claims.has(j.claim)) next.push(j)
        else if (outcomes.has(j.claim)) next.push(outcomes.get(j.claim))
      }
      return { next }
    })
    return counts
  }

  return { user, tick }
}

module.exports = { createQueue }
