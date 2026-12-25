'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')

function fixture(t) {
  const original = global.wx
  const file = require.resolve('../miniprogram/core/copilot-input')
  delete require.cache[file]
  const device = {
    stops: 0,
    onStart(fn) { this.started = fn },
    onStop(fn) { this.ended = fn },
    onError(fn) { this.error = fn },
    onInterruptionBegin(fn) { this.interrupt = fn },
    start() {},
    stop() { this.stops++ }
  }
  global.wx = { getRecorderManager: () => device }
  t.after(() => {
    if (original === undefined) delete global.wx
    else global.wx = original
    delete require.cache[file]
  })
  const results = []
  const input = require(file)
  return { device, results, record: () => input.record(r => results.push(r)) }
}
const clip = { tempFilePath: 'wxfile://speech.mp3', duration: 1100 }

test('启动前切页，启动后才停止，系统中断与多次点击只停止一次', t => {
  const { device, results, record } = fixture(t)
  const stop = record()
  stop(false)
  stop(false)
  assert.equal(device.stops, 0)
  device.started()
  device.interrupt()
  stop(false)
  assert.equal(device.stops, 1)
  assert.throws(record, /正在结束/)
  device.ended(clip)
  assert.deepEqual(results, [{ path: clip.tempFilePath, seconds: 2 }])
})

test('卸载时取消尚未启动的录音，旧回调不会影响下次录音', t => {
  const { device, results, record } = fixture(t)
  const stop = record()
  stop(false)
  stop(true)
  device.started()
  assert.equal(device.stops, 1)
  device.ended(clip)
  assert.deepEqual(results, [])
  record()
  device.started()
  stop(true)
  assert.equal(device.stops, 1)
  device.interrupt()
  device.interrupt()
  assert.equal(device.stops, 2)
  device.ended(clip)
  assert.equal(results.length, 1)
})

test('拒绝麦克风权限后释放录音，重新授权后可重试，普通故障不提示授权', t => {
  const { device, results, record } = fixture(t)
  for (const errMsg of ['operateRecorder:fail auth deny', 'start:fail permission denied']) {
    record()
    device.error({ errMsg })
    assert.equal(results.at(-1).permissionDenied, true)
    assert.match(results.at(-1).error, /设置/)
  }
  const stop = record()
  device.started()
  stop(false)
  device.ended(clip)
  assert.equal(results.at(-1).path, clip.tempFilePath)
  record()
  device.error({ errMsg: 'recorder busy' })
  assert.ok(!results.at(-1).permissionDenied)
})

test('同步启动与停止异常均释放录音，失效的停止函数不会重复触发', t => {
  const { device, results, record } = fixture(t)
  device.start = () => { throw Error('start:fail auth deny') }
  assert.equal(record(), null)
  assert.equal(results[0].permissionDenied, true)
  device.start = () => device.started()
  device.stop = () => { throw Error('stop failed') }
  const stop = record()
  stop(false)
  stop(false)
  assert.equal(results.length, 2)
  assert.match(results[1].error, /结束失败/)
  record()
  device.ended(clip)
  assert.equal(results[2].path, clip.tempFilePath)
})
