'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const engine = require('../miniprogram/core/campus-engine')
const { create, wxIdentity } = require('../cloudfunctions/qichangCampus/service')

// This fixture imports the service logic directly. It never loads the cloud SDK,
// the deployed function entry point, environment variables or deployment files.
const START = Date.UTC(2026, 11, 19, 4)
const DAY = 86400000
const proof = 'synthetic-owner-proof-for-function-tests'
function configuration() {
  return {
    appid: 'wx0123456789abcdef', env: 'test-campus-memory',
    secret: crypto.randomBytes(32).toString('hex'),
    ownerDigest: crypto.createHash('sha256').update(proof).digest('hex'),
    claimBefore: START + DAY
  }
}

function ok(response) {
  assert.equal(response.ok, true, response.error)
  return response.data
}
function denied(response, status) {
  assert.equal(response.ok, false)
  assert.equal(response.status, status)
  assert.equal(typeof response.error, 'string')
  assert.equal(response.data, undefined)
  assert.equal(response.session, undefined)
}

function fixture() {
  let now = START
  let row = null
  const config = configuration()
  const store = {
    conflicts: 0,
    async read() { return row && { ...row } },
    async commit(revision, next) {
      // Compare and swap, matching the cloud adapter's revision precondition.
      if ((row ? row.revision : 0) !== revision) {
        this.conflicts++
        return false
      }
      row = { ...next }
      return true
    }
  }
  const make = () => create({ engine, store, config, now: () => now })
  const handle = make()
  const id = name => wxIdentity({
    environment: { WX_APPID: config.appid, WX_OPENID: 'synthetic-openid-' + name }
  }, config.appid)
  const mini = (who, action = 'view', payload = {}) => handle({ client: 'mini', action, payload }, id(who))
  const web = (session, action = 'view', payload = {}) => handle({ client: 'web', action, payload, session }, '')
  const bind = (who = 'owner') => mini(who, 'setupOwner', { proof })
  async function pair(who = 'owner') {
    const { pairCode } = ok(await mini(who, 'pairCode'))
    const response = await web('', 'pairLogin', { code: pairCode })
    ok(response)
    assert.match(response.session, /^[a-f0-9]{64}$/)
    return response.session
  }
  async function approve(who, session) {
    const me = ok(await mini(who, 'profile', {
      school: '测试大学', name: '测试同学' + who, number: 'TEST-' + who
    })).me
    ok(await web(session, 'verify', { userId: me.id, approve: true, applicationRevision: me.profileRevision }))
    return me.id
  }
  return {
    config, store, make, handle, id, mini, web, bind, pair, approve,
    time: value => { now = value },
    row: () => row && { ...row },
    replace: value => { row = value }
  }
}

const activity = {
  title: '云端读书活动', category: '公益', place: '校园阅览室',
  deadline: START + DAY, start: START + DAY, end: START + DAY + 7200000,
  review: true, capacity: 1, description: '模拟活动'
}
test('模拟校园和文旅协作跨微信同步，配对电脑仅获运营汇总，客户端不能自开月卡', async () => {
  const f = fixture()
  ok(await f.bind())
  let consoleId = await f.pair()
  for (const id of ['one','two']) await f.approve(id, consoleId)
  const hosted = ok(await f.web(consoleId, 'createEvent', { ...activity, capacity: 3, review: false }))
  const eventId = hosted.events[0].id
  const student = (name, action, data) => f.mini(name, action, data).then(ok)
  const admin = (action, data) => f.web(consoleId, action, data).then(ok)
  const join = async (name, channel) => {
    await student(name,'opsVisit',{eventId,channel})
    const v = await student(name,'signup',{eventId})
    return v.signups[0]
  }
  const a = await join('one','assistant')
  const b = await join('two','team')
  const team = (await student('one','teamCreate',{eventId,signupId:a.id})).teams[0]
  await student('two','teamJoin',{eventId,signupId:b.id,invite:team.invite})
  assert.equal((await student('one')).teams[0].total,2)
  assert.equal((await student('two')).teams[0].invite,'')
  assert.equal((await f.mini('one','passStart',{lastId:'',rehearsal:true})).ok,false)
  denied(await f.web(consoleId,'teamCreate',{eventId}),403)
  f.time(activity.start)
  denied(await f.web(consoleId,'view'),401)
  consoleId = await f.pair()
  await Promise.all([a,b].map(row=>admin('checkin',{eventId,code:row.code})))
  const v = await student('one')
  assert.deepEqual([v.teams[0].checked,v.membership.score,v.membership.multiplier],[2,20,1])
  assert.equal((await student('two')).membership.score,20)
  const t = (await student('owner','tripCreate',{routeId:'culture',meet:'museum'})).trips[0]
  await student('one','tripJoin',{routeId:'culture',invite:t.invite})
  const p = {routeId:'culture',tripId:t.id}
  for(const stop of ['museum','market','wall'])await student('owner','tripMark',{...p,stop,arrived:true})
  const privateText='个人复盘测试文字'
  const owner=await student('owner','tripReview',{...p,note:privateText})
  assert.equal(owner.membership.score,10)
  assert.equal((await student('one')).trips[0].review,'')
  await student('owner','opsFollow',{routeId:'culture',follow:true})
  const desk=await admin()
  for(const field of ['teams','trips','membership'])assert.equal(desk[field],undefined)
  assert.deepEqual(Object.keys(desk.ops),['stats'])
  assert.equal(JSON.stringify(desk).includes(privateText),false)
  for(const via of ['assistant','team'])assert.equal(desk.ops.stats.channels.find(c=>c.channel===via).checked,1)
})
const book = {
  title: '联调图书', author: '示范作者', isbn: '', location: '图书馆',
  total: 1, days: 7, description: '模拟借阅', source: 'library'
}

