'use strict'
const cal = require('./campus-calendar')
const DAY = 86400000
const DAYS = '一二三四五六日'
function label(ms) {
  const parts = cal.dateKey(ms).split('-')
  return Number(parts[1]) + '月' + Number(parts[2]) + '日'
}
function weekday(ms) {
  return DAYS[(cal.dayStart(ms) - cal.weekStart(ms)) / DAY]
}
function times(entry) { return cal.clock(entry.start) + '–' + cal.clock(entry.end) }
function reminder(entry, now) {
  if (now >= entry.end) return '已结束'
  if (now >= entry.start) return '进行中'
  const left = Math.ceil((entry.start - now) / 60000)
  if (left <= 60) return left + ' 分钟后' + (entry.kind === 'exam' ? '开考' : '上课')
  const diff = cal.dayStart(entry.start) - cal.dayStart(now)
  return diff === 0 ? '今天' : diff === DAY ? '明天' : label(entry.start)
}
function brief(list, now) {
  const next = cal.nextItem(list, now)
  const exam = cal.nextItem(list.filter(i => i.kind === 'exam'), now)
  return {
    next: next ? reminder(next, now) + ' · ' + cal.clock(next.start) + ' ' + next.title : '',
    exam: exam ? exam.title + ' · ' + cal.examLabel(exam.start, exam.end, now) : ''
  }
}
function describe(row, now, all) {
  const clashes = all.filter(i => i.id !== row.id && i.start < row.end && row.start < i.end)
  return {
    ...row, time: times(row), startLabel: cal.clock(row.start), endLabel: cal.clock(row.end),
    dayLabel: label(row.start) + ' 周' + weekday(row.start), exam: row.kind === 'exam',
    source: row.scope === 'school' ? '班级' : '个人', progress: reminder(row, now),
    countdown: row.kind === 'exam' ? cal.examLabel(row.start, row.end, now) : '',
    ended: row.end <= now, overlap: clashes.length ? '与「' + clashes[0].title + '」时间冲突' : '',
    frequency: row.repeat ? (row.repeat === 1 ? '每周' : '隔周') + weekday(row.start) + ' · 至 ' + cal.dateKey(row.until) : '单次'
  }
}
function weekly(list, anchor, selected, now) {
  const from = cal.weekStart(anchor), rows = cal.occurrences(list, from, from + 7 * DAY)
  const days = [], groups = []
  for (let i = 0; i < 7; i++) {
    const day = from + i * DAY
    const events = rows.filter(r => cal.dayStart(r.start) === day)
    const today = day === cal.dayStart(now)
    days.push({day, today, weekday: DAYS[i], number:Number(cal.dateKey(day).slice(8)), count:events.length, exam:events.some(r=>r.kind==='exam')})
    if (events.length && (!selected || selected === day)) groups.push({
      day, today, text: label(day) + '  周' + DAYS[i], rows:events.map(r => describe(r, now, events))
    })
  }
  const exams = rows.filter(r => r.kind === 'exam').length
  return {days, groups, courses: rows.length - exams, exams, range:label(from) + ' – ' + label(from + 6 * DAY)}
}
function examList(list, now) {
  return list.filter(i=>i.kind==='exam').sort((a,b)=>a.start-b.start).map(row =>
    describe(row, now, cal.occurrences(list, row.start, row.end)))
}
function toTime(date, clock) {
  if (!/^20\d\d-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d$/.test(clock)) return NaN
  const [y,m,d] = date.split('-').map(Number), [h,n] = clock.split(':').map(Number)
  const ms = Date.UTC(y,m-1,d,h-8,n)
  return cal.dateKey(ms) === date && cal.clock(ms) === clock ? ms : NaN
}
function toPayload(form) {
  const start = toTime(form.date,form.startTime), end = toTime(form.date,form.endTime)
  const repeat = form.kind === 'exam' ? 0 : Number(form.repeat)
  const until = repeat ? toTime(form.untilDate,'00:00') : 0
  const title = form.title.trim(), place = form.place.trim()
  if (!title || !place) throw Error('请填写名称和地点')
  if (!(end > start)) throw Error('请检查日期，结束时间应晚于开始时间')
  if (repeat && !(until >= cal.dayStart(start) + repeat * 7 * DAY && until <= cal.dayStart(start) + 366 * DAY))
    throw Error('截止日须覆盖第二次上课，最长 366 天')
  return { kind:form.kind, title, place, teacher:form.teacher.trim(), note:form.note.trim(), start, end, repeat, until }
}
module.exports = { DAY, label, times, brief, weekly, examList, toTime, toPayload, describe, reminder }
