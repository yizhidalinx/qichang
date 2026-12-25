'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const https = require('node:https')
const Module = require('node:module')
const config = require('../miniprogram/core/ai-config')
const client = require('../miniprogram/core/copilot-remote')
const { handle, tasks } = require('../cloudfunctions/qichangAI/copilot')

const env = {
  QICHANG_APPID: 'test-app', QICHANG_AI_KEY: 'fake-test-key',
  QICHANG_AI_BASE_URL: 'https://catalog.example.org/compatible/v1/',
  QICHANG_AI_TEXT_MODEL: 'fake-text', QICHANG_AI_IMAGE_MODEL: 'fake-image', QICHANG_AI_VOICE_MODEL: 'fake-voice'
}
const source = { id: 'campus:0', title: '社团活动', text: '地点在教学楼二楼' }
const ask = { task: 'ask', question: '活动地点在哪？', sources: [source] }
const answer = { text: '教学楼二楼', sources: [source.id] }
const jpeg = Buffer.from('ffd8ff' + '00'.repeat(20) + 'ffd9', 'hex')
const mp3 = Buffer.from('fffb90' + '00'.repeat(50), 'hex')
const path = 'wxfile://tmp/selected.jpg'
function runtime(id) {
  return { environment: { WX_APPID: env.QICHANG_APPID, WX_OPENID: 'test-openid-' + id } }
}
function chat(value, finish = 'stop') {
  return { choices: [{ finish_reason: finish, message: { content: typeof value === 'string' ? value : JSON.stringify(value) } }] }
}
function upstream(t, response, status = 200) {
  const calls = []
  t.mock.method(https, 'request', (options, callback) => {
    const req = new EventEmitter()
    req.end = body => {
      calls.push({ options, body })
      const res = new EventEmitter()
      res.statusCode = status
      res.destroy = () => { calls[calls.length - 1].destroyed = true }
      callback(res)
      res.emit('data', Buffer.from(JSON.stringify(response)))
      res.emit('end')
      req.emit('close')
    }
    return req
  })
  return calls
}
function device(t, invoke, file = jpeg) {
  const before = {...config}
  delete config.provider
  config.copilotEnv = 'test-env'
  config.copilotKinds = tasks.slice()
  const used = { sent: [], reads: 0, compressed: 0 }
  global.wx = {
    cloud: {
      init(options) { assert.deepEqual(options, { env: 'test-env', traceUser: false }) },
      async callFunction({ name, data, config }) {
        assert.equal(name, 'qichangAI')
        assert.equal(config.env, 'test-env')
        used.sent.push(data)
        return { result: await invoke(data) }
      }
    },
    base64ToArrayBuffer(data) { return Uint8Array.from(Buffer.from(data, 'base64')).buffer },
    compressImage({ success }) { used.compressed++; success({ tempFilePath: 'wxfile://tmp/compressed.jpg' }) },
    getFileSystemManager: () => ({
      getFileInfo({ success }) { success({ size: file.length }) },
      readFile({ success }) { used.reads++; success({ data: file.toString('base64') }) }
    })
  }
  t.after(() => { delete global.wx; Object.assign(config,before) })
  return used
}

test('DeepSeek 首先仅检查配置，未配置时不传原文与媒体，恢复后一分钟内复用检查', async t => {
  let ready = false
  const used = device(t, data => data.task === 'ready'
    ? ready ? {ok:true, provider:'DeepSeek', configured:true} : {ok:false, code:'CONFIG'}
    : {ok:true, ...answer})
  config.provider = 'DeepSeek'
  const check = { task:'ready', provider:'DeepSeek' }
  await assert.rejects(client.request('ask', ask), /尚未配置/)
  await assert.rejects(client.request('image', {path}), /尚未配置/)
  assert.deepEqual(used.sent, [check,check])
  ready = true
  assert.deepEqual(await client.request('ask', ask), answer)
  assert.deepEqual(await client.request('ask', ask), answer)
  assert.deepEqual(used.sent.slice(2), [check, {...ask, provider:'DeepSeek'}, {...ask, provider:'DeepSeek'}])
})

test('配置检查期间离开页面，不再发送已压缩照片或摘要', async t => {
  let visible = true
  const used = device(t, () => {
    visible = false
    return { ok:true, provider:'DeepSeek', configured:true }
  })
  config.provider = 'DeepSeek'
  await assert.rejects(client.request('image', {path}, () => visible), /停止发送/)
  await assert.rejects(client.request('ask', ask, () => visible), /停止发送/)
  assert.deepEqual(used.sent, [{task:'ready',provider:'DeepSeek'}])
})

