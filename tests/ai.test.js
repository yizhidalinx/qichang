'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const Module = require('node:module')
const https = require('node:https')
const config = require('../miniprogram/core/ai-config')
const ai = require('../miniprogram/core/ai')
const { run, runDeepSeek } = require('../cloudfunctions/qichangAI/service')
const plan = { scene: 'life', title: '租房交接', context: '', items: [] }
const suggestion = { name: '充电线', qty: 2, role: 'gear', group: '桌面' }
const path = 'wxfile://tmp/now.jpg'
const items = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(id => ({ id, name: '物品' + id, qty: 3 }))
const image = Buffer.from('ffd8ff' + '00'.repeat(20) + 'ffd9', 'hex').toString('base64')

function mockWx(t, invoke, size = 25, provider = '') {
  const original = { env: config.env, provider: config.provider }
  config.env = 'test-env'
  config.provider = provider
  let reads = 0, init = 0
  global.wx = {
    cloud: {
      init(options) {
        assert.equal(options.env, 'test-env')
        init++
      },
      callFunction: async ({ name, data }) => {
        assert.equal(name, 'qichangAI')
        if (data.task === 'ready') return { result: { ok:true, provider:'DeepSeek', configured:true } }
        return { result: await invoke(data) }
      }
    },
    compressImage({ success }) { success({ tempFilePath: 'wxfile://tmp/compressed.jpg' }) },
    getFileSystemManager: () => ({
      getFileInfo({ success }) { success({ size }) },
      readFile({ success }) { reads++; success({ data: image }) }
    })
  }
  t.after(() => { delete global.wx; Object.assign(config, original) })
  return () => ({ reads, init })
}

function completion(rows, finish = 'stop') {
  const content = typeof rows === 'string' ? rows : JSON.stringify({ rows })
  return JSON.stringify({ choices: [{ finish_reason: finish, message: { content } }] })
}

function mockProvider(t, rows, status = 200) {
  const calls = []
  t.mock.method(https, 'request', (options, reply) => {
    const req = new EventEmitter()
    req.end = body => {
      calls.push({ options, body: JSON.parse(body) })
      const res = new EventEmitter()
      res.statusCode = status
      res.destroy = error => { if (error) res.emit('error', error) }
      reply(res)
      res.emit('data', Buffer.from(completion(rows)))
      res.emit('end')
      req.emit('close')
    }
    return req
  })
  return calls
}

test('关闭时无初始化、读取、调用', async t => {
  let calls = 0
  const counts = mockWx(t, () => { calls++ })
  config.env = ''
  assert.equal(ai.enabled(), false)
  await assert.rejects(ai.plan(plan), /未启用/)
  await assert.rejects(ai.inspect({ items, path }), /未启用/)
  assert.deepEqual(counts(), { reads: 0, init: 0 })
  assert.equal(calls, 0)
})

test('模拟端到端规划，固定端点与模型，只传必要材料，首次调用才初始化', async t => {
  const calls = mockProvider(t, [{ ...suggestion, checked: true }])
  const counts = mockWx(t, data => run(data, 'fake-test-key'))
  assert.equal(ai.enabled(), true)
  assert.equal(counts().init, 0)
  for (const scene of ['campus', 'life', 'tour', 'public']) {
    const rows = await ai.plan({ ...plan, scene, items: [{ ...suggestion, loans: ['private'] }] })
    assert.deepEqual(rows, [suggestion])
  }
  assert.deepEqual(counts(), { reads: 0, init: 1 })
  await assert.rejects(ai.plan({ ...plan, scene: 'work' }), /检查清单/)
  assert.deepEqual(await run({ ...plan, task: 'plan', scene: 'work' }, 'fake-test-key'), {ok:false,code:'INPUT'})
  assert.equal(calls.length, 4)
  assert.equal(calls[0].options.hostname, 'dashscope.aliyuncs.com')
  assert.equal(calls[0].options.path, '/compatible-mode/v1/chat/completions')
  assert.equal(calls[0].body.model, 'qwen3-vl-plus')
  assert.doesNotMatch(JSON.stringify(calls[0].body), /private|fake-test-key/)
})

test('模拟双图核验，保留零值，忽略陌生编号，低可信、遮挡、重复、缺项、非整数均待复核', async t => {
  const row = { id: 'A', visibleCount: 0, clear: true, confidence: 0.95, evidence: '桌面空置，无遮挡' }
  const calls = mockProvider(t, [
    row, { ...row, id: 'X' }, { ...row, id: 'B', confidence: 0.84 },
    { ...row, id: 'C', clear: false }, { ...row, id: 'D' }, { ...row, id: 'D' },
    { ...row, id: 'F', visibleCount: 0.5 }, { ...row, id: 'G', evidence: '被遮挡' }
  ])
  const counts = mockWx(t, data => run(data, 'fake-test-key'))
  const result = await ai.inspect({ items, path, before: 'http://store/before.jpg' })
  assert.equal(counts().reads, 2)
  assert.deepEqual(result.map(r => r.id), items.map(i => i.id))
  assert.deepEqual(result.map(r => r.visibleCount), [0, null, null, null, null, null, null])
  assert.deepEqual(result[0], { id: 'A', visibleCount: 0, evidence: '桌面空置，无遮挡' })
  const content = calls[0].body.messages[1].content
  assert.equal(content.filter(part => part.type === 'image_url').length, 2)
  assert.doesNotMatch(JSON.stringify(content), /qty|wxfile|before.jpg/)
})

