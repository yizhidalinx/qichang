'use strict'

const catalog = require('./catalog')
const store = require('./store')
const { reuse } = require('./domain')
const { planLocal } = require('./planner')
const { go, notice } = require('./view')

// 选择和确认只在当前页面进行。取消、无效选择和权限变化都不应留下任务。
function prompt(method, options) {
  return new Promise(resolve => wx[method]({
    ...options,
    success: resolve,
    fail: error => {
      if (!/cancel/i.test(error.errMsg || '')) notice('暂时无法打开，请重试')
      resolve(null)
    }
  }))
}

async function choose(rows, label) {
  const picked = await prompt('showActionSheet', { alertText: label, itemList: rows.map(row => row.label) })
  return picked && rows[picked.tapIndex]
}

function template(id) {
  const row = catalog.pick(id)
  if (!row) throw Error('未找到这份模板')
  const { scene, title, items, stops } = catalog.clone(row)
  return { scene, title, templateId: id, items, stops }
}

async function confirmList(input, title) {
  const names = input.items.slice(0, 5).map(v => v.name + ' × ' + v.qty).join('、')
  const more = input.items.length > 5 ? '等 ' + input.items.length + ' 项' : ''
  const route = input.stops.length ? input.stops.join(' → ') + '\n' : ''
  const answer = await prompt('showModal', {
    title, content: input.title + '\n' + route + names + more,
    confirmText: '开始核对', confirmColor: '#3659ed'
  })
  return answer && answer.confirm
}

async function selectTemplate(scene, description) {
  if (!scene) {
    const label = description ? '没有匹配到清单，请选择场景' : '选择清单类型'
    const picked = await choose(catalog.scenes.map(s => ({ id: s.id, label: s.name })), label)
    if (!picked) return
    scene = picked.id
  }
  const rows = catalog.templates.filter(t => t.scene === scene)
  if (!rows.length) throw Error('未找到这个场景的清单')
  const picked = await choose(rows.map(t => ({
    id: t.id, label: '开始' + t.title + ' · ' + t.items.length + ' 项'
  })), '选择后开始核对')
  if (!picked) return
  const input = template(picked.id)
  if (description) {
    input.context = description
    input.items = planLocal(description, picked.id).items
  }
  return input
}

async function prepare(options) {
  if (options.describe) {
    const answer = await prompt('showModal', {
      title: '一句话列清单', editable: true, placeholderText: '例如，周末带 20 人去户外做志愿服务',
      confirmText: '生成清单', confirmColor: '#3659ed'
    })
    if (!answer || !answer.confirm) return
    const text = (answer.content || '').trim().slice(0, 120)
    if (!text) throw Error('请先写下要做的事')
    const plan = planLocal(text)
    if (!plan) return selectTemplate(null, text)
    const input = { ...template(plan.id), items: plan.items, context: text }
    if (await confirmList(input, '使用这份清单？')) return input
    return
  }
  if (options.from) {
    const task = store.get(options.from)
    if (!task) throw Error('原任务已不存在')
    const input = reuse(task)
    if (await confirmList(input, '复用这份清单？')) return input
    return
  }
  if (options.event) {
    const input = template('club')
    input.title = options.event.title.slice(0, 42) + ' · 物资'
    if (!await confirmList(input, '开始活动物资核对？')) return
    const state = await require('./campus').run()
    const event = state.events.find(row => row.id === options.event.id && row.canManage)
    if (!event || !state.actor || state.actor !== options.event.actor) throw Error('请重新核实主办方身份')
    return { ...input, title: event.title.slice(0, 42) + ' · 物资', context: event.place,
      campusEvent: event.id, campusOwner: state.actor }
  }
  if (options.template || options.stops) {
    const input = template(options.stops ? 'tour' : options.template)
    if (options.stops) {
      const stops = options.stops
      if (!Array.isArray(stops) || !stops.length || stops.length > 12 ||
          stops.some(name => typeof name !== 'string' || !name.trim() || name.length > 25)) {
        throw Error('请选择 1 至 12 个有效站点')
      }
      input.title = '延边出游清单'
      input.stops = stops.slice()
    }
    if (await confirmList(input, '开始核对？')) return input
    return
  }
  return selectTemplate(options.scene)
}

async function startList(page, options = {}) {
  if (page.openingList) return
  page.openingList = true
  try {
    const input = await prepare(options)
    if (!input) return
    if (typeof getCurrentPages === 'function') {
      const pages = getCurrentPages()
      if (pages.length && pages[pages.length - 1] !== page) return
    }
    if (!input.items.some(item => item.role !== 'site')) throw Error('清单中没有可核对的物品')
    const task = store.create(input)
    go('/pages/detail/index?id=' + encodeURIComponent(task.id))
  } catch (error) {
    notice(error.message || '无法打开清单')
  } finally {
    page.openingList = false
  }
}

module.exports = startList
