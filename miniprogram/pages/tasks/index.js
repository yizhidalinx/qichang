const store = require('../../core/store')
const { phases, meta } = require('../../core/catalog')
const { simple } = require('../../core/view')

const statuses = ['all', 'prepare', 'active', 'done']
function searchable(task) {
  const fields = [task.title, task.context, meta(task.scene).name]
  task.items.forEach(item => fields.push(item.name, item.group))
  task.stops.forEach(stop => fields.push(stop.name))
  return fields.join(' ').toLowerCase()
}

Page({
  data: { keyword: '', status: 'all', tabs: [], results: [], total: 0, error: '' },
  onShow() {
    this.refresh()
  },
  refresh() {
    try {
      this.rows = store.list().map(t => ({ summary: simple(t), terms: searchable(t) }))
      this.filter(this.data.keyword, this.data.status)
    } catch (error) {
      this.rows = []
      this.setData({ error: error.message || '读取任务失败', results: [], total: 0 })
    }
  },
  filter(keyword, status) {
    const terms = keyword.toLowerCase().trim().split(/\s+/)
    const matches = this.rows.filter(row => terms.every(term => row.terms.indexOf(term) >= 0))
    const counts = { all: matches.length, prepare: 0, active: 0, done: 0 }
    matches.forEach(row => { counts[row.summary.phase]++ })
    const tabs = statuses.map(id => ({ id, name: phases[id] || '全部', count: counts[id] }))
    const results = matches.map(row => row.summary).filter(t => status === 'all' || t.phase === status)
    this.setData({ keyword, status, tabs, results, total: this.rows.length, error: '' })
  },
  search(e) {
    this.filter(e.detail.value, this.data.status)
  },
  clear() {
    this.filter('', this.data.status)
  },
  choose(e) {
    this.filter(this.data.keyword, e.currentTarget.dataset.id)
  },
  reset() {
    this.filter('', 'all')
  },
  create() {
    return require('../../core/quick-list')(this)
  }
})
