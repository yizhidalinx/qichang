'use strict'
// Call only after consent. The first request on a device carries no question,
// sources, file names or media. Cache successful configuration checks briefly.
let initialized, target, checkedUntil = 0
async function call(env, data, timeout) {
  let timer
  try {
    const response = await Promise.race([
      wx.cloud.callFunction({ name: 'qichangAI', data, config: { env } }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Error('timeout')), timeout) })
    ])
    return response && response.result
  } finally { clearTimeout(timer) }
}
async function invoke(env, data, active) {
  const current = () => !active || active()
  if (!current()) return { ok: false, code: 'CANCELLED' }
  if (initialized !== wx.cloud || target !== env) {
    wx.cloud.init({ env, traceUser: false })
    initialized = wx.cloud
    target = env
    checkedUntil = 0
  }
  if (data.provider === 'DeepSeek' && Date.now() >= checkedUntil) {
    const info = await call(env, { task: 'ready', provider: 'DeepSeek' }, 9000)
    if (!info || !info.ok || info.provider !== 'DeepSeek' || info.configured !== true) {
      return { ok: false, code: info && info.code === 'AUTH' ? 'AUTH' : 'CONFIG' }
    }
    if (initialized !== wx.cloud || target !== env) return { ok: false, code: 'CONFIG' }
    checkedUntil = Date.now() + 60000
  }
  if (!current()) return { ok: false, code: 'CANCELLED' }
  const result = await call(env, data, 25000)
  if (result && result.code === 'CONFIG') checkedUntil = 0
  return result
}
module.exports = { invoke }
