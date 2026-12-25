'use strict'

const store = require('../../core/store')
const { simple, go } = require('../../core/view')

Page({
  data: { pending: [], recent: [], total: 0, outstanding: 0, unresolved: 0, error: false },
  onShow() {
    if (wx.hideShareMenu) wx.hideShareMenu()
    try {
      const cards = store.list().map(simple)
      const pending = cards.filter(card => card.outstanding || card.unresolved)
      this.setData({
        pending, recent: cards.slice(0, 5), total: cards.length, error: false,
        outstanding: pending.reduce((sum, card) => sum + card.outstanding, 0),
        unresolved: pending.reduce((sum, card) => sum + card.unresolved, 0)
      })
    } catch (_) {
      this.setData({ pending: [], recent: [], total: 0, outstanding: 0, unresolved: 0, error: true })
    }
  },
  openDetail(e) {
    go('/pages/detail/index?id=' + encodeURIComponent(e.currentTarget.dataset.id))
  },
  openReport(e) {
    go('/pages/report/index?id=' + encodeURIComponent(e.currentTarget.dataset.id))
  },
  createTask() {
    return require('../../core/quick-list')(this)
  },
  allTasks() {
    wx.reLaunch({ url: '/pages/tasks/index' })
  }
})
