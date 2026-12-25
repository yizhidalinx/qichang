'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const campus = require('../miniprogram/core/campus')
const engine = require('../miniprogram/core/campus-engine')
const remote = require('../miniprogram/core/copilot-remote')
const tap = dataset => ({ currentTarget: { dataset } })
const input = value => ({ detail: { value } })

function mount(t, options = {}, connected = false) {
  const original = { wx: global.wx, Page: global.Page }
  let page
  const file = require.resolve('../miniprogram/pages/assistant/index')
  const audioInput = require.resolve('../miniprogram/core/copilot-input')
  delete require.cache[file]
  delete require.cache[audioInput]
  const ctx = {
    sent: [], toasts: [], copies: [], nav: [], views: 0, approve: false, modal: [], local: [],
    voice: {
      onStart(fn) { this.started = fn },
      onStop(fn) { this.ended = fn },
      onError(fn) { this.error = fn },
      start(config) { this.config = config; this.started() },
      stop() { this.ended({ tempFilePath: 'wxfile://speech.mp3', duration: 1234 }) }
    }
  }
  global.Page = p => { page = p }
  global.wx = {
    navigateTo: r => ctx.nav.push(r.url),
    pageScrollTo: r => { ctx.scroll = r.selector },
    showToast: r => ctx.toasts.push(r.title),
    setClipboardData: r => ctx.copies.push(r.data),
    showModal: r => {
      ctx.modal.push(r.title)
      if (ctx.hold) ctx.confirm = () => r.success({ confirm: ctx.approve })
      else r.success({ confirm: ctx.approve })
    },
    chooseMedia: r => r.success({ tempFiles: [{ tempFilePath: 'wxfile://poster.jpg' }] }),
    previewImage: r => {
      ctx.local.push(r.current)
      if (ctx.previewError) r.fail()
      else r.success()
    },
    getRecorderManager: () => ctx.voice,
    createInnerAudioContext: () => ({
      onEnded(fn) { ctx.played = fn }, onError(fn) { ctx.playError = fn }, play() { ctx.local.push(this.src) },
      destroy() { ctx.stopped = true }
    })
  }
  t.after(() => {
    if (page && page.alive) page.onUnload()
    global.wx = original.wx
    global.Page = original.Page
    delete require.cache[file]
    delete require.cache[audioInput]
  })
  ctx.view = { ...engine.view(engine.seed(), 'student'), demo: true }
  t.mock.method(campus, 'run', async (action = 'view') => {
    assert.equal(action, 'view')
    ctx.views++
    if (ctx.offline) throw Error('error')
    return ctx.view
  })
  ctx.enabled = connected
  t.mock.method(remote, 'enabled', kind => Array.isArray(ctx.enabled) ? ctx.enabled.includes(kind) : ctx.enabled)
  t.mock.method(remote, 'request', async (kind, data) => {
    ctx.sent.push({ kind, data })
    if (ctx.defer) return new Promise(resolve => { ctx.resolve = resolve })
    if (ctx.unavailable) throw Error('模型暂不可用')
    return { text: '延边博物馆怎么预约？', sources: data.sources && data.sources.length ? [data.sources[0].id] : [] }
  })
  require(file)
  page.setData = (fields, done) => {
    Object.assign(page.data, fields)
    if (done) done()
  }
  page.getOpenerEventChannel = () => ({ on: (name, fn) => { ctx[name] = fn } })
  page.onLoad(options)
  ctx.page = page
  return ctx
}

test('助手首页四个场景的示例问题可本机查看，活动取数只读，无模型不收集媒体', async t => {
  const ctx = mount(t)
  const p = ctx.page
  assert.equal(p.data.scene, 'campus')
  assert.equal(p.data.provider, 'DeepSeek')
  assert.equal(p.data.tasks, '')
  assert.ok(p.data.scenes.every(s => s.topic))
  for (const scene of p.data.scenes) {
    p.switchScene(tap({ scene: scene.id }))
    for (const index of [0, 1]) {
      await p.example(tap({ index }))
      assert.ok(p.data.result && p.data.result.answer, scene.name + ' ' + p.data.question)
      assert.ok(p.data.result.steps.length)
      assert.equal(p.data.result.area, scene.name)
      assert.equal(p.data.canGenerate, false)
      p.reviewPrompt()
      assert.equal(p.data.review, null)
    }
  }
  assert.equal(ctx.views, 2)
  await p.pick()
  p.record()
  assert.ok(!p.data.media && !ctx.voice.config)
  assert.equal(ctx.toasts.length, 2)
  assert.deepEqual(ctx.sent, [])
  assert.deepEqual(ctx.nav, [])
})