test('DeepSeek 补充清单只传必要材料，客户端与云函数均过滤无关字段', async t => {
  let payload, body
  mockWx(t, data => {
    payload = data
    return runDeepSeek({ ...data, messages: ['private'], max_tokens: 99999 }, async request => {
      body = request
      return completion([{ ...suggestion, checked: true }])
    })
  }, 25, 'DeepSeek')
  assert.equal(ai.provider, 'DeepSeek')
  const rows = await ai.plan({ ...plan, items: [{ ...items[0], loans: ['private'] }] })
  assert.deepEqual(rows, [suggestion])
  assert.equal(payload.provider, 'DeepSeek')
  assert.deepEqual(body.response_format, { type: 'json_object' })
  assert.deepEqual(body.messages.map(m => m.role), ['system', 'user'])
  assert.deepEqual(JSON.parse(body.messages[1].content), { ...plan, items: [{ name: '物品A', qty: 3 }] })
  assert.doesNotMatch(JSON.stringify(body), /private|model|max_tokens|enable_thinking|qwen/)
})

test('DeepSeek 单图和双图核验只传目标编号、名称与照片，低置信度和缺项保留人工复核', async t => {
  const inputs = []
  const row = { id: 'A', visibleCount: 0, clear: true, confidence: 0.95, evidence: '桌面空置，无遮挡' }
  const counts = mockWx(t, data => runDeepSeek(data, async body => {
    inputs.push({ provider: data.provider, content: body.messages[1].content })
    return completion([row, { ...row, id: 'B', confidence: 0.5 }])
  }), 25, 'DeepSeek')
  for (const before of [path, 'wxfile://tmp/before.jpg']) {
    const rows = await ai.inspect({ items: items.slice(0, 3), path, before })
    assert.deepEqual(rows.map(r => r.visibleCount), [0, null, null])
  }
  assert.equal(counts().reads, 3)
  assert.deepEqual(inputs.map(input => input.provider), ['DeepSeek', 'DeepSeek'])
  const pictures = inputs.map(({ content }) => content.filter(part => part.type === 'image_url'))
  assert.deepEqual(pictures.map(group => group.length), [1, 2])
  assert.ok(pictures.flat().every(part => part.image_url.url === 'data:image/jpeg;base64,' + image))
  assert.doesNotMatch(JSON.stringify(inputs), /qty|wxfile|before.jpg/)
})

test('DeepSeek 拒绝非法输入、截断结果和超量建议，错误内容不进入清单', async () => {
  const base = { ...plan, task: 'plan' }
  let sent = false
  for (const event of [
    { ...base, model: 'other' }, { ...base, scene: 'other' },
    { task: 'inspect', items, image: 'https://example.org/image' },
    { task: 'inspect', items: items.concat(items), image }
  ]) assert.deepEqual(await runDeepSeek(event, async () => { sent = true }), { ok: false, code: 'INPUT' })
  assert.equal(sent, false)
  for (const raw of [
    'private', completion('{"rows":'), completion([suggestion], 'length'),
    completion(Array(11).fill(suggestion)), completion([{ ...suggestion, qty: -1 }])
  ]) assert.deepEqual(await runDeepSeek(base, async () => raw), { ok: false, code: 'OUTPUT' })
})

test('DeepSeek 只返回约定错误码，客户端显示对应中文提示并隐藏上游信息', async t => {
  let publicCode, result
  mockWx(t, async data => {
    result = await runDeepSeek(data, async () => { throw Object.assign(new Error('private'), { publicCode }) })
    return result
  }, 25, 'DeepSeek')
  for (const [code, hint] of [
    ['BUSY', /较多/], ['PROVIDER_AUTH', /认证失败/], ['BALANCE', /额度不足/],
    ['TIMEOUT', /超时/], ['CONFIG', /尚未配置/], ['UPSTREAM', /暂时不可用/], ['private', /暂时不可用/]
  ]) {
    publicCode = code
    await assert.rejects(ai.plan(plan), err => hint.test(err.message) && !err.message.includes('private'))
    assert.deepEqual(result, { ok: false, code: code === 'private' ? 'UPSTREAM' : code })
  }
})