test('助手在没有微信环境时停用，环境与各能力独立开关，拒绝读取文件', async t => {
  assert.equal(client.enabled('ask'), false)
  const used = device(t, () => {})
  config.copilotKinds = ['ask']
  assert.equal(client.enabled('ask'), true)
  assert.equal(client.enabled('voice'), false)
  await assert.rejects(client.request('voice', { path }), /未启用/)
  config.copilotEnv = ''
  await assert.rejects(client.request('ask', ask), /未启用/)
  assert.deepEqual(used, { sent: [], reads: 0, compressed: 0 })
})

test('问答只发送已选摘录，固定接口和文本模型，无个人资料或执行指令', async t => {
  const calls = upstream(t, chat({ ...answer, action: 'signup' }))
  const used = device(t, data => handle(data, runtime(t.name), env))
  const result = await client.request('ask', { ...ask, sources: [{ ...source, signupCode: 'private' }], openid: 'private' })
  assert.deepEqual(result, answer)
  assert.deepEqual(used.sent, [ask])
  assert.equal(calls.length, 1)
  const { options, body } = calls[0]
  const data = JSON.parse(body)
  assert.equal(options.hostname, 'catalog.example.org')
  assert.equal(options.path, '/compatible/v1/chat/completions')
  assert.equal(options.headers.Authorization, 'Bearer fake-test-key')
  assert.equal(data.model, 'fake-text')
  assert.equal(data.max_completion_tokens, 1800)
  assert.equal(data.response_format.type, 'json_object')
  assert.equal(data.tools, undefined)
  assert.deepEqual(JSON.parse(data.messages[1].content), { question: ask.question, sources: ask.sources })
  assert.doesNotMatch(body.toString(), /private|test-openid|test-key/)
})

test('内容草稿可只用本次描述，兼容 max_tokens 和无 JSON 模式', async t => {
  const result = { text: '待核对的活动草稿', sources: [] }
  const calls = upstream(t, chat(result))
  device(t, data => handle(data, runtime(t.name), { ...env, QICHANG_AI_JSON_MODE: 'off', QICHANG_AI_TOKEN_FIELD: 'max_tokens' }))
  assert.deepEqual(await client.request('draft', { question: '帮我写个招募启事' }), result)
  const data = JSON.parse(calls[0].body)
  assert.equal(data.max_tokens, 1800)
  assert.equal(data.response_format, undefined)
})

test('海报识别仅上传压缩图片，以 JPEG data URL 发给指定视觉模型', async t => {
  const calls = upstream(t, chat('摄影社招新'))
  const used = device(t, data => handle(data, runtime(t.name), env))
  assert.deepEqual(await client.request('image', { path, location: 'private' }), { text: '摄影社招新', sources: [] })
  assert.equal(used.compressed, 1)
  assert.equal(used.reads, 1)
  const data = JSON.parse(calls[0].body)
  assert.equal(data.model, env.QICHANG_AI_IMAGE_MODEL)
  assert.equal(data.messages[1].content[1].image_url.url, 'data:image/jpeg;base64,' + jpeg.toString('base64'))
  assert.doesNotMatch(JSON.stringify(used.sent) + calls[0].body.toString(), /private|wxfile|selected.jpg/)
})

// 1 × 1 PNG，只有 IHDR、IDAT 和 IEND。
const cleanPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

test('首轮压缩失败后缩小尺寸重试，成功后只读取压缩文件', async t => {
  const used = device(t, () => ({ ok: true, text: '已识别' }), cleanPng)
  const widths = []
  const resultPath = 'wxfile://tmp/smaller.png'
  wx.compressImage = ({ compressedWidth, fail, success }) => {
    widths.push(compressedWidth)
    if (widths.length === 1) return fail({ errMsg: 'compressImage:fail' })
    success({ tempFilePath: resultPath })
  }
  const fs = wx.getFileSystemManager()
  const reads = []
  wx.getFileSystemManager = () => ({ ...fs, readFile(args) { reads.push(args.filePath); fs.readFile(args) } })
  await client.request('image', { path })
  assert.equal(widths.length, 2)
  assert.ok(widths[1] < widths[0])
  assert.deepEqual(reads, [resultPath])
  assert.equal(used.sent.length, 1)
})

