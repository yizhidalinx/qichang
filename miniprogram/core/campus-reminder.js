'use strict'
const cal = require('./campus-calendar')
const LEAD = { course: 15, exam: 60, event: 30 }
const STATUS = { queued: '已订阅', sending: '发送中', sent: '已发送', failed: '发送失败', unknown: '待核实' }

function key(row) {
  const base = [row.id, row.version, row.start].join(':')
  return row.kind === 'event' ? base + ':event:' + row.signupId : base
}

function occurrence(items, target) {
  const start = Number(target.start)
  const row = items.find(i => i.id === target.id)
  if (!row || !Number.isSafeInteger(start) ||
      (target.version != null && row.version !== Number(target.version))) return null
  const match = cal.occurrences([row], start, start + 1)[0]
  return match && match.start === start ? match : null
}

function available(view) {
  return !!view && view.mode === 'cloud' && !view.demo && view.me.status === 'approved'
}

function environment() {
  const info = wx.getAccountInfoSync && wx.getAccountInfoSync()
  const version = info && info.miniProgram && info.miniProgram.envVersion
  if (!['release', 'trial', 'develop'].includes(version)) throw Error('请在微信内打开本小程序后重试')
  return version
}

// Only a tap on the subscription button may enter this function. The native
// prompt must run in that event, before any cloud read or asynchronous modal.
function authorize(templateId) {
  return new Promise((resolve, reject) => {
    if (typeof wx.requestSubscribeMessage !== 'function') return reject(Error('请使用支持订阅消息的微信版本'))
    wx.requestSubscribeMessage({
      tmplIds: [templateId],
      success(result) {
        const value = result && result[templateId]
        if (value === 'accept') return resolve()
        const reason = {
          reject: '未同意订阅，本次未设置提醒',
          ban: '微信已停用此模板，请联系管理员',
          filter: '微信已过滤此模板，请联系管理员'
        }
        reject(Error(reason[value] || '未取得订阅授权，请重试'))
      },
      fail(err) {
        const code = Number(err && err.errCode)
        const msg = code === 20004 ? '请在微信小程序设置中开启订阅消息' :
          '微信授权未完成' + (Number.isInteger(code) ? '（' + code + '）' : '')
        reject(Error(msg))
      }
    })
  })
}

async function call(action, row, options) {
  if (!wx.cloud || !wx.cloud.callFunction) throw Error('当前微信环境不支持云端提醒')
  // No recipient, content, lead time or role is accepted from a schedule row.
  const payload = action === 'view' ? {} : {id:row.id, version:row.version, start:row.start}
  if (action !== 'view' && row.kind === 'event') Object.assign(payload, {kind:'event', signupId:row.signupId})
  if (action === 'subscribe') {
    payload.templateId = options.templateId
    payload.envVersion = options.envVersion
  }
  let result
  try {
    const response = await wx.cloud.callFunction({name:'qichangReminder', data:{action,payload}})
    result = response && response.result
  } catch (e) {
    throw Object.assign(Error('未能确认提醒状态，请刷新后再试'), {uncertain:true})
  }
  if (result && result.ok === false) throw Object.assign(Error(result.error || '未能完成操作，请刷新'),{uncertain:true})
  const data = result && result.ok && result.data
  if (!data || !Array.isArray(data.jobs) || !data.templates) {
    throw Object.assign(Error('提醒状态异常，请刷新确认'),{uncertain:true})
  }
  const jobs = new Map()
  for (const job of data.jobs) jobs.set(key(job),job)
  return {jobs, templates:data.templates}
}

function find(state, row) {
  return state && state.jobs && state.jobs.get(key(row))
}

function badge(state, row) {
  const job = find(state, row)
  return job ? STATUS[job.status] || STATUS.unknown : ''
}

