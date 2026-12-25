const store = require('../../core/store')
const media = require('../../core/media')
const ai = require('../../core/ai')
const { expected } = require('../../core/domain')

function notify(title) {
  wx.showToast({ title, icon: 'none' })
}

function confirm(title, content, confirmText) {
  return new Promise(resolve => wx.showModal({
    title, content, confirmText, confirmColor: '#3659ed',
    success: res => resolve(res.confirm), fail: () => resolve(false)
  }))
}

function countOf(value) {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null
}

function draft(row, value) {
  const count = countOf(value)
  const diff = count === null ? 0 : count - row.qty
  return {
    ...row, value, diff,
    button: count === null ? '待清点' : diff < 0 ? '登记缺件' : diff > 0 ? '登记多件' : '人工确认'
  }
}

function makeRows(task) {
  return task.items.filter(item => item.role !== 'site').map(item => {
    const qty = expected(task, item)
    const deducted = item.qty - qty
    const note = deducted ? '原有 ' + item.qty + '，' + (item.issued ? '已发 ' : '借出 ') + deducted : ''
    return draft({ id: item.id, name: item.name, qty, note, checked: item.checked }, '')
  })
}

Page({
  data: {
    tasks: [], current: null, rows: [], ready: false, busy: '', reason: '',
    enabled: false, result: '', checked: 0, unresolved: 0, focus: 0, ranges: []
  },
  onLoad(options) {
    this.id = options.id || ''
    this.entry = this.id
    this.sequence = 0
    this.setData({ enabled: ai.enabled() })
  },
  onShow() {
    this.refresh()
  },
  onHide() {
    if (this.data.busy === 'consent' || this.data.busy === 'ai') {
      clearTimeout(this.watchdog)
      this.sequence++
      this.setData({ busy: '' })
    }
  },
  onUnload() {
    clearTimeout(this.watchdog)
    this.closed = true
    this.sequence++
  },
  refresh() {
    if (this.closed) return
    try {
      const task = this.id && store.get(this.id)
      if (task && task.phase !== 'done') {
        if (!this.data.current || this.data.current.id !== task.id || task.version !== this.data.current.version) {
          this.sequence++
          this.showTask(task, makeRows(task), '')
        }
        return
      }
      const tasks = store.list().filter(t => t.phase !== 'done').map(t => ({
        id: t.id, title: t.title, scene: t.scene,
        stage: t.phase === 'active' ? '进行中' : '准备中',
        count: t.items.filter(item => item.role !== 'site').length
      }))
      this.sequence++
      this.setData({
        tasks, ready: true, current: null, busy: '', rows: [], result: '',
        reason: this.id ? '该任务已完成或已删除，请选择其他任务。' : ''
      })
      this.id = ''
    } catch (e) {
      this.sequence++
      this.setData({ current: null, tasks: [], rows: [], busy: '', ready: true, reason: e.message || '读取失败，请重试' })
    }
  },
  showTask(task, rows, result) {
    const last = this.data.current && this.data.current.id === task.id && this.data.rows[this.data.focus - 1]
    const focus = last ? rows.findIndex(row => row.id === last.id) + 1 : 0
    const current = {
      id: task.id, version: task.version, title: task.title,
      path: task.shots.check, baseline: task.shots.baseline || ''
    }
    this.setData({
      current, rows, tasks: [], result, ready: true, busy: '', reason: '',
      focus, ranges: ['全部 ' + rows.length + ' 项', ...rows.map(row => row.name)],
      checked: rows.filter(row => row.checked).length,
      unresolved: task.issues.filter(issue => !issue.resolved).length
    })
  },
  select(e) {
    if (this.data.busy) return
    this.id = e.currentTarget.dataset.id || ''
    this.refresh()
  },
  createTask() {
    return require('../../core/quick-list')(this)
  },
  detail() {
    if (this.data.busy || !this.id) return
    const pages = getCurrentPages()
    const previous = pages[pages.length - 2]
    if (previous && previous.route === 'pages/detail/index' && this.id === this.entry) {
      wx.navigateBack()
    } else {
      wx.redirectTo({ url: '/pages/detail/index?id=' + encodeURIComponent(this.id) })
    }
  },
  // Re-read before applying any delayed callback. A loan or a new photo invalidates
  // both the counts shown on the page and any pending cloud suggestions.
  fresh(seq) {
    if (this.closed || seq !== this.sequence) return false
    const current = this.data.current
    const task = store.get(current.id)
    if (task && task.phase !== 'done' && task.version === current.version) return true
    this.refresh()
    notify('任务已变更，请重新清点')
    return false
  },
  async choose(e) {
    if (this.data.busy) return
    const key = e.currentTarget.dataset.key
    const seq = ++this.sequence
    this.setData({ busy: 'photo' })
    let path
    try {
      if (this.data.rows.some(row => row.value !== '') &&
        !await confirm('更换照片？', '更换后会清空未提交的实见数和 AI 初判，已确认的记录保留。', '继续')) return
      if (!this.fresh(seq)) return
      path = await media.choose()
      if (!path || !this.fresh(seq)) return
      const task = store.act(this.id, { type: 'shot', key, path }, this.data.current.version)
      path = ''
      this.showTask(task, makeRows(task), '')
    } catch (e) {
      if (seq === this.sequence) notify(e.message || '照片保存失败')
    } finally {
      if (path && media.forget) media.forget(path)
      if (seq === this.sequence) this.setData({ busy: '' })
    }
  },
  preview(e) {
    const { path, baseline } = this.data.current
    media.preview(e.currentTarget.dataset.path, [baseline, path].filter(Boolean))
  },
  changeRange(e) {
    const index = Number(e.detail.value)
    if (this.data.busy || !Number.isInteger(index) || index < 0 || index > this.data.rows.length) return
    this.setData({ focus: index, result: '' })
  },
  stopWaiting() {
    if (this.data.busy !== 'ai') return
    clearTimeout(this.watchdog)
    this.sequence++
    this.setData({ busy: '', result: '已停止等待，本次结果不会写入。已发送的请求可能仍在处理。' })
  },
  async inspect() {
    const { enabled, current, rows, busy, focus } = this.data
    if (!enabled || !current || !current.path || !rows.length || busy) return
    const selected = focus ? rows[focus - 1] : null
    if (focus && !selected) return
    const targets = selected ? [selected] : rows
    let timer
    const seq = ++this.sequence
    this.setData({ busy: 'consent' })
    try {
      const photos = current.baseline && current.baseline !== current.path ? '实拍照、物品基准照' : '实拍照'
      const ok = await confirm('使用云端 AI 核对？',
        photos + '和' + (selected ? '「' + selected.name + '」这一项' : '全部 ' + targets.length + ' 个核对项') + '将发至微信云函数。' + (ai.provider || '') +
        ' 云端模型只接收照片、物品编号与名称。请避开人脸和证件。结果需人工确认，取消后可手动清点。', '同意上传')
      if (!ok || !this.fresh(seq)) return
      this.setData({ busy: 'ai', result: '' })
      timer = this.watchdog = setTimeout(() => {
        if (this.closed || seq !== this.sequence) return
        this.sequence++
        this.setData({ busy: '', result: '此次核对等待超时，照片已保留。可选择单件物品或手动清点。' })
      }, 30000)
      const answers = await ai.inspect({
        items: targets.map(({ id, name, qty }) => ({ id, name, qty })),
        path: current.path, before: current.baseline
      }, () => !this.closed && seq === this.sequence)
      if (!this.fresh(seq)) return
      const next = rows.map(row => {
        if (selected && row.id !== selected.id) return row
        const answer = answers.find(a => a.id === row.id)
        const count = answer && answer.visibleCount
        const known = Number.isInteger(count) && count >= 0
        const label = !known || count > row.qty ? '待确认' : count === row.qty ? '齐全' : '疑缺'
        return {
          ...row, label, evidence: answer && answer.evidence,
          suggestion: known ? '实见 ' + count + ' 件' : '看不清数量'
        }
      })
      const summary = selected ? selected.name + ' · ' + next[focus - 1].suggestion + '。' : 'AI 初判已列在下方。'
      this.setData({ rows: next, result: summary + '请核实后填写实见数并逐项确认。' })
    } catch (e) {
      if (seq === this.sequence) {
        this.setData({
          rows: rows.map(row => selected && row.id !== selected.id ? row : { ...row, label: '', evidence: '', suggestion: '' }),
          result: (e.message || '云端核对失败，可继续手动清点。') + (targets.length > 1 ? ' 可切换到单项核对。' : '')
        })
      }
    } finally {
      clearTimeout(timer)
      if (seq === this.sequence) this.setData({ busy: '' })
    }
  },
  edit(e) {
    if (this.data.busy) return
    const i = e.currentTarget.dataset.index
    const value = e.detail.value
    const row = this.data.rows[i]
    if (value && countOf(value) === null) return row.value
    this.setData({ ['rows[' + i + ']']: draft(row, value) })
  },
  async record(e) {
    if (this.data.busy) return
    const row = this.data.rows[e.currentTarget.dataset.index]
    const count = countOf(row.value)
    const undo = e.currentTarget.dataset.undo
    if (!undo && count === null) return notify('先填写实见数量')
    const seq = ++this.sequence
    this.setData({ busy: 'record' })
    try {
      let action
      if (undo) {
        action = { type: 'check', itemId: row.id, checked: false }
      } else if (row.diff) {
        const text = row.name + ' 应见 ' + row.qty + ' 件，实见 ' + count + ' 件，' +
          (row.diff < 0 ? '缺少 ' : '多出 ') + Math.abs(row.diff) + ' 件'
        if (!await confirm(row.button, text + '。登记后该项保留为未核对，请在任务详情处理异常。', '登记异常')) return
        action = { type: 'issue', itemId: row.id, text, photo: this.data.current.path }
      } else {
        action = { type: 'check', itemId: row.id, checked: true, count }
      }
      if (!this.fresh(seq)) return
      const task = store.act(this.id, action, this.data.current.version)
      const rows = this.data.rows.map(item => item.id === row.id
        ? draft({ ...item, checked: !!action.checked }, '') : item)
      this.showTask(task, rows, this.data.result)
      notify(undo ? '已撤销核对' : row.diff ? '已登记异常' : '已人工确认 ' + count + ' 件')
    } catch (e) {
      if (seq === this.sequence) notify(e.message || '记录失败，请重试')
    } finally {
      if (seq === this.sequence) this.setData({ busy: '' })
    }
  }
})
