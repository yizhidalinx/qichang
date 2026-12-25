'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  dayStart, dateKey, clock, weekStart, occurrences, conflicts, nextItem, examLabel
} = require('../miniprogram/core/campus-calendar')

const DAY = 86400000
const WEEK = 7 * DAY
const HOUR = 3600000
const MON = Date.parse('2026-12-28T00:00:00+08:00')
function course(id, day = MON, repeat = 1, until = day + 12 * WEEK) {
  return { id, kind: 'course', title: '高等数学', place: '教学楼 301', teacher: '许老师', note: '',
    start: day + 8 * HOUR, end: day + 10 * HOUR, repeat, until: repeat ? until : 0 }
}
function exam(id, day = MON) {
  return { ...course(id, day, 0), kind: 'exam', title: '英语期末考试', start: day + 9 * HOUR }
}

test('日期采用北京时间，周一零点换周，跨年和闰日不受设备时区影响', () => {
  assert.equal(dayStart(MON - 1), MON - DAY)
  assert.equal(weekStart(MON - 1), MON - WEEK)
  assert.equal(weekStart(MON), MON)
  assert.equal(weekStart(MON + WEEK - 1), MON)
  assert.equal(dateKey(MON + 4 * DAY), '2027-01-01')
  assert.equal(clock(MON - 1), '23:59')
  assert.equal(clock(MON + 7 * HOUR + 5 * 60000 + 999), '07:05')
  const leap = Date.UTC(2028, 1, 28, 16)
  assert.equal(dateKey(leap), '2028-02-29')
  assert.equal(dateKey(leap + DAY), '2028-03-01')
})

test('展开单次、每周和隔周课，包含截止日，按实际发生时间排序且不改源记录', () => {
  const weekly = Object.freeze(course('a', MON, 1, MON + 2 * WEEK))
  const alternate = Object.freeze(course('b', MON + DAY, 2, MON + DAY + 3 * WEEK))
  const single = Object.freeze(exam('c', MON + WEEK))
  const rows = occurrences([alternate, single, weekly], MON, MON + 8 * WEEK)
  assert.deepEqual(rows.map(r => [r.id, dateKey(r.start)]), [
    ['a', '2026-12-28'], ['b', '2026-12-29'], ['a', '2027-01-04'],
    ['c', '2027-01-04'], ['a', '2027-01-11'], ['b', '2027-01-12']
  ])
  assert.notEqual(rows[0], weekly)
  assert.deepEqual(rows[4], { ...weekly, start: weekly.start + 2 * WEEK, end: weekly.end + 2 * WEEK })
  assert.deepEqual(rows[5], { ...alternate, start: alternate.start + 2 * WEEK, end: alternate.end + 2 * WEEK })
})

test('查询使用左闭右开区间，远期查询能直接定位到正在上课的那一周', () => {
  const row = course('a', MON, 1, MON + 5000 * WEEK)
  const start = row.start + 4999 * WEEK
  const end = row.end + 4999 * WEEK
  assert.deepEqual(occurrences([row], start - HOUR, start), [])
  assert.deepEqual(occurrences([row], end, end + HOUR), [])
  assert.deepEqual(occurrences([row], end - 1, end)[0], { ...row, start, end })
  assert.equal(occurrences([row], start, end).length, 1)
  assert.deepEqual(occurrences([row], start, start), [])
})

test('冲突排除相同记录、首尾相接、不同星期、相反单双周和截止日后的安排', () => {
  const a = course('a', MON, 2, MON + 6 * WEEK)
  const others = [
    { ...a }, { ...a, id: 'b', start: a.end, end: a.end + HOUR },
    { ...a, id: 'c', start: a.start - HOUR, end: a.start },
    course('d', MON + DAY), course('e', MON + WEEK, 2), exam('f', MON + 8 * WEEK)
  ]
  assert.deepEqual(conflicts(a, others), [])
  assert.deepEqual(conflicts(others[4], [a]), [])
  assert.deepEqual(conflicts(exam('g', MON + 6 * WEEK), [a])[0].start, a.start + 6 * WEEK)
})

test('返回每条安排首次冲突的实际日期，录入新记录不要求已有 ID', () => {
  const candidate = course('', MON, 2)
  const other = course('b', MON + WEEK)
  const early = exam('', MON)
  const late = exam('c', MON + 4 * WEEK)
  assert.deepEqual(conflicts(candidate, [late, other, early]), [
    early, { ...other, start: other.start + WEEK, end: other.end + WEEK }, late
  ])
  assert.equal(conflicts(other, [candidate])[0].start, candidate.start + 2 * WEEK)
})

test('下一项含进行中的课，结束时立即切换到后续考试或下周课程', () => {
  const a = course('a', MON, 1, MON + WEEK)
  const b = exam('b', MON + DAY)
  assert.deepEqual(nextItem([b, a], a.end - 1), a)
  assert.deepEqual(nextItem([b, a], a.end), b)
  assert.deepEqual(nextItem([b, a], b.end), { ...a, start: a.start + WEEK, end: a.end + WEEK })
  assert.equal(nextItem([b, a], a.end + WEEK), null)
})

test('考试倒计时按北京时间自然日切换，考试结束时不再显示进行中', () => {
  const { start, end } = exam('a')
  assert.equal(examLabel(start, end, MON - DAY - 1), '还有 2 天')
  assert.equal(examLabel(start, end, MON - 1), '明天')
  assert.equal(examLabel(start, end, MON), '今天')
  assert.equal(examLabel(start, end, start), '进行中')
  assert.equal(examLabel(start, end, end - 1), '进行中')
  assert.equal(examLabel(start, end, end), '已结束')
})

test('忽略无效排期，不让破损记录遮挡其他安排', () => {
  const a = course('a')
  const broken = [null, {}, 1, { ...a, until: MON - DAY }, { ...a, until: NaN },
    { ...a, start: Infinity }, { ...a, end: a.start }, { ...a, end: a.end + DAY },
    { ...a, repeat: -1 }, { ...a, repeat: 3 }, { ...a, repeat: '1' }, { ...a, kind: 'exam' }]
  assert.deepEqual(occurrences([...broken, a], MON, MON + WEEK), [a])
  assert.deepEqual(occurrences([a], MON, Infinity), [])
  assert.deepEqual(conflicts(exam('b'), broken), [])
  assert.deepEqual(conflicts(null, [a]), [])
  assert.equal(nextItem(broken, MON), null)
  assert.equal(nextItem([a], NaN), null)
  assert.equal(examLabel(a.end, a.start, MON), '')
  assert.equal(dateKey(NaN), '')
  assert.equal(clock(null), '')
  assert.ok(Number.isNaN(dayStart('')))
  assert.ok(Number.isNaN(weekStart(NaN)))
})
