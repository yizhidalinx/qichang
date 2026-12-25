'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const engine = require('../miniprogram/core/campus-engine')
const { LIMIT } = require('../miniprogram/core/campus-teams')
const api = require('../miniprogram/core/campus')
const NOW = Date.UTC(2026, 11, 19, 4)

function fixture(eventId = 'demoEvent0') {
  let state = engine.seed(NOW)
  let seq = 0
  const code = () => 'T' + String(++seq).padStart(9, '0')
  const read = (actor, now = NOW) => engine.view(state, actor, now)
  const mine = actor => read(actor).signups.find(s => s.userId === actor && s.eventId === eventId)
  const team = actor => read(actor).teams.find(t => t.eventId === eventId)
  function run(actor, action, payload = {}, now = NOW, generator = code) {
    const before = JSON.stringify(state)
    try {
      const next = engine.apply(state, actor, action, payload, now, generator)
      assert.equal(JSON.stringify(state), before, 'must not mutate previous snapshots')
      state = JSON.parse(JSON.stringify(next))
      return read(actor, now)
    } catch (error) {
      assert.equal(JSON.stringify(state), before)
      throw error
    }
  }
  function act(actor, action, extra = {}, now = NOW, generator = code) {
    return run(actor, action, {
      eventId, signupId: mine(actor)?.id, teamId: team(actor)?.id, ...extra
    }, now, generator)
  }
  return { read, run, act, mine, team, eventId, event: state.events.find(e => e.id === eventId) }
}

test('组队邀请需要本人已报名，同一活动只能加入一队，成员只看到代号和进度', () => {
  const { act, read, team, mine } = fixture()
  assert.deepEqual(read('student').teams, [])
  assert.throws(() => act('guest', 'teamCreate'), /认证/)
  assert.throws(() => act('student', 'teamCreate'), /报名/)
  act('student', 'signup')
  act('student', 'teamCreate')
  const { invite } = team('student')
  assert.match(invite, /^QD[A-Z0-9]{10}$/)
  assert.throws(() => act('peer', 'teamJoin', { invite, signupId: mine('student').id }), /报名/)
  act('peer', 'signup')
  assert.throws(() => act('peer', 'teamJoin', { invite: mine('student').code }), /组队码/)
  assert.throws(() => act('peer', 'teamJoin', { invite, signupId: mine('student').id }), /报名/)
  act('peer', 'teamJoin', { invite: invite.toLowerCase(), leader: true, status: 'checked' })
  assert.equal(team('peer').leader, false)
  assert.equal(team('peer').invite, '')
  assert.equal(team('student').total, 2)
  assert.equal(team('student').approved, 2)
  assert.deepEqual(team('peer').members[0], { seat: 1, status: 'approved', self: false, leader: true })
  for (const privateField of [mine('student').code, mine('student').name, mine('student').number,
    mine('student').userId, mine('student').id, invite]) {
    assert.ok(!JSON.stringify(team('peer')).includes(privateField))
  }
  assert.deepEqual(read('org').teams, [])
  assert.deepEqual(read('admin').teams, [])
  assert.throws(() => act('student', 'teamCreate'), /已/)
  assert.throws(() => act('peer', 'teamJoin', { invite }), /已/)
  assert.throws(() => act('peer', 'teamRenew'), /仅队长/)
  assert.throws(() => act('peer', 'teamTransfer', { seat: 2 }), /仅队长/)
  assert.throws(() => act('student', 'teamTransfer', { seat: 1 }), /队员/)
  assert.throws(() => act('student', 'teamTransfer', { seat: 5 }), /队员/)
  assert.throws(() => act('student', 'teamLeave', { teamId: 'old' }), /刷新/)
})

test('队长更换组队码及交接使原邀请失效，队长离开后顺延，最后一人退队不取消报名', () => {
  const { act, team, mine } = fixture()
  for (const who of ['student', 'peer', 'org']) act(who, 'signup')
  act('student', 'teamCreate')
  const old = team('student').invite
  assert.throws(() => act('student', 'teamRenew', {}, NOW, () => old.slice(2)), /重复/)
  assert.throws(() => act('student', 'teamRenew', {}, NOW, () => mine('peer').code), /重复/)
  act('student', 'teamRenew')
  const invite = team('student').invite
  assert.notEqual(old, invite)
  assert.throws(() => act('peer', 'teamJoin', { invite: old }), /无效/)
  act('peer', 'teamJoin', { invite })
  act('student', 'teamTransfer', { seat: 2 })
  assert.equal(team('peer').leader, true)
  assert.equal(team('peer').invite, '')
  assert.throws(() => act('student', 'teamRenew'), /队长/)
  assert.throws(() => act('org', 'teamJoin', { invite }), /无效/)
  act('peer', 'teamRenew')
  act('org', 'teamJoin', { invite: team('peer').invite })
  act('peer', 'teamLeave')
  assert.equal(team('student').leader, true)
  assert.equal(team('student').invite, '')
  act('org', 'teamLeave')
  act('student', 'teamLeave')
  for (const who of ['student', 'org', 'peer']) {
    assert.equal(team(who), undefined)
    assert.equal(mine(who).status, 'approved')
  }
})