test('首页按问题分流，非校园不读取校园服务，未知意图可保留输入并自行选场景', async t => {
  const ctx = mount(t)
  const p = ctx.page
  assert.ok(p.data.auto)
  for (const index of [1, 2, 3]) {
    await p.example(tap({ index }))
    assert.ok(p.data.result.actions.length)
    p.clear()
  }
  assert.equal(ctx.views, 0)
  p.type(input('怎么弄'))
  await p.ask()
  assert.ok(!p.data.result.scene)
  p.switchScene(tap({ scene: 'tour' }))
  assert.equal(p.data.question, '怎么弄')
  p.switchScene(tap({ scene: 'auto' }))
  p.type(input('延边博物馆如何预约？'))
  p.switchScene(tap({ scene: 'tour' }))
  assert.equal(p.data.question, '延边博物馆如何预约？')
  assert.ok(!p.data.auto)
  await p.ask()
  assert.match(p.data.result.answer, /预约/)
  p.switchScene(tap({ scene: 'auto' }))
  assert.ok(p.data.auto)
  await p.example(tap({ index: 0 }))
  assert.equal(ctx.views, 1)
})

test('活动解读保留个人课表在本机，模型需二次确认，模型回复无法创建跳转', async t => {
  const ctx = mount(t, { scene: 'campus', id: 'demoEvent0' }, true)
  const p = ctx.page
  Object.assign(ctx.view.me, { number: 'SECRET_ID' })
  ctx.view.signups.push({ id: 's1', userId: 'student', eventId: 'demoEvent1', status: 'approved', code: 'SECRET_TICKET' })
  const event = ctx.view.events[0]
  ctx.view.schedules = [{ id: 'e', kind: 'exam', start: event.start, end: event.end, title: 'SECRET_COURSE' }]
  await p.example(tap({ index: 0 }))
  assert.ok(p.data.note.includes('演示'))
  assert.ok(p.data.result.sources.length)
  assert.ok(p.data.result.actions.some(a => a.url.includes('channel=assistant')))
  assert.equal(ctx.sent.length, 0)
  await p.generate()
  assert.equal(ctx.modal.length, 0)
  p.reviewPrompt()
  assert.equal(ctx.scroll, '#send-review')
  assert.equal(p.data.review.sources[0].id, 'ref-1')
  assert.ok(!JSON.stringify(p.data.review).includes('demoEvent'))
  await p.generate()
  assert.match(ctx.modal[0], /DeepSeek.*回答/)
  assert.equal(ctx.sent.length, 0)
  ctx.approve = true
  const before = p.data.result
  await p.generate()
  assert.equal(ctx.sent.length, 1)
  assert.equal(ctx.sent[0].kind, 'ask')
  assert.equal(p.data.review, null)
  assert.deepEqual(Object.keys(ctx.sent[0].data).sort(), ['question', 'sources'])
  assert.equal(JSON.stringify(ctx.sent).includes('SECRET_'), false)
  for (const s of ctx.sent[0].data.sources) assert.deepEqual(Object.keys(s).sort(), ['id', 'text', 'title'])
  assert.equal(p.data.cited.length, 1)
  assert.equal(p.data.result, before)
  assert.deepEqual(ctx.nav, [])
  p.open(tap({ index: 0 }))
  assert.equal(ctx.nav[0], before.actions[0].url)
  before.actions.push({ label: '非本地动作', url: '/pages/campus-ticket/index' })
  p.open(tap({ index: before.actions.length - 1 }))
  assert.equal(ctx.nav.length, 1)
  p.type(input('帮我写活动邀请文案，我的学号是1234567890'))
  await p.ask()
  await p.generate()
  assert.equal(ctx.sent.length, 1)
  assert.match(p.data.error, /敏感/)
  p.type(input('请帮 SECRET_ID 写一份活动招募文案'))
  await p.ask()
  await p.generate()
  assert.equal(ctx.sent.length, 1)
  assert.match(p.data.error, /敏感/)
})

