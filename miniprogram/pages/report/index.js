'use strict'

const store = require('../../core/store')
const domain = require('../../core/domain')
const { scenes: catalog, phases } = require('../../core/catalog')
const startList = require('../../core/quick-list')

const scenes = {}
catalog.forEach(scene => { scenes[scene.id] = scene.name })
const fields = ['scene', 'phase', 'total', 'checked', 'outstanding', 'unresolved']

// The share query is an allowlist. Never merge task data or arbitrary query properties into it.
function parseSnapshot(query) {
  if (Object.keys(query).length !== fields.length || fields.some(name => typeof query[name] !== 'string')) return null
  const { scene, phase } = query
  if (!Object.keys(scenes).includes(scene) || !Object.keys(phases).includes(phase)) return null
  const result = { scene, phase }
  for (const field of fields.slice(2)) {
    if (!/^(0|[1-9]\d{0,8})$/.test(query[field])) return null
    result[field] = Number(query[field])
  }
  const { total, checked, outstanding, unresolved } = result
  if (checked > total || (!total && phase !== 'prepare')) return null
  if (phase === 'prepare' && outstanding) return null
  if (phase === 'done' && (checked !== total || outstanding || unresolved)) return null
  result.progress = total ? Math.floor(100 * checked / total) : 100
  return result
}

function summary(s) {
  return [
    '齐场 · ' + scenes[s.scene] + '交接回执（' + phases[s.phase] + '）',
    '已核对 ' + s.checked + '/' + s.total + ' 项，待归还 ' + s.outstanding + ' 件，未处理异常 ' + s.unresolved + ' 个。',
    '静态快照，无云同步。'
  ].join('\n')
}

Page({
  data: { snapshot: null, remote: false, title: '', sceneLabel: '', phaseLabel: '', error: '' },
  onLoad(options) {
    const query = options || {}
    if (Object.keys(query).length === 1 && typeof query.id === 'string' && /^t[a-z0-9]+_[a-z0-9]+$/.test(query.id)) {
      this.taskId = query.id
      this.refresh()
      return
    }
    const snap = parseSnapshot(query)
    if (!snap) {
      this.setData({ error: '回执信息不完整或格式有误，请对方重新分享。' })
      return
    }
    this.renderSnapshot(snap, '', true)
  },
  onShow() {
    if (this.loaded && this.taskId) this.refresh()
    this.loaded = true
  },
  refresh() {
    try {
      const task = store.get(this.taskId)
      if (!task) {
        this.setData({ snapshot: null, error: '本机未找到这份任务，可能已被删除。' })
        return
      }
      this.renderSnapshot(domain.snapshot(task), task.title, false)
    } catch (_) {
      this.setData({ snapshot: null, error: '本机记录读取失败，请保留数据并稍后重试。' })
    }
  },
  renderSnapshot(snapshot, title, remote) {
    this.setData({
      snapshot, title, remote, error: '',
      sceneLabel: scenes[snapshot.scene], phaseLabel: phases[snapshot.phase]
    })
  },
  copySummary() {
    if (this.data.snapshot) wx.setClipboardData({ data: summary(this.data.snapshot) })
  },
  reuse() {
    if (this.taskId && this.data.snapshot) {
      return startList(this, { from: this.taskId })
    }
  },
  goHome() {
    wx.reLaunch({ url: '/pages/home/index' })
  },
  onShareAppMessage() {
    const s = this.data.snapshot
    if (!s) return { title: '齐场', path: '/pages/home/index', imageUrl: '/assets/logo.png' }
    // Set a static image explicitly so WeChat does not capture the local page title.
    return {
      title: '齐场 · ' + scenes[s.scene] + '交接回执｜已核对 ' + s.checked + '/' + s.total + ' 项',
      path: '/pages/report/index?' + fields.map(name => name + '=' + encodeURIComponent(s[name])).join('&'),
      imageUrl: '/assets/scene-' + s.scene + '.png'
    }
  }
})
