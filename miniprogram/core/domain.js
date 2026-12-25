'use strict'

const { scenes } = require('./catalog')
const roles = ['gear', 'site', 'supply']
const shotKeys = ['before', 'after', 'check', 'baseline']

function ensure(condition, message) {
  if (!condition) throw new Error(message)
}

// Use exact legacy identifiers. A user's title or item name is never a deletion signal.
function isRetired(task) {
  return task.scene === 'work' || task.templateId === 'shift' || task.templateId === 'tools'
}

function checkScene(task) {
  ensure(task && scenes.some(s => s.id === task.scene), '请选择有效场景')
  const templateId = text(task.templateId, '模板编号', true)
  ensure(!isRetired({ scene: task.scene, templateId }), '该清单已下线')
  return templateId
}

function text(value, field, optional) {
  if (optional && value == null) return ''
  ensure(typeof value === 'string' && (optional || value.trim()), '请填写' + field)
  return value.trim()
}

function quantity(value, signed) {
  ensure(Number.isSafeInteger(value) && (signed ? value !== 0 : value > 0),
    signed ? '发放或撤回数量必须是非零整数' : '数量必须是正整数')
  return value
}

function find(rows, id, label) {
  const row = rows.find(entry => entry.id === id)
  ensure(row, '未找到' + label)
  return row
}

// Only carry the baseline across tasks. Never copy runtime fields from a template.
function reuse(task) {
  checkScene(task)
  return {
    scene: task.scene,
    title: task.title,
    templateId: task.templateId,
    context: task.context,
    items: task.items.map(({ name, qty, group, role }) => ({ name, qty, group, role })),
    stops: task.stops.map(stop => stop.name)
  }
}

function newItem(entry, id) {
  ensure(entry && roles.indexOf(entry.role) !== -1, '请选择有效核对项类型')
  return {
    id,
    name: text(entry.name, '核对项名称'),
    qty: quantity(entry.qty),
    group: text(entry.group, '分组', true),
    role: entry.role,
    checked: false,
    issued: 0,
    loans: []
  }
}

function create(input) {
  const templateId = checkScene(input)
  ensure(Array.isArray(input.items) && input.items.length, '请至少添加一个核对项')
  const stops = input.stops == null ? [] : input.stops
  ensure(Array.isArray(stops), '站点必须是列表')
  const at = Date.now()
  const id = 't' + at.toString(36) + '_' + Math.random().toString(36).slice(2, 10)
  const items = input.items.map((entry, index) => newItem(entry, id + '_i' + index))
  return {
    id,
    scene: input.scene,
    title: text(input.title, '任务名称'),
    templateId,
    context: text(input.context, '场景说明', true),
    createdAt: at,
    updatedAt: at,
    version: 1,
    phase: 'prepare',
    items,
    shots: { before: '', after: '', check: '' },
    issues: [],
    stops: stops.map((name, index) => ({
      id: id + '_s' + index, name: text(name, '站点名称'), done: false
    })),
    history: [{ at, text: '创建任务' }]
  }
}

function revise(task, input) {
  ensure(task.phase === 'prepare', '仅准备中的任务可以修改清单')
  ensure(input && Array.isArray(input.items) && input.items.length >= 1 && input.items.length <= 30,
    '清单应包含 1 到 30 项')
  const ids = new Set()
  const names = new Set()
  const items = Array.from(input.items, (entry, index) => {
    const old = entry && entry.id != null ? find(task.items, entry.id, '核对项') : null
    // Include the revision so removing an item never gives a later item its id.
    const id = old ? old.id : task.id + '_i' + task.version + '_' + index
    ensure(!ids.has(id), '核对项编号重复')
    ids.add(id)
    const item = newItem(entry, id)
    ensure(item.qty <= 999, '数量不能超过 999')
    const key = JSON.stringify([item.group, item.name])
    ensure(!names.has(key), '同一分组已有该物品，请修改数量')
    names.add(key)
    if (old && ['name', 'group', 'role', 'qty'].every(field => item[field] === old[field])) return old
    return item
  })
  ensure(items.some(item => item.role !== 'site'), '请至少添加一件随行物品或耗材')
  if (task.scene === 'tour') {
    ensure(Array.isArray(input.stops) && input.stops.length >= 1 && input.stops.length <= 12,
      '行程应包含 1 到 12 个站点')
    task.stops = Array.from(input.stops, (name, index) => ({
      id: task.id + '_s' + index, name: text(name, '站点名称'), done: false
    }))
  }
  task.title = text(input.title, '任务名称')
  task.context = text(input.context, '场景说明', true)
  task.items = items
  return '修改清单'
}

function borrowed(item) {
  return item.loans.reduce((sum, loan) => sum + loan.qty, 0)
}

function expected(task, item) {
  // The caller may still hold an item from an earlier version of the same task.
  const current = find(task.items, item && item.id, '核对项')
  return current.qty - borrowed(current) - current.issued
}

function stats(task) {
  const rows = task.phase === 'prepare' ? task.items.filter(i => i.role !== 'site') : task.items
  const total = rows.length
  const checked = rows.filter(i => i.checked).length
  const outstanding = task.items.reduce((sum, item) => sum + borrowed(item), 0)
  const unresolved = task.issues.filter(i => !i.resolved).length
  const blockers = []
  if (total > checked) blockers.push('还有 ' + (total - checked) + ' 项未核对')
  if (task.phase === 'active') {
    const remaining = task.stops.filter(stop => !stop.done).length
    if (outstanding) blockers.push('还有 ' + outstanding + ' 件未归还')
    if (unresolved) blockers.push('还有 ' + unresolved + ' 个异常未处理')
    if (remaining) blockers.push('还有 ' + remaining + ' 个站点未完成')
  }
  return {
    total, checked, outstanding, unresolved, blockers,
    progress: total ? Math.floor(checked * 100 / total) : 100,
    canAdvance: task.phase !== 'done' && !blockers.length
  }
}