test('复盘通过事件传递，仅在本人主动查询后起草，可编辑复制，云端失败保留草稿', async t => {
  const ctx = mount(t, { scene: 'tour', id: 'culture', mode: 'journal' }, true)
  const p = ctx.page
  ctx.tripJournal({ note: '对馆藏壁画印象很深' })
  assert.match(p.data.journalNote, /馆藏壁画/)
  assert.doesNotMatch(p.data.question, /馆藏壁画/)
  assert.equal(p.data.result, null)
  await p.ask()
  assert.equal(ctx.views, 0)
  assert.equal(p.data.result.kind, 'draft')
  assert.match(p.data.draft, /馆藏壁画/)
  assert.ok(!JSON.stringify(p.data.result.sources).includes('对馆藏壁画印象很深'))
  assert.deepEqual(ctx.sent, [])
  p.editDraft(input('我的游记'))
  assert.equal(p.data.draftCount, '正文 4 字 · 含标点 4 字符')
  p.copyDraft()
  assert.deepEqual(ctx.copies, ['我的游记'])
  ctx.approve = true
  ctx.unavailable = true
  p.reviewPrompt()
  assert.equal(p.data.review.question, '按这条路线帮我写一篇游记草稿')
  await p.generate()
  assert.equal(p.data.draft, '我的游记')
  assert.ok(p.data.error)
  assert.equal(ctx.sent[0].kind, 'draft')
  assert.doesNotMatch(JSON.stringify(ctx.sent), /馆藏壁画|我的游记|我的复盘/)
  assert.equal(p.data.busy, '')
  p.switchScene(tap({ scene: 'life' }))
  assert.ok(!p.id && !p.data.draft && !p.data.result)
})

