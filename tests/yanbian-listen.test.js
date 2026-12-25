'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = path.resolve(__dirname, '../miniprogram/travel')
const script = fs.readFileSync(path.join(root, 'listen/index.js'), 'utf8')
const { places } = require('../miniprogram/travel/lib')
const tap = dataset => ({ currentTarget: { dataset } })
const change = value => ({ detail: { value } })

function mount(t, options = {}, fallback = false) {
  const c = {
    places, plan: [places[2], places[0]], players: [], navigation: [],
    timers: new Set(), reads: [], writes: [], unlinks: []
  }
  const lib = {
    places, getPlan: () => c.plan,
    go: (type, params) => c.navigation.push([type, params.id])
  }
  const wx = {
    createInnerAudioContext() {
      const player = {
        plays: 0, seeks: [], stopped: false, destroyed: false,
        play() { this.plays++ },
        stop() { this.stopped = true },
        pause() { this.Pause() },
        seek(position) { this.seeks.push(position) },
        destroy() { this.destroyed = true }
      }
      for (const evt of ['Play', 'Pause', 'Error', 'Ended', 'Stop', 'TimeUpdate']) {
        player['on' + evt] = callback => { player[evt] = callback }
      }
      c.players.push(player)
      return player
    }
  }
  if (fallback) {
    wx.env = { USER_DATA_PATH: 'wxfile://usr' }
    wx.getFileSystemManager = () => ({
      readFile: opts => c.reads.push(opts),
      writeFile: opts => c.writes.push(opts),
      unlink: opts => c.unlinks.push(opts.filePath)
    })
  }
  function localRequire(id){ assert.equal(id, '../lib'); return lib }
  localRequire.async=id=>{
    assert.equal(id,'../../travelAudio/ready.js')
    return {then(resolve,reject){if(c.defer)c.pending={resolve,reject};else resolve(true)}}
  }
  vm.runInNewContext(script, {
    wx, require:localRequire,
    Page(p) { c.page = p },
    setTimeout(fn) { c.timers.add(fn); return fn },
    clearTimeout(fn) { c.timers.delete(fn) }
  })
  const page = c.page
  page.setData = patch => Object.assign(page.data, patch)
  page.onLoad(options)
  page.onShow()
  t.after(() => {
    page.onUnload()
    assert.equal(c.timers.size, 0)
    assert.ok(c.players.every(p => p.stopped && p.destroyed))
  })
  return c
}

test('每段讲解都指向实际包内音频，点击原文出处进入对应详情', t => {
  const { page, players, navigation, places } = mount(t)
  assert.equal(players.length, 0)
  places.forEach(({ id, seconds, art, talk }, index) => {
    page.choose(tap({ index }))
    const ctx = players[index]
    assert.equal(ctx.src, places[index].audio)
    assert.equal(ctx.plays, 1)
    assert.ok(fs.statSync(path.join(root, '..', ctx.src)).size > 0)
    assert.ok(fs.statSync(path.join(root, '..', art)).size > 0)
    assert.ok(talk && page.data.current.talk === talk)
    assert.ok(Number.isInteger(seconds) && seconds > 0)
    assert.equal(page.data.duration, seconds)
    page.showPlace()
    assert.deepEqual(navigation[index], ['place', id])
  })
})

test('异步分包在切歌后才就绪也不会抢播，载入失败可重试', t=>{
 const c=mount(t)
 c.defer=true
 const index=places.findIndex(p=>p.audio.startsWith('/travelAudio/'))
 c.page.choose(tap({index}))
 assert.equal(c.players.length,0)
 c.page.choose(tap({index:0}))
 c.pending.resolve()
 assert.equal(c.players.length,1)
 c.page.choose(tap({index}))
 c.pending.reject()
 assert.equal(c.page.data.status,'error')
 c.page.toggle()
 c.pending.resolve()
 assert.equal(c.players[1].src,places[index].audio)
})

test('按行程播，切换队列保留同一段，返回时同步删改，空行程可恢复', t => {
  const c = mount(t, { plan: '1', play: '1' })
  const { page, players } = c
  assert.equal(page.data.current.id, c.plan[0].id)
  assert.equal(page.data.queue.length, 2)
  page.changeQueue(tap({ mode: 'all' }))
  assert.equal(page.data.index, 2)
  assert.equal(players.length, 1)
  assert.equal(players[0].destroyed, false)
  page.changeQueue(tap({ mode: 'plan' }))
  page.onHide()
  c.plan = []
  page.onShow()
  assert.equal(page.data.current, null)
  page.toggle()
  assert.equal(players.length, 1)
  page.changeQueue(tap({ mode: 'all' }))
  assert.equal(page.data.current.id, c.places[0].id)
})