test('审核与个人报名一致，拒绝或取消时自动离队，重新报名不继承队伍权限', () => {
  const { act, run, team, mine } = fixture('demoEvent1')
  for (const who of ['student', 'peer', 'admin']) act(who, 'signup')
  act('student', 'teamCreate')
  const invite = team('student').invite
  act('peer', 'teamJoin', { invite })
  act('admin', 'teamJoin', { invite })
  assert.equal(team('peer').pending, 3)
  run('org', 'reviewSignup', { signupId: mine('peer').id, approve: true })
  assert.equal(team('student').approved, 1)
  run('org', 'reviewSignup', { signupId: mine('student').id, approve: false })
  assert.equal(team('student'), undefined)
  assert.equal(team('peer').leader, true)
  assert.equal(team('peer').invite, '')
  act('student', 'signup')
  assert.equal(team('student'), undefined)
  assert.throws(() => act('student', 'teamJoin', { invite }), /无效/)
  act('peer', 'cancelSignup')
  assert.equal(team('peer'), undefined)
  assert.equal(team('admin').leader, true)
  assert.equal(team('admin').total, 1)
  act('admin', 'cancelSignup')
  assert.equal(team('admin'), undefined)
})

test('组队不增加活动名额，只有独立核销才产生纪念卡，活动开始后停止邀请', () => {
  const { act, run, mine, team, read, event } = fixture()
  for (const who of ['student', 'peer', 'admin']) act(who, 'signup')
  act('student', 'teamCreate')
  const invite = team('student').invite
  act('peer', 'teamJoin', { invite })
  assert.equal(read('student').events[0].joined, 3)
  assert.equal(team('peer').souvenir, false)
  assert.throws(() => act('admin', 'teamJoin', { invite }, event.start), /签到前/)
  assert.throws(() => act('student', 'teamRenew', {}, event.start), /截止/)
  assert.equal(read('student', event.start).teams[0].invite, '')
  assert.throws(() => run('student', 'checkin', { eventId: event.id, code: mine('peer').code }, event.start), /权限/)
  run('org', 'checkin', { eventId: event.id, code: mine('student').code }, event.start)
  assert.equal(read('student', event.start).teams[0].souvenir, true)
  assert.equal(read('peer', event.start).teams[0].souvenir, false)
  assert.equal(read('peer', event.start).teams[0].checked, 1)
  run('org', 'checkin', { eventId: event.id, code: mine('peer').code }, event.start)
  assert.equal(read('peer', event.end).teams[0].checked, 2)
  assert.equal(read('peer', event.end).teams[0].souvenir, true)
  act('student', 'teamLeave', {}, event.end)
  assert.equal(mine('student').status, 'checked')
})

test('其他活动的组队码不可混用，第九人仍可单独完成报名', () => {
  const { act, run, team, mine } = fixture()
  act('student', 'signup')
  act('student', 'teamCreate')
  const invite = team('student').invite
  const other = run('peer', 'signup', { eventId: 'demoEvent1' }).signups[0]
  assert.throws(() => run('peer', 'teamJoin', { eventId: 'demoEvent1', signupId: other.id, invite }), /无效/)
  for (let i = 1; i <= LIMIT; i++) {
    const who = 'member' + i
    run(who, 'profile', { name: '同学' + i, number: 'TEST' + i, school: '测试大学' })
    run('admin', 'verify', { userId: who, approve: true, applicationRevision: 1 })
    act(who, 'signup')
    if (i === LIMIT) {
      assert.throws(() => act(who, 'teamJoin', { invite }), /已满/)
      assert.equal(mine(who).status, 'approved')
    } else act(who, 'teamJoin', { invite })
  }
  assert.equal(team('student').total, LIMIT)
  assert.equal(team('student').full, true)
})

