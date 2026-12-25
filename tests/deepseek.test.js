'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const https = require('node:https')
const speech = require('../cloudfunctions/qichangAI/speech')
const { handle } = require('../cloudfunctions/qichangAI/copilot')

const env = {
  QICHANG_APPID: 'test-app', DEEPSEEK_API_KEY: 'synthetic-deepseek-test-key',
  QICHANG_AI_BASE_URL: 'https://other.invalid/v1', QICHANG_AI_KEY: 'other-key',
  QICHANG_AI_TEXT_MODEL: 'other-model'
}
const provider = 'DeepSeek'
const ready = { provider, task: 'ready' }
const source = { id: 'A1', title: '社团活动', text: '活动在图书馆举办' }
const ask = { provider, task: 'ask', question: '在哪里举办？', sources: [source] }
const answer = { text: '图书馆', sources: [source.id] }
const plan = { provider, task: 'plan', scene: 'campus', title: '社团活动', context: '', items: [] }
const item = { id: 'A', name: '话筒', qty: 2 }
const jpeg = Buffer.from('ffd8ff' + '00'.repeat(20) + 'ffd9', 'hex').toString('base64')
const inspect = { provider, task: 'inspect', image: jpeg, items: [item] }

function runtime(id) {
  return { environment: { WX_APPID: env.QICHANG_APPID, WX_OPENID: 'test-user-' + id } }
}
function chat(value, finish = 'stop') {
  const content = typeof value === 'string' ? value : JSON.stringify(value)
  return { choices: [{ finish_reason: finish, message: { content } }] }
}
function upstream(t, response) {
  const server = { status: 200, response, calls: [] }
  t.mock.method(https, 'request', (options, reply) => {
    const req = new EventEmitter()
    req.end = body => {
      const call = { options, body }
      server.calls.push(call)
      const res = new EventEmitter()
      res.statusCode = server.status
      res.destroy = () => { call.destroyed = true }
      reply(res)
      if (!call.destroyed) {
        res.emit('data', Buffer.from(JSON.stringify(server.response)))
        res.emit('end')
      }
      req.emit('close')
    }
    return req
  })
  return server
}
function checkRequest({ options, body }, path = '/chat/completions') {
  assert.equal(options.hostname, 'api.deepseek.com')
  assert.equal(options.port, 443)
  assert.equal(options.method, 'POST')
  assert.equal(options.path, path)
  assert.equal(options.headers.Authorization, 'Bearer ' + env.DEEPSEEK_API_KEY)
  assert.equal(options.headers['Content-Length'], body.length)
  assert.doesNotMatch(body.toString(), /synthetic-deepseek|test-user-|other-key|other.invalid|private/)
}

test('图标形象不能作为实物数量的依据，邀请成稿不要求附带操作建议', async t => {
  const server = upstream(t)
  server.response = chat({ rows: [{id:item.id, visibleCount:1, clear:true, confidence:0.99, evidence:'橙色图标中可见一个背包'}] })
  const result = await handle(inspect, runtime(t.name), env)
  assert.equal(result.rows[0].visibleCount, null)
  assert.equal(result.rows[0].verified, false)
  server.response = chat({ text: '相约读书会，分享一本好书！', sources: [] })
  const draft = await handle({provider, task:'draft', question:'写一个邀请', sources:[]}, runtime(t.name), env)
  assert.equal(draft.ok, true)
  const instruction = JSON.parse(server.calls[1].body).messages[0].content
  assert.match(instruction,/只包含用户可直接复制的成稿/)
  assert.doesNotMatch(instruction,/再给可行的下一步/)
})

