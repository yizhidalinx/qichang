'use strict'
const { reuse } = require('../../core/domain')
const { notice } = require('../../core/view')
const ai = require('../../core/ai')
const roles = ['gear', 'site', 'supply']
const labels = ['随行物品', '场地原物', '发放耗材']

function confirm(title, content, confirmText) {
  return new Promise(resolve => wx.showModal({
    title, content, confirmText, confirmColor: '#3659ed',
    success: r => resolve(r.confirm), fail: () => resolve(false)
  }))
}

Component({
  properties: { task: Object },
  data: { mode: '', form: {}, labels, busy: false, aiReady: false },
  observers: {
    'task.id, task.version': function () {
      if (this.session && !this.current()) this.close()
    }
  },
  lifetimes: {
    attached() { this.setData({ aiReady: ai.enabled() }) },
    detached() { this.session = null }
  },
  pageLifetimes: { hide() { if (this.data.busy) this.close() } },
  methods: {
    toggle() {
      if (this.data.busy) return
      if (this.data.mode) return this.close()
      const t = this.data.task
      if (!t || t.phase !== 'prepare') return
      this.session = { id: t.id, version: t.version }
      this.setData({ mode: 'list', aiReady: ai.enabled() })
    },
    close() {
      this.session = null
      this.setData({ mode: '', form: {}, busy: false })
    },
    current(session = this.session) {
      const t = this.data.task
      return session && session === this.session && t && t.phase === 'prepare' &&
        t.id === session.id && t.version === session.version
    },
    back() { this.setData({ mode: 'list', form: {} }) },
    edit(e) {
      if (!this.current() || this.data.busy) return
      const { task } = this.data
      const { action, index } = e.currentTarget.dataset
      if (action === 'info') {
        const { title, context, stops } = task
        return this.setData({ mode: 'info', form: { title, context, stops: stops.map(s => s.name).join('、') } })
      }
      const row = action === 'add' ? null : task.items[index]
      if (!row && task.items.length >= 30) return notice('最多添加 30 项')
      const form = row ? { name: row.name, group: row.group, qty: String(row.qty), type: roles.indexOf(row.role) }
        : { name: '', group: '', qty: '1', type: 0 }
      this.setData({ mode: 'item', index: row ? Number(index) : -1, form })
    },
    change(e) {
      const field = e.currentTarget.dataset.field
      this.setData({ ['form.' + field]: field === 'type' ? Number(e.detail.value) : e.detail.value })
    },
    // Retain item identities, but never submit checked state, loans, photos or history.
    draft() {
      const task = this.data.task
      const { title, context, items, stops } = reuse(task)
      items.forEach((item, i) => { item.id = task.items[i].id })
      return { title, context, items, stops }
    },
    submit(input) {
      if (!this.current()) return notice('清单已更新，请重新打开')
      this.triggerEvent('revise', { version: this.session.version, input })
    },
    save() {
      if (!this.current()) return
      const { form, mode, index, task } = this.data
      const input = this.draft()
      if (mode === 'info') {
        input.title = form.title.trim()
        input.context = form.context.trim()
        if (task.scene === 'tour') input.stops = form.stops.split(/[、,，\n→]+/).map(s => s.trim()).filter(Boolean)
      } else if (mode === 'item') {
        const item = { name: form.name.trim(), qty: Number(form.qty), role: roles[form.type], group: form.group.trim() }
        if (!item.group && (index < 0 || task.items[index].group)) item.group = labels[form.type]
        if (index < 0) input.items.push(item)
        else Object.assign(input.items[index], item)
      } else return
      this.submit(input)
    },
    async remove() {
      const session = this.session, { index } = this.data
      if (!this.current(session) || index < 0) return
      const input = this.draft()
      const [row] = input.items.splice(index, 1)
      if (await confirm('移除物品？', row.name + ' × ' + row.qty, '移除') && this.current(session)) this.submit(input)
    },
    async suggest() {
      if (this.data.busy || !ai.enabled() || (this.data.mode && this.data.mode !== 'list')) return
      const task = this.data.task
      if (!task || task.phase !== 'prepare') return
      if (!this.data.mode) this.session = { id: task.id, version: task.version }
      const session = this.session
      if (!this.current(session)) return
      const input = this.draft()
      if (input.items.length >= 30) return notice('清单已满 30 项')
      this.setData({ busy: true })
      try {
        const ok = await confirm('检查漏项', '将通过微信云函数向 ' + ai.provider +
          ' 提交场景、任务名称、说明和物品名称与数量。请先移除个人信息。建议经你确认后才会加入清单。', '生成建议')
        if (!ok || !this.current(session)) return
        const rows = await ai.plan({ scene: this.data.task.scene, title: input.title, context: input.context,
          items: input.items.map(({ name, qty }) => ({ name, qty })) }, () => !!this.current(session))
        if (!this.current(session)) return
        const seen = new Set(input.items.map(i => i.name))
        const extra = rows.filter(r => {
          if (seen.has(r.name)) return false
          seen.add(r.name)
          return true
        }).slice(0, 30 - input.items.length)
        if (!extra.length) return notice('没有新的补充项')
        const add = await confirm('补充 ' + extra.length + ' 项？', extra.map(r => r.name + ' × ' + r.qty).join('、'), '加入清单')
        if (add && this.current(session)) this.submit({ ...input, items: input.items.concat(extra) })
      } catch (err) {
        if (this.current(session)) notice(err.message)
      } finally {
        if (this.current(session)) {
          if (!this.data.mode) this.session = null
          this.setData({ busy: false })
        }
      }
    }
  }
})