test('管理员作为参与者时，配对网页仍收不到他的签到码及取书码', async () => {
  const f = fixture()
  ok(await f.bind())
  const session = await f.pair()
  const eventId = ok(await f.web(session,'createEvent',{...activity,review:false})).events[0].id
  const bookId = ok(await f.web(session,'createBook',book)).books[0].id
  ok(await f.mini('owner','signup',{eventId}))
  const own = ok(await f.mini('owner','reserve',{bookId}))
  const desk = ok(await f.web(session))
  for (const field of ['signups','loans']) {
    assert.match(own[field][0].code,/^[A-Z0-9]{10}$/)
    assert.equal(desk[field][0].code,'')
    assert.ok(!JSON.stringify(desk).includes(own[field][0].code))
  }
  ok(await f.web(session,'checkin',{eventId,code:own.signups[0].code}))
  assert.equal(ok(await f.mini('owner')).membership.score,20)
})

test('微信身份只来自本次上下文，跨应用和缺失身份拒绝，业务参数不能指定管理员', async () => {
  const f = fixture()
  const wx = { WX_APPID: f.config.appid, WX_OPENID: 'synthetic-openid-A' }
  assert.equal(wxIdentity({ environ: wx }, f.config.appid), f.id('A'))
  assert.equal(wxIdentity({ environment: wx }, 'another-app'), '')
  assert.equal(wxIdentity({ environment: {} }, f.config.appid), '')
  assert.notEqual(f.id('A'), f.id('B'))
  assert.doesNotMatch(f.id('A'), /synthetic-openid/)
  denied(await f.handle({ action: 'view', actor: 'admin', wxid: f.id('owner'), ...wx }, ''), 401)
  const initial = ok(await f.mini('A'))
  assert.equal(initial.needsSetup, true)
  assert.equal(initial.revision, 0)
  assert.equal(initial.me.status, 'none')
  assert.deepEqual(initial.events, [])
  assert.equal(f.row(), null)
  denied(await f.mini('A', 'profile', {}), 409)
  denied(await f.mini('A', 'switchActor', { actor: 'admin' }), 403)
  denied(await f.mini('A', 'pairLogin', { code: 'ABC1234567' }), 403)
  denied(await f.web('', 'setupOwner', { proof }), 403)
  ok(await f.bind())
  denied(await f.mini('A', 'pairCode', { actor: 'admin' }), 403)
  assert.equal(ok(await f.mini('A')).me.role, 'student')
})

test('管理员初始化凭证错误或过期不写库，两个同时绑定请求只有一个成为管理员', async () => {
  const f = fixture()
  denied(await f.mini('A', 'setupOwner', { proof: 'incorrect-test-proof' }), 403)
  f.time(f.config.claimBefore + 1)
  denied(await f.bind('A'), 403)
  assert.equal(f.row(), null)
  f.time(START)
  const replies = await Promise.all([f.bind('A'), f.bind('B')])
  const won = replies.findIndex(r => r.ok)
  assert.notEqual(won, -1)
  assert.equal(ok(replies[won]).actor, 'admin')
  assert.equal(ok(replies[won]).revision, 1)
  denied(replies[1 - won], 409)
  assert.ok(f.store.conflicts > 0)
  assert.equal(ok(await f.mini(['A', 'B'][1 - won])).me.status, 'none')
  denied(await f.bind('C'), 409)
  assert.equal(f.row().revision, 1)
  assert.deepEqual(Object.keys(f.row()).sort(), ['blob', 'revision'])
  assert.ok(!f.row().blob.includes(proof))
})