test('组队页仅在本人确认后加入，分享不截屏，默认菜单不带组队码，旧云不显示可写操作', async t => {
  const { act, run, read, team, eventId, mine } = fixture()
  act('student', 'signup')
  act('student', 'teamCreate')
  const invite = team('student').invite
  const previous = { wx: global.wx, Page: global.Page }
  const path = require.resolve('../miniprogram/pages/teams/index')
  let page, actor = 'peer', modal, url
  t.after(() => {
    global.wx = previous.wx
    global.Page = previous.Page
    delete require.cache[path]
  })
  t.mock.method(Date, 'now', () => NOW)
  t.mock.method(api, 'run', async (action, p) => action === 'view' ? read(actor) : run(actor, action, p))
  global.wx = {
    navigateTo(options) { url = options.url },
    showModal(options) { modal = options },
    showToast() {}
  }
  global.Page = config => { page = config }
  delete require.cache[path]
  require(path)
  page.setData = values => Object.assign(page.data, values)
  page.onLoad({ id: eventId, invite })
  await page.onShow()
  assert.equal(page.data.canRegister, true)
  page.activity()
  assert.equal(url, '/pages/campus-events/index?id=' + eventId + '&channel=team')
  act(actor, 'signup')
  await page.onShow()
  assert.equal(page.data.invite, invite)
  assert.equal(team(actor), undefined)
  page.join()
  modal.success({ confirm: false })
  assert.equal(team(actor), undefined)
  page.join()
  modal.success({ confirm: true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.data.team.total, 2)
  const button = { from: 'button', target: { dataset: { invite: '1' } } }
  assert.ok(!page.onShareAppMessage(button).path.includes(invite))
  actor = 'student'
  await page.onShow()
  const share = page.onShareAppMessage(button)
  assert.equal(share.path, '/pages/teams/index?id=' + eventId + '&invite=' + invite + '&channel=team')
  assert.match(share.imageUrl, /^\/assets\//)
  assert.ok(!page.onShareAppMessage({ from: 'menu' }).path.includes(invite))
  page.render({ ...read(actor), demo: true })
  assert.ok(!page.onShareAppMessage(button).path.includes(invite))
  page.render({ ...read(actor), teams: undefined })
  assert.equal(page.data.enabled, false)
  assert.equal(page.data.team, null)
  assert.equal(page.data.souvenir, false)
  act(actor, 'teamLeave')
  run('org', 'checkin', { eventId, code: mine(actor).code })
  await page.onShow()
  assert.equal(page.data.souvenir, true)
  assert.equal(page.data.team, null)
})

test('本机演示切换学生、同学和管理员，同队分别签到，成长与模拟月卡只计本人', async t => {
  const previous = global.wx
  const memory = new Map()
  global.wx = {
    getAccountInfoSync() { return { miniProgram: { envVersion: 'develop' } } },
    getStorageSync(key) { return structuredClone(memory.get(key)) },
    setStorageSync(key, value) { memory.set(key, structuredClone(value)) }
  }
  t.after(() => {
    api.setRehearsal(false)
    global.wx = previous
  })
  api.setRehearsal(true)
  const eventId = 'demoEvent0'
  const as = actor => api.run('switchActor', { actor })
  const reg = async () => (await api.run('signup', { eventId })).signups.find(s => s.eventId === eventId)
  await api.run('passStart', { lastId: '' })
  const first = await reg()
  const captain = await api.run('teamCreate', { eventId, signupId: first.id })
  assert.equal(captain.membership.score, 0)
  await as('peer')
  const second = await reg()
  const member = await api.run('teamJoin', { eventId, signupId: second.id, invite: captain.teams[0].invite })
  assert.equal(member.membership.score, 0)
  assert.equal(member.teams[0].total, 2)
  await as('admin')
  await api.run('checkin', { eventId, code: first.code })
  const after = await as('peer')
  assert.equal(after.membership.score, 0)
  assert.equal(after.teams[0].checked, 1)
  await as('admin')
  await api.run('checkin', { eventId, code: second.code })
  await assert.rejects(api.run('checkin', { eventId, code: second.code }), /核销/)
  const paid = await as('student')
  const free = await as('peer')
  assert.equal(free.teams[0].checked, 2)
  assert.equal(free.membership.history.length, 1)
  assert.ok(free.membership.score > 0)
  assert.equal(paid.membership.score, free.membership.score * 2)
  assert.equal(memory.size, 1)
})