function snapshot(task) {
  checkScene(task)
  const { total, checked, progress, outstanding, unresolved } = stats(task)
  return { scene: task.scene, phase: task.phase, total, checked, progress, outstanding, unresolved }
}

function changeStock(task, action) {
  ensure(task.phase === 'active', '请先开始任务再借还或发放')
  const item = find(task.items, action.itemId, '核对项')
  const qty = quantity(action.qty, action.type === 'issueSupply')
  let message
  if (action.type === 'issueSupply') {
    ensure(item.role === 'supply', '仅耗材可以发放或撤回')
    ensure(item.issued + qty >= 0, '撤回数量超过已发放数量')
    ensure(item.issued + qty <= item.qty, '发放数量超过剩余数量')
    item.issued += qty
    message = (qty > 0 ? '发放' : '撤回发放') + ' ' + item.name + ' × ' + Math.abs(qty)
  } else {
    ensure(item.role === 'gear', '仅器材可以借还')
    if (action.type === 'lend') {
      const who = text(action.who, '借用人')
      ensure(qty <= expected(task, item), '借出数量超过可用数量')
      item.loans.push({ id: task.id + '_l' + task.version, who, qty })
      message = who + ' 借走 ' + item.name + ' × ' + qty
    } else {
      const loan = find(item.loans, action.loanId, '待归还记录')
      ensure(qty <= loan.qty, '归还数量超过该笔未还数量')
      loan.qty -= qty
      if (!loan.qty) item.loans = item.loans.filter(entry => entry.id !== loan.id)
      message = loan.who + ' 归还 ' + item.name + ' × ' + qty
    }
  }
  item.checked = false
  return message
}

function transition(task, action) {
  const type = action.type
  ensure(task.phase !== 'done' || type === 'reopen', '任务已完成，请先重新打开')
  switch (type) {
    case 'revise':
      return revise(task, action.input)
    case 'check': {
      const item = find(task.items, action.itemId, '核对项')
      ensure(item.role !== 'site' || task.phase === 'active', '开始任务后才能核对场地')
      ensure(typeof action.checked === 'boolean', '请选择核对状态')
      if (action.count !== undefined) {
        ensure(action.checked && item.role !== 'site' && action.count === expected(task, item),
          '清点数量与应见数不符，请重新核对')
        item.checked = true
        return '人工确认 ' + item.name + '，实见 ' + action.count + ' 件'
      }
      item.checked = action.checked
      return (item.checked ? '已核对 ' : '取消核对 ') + item.name
    }
    case 'start':
    case 'finish': {
      const start = type === 'start'
      ensure(task.phase === (start ? 'prepare' : 'active'), start ? '仅准备中的任务可开始' : '请先开始任务')
      const status = stats(task)
      ensure(status.canAdvance, status.blockers.join('，'))
      task.phase = start ? 'active' : 'done'
      if (start) task.items.forEach(item => { item.checked = false })
      return start ? '开始任务，重新核对清单' : '完成任务'
    }
    case 'reopen':
      ensure(task.phase === 'done', '仅已完成的任务可重新打开')
      task.phase = 'active'
      return '重新打开任务'
    case 'lend':
    case 'return':
    case 'issueSupply':
      return changeStock(task, action)
    case 'issue': {
      const description = text(action.text, '异常说明')
      const photo = text(action.photo, '照片路径', true)
      if (action.itemId) find(task.items, action.itemId, '核对项').checked = false
      task.issues.push({ id: task.id + '_e' + task.version, text: description, photo, resolved: false })
      return '记录异常 ' + description
    }
    case 'resolve': {
      const issue = find(task.issues, action.issueId, '异常记录')
      ensure(!issue.resolved, '该异常已处理')
      issue.resolved = true
      return '已处理异常 ' + issue.text
    }
    case 'shot': {
      const index = shotKeys.indexOf(action.key)
      ensure(index !== -1, '请选择有效照片类型')
      task.shots[action.key] = text(action.path, '照片路径')
      return '保存' + ['场地使用前', '场地复位后', '核对', '物品基准'][index] + '照片'
    }
    case 'stop': {
      ensure(task.phase === 'active', '开始任务后才能更新站点')
      const stop = find(task.stops, action.stopId, '站点')
      ensure(typeof action.done === 'boolean', '请选择站点状态')
      stop.done = action.done
      return (stop.done ? '完成站点 ' : '取消完成站点 ') + stop.name
    }
    default:
      throw new Error('不支持该操作')
  }
}

function apply(task, action) {
  checkScene(task)
  ensure(task && Array.isArray(task.items) && ['prepare', 'active', 'done'].indexOf(task.phase) >= 0, '任务数据无效')
  ensure(action && typeof action.type === 'string', '请选择操作')
  // Persisted tasks contain only JSON values. Never mutate a caller's nested rows.
  const next = JSON.parse(JSON.stringify(task))
  const message = transition(next, action)
  next.version++
  next.updatedAt = Math.max(Date.now(), task.updatedAt)
  next.history.unshift({ at: next.updatedAt, text: message })
  return next
}

module.exports = { create, apply, stats, expected, snapshot, reuse, isRetired }