test('播放暂停、拖动和离开页面后续听不抢播', t => {
  const { page, players, timers } = mount(t, { id: 'museum', play: '1' })
  const ctx = players[0]
  assert.equal(page.data.status, 'loading')
  ctx.Play()
  assert.equal(timers.size, 0)
  ctx.duration = 73.2
  ctx.currentTime = 5.8
  ctx.TimeUpdate()
  assert.equal(page.data.total, '1:13')
  assert.equal(page.data.elapsed, '0:05')
  page.scrub(change(65))
  ctx.TimeUpdate()
  assert.equal(page.data.elapsed, '1:05')
  page.seek(change(65))
  assert.deepEqual(ctx.seeks, [65])
  page.toggle()
  assert.equal(page.data.status, 'idle')
  page.toggle()
  assert.equal(ctx.plays, 2)
  ctx.Play()
  page.onHide()
  assert.ok(ctx.stopped && ctx.destroyed)
  ctx.Ended()
  ctx.Error()
  page.onShow()
  assert.equal(players.length, 1)
  assert.equal(page.data.status, 'idle')
  page.toggle()
  assert.equal(players[1].startTime, 65)
})

test('快速暂停又续播时旧暂停回调不打断新播放，正常暂停仍复用实例', t => {
  const { page, players, timers } = mount(t, { play: '1' })
  const initial = players[0]
  initial.Play()
  initial.currentTime = 6.8
  initial.TimeUpdate()
  initial.pause = () => {} // Native pause notification is still in flight.
  page.toggle()
  page.toggle()
  const resumed = players[players.length - 1]
  initial.Pause()
  resumed.Play()
  assert.equal(page.data.status, 'playing')
  assert.equal(players.length, 2)
  assert.ok(initial.stopped && initial.destroyed)
  assert.equal(resumed.startTime, 6)
  assert.equal(resumed.src, initial.src)
  initial.Ended()
  initial.Error()
  assert.equal(page.data.index, 0)
  assert.equal(timers.size, 0)
  page.toggle()
  page.toggle()
  assert.equal(players.length, 2)
  assert.equal(resumed.plays, 2)
  resumed.Play()
  resumed.Ended()
  assert.equal(page.data.index, 1)
  assert.equal(players.length, 3)
})

test('快速切换使旧事件失效，连续播放到末尾停止，关闭连播后可重听', t => {
  const { page, players } = mount(t, { plan: '1', play: '1' })
  page.next()
  page.previous()
  players[0].Play()
  players[0].Ended()
  players[1].Error()
  assert.equal(page.data.index, 0)
  assert.equal(page.data.status, 'loading')
  players[2].Ended()
  assert.equal(page.data.index, 1)
  players[3].Ended()
  assert.equal(page.data.index, 1)
  assert.equal(players.length, 4)
  assert.equal(page.data.status, 'idle')
  page.changeContinuous(change(false))
  page.previous()
  players[4].Ended()
  assert.equal(page.data.index, 0)
  assert.equal(page.data.position, 0)
  assert.equal(page.data.status, 'idle')
  page.toggle()
  assert.equal(players[5].src, players[4].src)
})

test('包内地址不兼容时复制同一音频，离开页面回收文件和异步写入', t => {
  const { page, players, reads, writes, unlinks } = mount(t, { play: '1' }, true)
  players[0].Error()
  assert.equal(reads[0].filePath, players[0].src)
  const data = fs.readFileSync(path.join(root, '..', players[0].src))
  reads[0].success({ data })
  assert.equal(writes[0].data, data)
  writes[0].success()
  assert.equal(players[1].src, writes[0].filePath)
  players[1].Play()
  page.next()
  assert.deepEqual(unlinks, [players[1].src])
  players[2].Error()
  reads[1].success({ data })
  page.onUnload()
  writes[1].success()
  assert.deepEqual(unlinks, [players[1].src, writes[1].filePath])
  assert.equal(players.length, 3)
})

test('过期地点参数不会误播，加载超时显示错误，允许重试和取消', t => {
  const { page, players, timers } = mount(t, { id: '../unknown', play: '1' })
  assert.equal(players.length, 0)
  page.toggle()
  const [expire] = timers
  expire()
  assert.equal(page.data.status, 'error')
  page.toggle()
  assert.equal(players[1].src, players[0].src)
  page.toggle()
  players[1].Play()
  assert.equal(page.data.status, 'idle')
  assert.equal(timers.size, 0)
})

test('暂停后迟到的结束和错误事件不触发下一站或自动重试，系统停止后可重播', t => {
  const { page, players, reads, timers } = mount(t, { play: '1' }, true)
  players[0].Play()
  page.toggle()
  players[0].Ended()
  players[0].Error()
  assert.equal(reads.length, 0)
  assert.equal(players.length, 1)
  assert.equal(page.data.status, 'idle')
  page.toggle()
  players[1].Play()
  players[1].Stop()
  assert.equal(page.data.status, 'idle')
  page.toggle()
  players[2].Play()
  page.toggle()
  page.toggle()
  const [expire] = timers
  expire()
  assert.equal(reads.length, 1)
  reads[0].fail()
  assert.equal(page.data.status, 'error')
})
