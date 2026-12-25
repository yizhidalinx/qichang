'use strict'

// Match the purpose and every required keyword. A different notification with
// the same keyword types (e.g. grades or cancellation) must never be reused.
const titles = {
  course: /^(?:上课|开课|课前|课程|课程开课|课程上课|课程开始|课程安排|上课时间|课程即将开始)(?:提醒|通知|提醒通知)$/,
  exam: /^(?:考试|开考|考前|考试开始|考试时间|考试安排|考试即将开始)(?:提醒|通知|提醒通知)$/,
  event: /^(?:校园)?活动(?:(?:开始|即将开始|时间)?提醒(?:通知)?|(?:开始|即将开始)通知)$/
}
const names = {
  course: /^(?:课程名称|课程名|课程|科目名称|上课科目|上课课程)$/,
  exam: /^(?:考试名称|考试名|考试科目|考试科目名称|科目名称|科目|考试课程|课程名称)$/,
  event: /^(?:活动名称|活动名|活动主题|活动标题)$/
}
const places = {
  course: /^(?:上课地点|上课地址|上课教室|课程地点|授课地点|教室|教室名称|地点)$/,
  exam: /^(?:考试地点|考试地址|考试教室|考场|考场名称|考场地点|考场地址|地点)$/,
  event: /^(?:活动地点|活动地址|活动场地|地点)$/
}
function sourceOf(kind, label, type) {
  if (type === 'thing' && names[kind].test(label)) return 'title'
  if (type === 'thing' && places[kind].test(label)) return 'place'
  const short = label.replace({course:/^(?:课程|上课|授课)/,exam:/^考试/,event:/^活动/}[kind], '')
  if (type !== 'time' && /^(?:日期|开始日期)$/.test(short)) return 'date'
  if (type === 'date') return null
  if (/^(?:开始时间|时间)$/.test(short) || label === {course:'开课时间',exam:'开考时间'}[kind]) return 'start'
  if (short === '结束时间' || label === {course:'下课时间',exam:'结束考试时间'}[kind]) return 'end'
  return null
}

function parse(row) {
  if (!row || ![2,'2'].includes(row.type) || typeof row.title !== 'string' ||
      typeof row.priTmplId !== 'string' || !/^[\w-]{1,128}$/.test(row.priTmplId) ||
      typeof row.content !== 'string' || row.content.length > 2048) return null
  const title = row.title.trim()
  const kind = Object.keys(titles).find(k => titles[k].test(title))
  if (!kind) return null
  const fields = []
  for (const line of row.content.trim().split(/\r?\n/)) {
    const match = /^([\u4e00-\u9fff]+)[:：]?\{\{((thing|time|date)[1-9]\d*)\.DATA\}\}$/.exec(line.replace(/\s/g,''))
    if (!match) return null
    const [, label, key, type] = match
    const source = sourceOf(kind, label, type)
    if (!source || fields.some(f => f.key === key || f.source === source)) return null
    fields.push({key, source})
  }
  if (!fields.some(f => f.source === 'title') || !fields.some(f => f.source === 'start')) return null
  return {kind, id:row.priTmplId, title, fields}
}
function score(d) {
  // Prefer the complete room/time/name set, then the fewest extra fields.
  return (d.fields.some(f => f.source === 'place') ? 10 : 0) - d.fields.length
}
function selectTemplates(rows) {
  const selected = {course:null, exam:null}
  for (const row of Array.isArray(rows) ? rows : []) {
    const d = parse(row)
    if (d && (!selected[d.kind] || score(d) > score(selected[d.kind]))) selected[d.kind] = d
  }
  return selected
}

function thing(text) {
  if (typeof text !== 'string') throw Error('日程字段缺失')
  const clean = text.replace(/[\s\x00-\x1f\x7f]+/g,' ').trim()
  if (!clean) throw Error('日程字段为空')
  return Array.from(clean).slice(0,20).join('')
}
function message(descriptor, job, entry) {
  if (!descriptor || !job || !entry || descriptor.id !== job.templateId ||
      descriptor.kind !== entry.kind || !Array.isArray(descriptor.fields)) throw Error('订阅模板不匹配')
  if (entry.kind === 'event' && job.start !== entry.start) throw Error('活动时间已变更')
  if (typeof job.id !== 'string' || !job.id || entry.id !== job.id ||
      !Number.isSafeInteger(job.version) || job.version < 1 || entry.version !== job.version ||
      !Number.isSafeInteger(job.start) || !Number.isSafeInteger(entry.start) ||
      !Number.isSafeInteger(entry.end) || entry.end <= entry.start) throw Error('日程已变更')
  if (!['develop','trial','release'].includes(job.envVersion) ||
      typeof job.openid !== 'string' || !job.openid.trim()) throw Error('缺少有效的订阅身份或版本')
  const miniprogramState = {develop:'developer',trial:'trial',release:'formal'}[job.envVersion]
  const page = entry.kind === 'event' ? 'pages/campus-events/index?id=' + encodeURIComponent(job.id) :
    'pages/campus-schedule/index?id=' + encodeURIComponent(job.id) +
    '&start=' + job.start + '&version=' + job.version
  // job.start identifies the subscribed occurrence, not the start of the term.
  const beijing = ms => new Date(ms + 8 * 3600000).toISOString()
  const start = beijing(job.start)
  const end = beijing(job.start + entry.end - entry.start)
  const day = start.slice(0,10).replace('-', '年').replace('-', '月') + '日'
  const datePrefix = descriptor.fields.some(f => f.source === 'date') ? '' : day + ' '
  const data = {}
  for (const {key, source} of descriptor.fields) {
    let value
    if (source === 'title' || source === 'place') value = thing(entry[source])
    else if (source === 'date') value = day
    else if (source === 'start' || source === 'end') {
      const stamp = source === 'start' ? start : end
      const otherDay = stamp.slice(0,10) !== start.slice(0,10)
      const prefix = otherDay ? stamp.slice(0,10).replace('-', '年').replace('-', '月') + '日 ' : datePrefix
      value = prefix + stamp.slice(11,16)
    }
    else throw Error('订阅模板字段未适配')
    data[key] = {value}
  }
  return {touser:job.openid, templateId:job.templateId, lang:'zh_CN', miniprogramState, page, data}
}

module.exports = {selectTemplates, message}