test('DeepSeek 身份来自本次微信上下文，ready 只检查配置且不外发', async t => {
  const server = upstream(t)
  const caller = runtime(t.name)
  for (const event of [ready, ask, plan, inspect]) {
    for (const who of [null, {}, { environment: { ...caller.environment, WX_OPENID: ' ' } },
      { environment: { ...caller.environment, WX_APPID: 'different' } }]) {
      assert.deepEqual(await handle({ ...event, ...caller.environment }, who, env), { ok: false, code: 'AUTH' })
    }
  }
  assert.deepEqual(await handle(ready, { environ: caller.environment }, env),
    { ok: true, configured: true, provider, model: 'deepseek-flash' })
  for (const key of [undefined, '', 'short', 'x'.repeat(257), 'invalid key with spaces']) {
    assert.deepEqual(await handle(ready, caller, { ...env, DEEPSEEK_API_KEY: key }), { ok: false, code: 'CONFIG' })
  }
  for (const value of [undefined, 'other']) {
    assert.deepEqual(await handle({ ...ask, provider: value }, caller, env), { ok: false, code: 'CONFIG' })
  }
  assert.deepEqual(await handle({ provider, task: 'unknown' }, caller, env), { ok: false, code: 'INPUT' })
  assert.equal(server.calls.length, 0)
})

test('DeepSeek 问答、草稿、图片、清单和双图核验使用固定主机与各自预算，只返回约定字段', async t => {
  const server = upstream(t)
  const suggestion = { name: '电池', qty: 2, role: 'supply', group: '电源' }
  const row = { id: item.id, visibleCount: 1, evidence: '可见一支话筒' }
  const draft = { text: '招募志愿者', sources: [] }
  const png = Buffer.alloc(300 * 1024)
  png.write('89504e470d0a1a0a', 0, 'hex')
  const media = png.toString('base64')
  const cases = [
    [{ ...ask, sources: [{ ...source, extra: 'private' }] }, { ...answer, action: 'join' }, answer, 1250],
    [{ provider, task: 'draft', question: '写一则招募启事', sources: [] }, draft, draft, 1550],
    [{ provider, task: 'image', media }, ' 招新海报 ', { text: '招新海报', sources: [] }, 1150],
    [{ ...plan, items: [{ ...item, loans: 'private' }] }, { rows: [{ ...suggestion, checked: true }] },
      { rows: [suggestion] }, 1200],
    [{ ...inspect, before: media }, { rows: [{ ...row, confidence: 0.95, clear: true }] },
      { rows: [{ ...row, verified: true }] }, 3200]
  ]
  for (const [event, response, result, limit] of cases) {
    server.response = chat(response)
    assert.deepEqual(await handle({ ...event, openid: 'private', max_tokens: 99999 }, runtime(t.name), env),
      { ok: true, ...result })
    const call = server.calls.at(-1)
    checkRequest(call)
    assert.equal(call.options.headers['Content-Type'], 'application/json')
    const body = JSON.parse(call.body)
    assert.equal(body.model, 'deepseek-flash')
    assert.equal(body.stream, false)
    assert.equal(body.max_tokens, limit)
    assert.deepEqual(body.thinking, { type: 'disabled' })
    assert.deepEqual(body.response_format, event.task === 'image' ? undefined : { type: 'json_object' })
    assert.deepEqual(body.messages.map(message => message.role), ['system', 'user'])
    const content = body.messages[1].content
    if (event.task === 'ask') assert.deepEqual(JSON.parse(content), { question: ask.question, sources: [source] })
    if (event.task === 'plan') assert.deepEqual(JSON.parse(content).items, [{ name: item.name, qty: item.qty }])
    if (event.task === 'image') assert.equal(content[1].image_url.url, 'data:image/png;base64,' + media)
    if (event.task === 'inspect') {
      assert.equal(content[1].image_url.url, 'data:image/png;base64,' + media)
      assert.equal(content[3].image_url.url, 'data:image/jpeg;base64,' + jpeg)
      assert.doesNotMatch(content[2].text, /qty/)
    }
  }
  assert.equal(server.calls.length, cases.length)
})

test('DeepSeek 拒绝覆盖端点、疑似凭据、非法资料和超限媒体，均不外发', async t => {
  const server = upstream(t)
  const large = Buffer.alloc(300 * 1024 + 1)
  large.write('ffd8ff', 0, 'hex')
  const media = large.toString('base64')
  for (const event of [
    { ...ask, url: 'https://other.invalid' }, { ...ask, headers: {} }, { ...plan, model: 'other' },
    { ...ask, question: 'Bearer ' + 'x'.repeat(20) }, { ...ask, sources: [{ ...source, text: 'sk-' + 'x'.repeat(16) }] },
    { ...ask, sources: [] }, { ...inspect, image: media }, { ...inspect, before: 'https://other.invalid' },
    { provider, task: 'image', media }, { provider, task: 'image', media: jpeg + '!' },
    { provider, task: 'voice', media }, { provider, task: 'voice', media: jpeg }
  ]) assert.deepEqual(await handle(event, runtime(t.name), env), { ok: false, code: 'INPUT' })
  assert.equal(server.calls.length, 0)
})

