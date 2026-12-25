const campus = require('../core/campus')

function pad(n) { return ('0' + n).slice(-2) }
function dateFields(time) {
  const d = new Date(time + 8 * 3600000)
  return {
    date: [d.getUTCFullYear(), pad(d.getUTCMonth() + 1), pad(d.getUTCDate())].join('-'),
    time: [pad(d.getUTCHours()), pad(d.getUTCMinutes())].join(':')
  }
}
function stamp(time) {
  if (!time) return '待确认'
  const d = dateFields(time)
  const year = d.date.slice(0, 4)
  const prefix = year === dateFields(Date.now()).date.slice(0, 4) ? '' : year + '年'
  return prefix + d.date.slice(5).replace('-', '月') + '日 ' + d.time
}
function timestamp(fields) {
  const parts = (fields.date + '-' + fields.time).split(/[-:]/).map(Number)
  return Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3] - 8, parts[4])
}
function init(page, options) {
  const tab = ['manage', 'mine'].includes(options.tab) ? options.tab : 'discover'
  page.setData({ tab, id: options.id || '', editing: options.edit === '1' })
}
function open(page, path, query) {
  if (page.data.busy) return
  wx.navigateTo({ url: '/pages/' + path + '/index?tab=' + page.data.tab + '&' + query })
}

// Keep the full response off the rendering layer. Only the visible slice is sent to WXML.
async function request(page, action = 'view', payload = {}, success = '') {
  if (page.data.busy) return false
  page.setData({ busy: true, error: '' })
  try {
    const view = await campus.run(action, payload)
    page.view = view
    page.render(view)
    if (success) campus.toast(success)
    return true
  } catch (error) {
    if (action === 'view') {
      page.view = null
      page.setData({ error: error.message || '读取校园数据失败', ready: false })
    } else campus.toast(error)
    return false
  } finally {
    page.setData({ busy: false })
  }
}
function confirm(page, title, content, action, payload, message) {
  if (page.data.busy) return
  wx.showModal({
    title, content, confirmText: '确认', confirmColor: '#3659ed',
    success: r => { if (r.confirm) request(page, action, payload, message) }
  })
}
async function scan(page) {
  try {
    const code = await campus.scan()
    if (code) page.setData({ code: String(code).toUpperCase().trim() })
  } catch (error) { campus.toast(error) }
}
function checkCode(page) {
  const code = page.data.code.toUpperCase().trim()
  if (/^[A-Z0-9]{10}$/.test(code)) return code
  campus.toast('请输入 10 位核销码')
  return ''
}
function identity() { wx.navigateTo({ url: '/pages/campus-identity/index' }) }
function matches(values, keyword) {
  const terms = keyword.toLowerCase().trim().split(/\s+/)
  const text = values.join(' ').toLowerCase()
  return terms.every(t => text.indexOf(t) >= 0)
}
module.exports = { init, open, request, confirm, scan, checkCode, identity, dateFields, stamp, timestamp, matches }
