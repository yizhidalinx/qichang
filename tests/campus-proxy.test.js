'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const { createCloudServer } = require('../campus-server/cloud-proxy')

const codeA = 'ABCD123456'
const codeB = 'EFGH789123'
const secret = code => 'private-cloud-session-' + code
const login = code => ({ ok: true, data: { actor: code[0], demo: false }, session: secret(code) })

function barrier() {
  let release
  const promise = new Promise(resolve => { release = resolve })
  return { promise, release }
}

async function setup(t, handler) {
  const calls = []
  const invoke = async arg => {
    calls.push(arg)
    if (handler) return handler(arg)
    if (arg.action === 'pairLogin') return login(arg.payload.code)
    return { ok: true, data: { demo: false, actor: arg.session === secret(codeA) ? 'A' : 'B' } }
  }
  const server = createCloudServer({ invoke, port: 0 })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const port = server.address().port
  const origin = 'http://127.0.0.1:' + port
  function request(method, path, headers, body) {
    return new Promise((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port, method, path, headers, agent: false }, res => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', chunk => { text += chunk })
        res.on('error', reject)
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
      })
      req.on('error', reject)
      req.setTimeout(5000, () => req.destroy(new Error('本机测试超时')))
      req.end(body)
    })
  }
  function browser() {
    let cookie = ''
    async function post(action = 'view', payload = {}, overrides = {}) {
      const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-Qichang': 'campus', ...overrides }
      if (cookie) headers.Cookie = cookie
      const res = await request('POST', '/api/campus', headers, JSON.stringify({ action, payload }))
      const set = res.headers['set-cookie'] && res.headers['set-cookie'][0]
      if (set) cookie = set.split(';')[0]
      assert.doesNotMatch(res.text + JSON.stringify(res.headers), /private-cloud-session-/)
      return { ...res, set, body: JSON.parse(res.text) }
    }
    return { post, cookie: () => cookie }
  }
  return { browser, calls, request, origin }
}

test('本机健康检查与静态资源无需云端，API 只接受本机网页发出的同源 JSON', async t => {
  const { request, browser, calls, origin } = await setup(t)
  const health = await request('GET', '/health')
  assert.deepEqual(JSON.parse(health.text), { ok: true, service: 'qichang-campus', demo: false, cloud: true, transport: 'gateway' })
  const page = await request('GET', '/')
  assert.equal(page.status, 200)
  assert.match(page.headers['content-type'], /text\/html/)
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/)
  assert.equal(page.headers['cache-control'], 'no-store')
  const script = await request('HEAD', '/app.js')
  assert.equal(script.status, 200)
  assert.equal(script.text, '')
  assert.equal((await request('GET', '/server.js')).status, 404)
  assert.equal((await request('GET', '/health', { Host: 'other.invalid' })).status, 403)
  const headers = { 'Content-Type': 'application/json', 'X-Qichang': 'campus' }
  assert.equal((await request('POST', '/api/campus', headers, '{}')).status, 403)
  assert.equal((await request('POST', '/api/campus', { ...headers, Origin: origin }, '{')).status, 400)
  const { post } = browser()
  assert.equal((await post('view', {}, { Origin: 'http://other.invalid' })).status, 403)
  assert.equal((await post('view', {}, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await post('view', {}, { 'X-Qichang': 'mini' })).status, 403)
  assert.equal((await post('view', { text: 'x'.repeat(161 * 1024) })).status, 413)
  assert.equal((await post()).status, 401)
  assert.equal((await post('pairLogin', { code: 'short' })).status, 400)
  for (const action of ['switchActor', 'adminLogin', 'wxLogin', 'pairCode', 'initialize']) {
    assert.equal((await post(action)).status, 403)
  }
  assert.equal(calls.length, 0)
})

