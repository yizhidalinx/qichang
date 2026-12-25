'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const store = require('../miniprogram/core/store')
const domain = require('../miniprogram/core/domain')
const source = fs.readFileSync(require.resolve('../miniprogram/pages/check/index.js'), 'utf8')
const event = (dataset, value) => ({ currentTarget: { dataset }, detail: { value } })

function setup(t, options = {}) {
  const prev = global.wx
  t.after(() => { global.wx = prev })
  let page, saved = []
  const app = {
    accept: true, uploads: [], forgotten: [],
    nextPhoto: 'wxfile://photo',
    wx: {
      getStorageSync: () => saved,
      setStorageSync: (_, next) => { saved = next },
      showModal: modal => { app.message = modal.content; modal.success({ confirm: app.accept }) },
      showToast: toast => { app.toast = toast.title },
      redirectTo: ({ url }) => { app.url = url },
      navigateTo: ({ url }) => { app.url = url }
    }
  }
  global.wx = app.wx
  const modules = {
    '../../core/quick-list': require('../miniprogram/core/quick-list'),
    '../../core/store': store,
    '../../core/domain': domain,
    '../../core/media': {
      choose: async () => app.nextPhoto,
      forget: path => app.forgotten.push(path)
    },
    '../../core/ai': {
      enabled: () => !!options.cloud,
      inspect: async data => {
        app.uploads.push(data)
        return app.answer(data)
      }
    }
  }
  vm.runInNewContext(source, {
    wx: app.wx, setTimeout: options.schedule || setTimeout, clearTimeout, getCurrentPages: () => [], require: key => modules[key],
    Page(config) { page = config }
  })
  page.setData = updates => {
    for (const [key, value] of Object.entries(updates)) {
      const match = key.match(/^rows\[(\d+)\]$/)
      if (match) page.data.rows[match[1]] = value
      else page.data[key] = value
    }
  }
  const task = store.create({
    scene: 'campus', title: '器材清点',
    items: [
      { role: 'gear', name: '话筒', qty: 3 },
      { role: 'site', name: '讲台', qty: 1 },
      { role: 'supply', name: '水', qty: 5 }
    ]
  })
  const act = action => store.act(task.id, action)
  const [gear, , supply] = task.items
  for (const item of [gear, supply]) act({ type: 'check', itemId: item.id, checked: true })
  act({ type: 'start' })
  act({ type: 'shot', key: 'before', path: 'wxfile://venue' })
  act({ type: 'lend', itemId: gear.id, who: '甲', qty: 1 })
  act({ type: 'issueSupply', itemId: supply.id, qty: 5 })
  page.onLoad(options.list ? {} : { id: task.id })
  page.onShow()
  return Object.assign(app, { page, task, act, gear, supply, read: () => store.get(task.id) })
}

test('任务选择排除已完成任务，空状态可以直接选择清单', async t => {
  const { page, task, wx } = setup(t, { list: true })
  const other = store.create({ title: '场地', scene: 'campus', items: [{ name: '场地', qty: 1, role: 'site' }] })
  store.act(other.id, { type: 'start' })
  store.act(other.id, { type: 'check', itemId: other.items[0].id, checked: true })
  store.act(other.id, { type: 'finish' })
  page.onShow()
  assert.equal(page.data.tasks.length, 1)
  assert.equal(page.data.tasks[0].count, 2)
  page.select(event({ id: task.id }))
  assert.equal(page.data.current.id, task.id)
  let url
  wx.redirectTo = wx.navigateTo = value => { url = value.url }
  page.detail()
  assert.equal(url, '/pages/detail/index?id=' + task.id)
  store.remove(task.id)
  page.onShow()
  assert.equal(page.data.tasks.length, 0)
  wx.showActionSheet = args => args.success({tapIndex: 0})
  await page.createTask()
  assert.equal(store.get(url.split('=')[1]).templateId, 'club')
})

test('本机手动清点，按剩余数确认，零库存可填 0，异常留图且不勾选', async t => {
  const app = setup(t)
  const { page, read } = app
  assert.equal(page.data.rows.length, 2)
  assert.equal(page.data.rows[0].qty, 2)
  assert.equal(page.data.rows[1].qty, 0)
  await page.choose(event({ key: 'check' }))
  await page.inspect()
  assert.equal(app.uploads.length, 0)
  page.edit(event({ index: 0 }, '1'))
  app.accept = false
  await page.record(event({ index: 0 }))
  assert.equal(read().issues.length, 0)
  app.accept = true
  await page.record(event({ index: 0 }))
  assert.equal(read().issues[0].photo, 'wxfile://photo')
  assert.match(read().issues[0].text, /缺少 1/)
  assert.equal(read().items[0].checked, false)
  page.edit(event({ index: 1 }, '0'))
  await page.record(event({ index: 1 }))
  assert.equal(read().items[2].checked, true)
  assert.match(read().history[0].text, /人工确认.*实见 0/)
  await page.record(event({ index: 1, undo: true }))
  assert.equal(read().items[2].checked, false)
})