test('压缩均失败时允许无元数据的本机小 PNG 原图', async t => {
  const used = device(t, () => ({ ok: true, text: '已识别' }), cleanPng)
  wx.compressImage = ({ fail }) => { used.compressed++; fail({ errMsg: 'compressImage:fail' }) }
  await client.request('image', { path: 'wxfile://tmp/clean.png' })
  assert.ok(used.compressed > 1)
  assert.deepEqual(used.sent, [{ task: 'image', media: cleanPng.toString('base64') }])
})

for (const [format, file] of [
  ['JPEG', Buffer.concat([jpeg.subarray(0, 2), Buffer.from('ffe1001645786966000049492a0008000000000000000000', 'hex'), jpeg.subarray(2)])],
  ['PNG', Buffer.concat([cleanPng.subarray(0, 33), Buffer.from('0000000e6558496649492a00080000000000000000006fca5c47', 'hex'), cleanPng.subarray(33)])]
]) {
  test('压缩均失败时拒绝上传含 EXIF 的 ' + format + ' 原图', async t => {
    const used = device(t, () => ({ ok: true, text: '已识别' }), file)
    wx.compressImage = ({ fail }) => fail({ errMsg: 'compressImage:fail' })
    await assert.rejects(client.request('image', { path: 'wxfile://tmp/photo.' + format.toLowerCase() }))
    assert.equal(used.sent.length, 0)
  })
}

test('语音识别按 multipart 上传 MP3，独立服务只用配套密钥', async t => {
  const calls = upstream(t, { text: '本周有哪些活动' })
  const specific = { ...env, QICHANG_AI_VOICE_BASE_URL: 'https://voice.example.org/v1', QICHANG_AI_VOICE_KEY: 'voice-key' }
  const used = device(t, data => handle(data, runtime(t.name), specific), mp3)
  const result = await client.request('voice', { path: 'http://tmp/myvoice.mp3' })
  assert.deepEqual(result, { text: '本周有哪些活动', sources: [] })
  assert.equal(used.compressed, 0)
  const { body, options } = calls[0]
  assert.equal(options.hostname, 'voice.example.org')
  assert.equal(options.path, '/v1/audio/transcriptions')
  assert.equal(options.headers.Authorization, 'Bearer voice-key')
  assert.equal(options.headers['Content-Length'], body.length)
  const [mime, boundary] = options.headers['Content-Type'].split('; boundary=')
  assert.equal(mime, 'multipart/form-data')
  assert.ok(body.includes(mp3))
  assert.ok(body.toString().endsWith('--' + boundary + '--\r\n'))
  assert.match(body.toString(), /name="model"\r\n\r\nfake-voice/)
  assert.doesNotMatch(body.toString(), /myvoice|fake-test-key|test-openid/)
})

test('无授权上下文、跨应用、未配置和覆盖不完整均无外发', async t => {
  const calls = upstream(t, {})
  for (const who of [null, {}, { environment: { WX_APPID: 'other', WX_OPENID: 'caller' } }]) {
    assert.deepEqual(await handle({ ...ask, ...runtime(t.name).environment }, who, env), { ok: false, code: 'AUTH' })
  }
  assert.deepEqual(await handle(ask, runtime(t.name), { ...env, QICHANG_APPID: '' }), { ok: false, code: 'AUTH' })
  for (const override of [
    { QICHANG_AI_KEY: '' }, { QICHANG_AI_BASE_URL: 'http://insecure.example.org' },
    { QICHANG_AI_BASE_URL: 'https://server.example.org?key=wrong' },
    { QICHANG_AI_TEXT_MODEL: '' }, { QICHANG_AI_TEXT_BASE_URL: 'https://other.example.org' }
  ]) {
    assert.deepEqual(await handle(ask, runtime(t.name), { ...env, ...override }), { ok: false, code: 'CONFIG' })
  }
  assert.equal(calls.length, 0)
})

test('新云函数分支仅信任本次解析的微信身份，不接受事件里的身份', async t => {
  const load = Module._load
  const sdk = { init() {}, getWXContext: () => ({ OPENID: 'stale', APPID: 'stale' }) }
  t.mock.method(Module, '_load', function (name, ...args) {
    if (name === 'wx-server-sdk') return sdk
    if (name === '@cloudbase/node-sdk') return { parseContext: () => ({}) }
    return load.call(this, name, ...args)
  })
  const main = require('../cloudfunctions/qichangAI').main
  assert.deepEqual(await main({ ...ask, ...runtime(t.name).environment }), { ok: false, code: 'AUTH' })
})

