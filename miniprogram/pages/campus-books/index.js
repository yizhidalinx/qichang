const ui = require('../campus-common')
const api = require('../../core/campus')
function isbnDigits(value) { return String(value || '').replace(/[\s-]/g, '').toUpperCase() }
function validISBN(code) {
  if (/^97[89]\d{10}$/.test(code)) return code.split('').reduce((n, v, i) => n + Number(v) * (i % 2 ? 3 : 1), 0) % 10 === 0
  if (/^\d{9}[\dX]$/.test(code)) return code.split('').reduce((n, v, i) => n + (v === 'X' ? 10 : Number(v)) * (10 - i), 0) % 11 === 0
  return false
}

const tabs = [{ id: 'discover', name: '找书' }, { id: 'mine', name: '我的借阅' }, { id: 'manage', name: '图书管理' }]
const sources = [{ id: 'all', name: '全部' }, { id: 'library', name: '馆藏' }, { id: 'peer', name: '同学共享' }]
const labels = { borrowed: '借阅中', reserved: '待取书', returned: '已归还', cancelled: '已取消', expired: '已失效' }
function loanInfo(loan, now) {
  const overdue = loan.status === 'borrowed' && now >= loan.dueAt
  const pending = loan.status === 'reserved'
  const borrowed = loan.status === 'borrowed'
  return Object.assign({}, loan, {
    label: overdue ? '已逾期' : labels[loan.status],
    color: overdue || pending ? 'warning' : borrowed ? 'success' : 'quiet',
    canRenew: borrowed && !overdue && !loan.renewed,
    live: pending || borrowed, timeLabel: ui.stamp(loan.expiresAt),
    time: pending ? ui.stamp(loan.expiresAt) + ' 前取书' :
      borrowed ? '应还 ' + ui.stamp(loan.dueAt) + (loan.renewed ? ' · 已续借' : '') : ''
  })
}
function bookInfo(b, me, loans) {
  const self = b.source === 'peer' && b.owner === me.id
  const mine = loans.filter(l => l.userId === me.id)
  const activeLoan = mine.find(l => l.live) || null
  const reserved = loans.filter(l => l.status === 'reserved').length
  const borrowed = loans.filter(l => l.status === 'borrowed').length
  return Object.assign({}, b, {
    tone: b.title.charCodeAt(0) % 5, coverTitle: b.title.slice(0, 14),
    sourceName: b.source === 'peer' ? '同学共享' : '馆藏',
    canReserve: b.active && b.available > 0 && !self && !activeLoan,
    status: !b.active ? '暂停预约' : self ? '我的共享' : b.available > 0 ? '可借 ' + b.available + ' 册' : '已借完',
    activeLoan, reserved, borrowed, last: activeLoan || mine[0] || null
  })
}
Page({
  data: {
    tabs, sources, tab: 'discover', editing: false, id: '', ready: false, busy: false, error: '',
    source: 'all', keyword: '', code: '', rows: [], detail: null, filter: 'live',
    form: { title: '', author: '', isbn: '', description: '', days: '14', total: '1', location: '', source: 'peer' }
  },
  onLoad(options) {
    ui.init(this, options)
    if (this.data.editing) wx.setNavigationBarTitle({ title: '添加图书' })
    else if (this.data.id) wx.setNavigationBarTitle({ title: '图书详情' })
  },
  onShow() { return this.refresh() },
  async onPullDownRefresh() {
    try { await this.refresh() } finally { wx.stopPullDownRefresh() }
  },
  refresh() { return ui.request(this) },
  render(v) {
    const { id, tab, source, keyword, filter } = this.data
    const verified = v.me.status === 'approved'
    const admin = v.me.role === 'admin'
    const now = Date.now()
    const byBook = {}
    v.loans.forEach(l => {
      if (!byBook[l.bookId]) byBook[l.bookId] = []
      byBook[l.bookId].push(loanInfo(l, now))
    })
    const books = v.books.map(b => bookInfo(b, v.me, byBook[b.id] || []))
    const rows = this.data.editing || id ? [] : books.filter(b =>
      (tab === 'mine' ? b.last : tab === 'manage' ? b.canManage : b.active) &&
      (source === 'all' || source === b.source) &&
      ui.matches([b.title, b.author, b.isbn, isbnDigits(b.isbn), b.location, b.ownerName], keyword))
    if (tab === 'mine') rows.sort((a, b) => Number(b.last.live) - Number(a.last.live))
    const detail = books.find(b => b.id === id) || null
    const managing = !!(detail && detail.canManage && tab === 'manage')
    const loans = byBook[id] || []
    const records = loans.filter(l => managing ? (filter === 'all' || l.live) : l.userId === v.me.id && !l.live)
    this.setData({ verified, admin, ready: true, rows, detail, managing, records })
  },
  changeTab(e) {
    this.setData({ tab: e.currentTarget.dataset.id, keyword: '', source: 'all' })
    this.render(this.view)
  },
  chooseSource(e) {
    this.setData({ source: e.currentTarget.dataset.id })
    this.render(this.view)
  },
  search(e) {
    this.setData({ keyword: e.detail.value || '' })
    this.render(this.view)
  },
  open(e) { ui.open(this, 'campus-books', 'id=' + encodeURIComponent(e.currentTarget.dataset.id)) },
  publish() { ui.open(this, 'campus-books', 'edit=1') },
  identity() { ui.identity() },
  manage() {
    this.setData({ tab: 'manage' })
    this.render(this.view)
  },
  chooseRecords(e) {
    this.setData({ filter: e.currentTarget.dataset.id })
    this.render(this.view)
  },
  reserve() {
    if (!this.data.verified) return this.identity()
    const b = this.data.detail
    ui.confirm(this, '确认预约？', '《' + b.title + '》\n请在 24 小时内前往' + b.location + '，出示取书码领取。',
      'reserve', { bookId: b.id }, '预约成功')
  },
  ticket() {
    const b = this.data.detail
    if (b.activeLoan && b.activeLoan.code) api.ticket(b.activeLoan.code, b.title, b.activeLoan.id)
  },
  cancel() {
    const b = this.data.detail
    ui.confirm(this, '取消预约？', '将释放《' + b.title + '》的预留名额。', 'cancelLoan', { loanId: b.activeLoan.id }, '预约已取消')
  },
  renew() {
    const b = this.data.detail
    ui.confirm(this, '续借 ' + b.days + ' 天？', '每次借阅只能续借一次。续借后应还时间为 ' + ui.stamp(b.activeLoan.dueAt + b.days * 86400000) + '。',
      'renew', { loanId: b.activeLoan.id }, '续借成功')
  },
  toggle() {
    const b = this.data.detail
    ui.confirm(this, b.active ? '暂停新预约？' : '重新上架？', '《' + b.title + '》\n已有预约与借阅记录不受影响。',
      'toggleBook', { bookId: b.id }, b.active ? '已暂停预约' : '已重新上架')
  },
  scan() { return ui.scan(this) },
  scanISBN() {
    wx.scanCode({
      scanType: ['barCode'],
      success: r => {
        const code = isbnDigits(r.result)
        if (!validISBN(code)) return api.toast('请对准书背上的 ISBN 条码')
        if (!this.data.editing) {
          this.setData({ keyword: code, source: 'all' })
          this.render(this.view)
          return
        }
        const found = this.view.books.find(b => isbnDigits(b.isbn) === code)
        const patch = { 'form.isbn': code }
        if (found) {
          if (!this.data.form.title.trim()) patch['form.title'] = found.title
          if (!this.data.form.author.trim()) patch['form.author'] = found.author
        }
        this.setData(patch)
        api.toast(found ? '已匹配校内书目，请核对' : '已录入 ISBN，请补全新书资料')
      },
      fail: e => { if (!/cancel/i.test(e.errMsg || '')) api.toast('识别失败，可手动输入 ISBN') }
    })
  },
  async checkout() {
    const code = ui.checkCode(this)
    if (code && await ui.request(this, 'checkout', { bookId: this.data.id, code }, '已确认取书')) this.setData({ code: '' })
  },
  receive(e) {
    const record = this.data.records.find(l => l.id === e.currentTarget.dataset.id)
    if (!record) return
    ui.confirm(this, '已收到归还的书？', record.name + ' · ' + record.number + '\n《' + record.title + '》',
      'returnBook', { loanId: record.id }, '已确认归还')
  },
  input(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }) },
  selectType(e) { this.setData({ 'form.source': e.currentTarget.dataset.id }) },
  async save() {
    const f = this.data.form
    const payload = {
      source: f.source, title: f.title.trim(), author: f.author.trim(), isbn: f.isbn.trim(),
      location: f.location.trim(), days: Number(f.days), total: Number(f.total), description: f.description.trim()
    }
    if (!payload.title || !payload.author || !payload.location) return api.toast('请补全书名、作者和取书地点')
    if (!Number.isInteger(payload.days) || payload.days < 1 || payload.days > 365) return api.toast('借期须为 1 至 365 天')
    if (!Number.isInteger(payload.total) || payload.total < 1 || payload.total > 9999) return api.toast('请填写有效册数')
    if (await ui.request(this, 'createBook', payload, '图书已上架')) wx.navigateBack()
  }
})
