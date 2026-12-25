'use strict'

// Parse a single editable draft locally. Never infer a class period from a bell
// number: each school uses different times.
const DAY = 86400000
const DIGITS = '一二三四五六日'
const calendarDate = /(^|[^\d./:-])(?:(\d{4})\s*[年./-]\s*)?(\d{1,2})\s*[月./-]\s*(\d{1,2})(?![\d节周:])\s*[日号]?/
const labels = {
  title: '课程名称|课程名|课程|考试科目|考试名称|科目|科目名称|考试|标题',
  place: '考试地点|上课地点|考试教室|上课教室|考场地址|考场|教室|地点',
  teacher: '任课教师|授课教师|任课老师|授课老师|教师|老师|讲师',
  until: '截止日期|结束日期|重复至|截至|截止',
  time: '考试日期|上课日期|开始日期|日期|考试时间|上课时间|开始时间|时间|重复',
  end: '下课时间|结束时间',
  note: '座位号|座位|考号|准考证号|考试形式|考试方式|注意事项|备注|提醒'
}
const groups = {}
for (const key of Object.keys(labels)) {
  for (const label of labels[key].split('|')) groups[label] = key
}
const field = new RegExp('(' + Object.keys(groups).join('|') + ')\\s*:', 'g')

function pad(n) { return ('0' + n).slice(-2) }
function dateKey(d) {
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate())
}
function dateValue(year, month, day, today) {
  let y = year ? Number(year) : today.getUTCFullYear()
  const m = Number(month) - 1, d = Number(day)
  if (!year && (m < today.getUTCMonth() || (m === today.getUTCMonth() && d < today.getUTCDate()))) y++
  const date = new Date(Date.UTC(y, m, d))
  return y >= 1000 && date.getUTCMonth() === m && date.getUTCDate() === d ? dateKey(date) : ''
}

function readDate(text, today) {
  // Match full dates before weekday annotations, including invalid dates.
  const date = calendarDate.exec(text)
  if (date) return dateValue(date[2], date[3], date[4], today)
  const relative = /(今天|今日|明天|明日|后天)/.exec(text)
  if (relative) {
    const offset = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 后天: 2 }
    return dateKey(new Date(today.getTime() + offset[relative[0]] * DAY))
  }
  const weekday = /(下下|下|本|这)?(?:星期|周|礼拜)([一二三四五六日天])/.exec(text)
  if (!weekday) return ''
  const delta = DIGITS.indexOf(weekday[2].replace('天', '日')) - (today.getUTCDay() + 6) % 7
  const week = weekday[1] ? { 下下: 2, 下: 1, 本: 0, 这: 0 }[weekday[1]] : (delta < 0 ? 1 : 0)
  return dateKey(new Date(today.getTime() + (delta + 7 * week) * DAY))
}

function timeValue(h, m, period) {
  let hour = Number(h)
  if (hour > 23 || Number(m) > 59) return ''
  if (/下午|傍晚|晚上/.test(period) && hour < 12) hour += 12
  if (period === '中午' && hour <= 4) hour += 12
  return pad(hour) + ':' + pad(m)
}

function emptyDraft() {
  return { kind: 'course', title: '', place: '', teacher: '', note: '',
    date: '', startTime: '', endTime: '', repeat: 0, untilDate: '' }
}