test('图片先本机预览，取消不发，确认识别只回填可改的文字，点击查询才检索', async t => {
  const ctx = mount(t, { scene: 'tour' }, true)
  const p = ctx.page
  await p.pick()
  await p.recognize()
  assert.equal(ctx.modal.length, 0)
  p.preview()
  assert.ok(p.data.previewed)
  assert.deepEqual(ctx.local, ['wxfile://poster.jpg'])
  await p.recognize()
  assert.ok(p.data.media)
  assert.equal(ctx.sent.length, 0)
  ctx.approve = true
  await p.recognize()
  assert.deepEqual(ctx.sent, [{ kind: 'image', data: { path: 'wxfile://poster.jpg' } }])
  assert.equal(p.data.media, null)
  assert.equal(p.data.result, null)
  assert.match(p.data.question, /延边博物馆/)
  p.type(input('延边博物馆如何预约？'))
  await p.ask()
  assert.match(p.data.result.answer, /预约/)
  p.details()
  assert.ok(p.data.expanded)
  const index = p.data.result.sources.findIndex(s => s.url)
  assert.ok(index >= 0)
  p.copySource(tap({ index }))
  assert.match(ctx.copies[0], /^https?:\/\//)
  assert.equal(ctx.sent.length, 1)
})

test('麦克风拒绝可恢复，地名同音候选必须手动采用，图片原文不替换', async t => {
  const ctx = mount(t, { scene: 'tour' }, true)
  const p = ctx.page
  p.record()
  ctx.voice.error({ errMsg:'start:fail auth deny' })
  assert.equal(p.data.micDenied, true)
  p.settingsChanged({detail:{authSetting:{'scope.record':true}}})
  assert.equal(p.data.micDenied, false)
  ctx.approve = ctx.defer = true
  p.record()
  p.record()
  p.preview()
  ctx.played()
  const pending = p.recognize()
  await Promise.resolve()
  ctx.resolve({text:'盐集西市场怎么走？'})
  await pending
  assert.equal(p.data.question,'盐集西市场怎么走？')
  assert.equal(p.data.correction,'延吉西市场怎么走？')
  p.correctPlace()
  assert.equal(p.data.question,'延吉西市场怎么走？')
  await p.pick()
  p.preview()
  const image = p.recognize()
  await Promise.resolve()
  ctx.resolve({text:'盐集西市场怎么走？'})
  await image
  assert.equal(p.data.correction,'')
})

test('录音可回听、撤回，录音中离开停止采集，离页后的模型结果不能写入页面', async t => {
  const ctx = mount(t, { scene: 'tour' }, true)
  const p = ctx.page
  p.record()
  assert.ok(p.data.recording)
  assert.equal(ctx.voice.config.format, 'mp3')
  assert.ok(ctx.voice.config.duration <= 30000)
  p.record()
  assert.equal(p.data.media.seconds, 2)
  p.preview()
  assert.ok(p.data.playing)
  assert.deepEqual(ctx.local, ['wxfile://speech.mp3'])
  p.discard()
  assert.ok(ctx.stopped && !p.data.media && !p.data.playing)
  p.record()
  p.onHide()
  assert.ok(!p.data.recording && p.data.media)
  assert.equal(ctx.sent.length, 0)
  ctx.approve = ctx.defer = true
  p.preview()
  await p.recognize()
  assert.equal(ctx.modal.length, 0)
  ctx.played()
  assert.ok(p.data.previewed)
  const pending = p.recognize()
  await Promise.resolve()
  assert.deepEqual(ctx.sent, [{ kind: 'voice', data: { path: 'wxfile://speech.mp3' } }])
  p.onUnload()
  ctx.resolve({ text: 'late' })
  await pending
  assert.equal(p.data.question, '')
})

test('校园网络异常不臆造报名状态，本机仍能切到其他场景', async t => {
  const ctx = mount(t)
  const p = ctx.page
  ctx.offline = true
  await p.example(tap({ index: 0 }))
  assert.match(p.data.note, /未连接/)
  assert.equal(p.data.busy, '')
  p.switchScene(tap({ scene: 'public' }))
  await p.example(tap({ index: 0 }))
  assert.ok(p.data.result && !p.data.note)
  assert.equal(ctx.views, 1)
})

test('四个板块先本机检索再预览，可逐一撤回摘要，只发送勾选内容并按临时编号显示引用', async t => {
  const ctx = mount(t, {}, ['ask', 'draft'])
  const p = ctx.page
  ctx.approve = true
  assert.equal(p.data.tasks, '资料问答、草稿生成')
  assert.ok(!p.data.imageReady && !p.data.voiceReady)
  for (const [index, scene, kind] of [
    [0, 'campus', 'ask'], [1, 'tour', 'draft'], [2, 'life', 'ask'], [3, 'public', 'draft']
  ]) {
    await p.example(tap({ index }))
    const before = p.data.draft
    assert.equal(p.data.result.scene, scene)
    assert.equal(p.data.result.kind, kind)
    p.reviewPrompt()
    const { sources, question } = p.data.review
    assert.equal(sources.length, p.data.result.sources.length)
    assert.equal(ctx.sent.length, index)
    assert.equal(ctx.modal.length, index)
    assert.doesNotMatch(JSON.stringify(sources), /https?:|demoEvent|wxfile:/)
    sources.forEach((s, index) => p.toggleSource(tap({ index })))
    assert.equal(p.data.review.count, 0)
    await p.generate()
    assert.equal(ctx.modal.length, index)
    const last = sources.length - 1
    p.toggleSource(tap({ index: last }))
    const { id, title, text } = sources[last]
    await p.generate()
    assert.deepEqual(ctx.sent[index], { kind, data: { question, sources: [{ id, title, text }] } })
    assert.deepEqual(p.data.cited, [title])
    assert.equal(p.data.draft, before)
    p.clear()
  }
  assert.deepEqual(ctx.nav, [])
  assert.deepEqual(ctx.copies, [])
})

test('不同能力独立启用，账单工具和未知意图只给本机结果', async t => {
  const ctx = mount(t, {}, ['image', 'draft'])
  const p = ctx.page
  assert.ok(p.data.imageReady && !p.data.voiceReady)
  assert.equal(p.data.tasks, '草稿生成')
  await p.example(tap({ index: 2 }))
  assert.ok(p.data.result.sources.length && !p.data.canGenerate)
  await p.example(tap({ index: 3 }))
  assert.ok(p.data.canGenerate)
  ctx.enabled = ['ask']
  for (const question of ['我的账单何时续费', '不清楚']) {
    p.type(input(question))
    await p.ask()
    assert.equal(p.data.tasks, '资料问答')
    assert.equal(p.data.result.sources.length, 0)
    assert.equal(p.data.canGenerate, false)
    p.reviewPrompt()
    assert.equal(p.data.review, null)
  }
  assert.deepEqual(ctx.sent, [])
})

test('提问、校园摘要或姓名含敏感信息时止于本机，复盘在切换板块时清空', async t => {
  const ctx = mount(t, { scene: 'tour', id: 'culture', mode: 'journal' }, true)
  const p = ctx.page
  ctx.approve = true
  ctx.tripJournal({ note: '我的个人旅行复盘' })
  p.switchScene(tap({ scene: 'public' }))
  assert.equal(p.data.journalNote, '')
  for (const text of [
    '账号小齐', '票码：1234', '我 的 密 钥', '我的账本', '消费记录', 'wxid_abcd',
    'API_Key:example', 'Bearer example', 'openid:abc', 'alice@example.com',
    '138-0013-8000', '核\u200b销码', 'ＡＢＣＤＥＦ１２３４', 'ABCDE-23456', 'sk-sample'
  ]) {
    p.type(input('帮我写公益招募文案，' + text))
    await p.ask()
    assert.ok(p.data.draft && !p.data.canGenerate, text)
    assert.match(p.data.error, /敏感/)
    p.reviewPrompt()
    await p.generate()
    assert.equal(p.data.review, null)
  }
  p.switchScene(tap({ scene: 'campus' }))
  ctx.view.users = [{ id: 'another', name: '赵小安' }]
  ctx.view.events[0].place = '赵小安的场地'
  await p.example(tap({ index: 0 }))
  assert.ok(p.data.result.sources.length)
  assert.ok(p.data.result.sensitive && !p.data.canGenerate)
  assert.deepEqual(ctx.modal, [])
  assert.deepEqual(ctx.sent, [])
})

test('撤销预览、修改问题、离页或关闭能力后，旧确认失效', async t => {
  const ctx = mount(t, { scene: 'public' }, true)
  const p = ctx.page
  ctx.approve = true
  await p.example(tap({ index: 1 }))
  p.reviewPrompt()
  p.cancelReview()
  await p.generate()
  assert.equal(ctx.modal.length, 0)
  p.reviewPrompt()
  p.type(input('公益集市要什么物资'))
  assert.equal(p.data.review, null)
  await p.ask()
  ctx.hold = true
  for (const interrupt of [() => p.onHide(), () => { ctx.enabled = false }]) {
    p.reviewPrompt()
    const pending = p.generate()
    assert.equal(p.data.busy, 'cloud')
    interrupt()
    ctx.confirm()
    await pending
    assert.equal(p.data.busy, '')
    assert.equal(p.data.review, null)
    assert.deepEqual(ctx.sent, [])
  }
  assert.equal(p.data.tasks, '')
  assert.ok(!p.data.canGenerate && p.data.result && p.data.draft)
})

test('模型草稿只供手动采用，替换已编辑文字要重新确认', async t => {
  const ctx = mount(t, { scene: 'public' }, ['draft'])
  const p = ctx.page
  await p.example(tap({ index: 1 }))
  p.editDraft(input('请保留的编辑'))
  p.reviewPrompt()
  ctx.approve = true
  await p.generate()
  assert.equal(p.data.draft, '请保留的编辑')
  assert.doesNotMatch(JSON.stringify(ctx.sent), /请保留的编辑/)
  ctx.approve = false
  await p.useCloud()
  assert.equal(p.data.draft, '请保留的编辑')
  ctx.approve = true
  await p.useCloud()
  assert.equal(p.data.draft, p.data.cloudText)
  p.editDraft(input('最终招募文案'))
  p.copyDraft()
  assert.deepEqual(ctx.copies, ['最终招募文案'])
  assert.deepEqual(ctx.nav, [])
})

test('照片或录音预览失败、媒体被换掉或确认期间离页均不上传', async t => {
  const ctx = mount(t, {}, ['image', 'voice'])
  const p = ctx.page
  assert.equal(p.data.tasks, '')
  ctx.approve = true
  await p.pick()
  ctx.previewError = true
  p.preview()
  await p.recognize()
  assert.ok(!p.data.previewed)
  ctx.previewError = false
  p.preview()
  assert.ok(p.data.previewed)
  p.discard()
  await p.pick()
  await p.recognize()
  assert.ok(!p.data.previewed)
  p.discard()
  p.record()
  p.record()
  p.preview()
  ctx.playError()
  await p.recognize()
  assert.ok(!p.data.previewed)
  assert.deepEqual(ctx.modal, [])
  p.preview()
  ctx.played()
  ctx.hold = true
  const pending = p.recognize()
  p.onHide()
  ctx.confirm()
  await pending
  assert.deepEqual(ctx.sent, [])
})