test('核对实拍照和物品基准照分别降级重试，成功后只提交一次', async t => {
  const sent = []
  mockWx(t, data => { sent.push(data); return { ok: true, rows: [] } })
  const widths = []
  wx.compressImage = ({ compressedWidth, success, fail }) => {
    widths.push(compressedWidth)
    if (compressedWidth === 1200) return fail({ errMsg: 'compressImage:fail' })
    success({ tempFilePath: 'wxfile://tmp/compressed.jpg' })
  }
  await ai.inspect({ items, path, before: 'http://store/before.jpg' })
  assert.deepEqual(widths, [1200, 800, 1200, 800])
  assert.equal(sent.length, 1)
  assert.equal(sent[0].image, image)
  assert.equal(sent[0].before, image)
})

test('客户端拒绝远程路径、超限图片、重复编号、过长参数，不发请求', async t => {
  let calls = 0
  const counts = mockWx(t, () => { calls++ }, 300 * 1024 + 1)
  await assert.rejects(ai.inspect({ items, path: 'https://example.org/image.jpg' }), /本机/)
  await assert.rejects(ai.inspect({ items, path }), /300 KB/)
  await assert.rejects(ai.inspect({ items: items.concat(items), path }), /重复/)
  await assert.rejects(ai.plan({ ...plan, context: 'x'.repeat(501) }))
  assert.equal(counts().reads, 0)
  assert.equal(calls, 0)
})

test('客户端二次校验角色、匹配、证据与数量，云端异常内容不外传', async t => {
  let response = { ok: true, rows: [{ ...suggestion, role: 'admin' }] }
  mockWx(t, () => response)
  await assert.rejects(ai.plan(plan), /模型返回/)
  response.rows = [{ ...suggestion, qty: 0 }]
  await assert.rejects(ai.plan(plan), /模型返回/)
  const row = { id: 'A', verified: true, visibleCount: 1, evidence: '桌面可见' }
  response.rows = [row, row, { ...row, id: 'B', visibleCount: -1 }, { ...row, id: 'C', verified: false }]
  assert.ok((await ai.inspect({ items, path })).every(r => r.visibleCount === null))
  response = { ok: false, code: 'UPSTREAM', extra: 'private' }
  await assert.rejects(ai.plan(plan), /模型暂时不可用/)
})

test('云函数拒绝伪造身份，只信任微信上下文', async t => {
  const load = Module._load
  const sdk = { init() {}, getWXContext: () => ({}) }
  t.mock.method(Module, '_load', function (id, ...args) {
    return id === 'wx-server-sdk' ? sdk : load.call(this, id, ...args)
  })
  const fn = require('../cloudfunctions/qichangAI')
  assert.deepEqual(await fn.main({ ...plan, task: 'plan', OPENID: 'spoof', APPID: 'spoof' }), { ok: false, code: 'AUTH' })
})

test('云端独立拒绝无密钥、改模型、未知任务、超限图片、不合法输入', async t => {
  const calls = mockProvider(t, [])
  const base = { ...plan, task: 'plan' }
  assert.deepEqual(await run(base, ''), { ok: false, code: 'CONFIG' })
  for (const event of [
    { ...base, task: 'chat' }, { ...base, model: 'other' }, { ...base, title: 'x'.repeat(81) },
    { ...base, scene: 'other' }, { ...base, items: [{ ...suggestion, qty: 0 }] },
    { task: 'inspect', items, image: image.repeat(20000) },
    { task: 'inspect', items, image: 'https://example.org/photo.jpg' },
    { task: 'inspect', items, image, before: 'bad' }
  ]) assert.deepEqual(await run(event, 'fake-test-key'), { ok: false, code: 'INPUT' })
  assert.equal(calls.length, 0)
})

test('模型返回不完整 JSON 时不构造结果', async t => {
  mockProvider(t, '{"rows":')
  assert.deepEqual(await run({ ...plan, task: 'plan' }, 'fake-test-key'), { ok: false, code: 'OUTPUT' })
})

test('上游拒绝时只返回固定错误码', async t => {
  mockProvider(t, 'private', 401)
  assert.deepEqual(await run({ ...plan, task: 'plan' }, 'fake-test-key'), { ok: false, code: 'UPSTREAM' })
})

test('云端超时中断 HTTPS，客户端等待超时可回到手动核对', async t => {
  let destroyed = false
  const delays = []
  t.mock.method(global, 'setTimeout', (callback, delay) => {
    delays.push(delay)
    queueMicrotask(callback)
  })
  t.mock.method(https, 'request', () => {
    const req = new EventEmitter()
    req.end = () => {}
    req.destroy = error => {
      destroyed = true
      req.emit('error', error)
      req.emit('close')
    }
    return req
  })
  assert.deepEqual(await run({ ...plan, task: 'plan' }, 'fake-test-key'), { ok: false, code: 'UPSTREAM' })
  assert.equal(destroyed, true)
  mockWx(t, () => new Promise(() => {}))
  await assert.rejects(ai.plan(plan), /超时/)
  assert.deepEqual(delays, [18000, 25000])
})
