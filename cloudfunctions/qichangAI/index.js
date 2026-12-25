const cloud = require('wx-server-sdk')
const { run } = require('./service')
const copilot = require('./copilot')
const binding = require('./binding.json')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async function (event, context) {
  if (event && (copilot.tasks.includes(event.task) || event.provider !== undefined || process.env.DEEPSEEK_API_KEY)) {
    let runtime
    try { runtime = require('@cloudbase/node-sdk').parseContext(context) }
    catch (_) { return { ok: false, code: 'AUTH' } }
    const env = Object.create(process.env)
    env.QICHANG_APPID = process.env.QICHANG_APPID || binding.appid
    if (env.QICHANG_APPID !== binding.appid) return {ok:false,code:'AUTH'}
    return copilot.handle(event, runtime, env)
  }
  const { OPENID, APPID } = cloud.getWXContext()
  if (!OPENID || !APPID || (process.env.QICHANG_APPID && APPID !== process.env.QICHANG_APPID)) {
    return { ok: false, code: 'AUTH' }
  }
  return run(event, process.env.DASHSCOPE_API_KEY)
}
