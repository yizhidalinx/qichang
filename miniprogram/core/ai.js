'use strict'

const config = require('./ai-config')
const { scenes } = require('./catalog')
const readPhoto = require('./ai-photo')
const messages = {
  CANCELLED: '已停止发送，请重新确认',
  AUTH: '请使用已关联的小程序登录后重试',
  CONFIG: '云端模型尚未配置，请先手动核对',
  INPUT: '请检查清单内容和图片格式',
  UPSTREAM: '模型暂时不可用，请稍后重试或手动核对',
  BUSY: '云端请求较多，请稍后再试',
  PROVIDER_AUTH: '云端模型认证失败，请联系管理员',
  BALANCE: '云端模型额度不足，请先手动核对',
  TIMEOUT: '云端响应超时，请稍后重试或手动核对',
  OUTPUT: '模型返回的格式异常，请手动核对'
}
const cloud = require('./ai-cloud')

function enabled() {
  return !!(typeof config.env === 'string' && config.env.trim() && typeof wx !== 'undefined' &&
    wx.cloud && typeof wx.cloud.init === 'function' && typeof wx.cloud.callFunction === 'function')
}

function ensure(condition, message) {
  if (!condition) throw new Error(message || messages.INPUT)
}

function text(value, limit, optional) {
  ensure(typeof value === 'string' && value.length <= limit && (optional || value.trim()) &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value))
  return value.trim()
}

function project(row, inspectMode) {
  ensure(row && Number.isInteger(row.qty) && row.qty >= (inspectMode ? 0 : 1) && row.qty <= 999)
  const out = { name: text(row.name, 60), qty: row.qty }
  if (inspectMode) out.id = text(row.id, 80)
  return out
}

function available() {
  ensure(enabled(), '云端 AI 未启用，请使用手动核对')
}

async function invoke(data, active) {
  const env = config.env.trim()
  if (config.provider === 'DeepSeek') data.provider = 'DeepSeek'
  let result
  try {
    result = await cloud.invoke(env, data, active)
  } catch (_) {
    throw new Error('云端请求失败或超时，请稍后重试或手动核对')
  }
  ensure(result && result.ok === true, result && Object.prototype.hasOwnProperty.call(messages, result.code)
    ? messages[result.code] : messages.OUTPUT)
  ensure(Array.isArray(result.rows) && result.rows.length <= 30, messages.OUTPUT)
  return result.rows
}

async function plan({ scene, title, context = '', items = [] }, active) {
  available()
  ensure(scenes.some(row => row.id === scene))
  ensure(Array.isArray(items) && items.length <= 30, 'AI 每次最多处理 30 项')
  const rows = await invoke({
    task: 'plan', scene, title: text(title, 80), context: text(context, 500, true),
    items: items.map(row => project(row, false))
  }, active)
  ensure(rows.length > 0 && rows.length <= 10, messages.OUTPUT)
  try {
    return rows.map(row => {
      ensure(row && ['gear', 'site', 'supply'].includes(row.role))
      const item = project(row, false)
      return { name: item.name, qty: item.qty, group: text(row.group, 24), role: row.role }
    })
  } catch (_) {
    throw new Error(messages.OUTPUT)
  }
}

async function inspect({ items, path, before }, active) {
  available()
  ensure(Array.isArray(items) && items.length && items.length <= 30, 'AI 每次请核对 1 至 30 项')
  const targets = items.map(row => project(row, true))
  ensure(new Set(targets.map(row => row.id)).size === targets.length, '核对项编号重复')
  const data = { task: 'inspect', items: targets, image: await readPhoto(path, true) }
  if (before && before !== path) data.before = await readPhoto(before, true)
  const rows = await invoke(data, active)
  return targets.map(({ id }) => {
    const matches = rows.filter(row => row && row.id === id)
    const row = matches[0]
    if (matches.length !== 1 || row.verified !== true || !Number.isInteger(row.visibleCount) ||
        row.visibleCount < 0 || row.visibleCount > 999 || typeof row.evidence !== 'string' ||
        !row.evidence.trim() || row.evidence.length > 120) {
      return { id, visibleCount: null, evidence: '识别依据不足，请人工复核' }
    }
    return { id, visibleCount: row.visibleCount, evidence: row.evidence.trim() }
  })
}

module.exports = {
  enabled, plan, inspect,
  get provider() { return config.provider === 'DeepSeek' ? 'DeepSeek' : '百炼' }
}
