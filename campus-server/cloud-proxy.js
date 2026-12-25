'use strict'

const http = require('node:http')
const fs = require('node:fs/promises')
const path = require('node:path')
const { randomBytes } = require('node:crypto')

const root = path.join(__dirname, 'public')
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'
}
const allowed = new Set([
  'pairLogin', 'view', 'logout', 'profile', 'verify', 'applyClub', 'verifyClub',
  'createEvent', 'closeEvent', 'signup', 'cancelSignup', 'reviewSignup', 'checkin', 'feedback',
  'createBook', 'toggleBook', 'reserve', 'cancelLoan', 'checkout', 'renew', 'returnBook',
  'assignClass', 'publishSchedule', 'withdrawSchedule'
])
const maxBody = 160 * 1024
const lifetime = 8 * 3600

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function validateOrigin(req, port) {
  const local = address => address === '127.0.0.1' || address === '::ffff:127.0.0.1'
  const bound = req.socket.localPort
  const host = '127.0.0.1' + (bound === 80 ? '' : ':' + bound)
  if (!local(req.socket.remoteAddress) || !local(req.socket.localAddress) ||
      (port && Number(port) !== bound) || req.headers.host !== host) {
    throw new RequestError(403, '仅支持本机校园后台')
  }
  if ((req.method === 'POST' || req.headers.origin !== undefined) && req.headers.origin !== 'http://' + host) {
    throw new RequestError(403, '请在本机后台页面操作')
  }
}

async function readBody(req) {
  if (req.headers['x-qichang'] !== 'campus') throw new RequestError(403, '无效的客户端')
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*utf-8)?$/i.test(req.headers['content-type'] || '')) {
    throw new RequestError(415, '请使用 JSON 请求')
  }
  let size = 0
  const parts = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBody) throw new RequestError(413, '提交内容过大，请缩小海报')
    parts.push(chunk)
  }
  let body
  try { body = JSON.parse(Buffer.concat(parts).toString('utf8')) } catch {}
  if (!body || typeof body.action !== 'string' || !body.payload ||
      typeof body.payload !== 'object' || Array.isArray(body.payload)) {
    throw new RequestError(400, '请求格式有误')
  }
  if (!allowed.has(body.action)) throw new RequestError(403, '该操作不适用于云端后台')
  return body
}

async function serveFile(res, pathname, head) {
  const name = pathname === '/' ? 'index.html' : pathname.slice(1)
  const type = mime[path.extname(name)]
  if (!type || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) throw new RequestError(404, '资源不存在')
  const file = path.join(root, name)
  const info = await fs.lstat(file).catch(() => null)
  if (!info || !info.isFile()) throw new RequestError(404, '资源不存在')
  const contents = head ? undefined : await fs.readFile(file)
  res.setHeader('Content-Type', type)
  res.setHeader('Content-Length', info.size)
  res.end(contents)
}

function cookie(res, key) {
  res.setHeader('Set-Cookie', 'qc_cloud=' + key + '; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=' + (key ? lifetime : 0))
}

function mentionsCredential(text, credentials) {
  return typeof text === 'string' && credentials.some(value =>
    text === value || (value.length >= 8 && text.includes(value)))
}

async function callCloud(invoke, request) {
  let timer
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error()), 30000)
    })
    return await Promise.race([invoke(request), timeout])
  } catch {
    throw new RequestError(502, '云端服务暂时不可用，请检查连接后重试')
  } finally {
    clearTimeout(timer)
  }
}