test('只转交授权码，浏览器隔离，转发业务时使用各自内存会话，退出只影响当前浏览器', async t => {
  const { browser, calls } = await setup(t)
  const a = browser()
  const b = browser()
  const paired = await a.post('pairLogin', { code: codeA.toLowerCase(), actor: 'admin', session: 'client' })
  assert.equal(paired.status, 200)
  assert.deepEqual(calls[0], { action: 'pairLogin', payload: { code: codeA }, session: '' })
  assert.deepEqual(paired.body, { ok: true, data: { actor: 'A', demo: false } })
  assert.match(paired.set, /HttpOnly/)
  assert.match(paired.set, /SameSite=Strict/)
  assert.match(paired.set, /Path=\/api\//)
  assert.equal((await b.post()).status, 401)
  await b.post('pairLogin', { code: codeB })
  assert.notEqual(a.cookie(), b.cookie())
  const [one, two] = await Promise.all([a.post('signup', { eventId: 'E1' }), b.post('reserve', { bookId: 'B1' })])
  assert.equal(one.body.data.actor, 'A')
  assert.equal(two.body.data.actor, 'B')
  assert.deepEqual(calls.find(c => c.action === 'signup'), { action: 'signup', payload: { eventId: 'E1' }, session: secret(codeA) })
  assert.equal(calls.find(c => c.action === 'reserve').session, secret(codeB))
  const old = a.cookie()
  const logout = await a.post('logout')
  assert.equal(logout.status, 200)
  assert.match(logout.set, /Max-Age=0/)
  assert.equal(calls.at(-1).session, secret(codeA))
  assert.equal((await a.post()).status, 401)
  assert.equal((await browser().post('view', {}, { Cookie: old })).status, 401)
  assert.equal((await b.post()).body.data.actor, 'B')
})

test('相同配对码的并发请求只转发一次，重新配对后旧绑定及未完成的读取全部失效', async t => {
  const startLogin = barrier()
  const finishLogin = barrier()
  const startRead = barrier()
  const finishRead = barrier()
  const { browser, calls } = await setup(t, async ({ action, session, payload }) => {
    if (action === 'pairLogin') {
      if (payload.code === codeA) {
        startLogin.release()
        await finishLogin.promise
      }
      return login(payload.code)
    }
    if (session === secret(codeA)) {
      startRead.release()
      await finishRead.promise
    }
    return { ok: true, data: { actor: session === secret(codeA) ? 'old' : 'new' } }
  })
  const user = browser()
  const first = user.post('pairLogin', { code: codeA })
  await startLogin.promise
  try {
    assert.equal((await browser().post('pairLogin', { code: codeA })).status, 409)
    assert.equal(calls.length, 1)
  } finally { finishLogin.release() }
  assert.equal((await first).status, 200)
  const old = user.cookie()
  const pending = user.post()
  await startRead.promise
  try {
    assert.equal((await user.post('pairLogin', { code: codeB })).status, 200)
    assert.notEqual(old, user.cookie())
  } finally { finishRead.release() }
  const stale = await pending
  assert.equal(stale.status, 401)
  assert.equal(stale.body.data, undefined)
  assert.equal((await user.post()).body.data.actor, 'new')
  assert.equal((await browser().post('view', {}, { Cookie: old })).status, 401)
})

test('云端业务拒绝保留状态码，云端过期后销毁绑定，失败绝不切换到演示数据', async t => {
  const { browser, calls } = await setup(t, ({ action, payload, session }) => {
    if (action === 'pairLogin') return login(payload.code)
    if (action === 'verify') return { ok: false, status: 403, error: '无审核权限' }
    if (action === 'signup') return { ok: false, status: 400, error: '报名已截止' }
    if (action === 'reserve') throw new Error('内部错误 ' + session)
    if (action === 'cancelLoan') return { ok: true, data: { demo: true } }
    return { ok: false, status: 401, error: '登录已过期' }
  })
  const { post } = browser()
  await post('pairLogin', { code: codeA })
  assert.equal((await post('verify')).status, 403)
  const response = await post('signup')
  assert.equal(response.status, 400)
  assert.equal(response.body.error, '报名已截止')
  assert.equal((await post('reserve')).status, 502)
  assert.equal((await post('cancelLoan')).status, 502)
  const expired = await post()
  assert.equal(expired.status, 401)
  assert.match(expired.set, /Max-Age=0/)
  const n = calls.length
  assert.equal((await post()).status, 401)
  assert.equal(calls.length, n)
})

test('配对必须收到会话，云端退出失败仍移除本机凭据，异常详情不会回传', async t => {
  const { browser } = await setup(t, ({ action, payload, session }) => {
    if (action === 'pairLogin' && payload.code === codeA) return { ok: true, data: {} }
    if (action === 'pairLogin') return { ...login(codeB), data: { actor: 'B', session: secret(codeB) } }
    throw new Error(session)
  })
  const { post } = browser()
  assert.equal((await post('pairLogin', { code: codeA })).status, 502)
  assert.equal((await post()).status, 401)
  const paired = await post('pairLogin', { code: codeB })
  assert.deepEqual(paired.body.data, { actor: 'B' })
  const logout = await post('logout')
  assert.equal(logout.status, 502)
  assert.match(logout.set, /Max-Age=0/)
  assert.equal((await post()).status, 401)
})

test('本机绑定满八小时过期，不再把过期请求发往云端', async t => {
  const now = Date.UTC(2026, 11, 19, 4)
  t.mock.timers.enable({ apis: ['Date'], now })
  const { browser, calls } = await setup(t)
  const { post } = browser()
  await post('pairLogin', { code: codeA })
  t.mock.timers.setTime(now + 8 * 3600000 - 1)
  assert.equal((await post()).status, 200)
  t.mock.timers.setTime(now + 8 * 3600000)
  assert.equal((await post()).status, 401)
  assert.equal(calls.length, 2)
})

test('错误和意外嵌套字段中夹带的云端会话均不回传', async t => {
  const { browser } = await setup(t, ({ action, payload, session }) => {
    if (action === 'pairLogin') return login(payload.code)
    if (action === 'signup') return { ok: false, status: 400, error: '内部提示 ' + session }
    return { ok: true, data: { events: [{ description: '内部字段 ' + session }] } }
  })
  const { post } = browser()
  await post('pairLogin', { code: codeA })
  assert.equal((await post('signup')).status, 502)
  assert.equal((await post()).status, 502)
})