function parseSchedule(text, now = Date.now()) {
  const draft = emptyDraft()
  if (typeof text !== 'string' || text.length > 4096 || !Number.isFinite(now)) return draft
  const today = new Date(now + 8 * 3600000)
  if (!Number.isFinite(today.getTime())) return draft
  const source = text.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248))
    .replace(/　/g, ' ').replace(/[—–－−]/g, '-').replace(/\r/g, '\n')
  const body = [], notes = [], times = []
  let until = '', end = '', hasTitle = false
  for (const raw of source.replace(field, '\n$1:').split(/\n/)) {
    const line = raw.replace(/^[,;\s]+|[,;\s]+$/g, '')
    if (!line) continue
    const label = line.split(':', 1)[0]
    const key = line.includes(':') && Object.prototype.hasOwnProperty.call(groups, label) ? groups[label] : ''
    const value = key ? line.slice(label.length + 1).trim() : line
    if (key === 'note') {
      if (value) notes.push(label === '备注' ? value : label + '：' + value)
      continue
    }
    if (/考试|考场|期末考|期中考|补考|重考|测验|笔试|机考|口试/.test(line)) draft.kind = 'exam'
    if (key === 'teacher' || key === 'place') draft[key] = value
    else if (key === 'until') until = value
    else if (key === 'end') end = value
    else if (key === 'title') {
      if (hasTitle) return emptyDraft()
      hasTitle = true
      body.unshift(value)
    } else body.push(value)
  }
  const clocks = /(^|[^\d:])(?:(上午|早上|中午|下午|傍晚|晚上)\s*)?(\d{1,2})\s*:\s*(\d{1,2})(?!\d)/g
  let period = ''
  function readTimes(line, isEnd) {
    return line.replace(/(\d{1,2})[点时](半|\d{1,2}分?)?/g, (_, h, m) =>
      h + ':' + (m === '半' ? '30' : (m || '00').replace('分', '')))
      .replace(clocks, (_, prefix, p, h, m) => {
        period = p || period
        if (isEnd && !times.length) times.push('')
        times.push(timeValue(h, m, period))
        return prefix + '|'
      })
  }
  let rest = readTimes(body.join('\n'), false)
  if (end) readTimes(end, true)
  if (times.length > 2) return emptyDraft()
  draft.startTime = times[0] || ''
  if (times[1] && times[1] > draft.startTime) draft.endTime = times[1]
  if (draft.kind === 'course') {
    if (/隔周|每两周|每2周|每隔一周|双周|单周/.test(rest)) draft.repeat = 2
    else if (/每周|每星期|每礼拜|每一周/.test(rest)) draft.repeat = 1
  }
  // Do this after removing clock ranges to keep 08:00至09:00 out of the end date.
  rest = rest.replace(/(?:截至|截止到?|至|到)\s*((?:\d{4}\s*[年./-]\s*)?\d{1,2}\s*[月./-]\s*\d{1,2}[日号]?)/, (_, value) => {
    until = value
    return '|'
  })
  rest = rest.replace(/(?:上午|下午|晚上)?第?\d{1,2}(?:[-~至]\d{1,2})?节/g, block => {
    notes.push(block)
    return '|'
  })
  draft.note = notes.join('\n')
  draft.date = readDate(rest, today)
  if (draft.repeat && until) {
    const base = draft.date ? new Date(draft.date + 'T00:00:00Z') : today
    const last = readDate(until, base)
    if (last >= draft.date) draft.untilDate = last
  }

  // Remove recognized tokens. Keep separators so an unknown room or an
  // instruction after the time cannot be mistaken for part of the title.
  rest = rest.replace(calendarDate, '$1|')
    .replace(/今天|今日|明天|明日|后天|每(?:隔一|两|2|一)周|(?:每|隔|单|双)(?:星期|周|礼拜)[一二三四五六日天]?|(?:下下|下|这|本)?(?:星期|周|礼拜)[一二三四五六日天]/g, '|')
    .replace(/[【\[]?(?:考试通知|上课通知|课程通知|期末考试安排|考试安排)[】\]]?/g, '|')
    .replace(/\(\s*\|\s*\)|[,;、\n]/g, '|')
    .replace(/(^|[\s|])([\u4e00-\u9fff]{1,4}(?:老师|教授|讲师))(?=$|[\s|])/g, (_, prefix, teacher) => {
      if (!draft.teacher) draft.teacher = teacher
      return prefix + '|'
    })
    .replace(/(^|[\s|])((?:[\u4e00-\u9fffA-Za-z0-9-]{0,14}(?:楼|教[一二三四五六七八九十0-9]?|馆|区|栋|教室|中心)\s*)?[A-Za-z]?-?\d{2,4}[A-Za-z]?(?:室|教室)?|[\u4e00-\u9fff]{0,8}(?:操场|体育馆|报告厅|机房|实验室))(?=$|[\s|])/g, (_, prefix, place) => {
      if (!draft.place) draft.place = place
      return prefix + '|'
    })
  const parts = rest.split('|').map(x => x.trim()).filter(x => x && !/^[-~至到:]+$/.test(x))
  draft.title = parts.find(x => !/^(上课|课程|科目|考试|上课时间|考试时间|时间|日期|地点)$/.test(x)) || ''
  return draft
}

module.exports = { parseSchedule }