test('无来源问答、超限资料、修改端点、非法或超大媒体在调用前拒绝', async t => {
  const calls = upstream(t, {})
  const used = device(t, () => {}, Buffer.alloc(300 * 1024 + 1))
  for (const invalid of [
    { sources: [] }, { sources: [source, source] }, { sources: [{ ...source, id: 'a b' }] },
    { question: '字'.repeat(1001) }, { sources: [{ ...source, text: 'x'.repeat(1201) }] }
  ]) {
    await assert.rejects(client.request('ask', { ...ask, ...invalid }))
    assert.equal((await handle({ ...ask, ...invalid }, runtime(t.name), env)).code, 'INPUT')
  }
  for (const input of [
    { ...ask, url: 'https://other.example.org' }, { ...ask, model: 'other' },
    { task: 'image', media: jpeg.toString('base64') + '!' }, { task: 'voice', media: jpeg.toString('base64') },
    { task: 'image', media: mp3.toString('base64') }, { task: 'voice', media: 'A'.repeat(410000) }
  ]) assert.equal((await handle(input, runtime(t.name), env)).code, 'INPUT')
  await assert.rejects(client.request('image', { path: 'https://other.example.org/remote.jpg' }), /本机/)
  await assert.rejects(client.request('image', { path }), /300 KB/)
  await assert.rejects(client.request('voice', { path }), /300 KB/)
  assert.equal(used.reads, 0)
  assert.equal(used.sent.length, 0)
  assert.equal(calls.length, 0)
})

test('云端与小程序双重拒绝伪造、缺失及重复的引用，丢弃不完整和工具回复', async t => {
  const response = chat(answer)
  upstream(t, response)
  let fake
  device(t, () => ({ ok: true, ...fake }))
  for (const sources of [[], [source.id, source.id], ['fake'], ['https://other.example.org']]) {
    fake = { text: '错误来源', sources }
    response.choices = chat(fake).choices
    assert.equal((await handle(ask, runtime(t.name), env)).code, 'OUTPUT')
    await assert.rejects(client.request('ask', ask), /来源无效/)
  }
  for (const value of [chat('not json'), chat(answer, 'length'), chat(answer, 'tool_calls'), chat({ ...answer, text: 'https://fake.invalid/' })]) {
    response.choices = value.choices
    assert.equal((await handle(ask, runtime(t.name), env)).code, 'OUTPUT')
  }
})

test('上游重定向、超大响应和后台错误只返回通用提示', async t => {
  for (const [status, body] of [[302, { reason: 'private' }], [200, { detail: 'private'.repeat(20000) }]]) {
    const calls = upstream(t, body, status)
    assert.deepEqual(await handle(ask, runtime(t.name), env), { ok: false, code: 'UPSTREAM' })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].destroyed, true)
  }
  device(t, () => ({ ok: false, code: 'UPSTREAM', detail: 'private' }))
  await assert.rejects(client.request('ask', ask), /服务暂时不可用/)
})

test('同实例按微信身份限制短时调用，其他人仍能使用', async t => {
  const calls = upstream(t, chat(answer))
  for (let n = 0; n < 12; n++) assert.equal((await handle(ask, runtime(t.name), env)).ok, true)
  assert.deepEqual(await handle(ask, runtime(t.name), env), { ok: false, code: 'BUSY' })
  assert.equal((await handle(ask, runtime('peer'), env)).ok, true)
  assert.equal(calls.length, 13)
})

test('客户端和上游都设置超时，不自动重发', async t => {
  const delays = []
  let destroyed = false
  t.mock.method(global, 'setTimeout', (callback, delay) => {
    delays.push(delay)
    queueMicrotask(callback)
  })
  t.mock.method(https, 'request', () => {
    const req = new EventEmitter()
    req.end = () => {}
    req.destroy = err => { destroyed = true; req.emit('error', err); req.emit('close') }
    return req
  })
  assert.deepEqual(await handle(ask, runtime(t.name), env), { ok: false, code: 'UPSTREAM' })
  assert.equal(destroyed, true)
  const used = device(t, () => new Promise(() => {}))
  await assert.rejects(client.request('ask', ask), /超时/)
  assert.equal(used.sent.length, 1)
  assert.deepEqual(delays, [18000, 25000])
})