test('配对码换发使旧码失效，同码并发只成功一次。仅管理身份可取码，网页不能发起学生端操作', async () => {
  const f = fixture()
  ok(await f.bind())
  denied(await f.web(''), 401)
  denied(await f.web('0'.repeat(64)), 401)
  denied(await f.mini('A', 'pairCode'), 403)
  const old = ok(await f.mini('owner', 'pairCode'))
  const fresh = ok(await f.mini('owner', 'pairCode'))
  assert.match(fresh.pairCode, /^[A-Z0-9]{10}$/)
  assert.equal(fresh.pairExpiresAt, START + 120000)
  denied(await f.web('', 'pairLogin', { code: old.pairCode }), 401)
  const use = () => f.web('', 'pairLogin', { code: fresh.pairCode })
  const attempts = await Promise.all([use(), use()])
  assert.equal(attempts.filter(r => r.ok).length, 1)
  denied(attempts.find(r => !r.ok), 401)
  const result = attempts.find(r => r.ok)
  const session = result.session
  assert.match(session, /^[a-f0-9]{64}$/)
  assert.ok(!JSON.stringify(ok(result)).includes(session))
  assert.equal(ok(await f.web(session)).actor, 'admin')
  assert.equal(ok(await f.web(session)).pairCode, undefined)
  denied(await use(), 401)
  for (const action of ['adminLogin', 'switchActor', 'pairCode', 'signup', 'profile', 'reserve', 'renew']) {
    denied(await f.web(session, action), 403)
  }
  await f.approve('A', session)
  denied(await f.mini('A', 'pairCode'), 403)
  const next = await f.pair()
  denied(await f.web(session), 401)
  ok(await f.web(next, 'logout'))
  denied(await f.web(next), 401)
})

test('配对码满两分钟和管理会话满八小时准时失效，换服务实例后仍能读取同一份有效状态', async () => {
  const f = fixture()
  ok(await f.bind())
  const { pairCode, pairExpiresAt } = ok(await f.mini('owner', 'pairCode'))
  f.time(pairExpiresAt)
  denied(await f.web('', 'pairLogin', { code: pairCode }), 401)
  const session = await f.pair()
  const end = pairExpiresAt + 8 * 3600000
  f.time(end - 1)
  const reopened = f.make()
  const v = ok(await reopened({ client: 'web', action: 'view', session }, ''))
  assert.equal(v.me.role, 'admin')
  assert.equal(v.demo, false)
  assert.equal(v.mode, 'cloud')
  f.time(end)
  denied(await f.web(session), 401)
  assert.equal(ok(await f.mini('owner')).me.role, 'admin')
})

test('跨端认证、社团审核、活动报名、票码签到与反馈完整闭环，隔离其他管理者和无关学生', async () => {
  const f = fixture()
  ok(await f.bind())
  const admin = await f.pair()
  const orgId = await f.approve('Org', admin)
  await f.approve('A', admin)
  const application = ok(await f.mini('Org', 'applyClub', { club: '读书社' })).me
  denied(await f.mini('Org', 'pairCode'), 403)
  ok(await f.web(admin, 'verifyClub', { userId: orgId, approve: true, applicationRevision: application.clubRevision }))
  const org = await f.pair('Org')
  assert.equal(ok(await f.web(org)).actor, orgId)
  assert.deepEqual(ok(await f.web(org)).users, [])
  denied(await f.web(org, 'verify', { userId: orgId, approve: true }), 400)
  const foreign = ok(await f.web(admin, 'createEvent', activity)).events[0]
  denied(await f.web(org, 'closeEvent', { eventId: foreign.id }), 400)
  const eventId = ok(await f.web(org, 'createEvent', activity)).events[0].id
  const row = ok(await f.mini('A', 'signup', { eventId, actor: 'admin' })).signups[0]
  assert.equal(row.userId, f.id('A'))
  assert.equal(row.status, 'pending')
  assert.equal(row.code, '')
  assert.deepEqual(ok(await f.mini('B')).signups, [])
  const approved = ok(await f.web(org, 'reviewSignup', { signupId: row.id, approve: true }))
  assert.equal(approved.signups[0].code, '')
  assert.equal(ok(await f.web(admin)).signups[0].code, '')
  const code = ok(await f.mini('A')).signups[0].code
  assert.match(code, /^[A-Z0-9]{10}$/)
  const scans = await Promise.all([f.web(org, 'checkin', { eventId, code }), f.web(admin, 'checkin', { eventId, code })])
  assert.equal(scans.filter(r => r.ok).length, 1)
  denied(scans.find(r => !r.ok), 400)
  assert.equal(ok(await f.mini('A')).signups[0].status, 'checked')
  f.time(activity.end)
  ok(await f.mini('A', 'feedback', { signupId: row.id, rating: 4, feedback: '信息清楚' }))
  denied(await f.web(org), 401)
  const renewedOrg = await f.pair('Org')
  assert.equal(ok(await f.web(renewedOrg)).signups[0].rating, 4)
})