test('拒绝上传不请求，场地照永不上传，物品基准单独存取，AI 初判不勾选', async t => {
  const app = setup(t, { cloud: true })
  const { page, gear, read } = app
  app.answer = () => [{ id: gear.id, visibleCount: 1, evidence: '看到一支' }]
  await page.choose(event({ key: 'check' }))
  app.accept = false
  await page.inspect()
  assert.equal(app.uploads.length, 0)
  assert.match(app.message, /云端模型/)
  app.accept = true
  await page.inspect()
  assert.equal(app.uploads[0].before, '')
  assert.equal(app.uploads[0].items.length, 2)
  assert.equal(app.uploads[0].items[0].qty, 2)
  assert.doesNotMatch(JSON.stringify(app.uploads), /venue|讲台|甲/)
  assert.equal(page.data.rows[0].label, '疑缺')
  assert.equal(page.data.rows[1].label, '待确认')
  assert.equal(read().items[0].checked, false)
  app.nextPhoto = 'wxfile://gear'
  await page.choose(event({ key: 'baseline' }))
  assert.equal(page.data.rows[0].label, undefined)
  await page.inspect()
  assert.equal(app.uploads[1].before, 'wxfile://gear')
  assert.equal(read().shots.before, 'wxfile://venue')
  assert.equal(read().shots.baseline, 'wxfile://gear')
  page.edit(event({ index: 0 }, '2'))
  await page.record(event({ index: 0 }))
  assert.equal(read().items[0].checked, true)
  assert.match(read().history[0].text, /实见 2/)
})

test('单项核对只上传选中的物品，停止等待丢弃迟到结果，不改人工清点', async t => {
  const app = setup(t, {cloud:true})
  const {page,gear} = app
  await page.choose(event({key:'check'}))
  page.changeRange(event({},'1'))
  assert.equal(page.data.ranges[1], '话筒')
  app.answer = () => [{id:gear.id,visibleCount:1,evidence:'一支'}]
  await page.inspect()
  assert.equal(app.uploads[0].items.length,1)
  assert.equal(app.uploads[0].items[0].name,'话筒')
  assert.equal(page.data.rows[1].suggestion,undefined)
  assert.match(page.data.result,/话筒.*实见 1 件/)
  assert.equal(page.data.checked,0)
  page.changeRange(event({},'2'))
  let done
  app.answer = () => new Promise(resolve=>{done=resolve})
  const pending = page.inspect()
  await new Promise(resolve=>setImmediate(resolve))
  page.stopWaiting()
  done([{id:app.supply.id,visibleCount:2,evidence:'两瓶'}])
  await pending
  assert.equal(page.data.rows[1].suggestion,undefined)
  assert.equal(page.data.busy,'')
  assert.match(page.data.result,/停止等待/)
})

test('整次核对超过 30 秒即恢复手工清点，迟到结果不覆盖重试或清点值', async t => {
  let expire, resolve
  const app = setup(t, { cloud:true, schedule(fn, delay) {
    assert.equal(delay,30000)
    expire = fn
  } })
  const {page,gear} = app
  await page.choose(event({key:'check'}))
  app.answer = () => new Promise(callback=>{ resolve=callback })
  const pending = page.inspect()
  await new Promise(r=>setImmediate(r))
  expire()
  assert.equal(page.data.busy,'')
  assert.match(page.data.result,/等待超时/)
  page.edit(event({index:0},'1'))
  resolve([{id:gear.id,visibleCount:2,evidence:'迟到的结果'}])
  await pending
  assert.equal(page.data.rows[0].value,'1')
  assert.equal(page.data.rows[0].suggestion,undefined)
  assert.equal(page.data.current.path,'wxfile://photo')
})

test('云端超时后可继续手动操作，版本变动时丢弃旧结果和过期提交', async t => {
  const app = setup(t, { cloud: true })
  const { page, gear, act, read } = app
  await page.choose(event({ key: 'check' }))
  app.answer = () => { throw new Error('云端超时') }
  await page.inspect()
  assert.equal(page.data.busy, '')
  assert.match(page.data.result, /超时/)
  app.answer = () => {
    act({ type: 'lend', itemId: gear.id, qty: 1, who: '乙' })
    return [{ id: gear.id, visibleCount: 2, evidence: '两支' }]
  }
  await page.inspect()
  assert.equal(page.data.rows[0].qty, 1)
  assert.equal(page.data.rows[0].label, undefined)
  page.edit(event({ index: 0 }, '1'))
  act({ type: 'lend', itemId: gear.id, qty: 1, who: '丙' })
  await page.record(event({ index: 0 }))
  assert.equal(read().items[0].checked, false)
  assert.equal(page.data.rows[0].qty, 0)
  assert.match(app.toast, /任务已变更/)
})

test('选择照片时任务变化不会覆盖其他页面的图片，释放未引用的照片', async t => {
  const { page, act, read, forgotten } = setup(t)
  const pending = page.choose(event({ key: 'check' }))
  act({ type: 'shot', key: 'check', path: 'wxfile://newer' })
  await pending
  assert.equal(read().shots.check, 'wxfile://newer')
  assert.deepEqual(forgotten, ['wxfile://photo'])
})
