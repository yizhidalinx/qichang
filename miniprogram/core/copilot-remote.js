'use strict'
// Two independent opt-ins: the deployed environment and its enabled modalities.
// No default fallback to the campus environment or old checklist integration.
const config = require('./ai-config')
const tasks = ['ask', 'draft', 'image', 'voice']
const limit = 300 * 1024
const errors = {
  CANCELLED: '已停止发送，请重新确认',
  AUTH: '请使用已关联的小程序微信账号重试',
  PROVIDER_AUTH: 'DeepSeek 凭据无效，请联系管理员更新云端配置',
  BALANCE: 'DeepSeek 服务余额不足，请先查看本机结果',
  TIMEOUT: 'DeepSeek 响应超时，本机结果已保留',
  CONFIG: '该服务尚未配置，请先使用本机功能',
  INPUT: '请核对输入和文件格式',
  BUSY: '请求较多，请稍等再试',
  UPSTREAM: '识别或生成服务暂时不可用，请稍后重试',
  OUTPUT: '结果不完整或来源无效，请核对原文'
}
const cloud = require('./ai-cloud')
function enabled(kind) {
  return !!(tasks.includes(kind) && typeof config.copilotEnv === 'string' && config.copilotEnv.trim() &&
    Array.isArray(config.copilotKinds) && config.copilotKinds.includes(kind) &&
    typeof wx !== 'undefined' && wx.cloud && typeof wx.cloud.init === 'function' &&
    typeof wx.cloud.callFunction === 'function')
}
function check(ok, message = errors.INPUT) {
  if (!ok) throw new Error(message)
}
function text(s, max, message) {
  check(typeof s === 'string' && s.length <= max && s.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s), message)
  return s.trim()
}
function inputs(kind, payload) {
  const question = text(payload.question, 1000, '请输入 1 至 1000 字的问题')
  const rows = payload.sources === undefined ? [] : payload.sources
  check(Array.isArray(rows) && rows.length <= 6)
  check(kind !== 'ask' || rows.length, '未找到可供回答的资料，请更换关键词')
  const sources = rows.map(row => {
    check(row && typeof row.id === 'string' && !/\s/.test(row.id))
    return { id: text(row.id, 96), title: text(row.title, 120), text: text(row.text, 1200) }
  })
  check(new Set(sources.map(row => row.id)).size === sources.length)
  return { task: kind, question, sources }
}
function local(target, method, args) {
  return new Promise((resolve, reject) => {
    target[method](Object.assign({}, args, { success: resolve, fail: reject }))
  })
}
function temporary(path) {
  return typeof path === 'string' && /^(wxfile:\/\/|https?:\/\/tmp\/|file:\/\/|\/(?!\/))/.test(path) &&
    !/[\x00-\x1f\\]|(?:^|\/)\.\.(?:\/|$)/.test(path)
}
const readPhoto = require('./ai-photo')
async function media(kind, path) {
  if (kind === 'image') return { task: kind, media: await readPhoto(path) }
  check(temporary(path), '请选择本机照片或本次录音')
  try {
    const fs = wx.getFileSystemManager()
    const { size } = await local(fs, 'getFileInfo', { filePath: path })
    check(Number.isInteger(size) && size >= 16 && size <= limit)
    const { data } = await local(fs, 'readFile', { filePath: path, encoding: 'base64' })
    check(typeof data === 'string' && data.length === Math.ceil(size / 3) * 4 && /^[A-Za-z0-9+/]+={0,2}$/.test(data))
    check(/^(SUQz|\/[+\/])/.test(data))
    return { task: kind, media: data }
  } catch (_) {
    throw new Error('请重新录制 300 KB 内的 MP3 语音')
  }
}
function answer(result, input) {
  if (!result || result.ok !== true) {
    const code = result && result.code
    throw new Error(typeof code === 'string' && Object.prototype.hasOwnProperty.call(errors, code) ? errors[code] : errors.OUTPUT)
  }
  const content = text(result.text, 1800, errors.OUTPUT)
  const ids = (input.sources || []).map(row => row.id)
  const refs = result.sources === undefined ? [] : result.sources
  check(Array.isArray(refs) && refs.length <= ids.length && (input.task !== 'ask' || refs.length > 0) &&
    refs.every(id => ids.includes(id)) && new Set(refs).size === refs.length, errors.OUTPUT)
  return { text: content, sources: refs.slice() }
}
async function request(kind, payload, active) {
  check(enabled(kind), '该服务未启用，请先使用本机功能')
  check(payload && typeof payload === 'object')
  const env = config.copilotEnv.trim()
  const data = kind === 'ask' || kind === 'draft' ? inputs(kind, payload) : await media(kind, payload.path)
  if (config.provider === 'DeepSeek') data.provider='DeepSeek'
  check(enabled(kind) && config.copilotEnv.trim() === env, errors.CONFIG)
  let result
  try {
    result = await cloud.invoke(env, data, active)
  } catch (_) {
    throw new Error('云端连接失败或超时，请稍后重试')
  }
  return answer(result, data)
}
module.exports = { enabled, request }