test('最后一本书并发预约只占一册，跨端取书、续借、归还后重新预约并在 24 小时释放', async () => {
  const f = fixture()
  ok(await f.bind())
  const admin = await f.pair()
  await f.approve('A', admin)
  await f.approve('B', admin)
  const bookId = ok(await f.web(admin, 'createBook', book)).books[0].id
  const attempts = await Promise.all(['A', 'B'].map(who => f.mini(who, 'reserve', { bookId })))
  assert.equal(attempts.filter(r => r.ok).length, 1)
  assert.ok(f.store.conflicts > 0)
  const won = attempts.findIndex(r => r.ok)
  const name = ['A', 'B'][won]
  const other = ['A', 'B'][1 - won]
  denied(attempts[1 - won], 400)
  const loan = ok(attempts[won]).loans[0]
  const loanId = loan.id
  assert.match(loan.code, /^[A-Z0-9]{10}$/)
  assert.equal(ok(await f.web(admin)).loans[0].code, '')
  assert.deepEqual(ok(await f.mini(other)).loans, [])
  assert.equal(ok(await f.mini(other)).books[0].available, 0)
  ok(await f.web(admin, 'checkout', { bookId, code: loan.code }))
  denied(await f.web(admin, 'checkout', { bookId, code: loan.code }), 400)
  denied(await f.mini(other, 'renew', { loanId }), 400)
  const renewed = ok(await f.mini(name, 'renew', { loanId })).loans[0]
  assert.equal(renewed.dueAt, START + 14 * DAY)
  denied(await f.mini(name, 'returnBook', { loanId }), 400)
  ok(await f.web(admin, 'returnBook', { loanId }))
  const hold = ok(await f.mini(other, 'reserve', { bookId })).loans[0]
  f.time(hold.expiresAt)
  assert.equal(ok(await f.mini(other)).loans[0].status, 'expired')
  denied(await f.web(admin), 401)
  const renewedAdmin = await f.pair()
  assert.equal(ok(await f.web(renewedAdmin)).books[0].available, 1)
  denied(await f.web(renewedAdmin, 'checkout', { bookId, code: hold.code }), 400)
})

test('损坏的存储、版本不匹配或环境不匹配均拒绝读取且不覆盖记录，恢复原记录后可正常读取', async () => {
  const f = fixture()
  ok(await f.bind())
  const saved = f.row()
  for (const bad of [{ ...saved, blob: 'invalid' }, { ...saved, revision: saved.revision + 1 }]) {
    f.replace(bad)
    const failure = await f.mini('owner', 'pairCode')
    denied(failure, 500)
    assert.equal(failure.error.includes(f.config.secret), false)
    assert.deepEqual(f.row(), bad)
  }
  f.replace(saved)
  const other = create({ engine, store: f.store, config: { ...f.config, env: 'different-test-env' }, now: () => START })
  denied(await other({ action: 'view' }, f.id('owner')), 500)
  assert.deepEqual(f.row(), saved)
  assert.equal(ok(await f.mini('owner')).actor, 'admin')
})

test('并发版本冲突重试有上限，存储异常不泄露内部信息', async () => {
  const f = fixture()
  let attempts = 0
  f.store.commit = async () => { attempts++; return false }
  denied(await f.bind(), 409)
  assert.equal(attempts, 4)
  assert.equal(f.row(), null)
  f.store.read = async () => { throw new Error('mock-private-diagnostic') }
  const failure = await f.mini('owner')
  denied(failure, 500)
  assert.doesNotMatch(failure.error, /mock-private-diagnostic/)
})

test('服务层缺少存储密钥或密钥长度错误时初始化失败，缺少管理员摘要时不能绑定', async () => {
  const f = fixture()
  const config = configuration()
  delete config.secret
  assert.throws(() => create({ engine, store: f.store, config, now: () => START }))
  config.secret = '00'
  assert.throws(() => create({ engine, store: f.store, config, now: () => START }), /部署配置/)
  delete f.config.ownerDigest
  denied(await f.bind(), 403)
  assert.equal(f.row(), null)
})
