const store = require('../../core/store')
const media = require('../../core/media')
const { stats, expected } = require('../../core/domain')
const { meta } = require('../../core/catalog')
const { go } = require('../../core/view')

const scenes = {
  campus: {
    steps: ['出发打包', '撤场清点'], start: '打包完成', finish: '完成撤场',
    tips: ['勾选已装包的物资，场地物品留到撤场时核对。', '收回借出的物资，再核对归包和场地复位情况。'],
    issue: '异常', place: '场地复位'
  },
  life: {
    steps: ['行前收纳', '返程归包'], start: '收纳完成', finish: '完成归包',
    tips: ['按包袋确认每件随身物品。', '按原来的包袋逐一收回，别漏下小配件。'],
    issue: '异常', place: '原位检查'
  },
  tour: {
    steps: ['行前准备', '沿途清点'], start: '开始行程', finish: '结束行程',
    tips: ['确认行李和途中各站，出发后可逐站打卡。', '逐站打卡，离开前再核对随身物品。'],
    issue: '异常', place: '离站检查'
  },
  public: {
    steps: ['备货清点', '发放盘点'], start: '开始发放', finish: '完成盘点',
    tips: ['核实备货数量，发放时可分批记账。', '按实际发放量登记，发放结束后清点余量。'],
    issue: '缺口', place: '服务点复位'
  }
}

function timeLabel(at) {
  const d = new Date(at)
  const two = n => ('0' + n).slice(-2)
  return [d.getMonth() + 1, d.getDate()].map(two).join('/') + ' ' +
    [d.getHours(), d.getMinutes()].map(two).join(':')
}

function groupItems(task, filter) {
  const groups = []
  const preparing = task.phase === 'prepare'
  task.items.forEach(item => {
    if (preparing && item.role === 'site') return
    const label = item.group || (item.role === 'site' ? '场地原物' : item.role === 'supply' ? '发放物资' : '随身物资')
    let group = groups.find(g => g.label === label)
    if (!group) {
      group = { label, count: 0, checked: 0, items: [] }
      groups.push(group)
    }
    group.count++
    if (item.checked) group.checked++
    if (filter === 'pending' && item.checked) return
    if (filter === 'loan' && !item.loans.length) return
    const remaining = expected(task, item)
    let detail = '共 ' + item.qty + ' 件'
    if (item.role === 'site') detail = '原位检查 · ' + item.qty + ' 件'
    else if (!preparing && item.role === 'supply') detail = '已发 ' + item.issued + ' / ' + item.qty + ' · 应余 ' + remaining + ' 件'
    else if (item.loans.length) detail = '共 ' + item.qty + ' 件 · 手头应有 ' + remaining + ' 件'
    group.items.push(Object.assign({}, item, { remaining, detail }))
  })
  return groups.filter(g => g.items.length)
}

function warn(error) {
  wx.showToast({ title: error.message || '操作失败，请重试', icon: 'none' })
}

