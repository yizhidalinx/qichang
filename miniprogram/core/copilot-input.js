'use strict'

// The recorder is shared by every page. Register one listener per event, and
// keep ownership until a stop/error arrives, even if the page was unloaded.
let recorder, current
function finish(result) {
  const entry = current
  current = null
  if (entry && entry.receive) entry.receive(result)
}
function recordingError(e) {
  const message = e && (e.errMsg || e.message) || ''
  if (/(?:auth|permission).*(?:deny|denied|refus)|no permission|not authori[sz]ed|用户拒绝|权限未开启/i.test(message)) {
    return { permissionDenied: true, error: '麦克风权限未开启，请在设置中允许录音后重试' }
  }
  return { error: '录音失败，请检查麦克风权限后重试' }
}
// A stop while the permission dialog is open must wait for onStart.
function requestStop(entry) {
  if (!entry || entry !== current || entry.stopIssued) return
  entry.stopRequested = true
  if (!entry.started) return
  entry.stopIssued = true
  try { recorder.stop() } catch (e) { finish({ error: '录音结束失败，请重试' }) }
}
function record(receive) {
  if (current) throw Error('上次录音正在结束，请稍后重试')
  if (!recorder) {
    const manager = wx.getRecorderManager()
    manager.onStart(() => {
      if (!current) return
      current.started = true
      if (current.stopRequested) requestStop(current)
    })
    manager.onStop(r => {
      if (!r.tempFilePath || r.duration < 500) return finish({ error: '没听清，请至少说半秒钟' })
      finish({ path: r.tempFilePath, seconds: Math.ceil(r.duration / 1000) })
    })
    manager.onError(e => finish(recordingError(e)))
    if (manager.onInterruptionBegin) manager.onInterruptionBegin(() => requestStop(current))
    recorder = manager
  }
  const entry = current = { receive, started: false, stopRequested: false, stopIssued: false }
  try {
    recorder.start({ duration: 30000, sampleRate: 16000, numberOfChannels: 1, encodeBitRate: 48000, format: 'mp3' })
  } catch (e) {
    if (current === entry) finish(recordingError(e))
  }
  if (current !== entry) return null
  return function stop(discard) {
    if (entry !== current) return
    if (discard) entry.receive = null
    requestStop(entry)
  }
}

function photo() {
  return new Promise((resolve, reject) => {
    function accept(path) {
      if (typeof path === 'string' && path) resolve(path)
      else reject(Error('没有读到照片，请重新选择'))
    }
    const config = {
      count: 1, sizeType: ['compressed'], sourceType: ['album', 'camera'],
      fail(e) {
        if (/cancel/i.test(e.errMsg || '')) return resolve('')
        reject(Error('照片读取失败，请检查相机和相册权限'))
      }
    }
    if (wx.chooseMedia) {
      wx.chooseMedia({ ...config, mediaType: ['image'], success: r => accept(r.tempFiles[0] && r.tempFiles[0].tempFilePath) })
    } else if (wx.chooseImage) {
      wx.chooseImage({ ...config, success: r => accept(r.tempFilePaths[0]) })
    } else reject(Error('微信版本暂不支持选图，请输入文字'))
  })
}

module.exports = { record, photo }
