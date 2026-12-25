'use strict'

// Fixed China Standard Time, independent of the phone or server's time zone.
const DAY = 86400000
const WEEK = 7 * DAY
const OFFSET = 8 * 3600000
const MIN = Date.UTC(-1, 11, 32) - OFFSET // 0000-01-01
const MAX = Date.UTC(10000, 0, 1) - OFFSET

function valid(ms) {
  return Number.isSafeInteger(ms) && ms >= MIN && ms < MAX
}

function dayStart(ms) {
  return valid(ms) ? Math.floor((ms + OFFSET) / DAY) * DAY - OFFSET : NaN
}

function dateKey(ms) {
  return valid(ms) ? new Date(ms + OFFSET).toISOString().slice(0, 10) : ''
}

function clock(ms) {
  return valid(ms) ? new Date(ms + OFFSET).toISOString().slice(11, 16) : ''
}

function weekStart(ms) {
  const day = dayStart(ms)
  const sinceMonday = (new Date(day + OFFSET).getUTCDay() + 6) % 7
  return day - sinceMonday * DAY
}

// A series repeats a single time slot on calendar days. "until" is inclusive.
function series(item) {
  if (!item || !['course', 'exam'].includes(item.kind)) return null
  const { start, end, repeat = 0 } = item
  const first = dayStart(start)
  if (first !== dayStart(end) || start >= end) return null
  if (![0, 1, 2].includes(repeat) || (item.kind === 'exam' && repeat)) return null
  const until = repeat ? item.until : first
  if (until !== dayStart(until) || until < first) return null
  return { item, first, until, step: repeat * WEEK, begin: start - first, finish: end - first }
}

function onDay(s, day) {
  return { ...s.item, start: day + s.begin, end: day + s.finish }
}

function byTime(a, b) {
  return a.start - b.start || a.end - b.end
}

// Jump to the first occurrence ending strictly after "from", even for old series.
function firstDay(s, from) {
  if (s.item.end > from) return s.first
  if (!s.step) return null
  const day = s.first + (Math.floor((from - s.item.end) / s.step) + 1) * s.step
  return day <= s.until ? day : null
}

function occurrences(items, from, to) {
  if (!Array.isArray(items) || !valid(from) || !valid(to) || from >= to) return []
  const result = []
  for (const item of items) {
    const s = series(item)
    if (!s) continue
    let day = firstDay(s, from)
    while (day !== null && day <= s.until && day + s.begin < to) {
      result.push(onDay(s, day))
      if (!s.step) break
      day += s.step
    }
  }
  return result.sort(byTime)
}

function fallsOn(s, day) {
  return day === s.first || (s.step > 0 && day <= s.until && (day - s.first) % s.step === 0)
}

function conflicts(candidate, items) {
  const a = series(candidate)
  if (!a || !Array.isArray(items)) return []
  const result = []
  for (const item of items) {
    const b = series(item)
    if (!b || candidate === item || (candidate.id && item.id === candidate.id)) continue
    if (a.begin >= b.finish || b.begin >= a.finish) continue
    // The later start date anchors one weekday. Checking it and the next week
    // covers both parities of every supported recurrence without expanding a term.
    const first = Math.max(a.first, b.first)
    for (const day of [first, first + WEEK]) {
      if (fallsOn(a, day) && fallsOn(b, day)) {
        result.push(onDay(b, day))
        break
      }
    }
  }
  return result.sort(byTime)
}

function nextItem(items, now = Date.now()) {
  if (!Array.isArray(items) || !valid(now)) return null
  let best = null
  for (const item of items) {
    const s = series(item)
    if (!s) continue
    const day = firstDay(s, now)
    if (day === null) continue
    const row = onDay(s, day)
    if (!best || byTime(row, best) < 0) best = row
  }
  return best
}

function examLabel(start, end, now = Date.now()) {
  if (!valid(start) || !valid(end) || !valid(now) || end <= start) return ''
  if (now >= end) return '已结束'
  if (now >= start) return '进行中'
  const days = (dayStart(start) - dayStart(now)) / DAY
  return days === 0 ? '今天' : days === 1 ? '明天' : '还有 ' + days + ' 天'
}

module.exports = { dayStart, dateKey, clock, weekStart, occurrences, conflicts, nextItem, examLabel }