test('DeepSeek 丢弃异常输出和伪造引用，低置信度物品留待复核', async t => {
  const server = upstream(t)
  for (const [event, response] of [
    [ask, chat({ ...answer, sources: ['unknown'] })], [ask, chat(answer, 'length')], [ask, chat('broken')],
    [plan, chat({ rows: [] })], [inspect, chat({ rows: null })], [{ provider, task: 'image', media: jpeg }, chat(' ')]
  ]) {
    server.response = response
    assert.deepEqual(await handle(event, runtime(t.name), env), { ok: false, code: 'OUTPUT' })
  }
  server.response = chat({ rows: [{ id: item.id, visibleCount: 2, clear: true, confidence: 0.84, evidence: '桌面' }] })
  const result = await handle(inspect, runtime(t.name), env)
  assert.equal(result.ok, true)
  assert.equal(result.rows[0].verified, false)
  assert.equal(result.rows[0].visibleCount, null)
})

test('DeepSeek 问答与清单将 HTTP 错误映射到公开错误码，不重试、跳转或透传详情', async t => {
  const server = upstream(t)
  const cases = [[401, 'PROVIDER_AUTH'], [403, 'PROVIDER_AUTH'], [402, 'BALANCE'], [408, 'TIMEOUT'],
    [429, 'BUSY'], [504, 'TIMEOUT'], [302, 'UPSTREAM'], [500, 'UPSTREAM']]
  for (const event of [ask, plan]) {
    const caller = runtime(t.name + event.task)
    server.response = { error: 'private' }
    for (const [status, code] of cases) {
      server.status = status
      assert.deepEqual(await handle(event, caller, env), { ok: false, code })
    }
    server.status = 200
    server.response = { detail: 'x'.repeat(128 * 1024) }
    assert.deepEqual(await handle(event, caller, env), { ok: false, code: 'UPSTREAM' })
  }
  assert.equal(server.calls.length, (cases.length + 1) * 2)
  assert.ok(server.calls.every(call => call.destroyed))
})

test('DeepSeek 本地请求超时中断连接并返回 TIMEOUT', async t => {
  const delays = []
  t.mock.method(global, 'setTimeout', (expire, delay) => {
    delays.push(delay)
    queueMicrotask(expire)
  })
  const request = t.mock.method(https, 'request', () => {
    const req = new EventEmitter()
    req.end = () => {}
    req.destroy = error => { req.emit('error', error); req.emit('close') }
    return req
  })
  for (const event of [ask, plan]) {
    assert.deepEqual(await handle(event, runtime(t.name), env), { ok: false, code: 'TIMEOUT' })
  }
  assert.deepEqual(delays, [18000, 18000])
  assert.equal(request.mock.callCount(), 2)
})

test('DeepSeek 问答与清单共用每人限额，ready 不计入，窗口到期可再调用', async t => {
  const server = upstream(t, chat(answer))
  let now = 100000
  t.mock.method(Date, 'now', () => now)
  const caller = runtime(t.name)
  assert.equal((await handle(ready, caller, env)).ok, true)
  for (let i = 0; i < 12; i++) assert.equal((await handle(ask, caller, env)).ok, true)
  assert.deepEqual(await handle(plan, caller, env), { ok: false, code: 'BUSY' })
  assert.equal((await handle(ask, runtime('peer'), env)).ok, true)
  now += 60000
  assert.equal((await handle(ask, caller, env)).ok, true)
  assert.equal(server.calls.length, 14)
})

