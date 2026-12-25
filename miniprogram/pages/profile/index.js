const store = require('../../core/store')
const ai = require('../../core/ai')
const { simple, notice } = require('../../core/view')

const sections = [
  {
    id: 'help', icon: 'circle-help', title: '使用帮助',
    lines: [
      '选好清单后直接进入任务详情，准备阶段可点「调整清单」修改物品、分组和数量。',
      '进入下一阶段后重新核对。借还按人登记，发放按批次记录，数量变化后请再次清点。',
      '核对时可拍照留证。核实待办、归还物资、处理异常并完成行程站点后，点底部按钮完成任务。',
      '打开任务的回执可查看当前结果。复用清单会新建任务，原记录仍保留。'
    ]
  },
  {
    id: 'privacy', icon: 'shield-check', title: '本机数据与隐私',
    lines: [
      '关注、报名、队伍进度与个人行程复盘跟随当前账号。队内用编号展示进度，不持续采集位置。活动与路线的访问渠道、回访日期用于汇总统计。',
      '助手本地检索不上传问题。选择云端功能并确认后，才会提交问题及引用片段、所选照片或录音。请先移除个人信息。月卡演示仅使用本机样本，不扣费。',
      '任务和留证照片保存在本机。换设备或清除小程序数据后，原记录可能丢失。',
      '本地场景匹配在手机完成。每次确认后，微信云函数才会向 ' + ai.provider +
        ' 提交材料。检查漏项时提交场景、标题、说明、物品名称和数量。识图时提交物品编号与名称、实拍照和已添加的物品基准照。',
      '请避开证件、人脸和敏感信息。分享前请核对回执内容，删除本机记录不会撤回已分享的信息。'
    ]
  },
  { id: 'manage', icon: 'archive', title: '管理本机任务' }
]

Page({
  data: { sections, expanded: '', tasks: [], metrics: [], cloud: false, error: '' },
  onShow() {
    this.refresh()
  },
  refresh() {
    this.setData({ cloud: ai.enabled() })
    try {
      const tasks = store.list().map(t => Object.assign(simple(t), { version: t.version }))
      const metrics = [
        { label: '全部任务', value: tasks.length },
        { label: '已完成', value: tasks.filter(t => t.phase === 'done').length },
        { label: '待归还物品', value: tasks.reduce((n, t) => n + t.outstanding, 0) },
        { label: '待处理异常', value: tasks.reduce((n, t) => n + t.unresolved, 0) }
      ]
      this.setData({ tasks, metrics, error: '' })
    } catch (error) {
      this.setData({ tasks: [], metrics: [], error: error.message || '读取本机记录失败' })
    }
  },
  toggle(e) {
    const id = e.currentTarget.dataset.id
    this.setData({ expanded: this.data.expanded === id ? '' : id })
  },
  removeOne(e) {
    const task = this.data.tasks.find(t => t.id === e.currentTarget.dataset.id)
    if (!task || this.confirming) return
    this.confirming = true
    const release = () => { this.confirming = false }
    wx.showModal({
      title: '删除这条任务？',
      content: '「' + task.title + '」\n' + task.label + ' · 更新于 ' + task.time +
        '\n待归还 ' + task.outstanding + ' 件，待处理 ' + task.unresolved + ' 项。',
      confirmText: '继续', confirmColor: '#3659ed', fail: release,
      success: first => {
        if (!first.confirm) return release()
        wx.showModal({
          title: '确认永久删除？',
          content: '「' + task.title + '」的本机清单、留证照片和操作记录将一并删除，删除后无法恢复。',
          confirmText: '删除', confirmColor: '#cf3d37', complete: release,
          success: second => {
            if (!second.confirm) return
            try {
              const current = store.get(task.id)
              if (!current || current.version !== task.version) throw new Error('任务已更新，请重新选择')
              store.remove(task.id)
              notice('已删除这条任务')
            } catch (error) {
              notice(error.message || '删除失败，请重试')
            }
            this.refresh()
          }
        })
      }
    })
  }
})