Page({
  data: {
    task: null, missing: false, filter: 'all', groups: [], sheet: '',
    historyOpen: false, historyRows: [], picking: false
  },
  onLoad(options) {
    this.id = options.id
  },
  onShow() {
    try {
      const task = store.get(this.id)
      if (task) this.render(task)
      else this.setData({ task: null, missing: true })
    } catch (e) {
      this.setData({ task: null, missing: true })
      warn(e)
    }
  },
  render(task, resetFilter) {
    const cfg = Object.assign({}, meta(task.scene), scenes[task.scene])
    const stat = stats(task)
    const preparing = task.phase === 'prepare'
    const active = task.phase === 'active'
    const done = task.phase === 'done'
    const step = preparing ? 0 : 1
    let filter = resetFilter || done ? 'all' : this.data.filter
    if (filter === 'loan' && !stat.outstanding) filter = 'all'
    const shots = ['before', 'after'].map((key, index) => ({
      key, label: index ? '复位后' : '使用前', path: task.shots[key]
    }))
    const supplies = task.items.filter(i => i.role === 'supply')
    const showShots = task.scene === 'campus' ||
      task.items.some(i => i.role === 'site') || task.shots.before || task.shots.after
    this.setData({
      task, cfg, stat, preparing, active, done, filter, missing: false,
      stepLabel: done ? '已完成' : cfg.steps[step],
      tip: done ? '本次核对已完成，可查看回执或复用清单。' : cfg.tips[step],
      blockers: stat.blockers.join(' · '), groups: groupItems(task, filter),
      stopsDone: task.stops.filter(s => s.done).length,
      supplyTotal: supplies.reduce((n, item) => n + item.qty, 0),
      supplyIssued: supplies.reduce((n, item) => n + item.issued, 0),
      showShots: !!showShots, shots,
      historyRows: this.data.historyOpen ? this.formatHistory(task) : []
    })
  },
  apply(action) {
    try {
      const updated = store.act(this.id, action, this.data.task.version)
      const changePhase = updated.phase !== this.data.task.phase
      this.render(updated, changePhase)
      if (changePhase) wx.pageScrollTo({ scrollTop: 0, duration: 200 })
      return true
    } catch (e) {
      warn(e)
      return false
    }
  },
  go(e) {
    const page = e.currentTarget.dataset.page
    if (page === 'report' || page === 'check') go('/pages/' + page + '/index?id=' + encodeURIComponent(this.id))
  },
  reuse() {
    return require('../../core/quick-list')(this, { from: this.id })
  },
  revise(e) {
    if (!this.data.preparing || e.detail.version !== this.data.task.version) {
      return warn(new Error('任务已更新，请重新打开清单'))
    }
    this.apply({ type: 'revise', input: e.detail.input })
  },
  setFilter(e) {
    const filter = e.currentTarget.dataset.filter
    this.setData({ filter, groups: groupItems(this.data.task, filter) })
  },
  jumpIssues() {
    wx.pageScrollTo({ selector: '#issues', duration: 240 })
  },
  toggleItem(e) {
    if (this.data.done) return
    const itemId = e.currentTarget.dataset.id
    const item = this.data.task.items.find(i => i.id === itemId)
    if (item) this.apply({ type: 'check', itemId, checked: !item.checked })
  },
  toggleStop(e) {
    if (!this.data.active) return
    const stopId = e.currentTarget.dataset.id
    const stop = this.data.task.stops.find(s => s.id === stopId)
    if (stop) this.apply({ type: 'stop', stopId, done: !stop.done })
  },
  openSheet(e) {
    if (this.data.done) return
    const { mode, id, loan } = e.currentTarget.dataset
    const item = this.data.task.items.find(i => i.id === id)
    const entry = item && item.loans.find(l => l.id === loan)
    const titles = { lend: '登记借出', return: '登记归还', issueSupply: '登记发放', undo: '撤回发放', issue: '登记' + this.data.cfg.issue }
    let max = 0
    if (mode !== 'issue') {
      if (!this.data.active || !item || (mode === 'return' && !entry)) return
      max = mode === 'undo' ? item.issued : mode === 'return' ? entry.qty : expected(this.data.task, item)
      if (!max) return
    }
    this.setData({
      sheet: mode, sheetTitle: titles[mode], itemId: id || '', loanId: loan || '',
      itemName: item ? item.name : '', who: entry ? entry.who : '',
      qty: 1, max, note: '', proof: ''
    })
  },
  closeSheet() {
    if (this.data.picking) return
    if (this.data.proof) this.removeProof()
    this.setData({ sheet: '' })
  },
  onUnload() {
    this.unloaded = true
    if (this.data.proof) media.forget(this.data.proof)
  },
  inputField(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value })
  },
  adjust(e) {
    const n = Number(this.data.qty) + Number(e.currentTarget.dataset.step)
    this.setData({ qty: Math.min(this.data.max, Math.max(1, n || 1)) })
  },
  submitSheet() {
    const { sheet, itemId, itemName, loanId, who, qty, max, note, proof, picking } = this.data
    if (!sheet || picking) return
    let action
    if (sheet === 'issue') {
      if (!note.trim()) return warn(new Error('请描述具体情况'))
      action = { type: 'issue', text: (itemName ? itemName + ' · ' : '') + note.trim(), photo: proof }
    } else {
      const count = Number(qty)
      if (sheet === 'lend' && !who.trim()) return warn(new Error('请填写借用人代称'))
      if (!Number.isInteger(count) || count < 1 || count > max) return warn(new Error('请输入 1 至 ' + max + ' 之间的整数'))
      if (sheet === 'lend') action = { type: 'lend', itemId, who: who.trim(), qty: count }
      else if (sheet === 'return') action = { type: 'return', itemId, loanId, qty: count }
      else action = { type: 'issueSupply', itemId, qty: sheet === 'undo' ? -count : count }
    }
    if (this.apply(action)) {
      this.setData({ sheet: '', proof: '' })
      wx.showToast({ title: sheet === 'issue' ? '已登记' : '已记录，请重新核对', icon: 'none' })
    }
  },
  async choose(e) {
    if (this.data.picking || this.data.done) return
    const key = e.currentTarget.dataset.key
    this.setData({ picking: true })
    try {
      const path = await media.choose()
      if (!path) return
      if (this.unloaded) return media.forget(path)
      if (key === 'proof') this.setData({ proof: path })
      else if (!this.apply({ type: 'shot', key, path })) media.forget(path)
    } catch (error) {
      warn(error)
    } finally {
      if (!this.unloaded) this.setData({ picking: false })
    }
  },
  removeProof() {
    media.forget(this.data.proof)
    this.setData({ proof: '' })
  },
  preview(e) {
    const { path, pair } = e.currentTarget.dataset
    if (path) media.preview(path, pair ? this.data.shots.map(s => s.path).filter(Boolean) : [path])
  },
  resolve(e) {
    const issueId = e.currentTarget.dataset.id
    const issue = this.data.task.issues.find(i => i.id === issueId)
    if (!issue || issue.resolved || this.data.done) return
    wx.showModal({
      title: '确认已处理？', content: issue.text, confirmText: '已处理', confirmColor: '#3659ed',
      success: res => { if (res.confirm) this.apply({ type: 'resolve', issueId }) }
    })
  },
  advance() {
    const { preparing, done, stat, cfg } = this.data
    if (!done && !stat.canAdvance) {
      return wx.showModal({ title: '还需完成以下事项', content: stat.blockers.join('\n'), showCancel: false, confirmText: '知道了', confirmColor: '#3659ed' })
    }
    const type = done ? 'reopen' : preparing ? 'start' : 'finish'
    const title = done ? '重新打开任务？' : preparing ? '进入' + cfg.steps[1] + '？' : '确认' + cfg.finish + '？'
    const content = done ? '恢复到' + cfg.steps[1] + '阶段，可重新核对和补充记录。' :
      preparing ? '保留物品和数量，清空本轮勾选，方便下一阶段重新核对。' : '所有项目已核对。完成后可查看回执，需要修改时可重新打开。'
    wx.showModal({
      title, content, confirmText: done ? '重新打开' : preparing ? '下一阶段' : '完成', confirmColor: '#3659ed',
      success: res => { if (res.confirm) this.apply({ type }) }
    })
  },
  formatHistory(task) {
    return task.history.map(h => ({ time: timeLabel(h.at), text: h.text }))
  },
  toggleHistory() {
    const historyOpen = !this.data.historyOpen
    this.setData({ historyOpen, historyRows: historyOpen ? this.formatHistory(this.data.task) : [] })
  },
  noop() {}
})