test('DeepSeek 语音只向 ASR 发送解码后的 WAV，响应只保留转写文字', async t => {
  const clip = Buffer.from('fffb90' + '01'.repeat(20), 'hex')
  const audio = speech.wav(new Float32Array(8000), 8000)
  const decode = t.mock.method(speech, 'decode', async () => audio)
  // deepseek 解构导入 decode，单独加载两个模块以隔离可选的 MP3 解码器。
  const paths = ['copilot', 'deepseek'].map(name => require.resolve('../cloudfunctions/qichangAI/' + name))
  const saved = paths.map(path => require.cache[path])
  t.after(() => paths.forEach((path, i) => { require.cache[path] = saved[i] }))
  for (const path of paths) delete require.cache[path]
  const voice = require(paths[0]).handle
  const server = upstream(t, { text: ' 今天有哪些活动 ', extra: 'private' })
  const event = { provider, task: 'voice', media: clip.toString('base64') }
  assert.deepEqual(await voice(event, runtime(t.name), env), { ok: true, text: '今天有哪些活动', sources: [] })
  assert.deepEqual(decode.mock.calls[0].arguments[0], clip)
  assert.equal(server.calls.length, 1)
  checkRequest(server.calls[0], '/v1/tools/asr')
  const { options, body } = server.calls[0]
  const [mime, boundary] = options.headers['Content-Type'].split('; boundary=')
  assert.equal(mime, 'multipart/form-data')
  assert.ok(boundary)
  assert.deepEqual(body, Buffer.concat([
    Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="voice.wav"\r\nContent-Type: audio/wav\r\n\r\n'),
    audio, Buffer.from('\r\n--' + boundary + '--\r\n')
  ]))
  server.response = { text: ' ' }
  assert.deepEqual(await voice(event, runtime(t.name), env), { ok: false, code: 'OUTPUT' })
  decode.mock.mockImplementationOnce(async () => { throw Error('decode') })
  assert.deepEqual(await voice(event, runtime(t.name), env), { ok: false, code: 'INPUT' })
  assert.equal(server.calls.length, 2)
})

test('WAV 生成单声道 16 位小端 PCM，长度、采样率和截幅正确', () => {
  const pcm = new Float32Array(2800)
  pcm.set([-2, -1, -0.5, 0, 0.5, 1, 2])
  const audio = speech.wav(pcm, 8000)
  assert.equal(audio.length, 44 + pcm.length * 2)
  assert.equal(audio.toString('ascii', 0, 4), 'RIFF')
  assert.equal(audio.readUInt32LE(4), audio.length - 8)
  assert.equal(audio.toString('ascii', 8, 16), 'WAVEfmt ')
  assert.equal(audio.readUInt32LE(16), 16)
  assert.equal(audio.readUInt16LE(20), 1)
  assert.equal(audio.readUInt16LE(22), 1)
  assert.equal(audio.readUInt32LE(24), 8000)
  assert.equal(audio.readUInt32LE(28), 16000)
  assert.equal(audio.readUInt16LE(32), 2)
  assert.equal(audio.readUInt16LE(34), 16)
  assert.equal(audio.toString('ascii', 36, 40), 'data')
  assert.equal(audio.readUInt32LE(40), pcm.length * 2)
  assert.deepEqual(Array.from({ length: 7 }, (_, i) => audio.readInt16LE(44 + 2 * i)),
    [-32768, -32768, -16384, 0, 16384, 32767, 32767])
})

test('音频入口限制 MP3 体积和格式，WAV 限制时长、采样率、数据类型与非有限样本', async () => {
  for (const length of [15, 300 * 1024 + 1]) {
    const clip = Buffer.alloc(length)
    clip.write('ID3')
    await assert.rejects(speech.decode(clip), /mp3/)
  }
  await assert.rejects(speech.decode(Buffer.alloc(16)), /mp3/)
  const rate = 16000
  assert.equal(speech.wav(new Float32Array(rate * 31), rate).length, 44 + rate * 31 * 2)
  for (const pcm of [new Float32Array(rate * 0.35 - 1), new Float32Array(rate * 31 + 1), new Int16Array(rate)]) {
    assert.throws(() => speech.wav(pcm, rate), /audio/)
  }
  assert.throws(() => speech.wav(new Float32Array(rate), 12000), /audio/)
  for (const invalid of [NaN, Infinity, -Infinity]) {
    const pcm = new Float32Array(rate)
    pcm[rate - 1] = invalid
    assert.throws(() => speech.wav(pcm, rate), /samples/)
  }
})