function createCloudServer({ invoke, port, cli=false } = {}) {
  if (typeof invoke !== 'function') throw new TypeError('请提供云端调用函数')
  // Browser keys and cloud sessions are distinct. Neither is persisted locally.
  const sessions = new Map()
  const pairing = new Set()
  const expired = () => new RequestError(401, '请使用小程序重新授权')

  async function api(req, res) {
    const { action, payload } = await readBody(req)
    const now = Date.now()
    for (const [key, binding] of sessions) if (binding.until <= now) sessions.delete(key)
    const key = ((req.headers.cookie || '').match(/(?:^|;\s*)qc_cloud=([a-f0-9]{64})(?:;|$)/) || [])[1]
    const binding = sessions.get(key)
    const login = action === 'pairLogin'
    let code
    if (login) {
      code = typeof payload.code === 'string' ? payload.code.trim().toUpperCase() : ''
      if (!/^[A-Z0-9]{10}$/.test(code)) throw new RequestError(400, '请输入 10 位授权码')
      if (pairing.has(code)) throw new RequestError(409, '该授权码正在验证')
      pairing.add(code)
    } else if (!binding) {
      if (key) cookie(res, '')
      throw expired()
    }
    function revoke() {
      sessions.delete(key)
      cookie(res, '')
    }
    // Revoke locally before awaiting the network, including when logout fails.
    if (action === 'logout') revoke()
    const session = login ? '' : binding.session
    let result
    try {
      result = await callCloud(invoke, {
        action, session, payload: login ? { code } : ['view', 'logout'].includes(action) ? {} : payload
      })
    } finally {
      if (login) pairing.delete(code)
    }
    // Never deliver an in-flight result after logout or replacement of its binding.
    if (binding && action !== 'logout' && sessions.get(key) !== binding) throw expired()
    if (binding && action !== 'logout' && binding.until <= Date.now()) {
      revoke()
      throw expired()
    }
    const credentials = [session, result && result.session].filter(s => typeof s === 'string' && s.length)
    if (!result || result.ok !== true) {
      if (result && result.status === 401) {
        if (binding && action !== 'logout') revoke()
        throw expired()
      }
      const status = result && result.status
      if (Number.isInteger(status) && status >= 400 && status < 500 &&
          typeof result.error === 'string' && result.error && !mentionsCredential(result.error, credentials)) {
        throw new RequestError(status, result.error)
      }
      throw new RequestError(502, '云端服务响应异常，请稍后重试')
    }
    if (action === 'logout') return res.end(JSON.stringify({ ok: true, data: {} }))
    const data = result.data
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.demo === true) {
      throw new RequestError(502, '云端校园数据异常')
    }
    // Only the view belongs to the browser. Omit transport credentials even if
    // an adapter accidentally repeats them inside its response data.
    const reply = JSON.stringify({ ok: true, data }, (field, value) => {
      if (field === 'session' || field === 'token') return undefined
      if (mentionsCredential(field, credentials) || mentionsCredential(value, credentials)) {
        throw new RequestError(502, '云端校园数据异常')
      }
      return value
    })
    if (login) {
      if (typeof result.session !== 'string' || !result.session.trim()) {
        throw new RequestError(502, '云端未返回登录凭据')
      }
      const next = randomBytes(32).toString('hex')
      sessions.delete(key)
      sessions.set(next, { session: result.session, until: Date.now() + lifetime * 1000 })
      cookie(res, next)
    }
    res.end(reply)
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    try {
      validateOrigin(req, port)
      const pathname = req.url.split('?')[0]
      if (pathname === '/api/campus' && req.method === 'POST') return await api(req, res)
      if (pathname === '/health' && req.method === 'GET') {
        return res.end(JSON.stringify({ ok: true, service: 'qichang-campus', demo: false, cloud: true, transport:cli?'cli':'gateway' }))
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw new RequestError(405, '不支持该请求')
      if (!pathname.startsWith('/')) throw new RequestError(404, '资源不存在')
      await serveFile(res, pathname, req.method === 'HEAD')
    } catch (error) {
      const known = error instanceof RequestError
      res.statusCode = known ? error.status : 500
      res.end(JSON.stringify({ ok: false, error: known ? error.message : '后台服务异常，请稍后重试' }))
    }
  })
  server.on('close', () => sessions.clear())
  return server
}

module.exports = { createCloudServer }
