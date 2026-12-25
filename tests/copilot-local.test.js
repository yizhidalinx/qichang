'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { plan, inferScene } = require('../miniprogram/core/copilot')
const { places, routes } = require('../miniprogram/core/yanbian-lite')
const travel = require('../miniprogram/travel/lib')
const { source } = require('../tools/build-yanbian-lite')
const { seed, view } = require('../miniprogram/core/campus-engine')
const { dayStart } = require('../miniprogram/core/campus-calendar')
const now = Date.UTC(2026, 11, 19, 2)
const DAY = 86400000
const HOUR = 3600000

function campus(question, data = view(seed(now), 'student', now), id) {
  return plan({ scene: 'campus', question, view: data, id, now })
}
function tour(question, id) { return plan({ scene: 'tour', question, id }) }
function verify(p) {
  assert.equal(typeof p.answer, 'string')
  assert.ok(p.answer && p.steps.length && p.steps.every(s => typeof s === 'string'))
  assert.equal(p.kind, p.draft ? 'draft' : 'ask')
  assert.ok(p.sources.length <= 6)
  assert.equal(new Set(p.sources.map(s => s.id)).size, p.sources.length)
  for (const s of p.sources) {
    assert.match(s.id, /^\S{1,96}$/)
    assert.ok(s.title && s.title.length <= 120 && s.text && s.text.length <= 1200)
    if (s.url) assert.match(s.url, /^https?:\/\//)
  }
  for (const a of p.actions) {
    assert.match(a.url, /^\/(?:travel|pages|life)\/[a-z-]+\/index(?:\?[a-zA-Z0-9_=&-]+)?$/)
    assert.ok(a.label)
  }
}
test('copilot selects a scene without touching the device, a scene selection overrides routing', () => {
  for (const [scene, q] of [['campus', '帮我查一下活动'], ['tour', '尹东柱和明东村'], ['life', '账单续费'], ['public', '义卖活动'], ['', '不知道']]) {
    assert.equal(inferScene(q), scene)
  }
  assert.equal(plan({ scene: 'public', question: '校园义卖' }).sources[0].id, 'kit-fair')
  assert.deepEqual(plan({ question: '未知' }).actions, [])
  assert.deepEqual(plan().sources, [])
})

test('口语周末检索按日期筛选，静态操作指引与个人数据隔离', () => {
  assert.equal(inferScene('下周六有啥好玩的？'), 'campus')
  assert.equal(campus('下周六有啥好玩的？').sources[0].id, 'event-demoEvent0')
  assert.equal(campus('下周六有啥好玩的足球活动？').sources.length, 0)
  assert.equal(plan({ question: '如何借书？' }).sources[0].id, 'help-loan')
  assert.equal(plan({ question: '活动怎么报名？' }).sources[0].id, 'help-join')
  assert.equal(plan({ question: '如何管理即将续费的账单？' }).sources[0].id, 'help-bill')
  for (const question of ['我借的哪本书到期了？', '我的续费账单怎么查？', '19元续费怎么取消？']) {
    assert.deepEqual(plan({ question }).sources, [])
  }
})

test('延边博物馆与民俗园的购票渠道和价格说明按各自的原文拆开', () => {
  for (const id of ['museum', 'folk']) {
    const refs = tour('怎么预约', id).sources
    const {channel, info} = travel.byId(id).ticket
    assert.equal(refs.length, 2)
    assert.equal(refs.filter(s => s.text.includes(channel)).length, 1)
    assert.equal(refs.filter(s => s.text.includes(info)).length, 1)
    assert.ok(refs.find(s => /预约操作|购票平台/.test(s.text)).text.includes(channel))
  }
})

test('copilot index is reproducible and no subpackage is required on the client', () => {
  assert.equal(fs.readFileSync(path.resolve(__dirname, '../miniprogram/core/yanbian-lite.js'), 'utf8').replace(/\r\n/g, '\n'), source())
  assert.equal(places.length, travel.places.length)
  assert.equal(routes.length, travel.routes.length)
  assert.ok(Buffer.byteLength(source()) < 80000)
  for (const r of routes) {
    assert.deepEqual(r.ids, travel.routes.find(row => row.id === r.id).stops.map(stop => stop.id))
    const p = tour('这条路线怎么走，怎么预约？', r.id)
    verify(p)
    assert.ok(p.actions.some(a => a.url === '/travel/group/index?route=' + r.id))
    assert.ok(p.sources.some(s => s.url === r.sources[0].url))
    for (const id of r.ids) assert.ok(p.answer.includes(travel.byId(id).name))
  }
  for (const place of places) {
    const original = travel.byId(place.id)
    assert.deepEqual(place.ticket, original.ticket)
    for (const q of ['讲讲故事', '怎么预约', '在哪里']) {
      const p = tour(q, place.id)
      verify(p)
      assert.ok(p.answer.includes(q === '在哪里' ? place.address : q === '怎么预约' ? place.ticket.info : place.talk))
      assert.ok(p.sources.length && p.sources.every(s => original.sources.some(t => t.url === s.url)))
    }
  }
})
test('copilot combines evidence, route order, reservation guidance, actions and an editable list', () => {
  const p = tour('周末带同学去延吉，想先去博物馆再逛市场。怎么预约？顺便帮我列装备。')
  verify(p)
  assert.match(p.answer, /延边博物馆 → 延吉西市场 → 延大网红弹幕墙/)
  assert.match(p.answer, /微信公众号「延边博物馆」/)
  assert.ok(p.sources.some(s => s.url === travel.byId('museum').sources.find(s => s.for.includes('预约操作')).url))
  assert.match(p.draft, /充电宝/)
  assert.ok(p.actions.some(a => a.url === '/travel/routes/index?route=culture'))
  assert.ok(p.actions.some(a => a.url === '/travel/pass/index?id=museum'))
})
test('copilot declines unknown and live information and keeps evidence tied to the requested destination', () => {
  for (const q of ['故宫博物馆如何预约', '延吉恐龙王国有票吗', '未知景点在哪里']) {
    assert.deepEqual(tour(q).sources, [])
  }
  assert.deepEqual(tour('帮我做行程', 'unknown').sources, [])
  assert.match(tour('延边博物馆今天还有余票吗').answer, /没有实时/)
  assert.match(tour('延吉水上市场现在搬到哪里了').answer, /参花街2599号/)
  assert.match(tour('贞孝公主墓里画了什么').answer, /十二个人/)
  assert.match(tour('尹东柱的故事').answer, /明东村/)
  assert.match(tour('延吉亲子研学推荐路线').answer, /延吉与汪清研学/)
  const distant = tour('明东村到水上市场怎么规划路线')
  assert.match(distant.answer, /没有同时包含/)
  assert.ok(!distant.actions.some(a => a.url.includes('route=')))
})
test('copilot journal retains a personal note locally and does not treat it as source material', () => {
  const p = tour('按这条路线帮我写一篇游记草稿\n我的复盘：我在明东村和爷爷吃了饭', 'culture')
  verify(p)
  assert.match(p.draft, /明东村和爷爷吃了饭/)
  assert.match(p.draft, /延吉西市场/)
  assert.doesNotMatch(JSON.stringify(p.sources), /明东村|爷爷/)
  assert.match(tour('写一篇游记', 'longjing').draft, /填入亲历/)
})

test('copilot checks repeating schedules, half-open ranges and pending same-user registrations locally', () => {
  const v = view(seed(now), 'student', now)
  const [event, other, another] = v.events
  other.start = event.start
  other.end = event.end
  another.start = event.start
  another.end = event.end
  v.schedules = [
    { kind: 'course', start: now, end: now + HOUR, repeat: 1, until: dayStart(now + 7 * DAY), title: '个人私密课程', note: '内部课堂笔记' },
    { kind: 'exam', start: event.start - HOUR, end: event.start, repeat: 0, title: '相邻考试' }
  ]
  v.signups = [
    { userId: v.me.id, eventId: other.id, status: 'pending', code: 'MYCODE' },
    { userId: 'someone-else', eventId: another.id, status: 'approved', code: 'HISCODE' }
  ]
  const before = JSON.stringify(v)
  const p = campus('帮我写邀请文案，看看有冲突吗', v, event.id)
  verify(p)
  assert.equal(before, JSON.stringify(v))
  assert.match(p.answer, /个人私密课程/)
  assert.match(p.answer, /待审核活动「校园夜景摄影小队」/)
  assert.doesNotMatch(p.answer, /相邻考试|操场飞盘公开课|内部课堂笔记/)
  assert.doesNotMatch(JSON.stringify([p.draft, p.sources, p.actions, p.steps]), /个人私密课程|MYCODE|HISCODE|夜景摄影|S2026001|林小禾|内部课堂笔记/)
  assert.ok(p.actions.some(a => a.url === '/pages/campus-events/index?id=demoEvent0&channel=assistant'))
  const next = campus('找一场没冲突的活动', v)
  assert.match(next.answer, /旧书修补志愿行动/)
})
test('copilot rejects stale links, scoped-out and unknown activity topics, blocks contact information in public context', () => {
  const v = view(seed(now), 'student', now)
  assert.equal(campus('活动列表', null).sources.length, 0)
  assert.equal(campus('活动', v, 'not-real').sources.length, 0)
  assert.equal(campus('有没有物理博览会', v).sources.length, 0)
  assert.equal(campus('今天有飞盘吗', v).sources.length, 0)
  assert.equal(campus('下周有飞盘吗', v).sources.length, 0)
  assert.equal(campus('下周六有市集吗', v).sources[0].id, 'event-demoEvent0')
  assert.equal(campus('下周五有创意市集体验日吗', v).sources.length, 0)
  const e = v.events[0]
  e.place += ' 13800138000'
  e.description = '不要转发的内容'
  const p = campus('邀请文案', v, e.id)
  assert.doesNotMatch(JSON.stringify([p.draft, p.sources]), /13800138000|不要转发的内容/)
  e.closed = true
  assert.equal(campus('邀请文案', v, e.id).kind, 'ask')
  assert.equal(campus('帮我写活动邀请文案', v).sources[0].id, 'event-demoEvent1')
  assert.equal(campus('找能报名的活动，看看和课表冲突吗', v).sources[0].id, 'event-demoEvent1')
  e.id = 'x&next=http://a'
  assert.equal(campus('活动', v, e.id).actions[0].url, '/pages/campus-events/index')
})
test('copilot distinguishes unverified users, incomplete timetables, my signups and subsequent events', () => {
  const v = view(seed(now), 'student', now)
  const [a, b] = v.events
  assert.match(campus('邀请文案', view(seed(now), 'guest', now)).answer, /认证/)
  assert.match(campus('我的报名', v).answer, /没有找到/)
  assert.match(campus('活动', v, a.id).answer, /课表为空/)
  assert.match(campus('下一场', v, a.id).answer, /夜景摄影/)
  v.signups = [{ userId: v.me.id, eventId: b.id, status: 'approved' }]
  assert.match(campus('我已报名的活动', v).answer, /已报名/)
  assert.match(campus('我的报名', v).answer, /夜景摄影/)
  assert.equal(campus('借书').actions[0].url, '/pages/campus-books/index')
  assert.equal(campus('我的课表').actions[0].url, '/pages/campus-schedule/index')
})

test('copilot reuses exact integer price engine and never infers missing discounts or mixed quantities', () => {
  assert.equal(require('../miniprogram/core/life-price'), require('../miniprogram/life/price'))
  const life = question => plan({ scene: 'life', question })
  const p = life('500克12元和1千克20元哪个划算')
  verify(p)
  assert.match(p.answer, /¥2\.40 \/ 100克/)
  assert.match(p.answer, /方案2「1千克」单位成本最低/)
  assert.doesNotMatch(JSON.stringify(p.sources), /12元|20元/)
  assert.match(life('1kg 12元和500ml 10元').answer, /规格单位无法换算/)
  for (const text of ['500g12元和1kg20元，满减5元', '2×500g 12元，1kg20元', '1kg 一元，1kg2元', '预算30元，1kg 10元，500g 7元']) {
    assert.match(life(text).answer, /逐项填写/)
  }
  assert.equal(life('管理续费账单').actions[0].url, '/life/item/index?kind=bill')
  assert.equal(life('物品到期').actions[0].url, '/life/item/index?kind=expiry')
})
test('copilot community drafts use actual templates and require manual review', () => {
  const p = plan({ scene: 'public', question: '义卖需要准备什么' })
  verify(p)
  assert.match(p.draft, /手绘明信片/)
  assert.equal(p.actions[0].url, '/pages/community/index?tpl=fair')
  const volunteer = plan({ scene: 'public', question: '帮我写一份志愿招募文案' })
  assert.match(volunteer.draft, /人数〔待确认〕/)
  assert.equal(volunteer.actions[0].url, '/pages/community/index?tpl=aid')
})