function panel(state, row, now) {
  if (!state || !row) return null
  const job = find(state,row)
  if (row.start <= now && !job) return null
  const lead = LEAD[row.kind]
  const due = job && Number.isSafeInteger(job.due) ? job.due : row.start - lead * 60000
  const late = due <= now
  const time = cal.dateKey(due).slice(5).replace('-','月') + '日 ' + cal.clock(due)
  const label = {course:'上课前 ',exam:'开考前 ',event:'活动开始前 '}[row.kind] + lead + ' 分钟'
  const head = {when:time, label, late, badge:badge(state,row)}
  if (state.pending) return {...head, message:'正在查询微信提醒…'}
  if (state.error) return {...head, message:state.error, action:'refresh', button:'刷新状态'}
  if (job) {
    if (job.status === 'queued') {
      if (now >= row.start) return {...head, message:'已到开始时间，请刷新发送状态', action:'refresh',button:'刷新状态'}
      return {...head, message:late?'已排队，开始前将尽快发送一次。':'本次已订阅，届时请查看微信服务通知。',
        button:'取消本次提醒',action:'cancel'}
    }
    if (job.status === 'sent') return {...head, message:'微信已受理本次发送，请查看服务通知。'}
    if (job.status === 'sending') return {...head, message:'正在向微信提交提醒。',button:'刷新状态',action:'refresh'}
    if (job.status !== 'failed') return {...head, message:'发送结果待核实，请查看微信服务通知。',button:'刷新状态',action:'refresh'}
  }
  const reasons = {
    43101:'微信没有可用的授权，请重新订阅。',
    40037:'提醒模板无效，请联系管理员。',
    47003:'提醒内容与模板不符，请联系管理员。',
    41030:'提醒跳转页面配置有误，请联系管理员。'
  }
  const failure = job ? reasons[job.code] || '提醒发送失败' + (job.code ? '（' + job.code + '）' : '') + '。' : ''
  if(job && [40037,47003,41030].includes(job.code))return {...head,message:failure,button:'刷新状态',action:'refresh'}
  if (row.start <= now) return {...head, message:failure+'本次已开始。'}
  if (row.start > now + 366 * 86400000) return {...head, message:'请在开始前 366 天内订阅。'}
  if (Array.from(state.jobs.values()).filter(j=>j.status==='queued').length >= 50)
    return {...head, message:'已有 50 条提醒等待发送，请先取消不需要的提醒。',button:'刷新状态',action:'refresh'}
  if (!state.templates[row.kind]) {
    if (row.kind === 'event') {
      return {...head, badge:head.badge || '未开通', when:'',
        message:failure+'活动提醒暂未开通，微信不会发送本次提醒。报名仍有效，请按活动时间到场。开通后可刷新并自行订阅。',
        button:'刷新状态', action:'refresh'}
    }
    return {...head, message:failure+'尚未配置此类微信订阅模板，请联系管理员。', button:'刷新状态', action:'refresh'}
  }
  if (typeof wx.requestSubscribeMessage !== 'function') return {...head,message:'请在支持订阅消息的微信版本中打开。'}
  const hint = late ? '已到提醒时间，授权后下一轮检查会尽快提醒一次。开始后不再发送。' :
    '仅提醒本次，授权后可在微信服务通知中接收。'
  return {...head, message:failure+hint, button:late?'订阅并尽快提醒':job?'重新订阅本次提醒':'订阅本次提醒',action:'subscribe'}
}

// The isolated rehearsal never invokes a WeChat authorization or reminder API.
// A new signup gets a different key even for the same user, date and event.
function rehearsalEvent(view, row, now, action = 'view') {
  if (!view || !view.demo || view.mode !== 'local' || view.me.status !== 'approved' ||
      row.kind !== 'event' || row.start <= now) return null
  const actor = view.me.id
  const event = view.events.find(e => e.id === row.id && e.start === row.start && (e.version || 1) === row.version)
  if (!event || event.cancelled || event.status === 'cancelled' || !view.signups.some(s => s.id === row.signupId &&
      s.eventId === row.id && s.userId === actor && s.status === 'approved')) return null
  const slot = 'qc.campus.1.lab.08.reminder.' + actor
  const stored = wx.getStorageSync(slot)
  const valid = new Set(view.signups.filter(s => s.status === 'approved' && s.userId === actor).map(s => s.id))
  const rows = (Array.isArray(stored) ? stored : []).filter(item => item && item.start > now && valid.has(item.signupId))
  let selected = rows.some(item => key(item) === key(row))
  if (action !== 'view') {
    selected = action === 'subscribe'
    const next = rows.filter(item => key(item) !== key(row))
    if (selected) {
      if (next.length >= 50) throw Error('模拟提醒已达上限，请先取消其他提醒')
      next.push(row)
    }
    wx.setStorageSync(slot,next)
  }
  const due = row.start - LEAD.event * 60000
  return {
    demo:true, label:'活动开始前 ' + LEAD.event + ' 分钟',
    when:cal.dateKey(due).slice(5).replace('-','月') + '日 ' + cal.clock(due),
    badge:selected ? '已模拟订阅' : '本机演示',
    message:'仅演示本次活动的订阅状态，不申请微信授权，也不会发送消息。',
    button:selected ? '取消模拟订阅' : '模拟订阅本次提醒',
    action:selected ? 'cancel' : 'subscribe'
  }
}

module.exports = {key, occurrence, available, environment, authorize, call, find, badge, panel, rehearsalEvent}
