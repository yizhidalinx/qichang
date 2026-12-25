'use strict'
const { scenes } = require('../../core/catalog')
const { notice, go } = require('../../core/view')
const campus = require('../../core/campus')
const copilot = require('../../core/copilot')
const remote = require('../../core/copilot-remote')
const input = require('../../core/copilot-input')
const { provider } = require('../../core/ai-config')

const prompts = {
  campus: ['找能报名的活动，看看和课表冲突吗', '帮我写活动邀请文案'],
  tour: ['周末先去延边博物馆再逛市场，怎么预约？帮我列装备', '按这条路线帮我写一篇游记草稿'],
  life: ['500克12元和1千克20元哪个划算', '怎么管理即将续费的账单？'],
  public: ['义卖要准备什么？', '帮我写一份志愿招募文案']
}
const hints = {
  campus: '问活动、查冲突，或写一段邀请',
  tour: '说说想去哪里、想看什么',
  life: '输入两件商品的价格和规格',
  public: '策划一次志愿活动或公益集市'
}
const topics = { campus: '活动与课表', life: '比价与提醒', tour: '路线与预约', public: '物资与招募' }
const sensitiveMessage = '发现可能的敏感信息，仅显示本机结果。请去掉账号、票码、密钥或个人记录后再查。'
const automatic = {
  auto: true, hint: '说说你想查的活动、地点或商品',
  examples: [prompts.campus[0], prompts.tour[0], prompts.life[0], prompts.public[1]]
}
const paths = [
  'pages/campus-events', 'pages/campus-schedule', 'pages/campus-books', 'pages/teams', 'pages/community',
  'travel/routes', 'travel/group', 'travel/place', 'travel/pass',
  'life/compare', 'life/ledger', 'life/manager', 'life/item'
]
const empty = {
  result: null, draft: '', cloudText: '', cited: [], expanded: false,
  error: '', note: '', media: null, previewed: false, canGenerate: false, editing: false, review: null,
  micDenied: false, correction: '', draftCount: '', responseCount: ''
}
function countText(text) {
  const full = Array.from((text || '').replace(/\s/g, ''))
  const body = full.filter(ch => !/[，。！？、；：“”‘’《》【】〔〕（）…—,.!:;?()]/.test(ch))
  return full.length ? '正文 ' + body.length + ' 字 · 含标点 ' + full.length + ' 字符' : ''
}

function placeCorrection(text) {
  const candidate = text.replace(/(?:盐集|延集|沿吉|盐吉|严吉|严集)(?=西市场|水上市场|市区|博物馆)/g, '延吉')
  return candidate !== text ? candidate : ''
}

function internal(url) {
  const match = /^\/([a-z-]+\/[a-z-]+)\/index(?:\?[a-zA-Z0-9%=&_-]+)?$/.exec(url)
  return !!match && paths.includes(match[1])
}
function compact(value) {
  const s = typeof value.normalize === 'function' ? value.normalize('NFKC') : value
  return s.toLowerCase().replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '')
}
function privateText(value) {
  const s = compact(value)
  return /学号|身份证|证件号|手机号|微信[号:]|核销码|签到码|取书码|验证码|票码|取票号|密码|我的课表:|[帐账][户号本单]|用户名|密钥|秘钥|口令|银行卡|收支明细|记账|交易记录|消费记录|流水明细/.test(s) ||
    /wxid|openid|unionid|account|user[_-]?(?:id|name)|api[_-]?key|secret|password|bearer|token|sk[-_]|[a-z\d._+-]+@|(?:https?|wxfile):\/\//.test(s) ||
    /\d{7,}|1[3-9]\d-?\d{4}-?\d{4}|\b[a-z\d]{5}-?[a-z\d]{5}\b|[a-z\d_-]{20,}/.test(s)
}
function referencesPrivateField(text, view) {
  if (!view) return false
  const content = compact(text)
  const matches = value => typeof value === 'string' && value.trim().length >= 2 && content.includes(compact(value))
  const account = user => user && [user.name, user.number, user.id, user.openid].some(matches)
  return account(view.me) || (view.users || []).some(account) ||
    (view.schedules || []).some(item => matches(item.title) || matches(item.note)) ||
    (view.signups || []).some(item => matches(item.code)) ||
    (view.loans || []).some(item => matches(item.code))
}
function capabilities() {
  const ask = remote.enabled('ask'), draft = remote.enabled('draft')
  const tasks = [ask && '资料问答', draft && '草稿生成'].filter(Boolean)
  return {
    tasks: tasks.join('、'), imageReady: remote.enabled('image'), voiceReady: remote.enabled('voice')
  }
}
function sceneInfo(scene, id) {
  const examples = prompts[scene].slice()
  if (scene === 'campus' && id) examples[0] = '这场活动和我的课表冲突吗？'
  if (scene === 'tour' && id) examples[0] = '这条路线怎么走，怎么预约？'
  if (scene === 'tour' && !id) examples[1] = '按「从馆藏看向街巷」这条路线，帮我写一篇游记草稿'
  return { scene, examples, hint: hints[scene] }
}
function confirm(title, content, confirmText) {
  return new Promise(resolve => wx.showModal({
    title, content, confirmText, confirmColor: '#3659ed',
    success: r => resolve(!!r.confirm), fail: () => resolve(false)
  }))
}

Page({
  data: {
    ...empty, ...sceneInfo('campus'), scenes: scenes.map(({ id, name }) => ({ id, name, topic: topics[id] })),
    question: '', busy: '', recording: false, playing: false, imageReady: false, voiceReady: false,
    provider: provider || 'DeepSeek', tasks: '', linked: false, auto: false, journalNote: ''
  },
  onLoad(options = {}) {
    this.alive = true
    this.visit = 0
    const selected = scenes.some(s => s.id === options.scene)
    const scene = selected ? options.scene : 'campus'
    this.id = /^[A-Za-z0-9_-]{1,96}$/.test(options.id || '') ? options.id : ''
    const journal = scene === 'tour' && options.mode === 'journal'
    this.setData({
      ...sceneInfo(scene, this.id), ...(!selected && !this.id ? automatic : {}),
      linked: !!this.id, question: journal ? prompts.tour[1] : '', ...capabilities()
    })
    if (journal && this.getOpenerEventChannel) {
      const channel = this.getOpenerEventChannel()
      if (channel && channel.on) channel.on('tripJournal', ({ note }) => {
        if (!this.alive || !this.data.linked || this.data.busy || this.data.result || this.data.question !== prompts.tour[1] ||
            typeof note !== 'string' || !note.trim()) return
        this.setData({ journalNote: note.trim() })
      })
    }
  },
  available(kind) {
    if (remote.enabled(kind)) return true
    this.setData({
      ...capabilities(), review: null, canGenerate: false,
      error: '这项云端功能已停用，仍可使用本机查询。'
    })
    return false
  },
  onHide() {
    this.visit++
    if (this.data.review) this.setData({ review: null })
    this.stopPlayback()
    if (this.stopRecording) this.stopRecording(false)
  },
  onUnload() {
    this.alive = false
    if (this.stopRecording) this.stopRecording(true)
    this.stopPlayback()
  },
  switchScene(e) {
    const scene = e.currentTarget.dataset.scene
    if (this.data.busy || this.data.recording || this.data.media) return
    if (scene !== 'auto' && !scenes.some(s => s.id === scene)) return
    if (scene === this.data.scene && !this.id && !this.data.auto) return
    this.stopPlayback()
    this.id = ''
    const settings = scene === 'auto' ? automatic : { ...sceneInfo(scene), auto: false }
    const reset = this.data.result && this.data.result.scene
    this.setData({ ...empty, ...settings, linked: false, journalNote: '', question: reset ? '' : this.data.question })
  },
  type(e) {
    if (this.data.busy || this.data.recording) return
    this.setData({ ...(this.data.media ? {} : empty), question: e.detail.value })
  },
  example(e) {
    if (this.data.busy || this.data.recording || this.data.media) return
    const question = this.data.examples[e.currentTarget.dataset.index]
    if (!question) return
    this.setData({ question })
    return this.ask()
  },
  clear() {
    if (this.data.busy || this.data.recording) return
    this.stopPlayback()
    this.setData({ ...empty, question: '', journalNote: '' })
  },
  async ask() {
    if (this.data.busy || this.data.recording || this.data.media) return
    const question = this.data.question.trim()
    if (!question || question.length > 1000) return notice('请输入 1 至 1000 字的问题')
    this.stopPlayback()
    const scene = this.data.auto ? copilot.inferScene(question) : this.data.scene
    this.setData({ ...empty, ...capabilities(), busy: 'local' })
    try {
      let view, note = ''
      if (scene === 'campus') {
        try {
          view = await campus.run()
          if (view.demo) note = '校园演示数据'
        } catch (e) { note = '校园服务未连接，暂时查不到报名和课表。' }
      }
      if (!this.alive) return
      // Keep the linked journal outside the editable question and cloud preview.
      const journal = scene === 'tour' && this.data.journalNote && /游记|旅行日记|复盘/.test(question)
      const localQuestion = journal ? question + '\n我的复盘：' + this.data.journalNote : question
      if (localQuestion.length > 1000) return notice('问题与复盘合计需在 1000 字内')
      const reply = copilot.plan({ scene, question: localQuestion, view, id: this.id, now: Date.now() })
      const { answer, sources, steps, kind } = reply
      const actions = reply.actions.filter(a => internal(a.url))
      const prompt = question.split(/\n我的复盘[：:]/)[0].trim()
      const fields = [prompt, ...sources.map(s => s.title + '\n' + s.text)]
      const sensitive = fields.some(privateText) || referencesPrivateField(fields.join('\n'), view)
      const enabled = remote.enabled(kind)
      const canGenerate = enabled && !!prompt && sources.length > 0 && !sensitive
      const area = scenes.find(s => s.id === scene)
      this.setData({
        result: {
          answer, sources, steps, actions, kind, sensitive, enabled, scene, area: area ? area.name : '',
          prompt, omittedReview: prompt !== localQuestion
        },
        draft: reply.draft || '', draftCount: countText(reply.draft), canGenerate, note,
        error: enabled && sensitive && sources.length ? sensitiveMessage : ''
      })
    } catch (e) {
      if (this.alive) this.setData({ error: '暂时没能整理出答案，请换个关键词试试。' })
    } finally {
      if (this.alive) this.setData({ busy: '' })
    }
  },
  reviewPrompt() {
    const { result, busy, canGenerate } = this.data
    if (busy || !result || !canGenerate || !this.available(result.kind)) return
    // Public citations get per-request numbers. Local ids, source URLs and
    // the full result (including personal schedule checks) are never sent.
    const sources = result.sources.map(({ title, text }, i) => ({
      id: 'ref-' + (i + 1), title: title.trim(), text: text.trim(), selected: true
    }))
    this.setData({
      review: { question: result.prompt, sources, count: sources.length },
      expanded: false, error: ''
    }, () => {
      if (this.alive && this.data.review && wx.pageScrollTo) wx.pageScrollTo({ selector: '#send-review', duration: 200 })
    })
  },
  toggleSource(e) {
    const { review, busy } = this.data
    if (!review || busy) return
    const index = Number(e.currentTarget.dataset.index)
    if (!review.sources[index]) return
    const sources = review.sources.map((s, i) => i === index ? { ...s, selected: !s.selected } : s)
    this.setData({ review: { ...review, sources, count: sources.filter(s => s.selected).length } })
  },
  cancelReview() {
    if (!this.data.busy) this.setData({ review: null, error: '' })
  },
  async generate() {
    const { result, review, provider, busy, canGenerate } = this.data
    if (busy || !this.alive || !result || !canGenerate || !review) return
    const { kind } = result
    const question = review.question
    const sources = review.sources.filter(s => s.selected).map(({ id, title, text }) => ({ id, title, text }))
    if (!sources.length || !this.available(kind)) return
    if (privateText(question) || sources.some(s => privateText(s.title) || privateText(s.text))) {
      return this.setData({ review: null, error: sensitiveMessage })
    }
    this.setData({ busy: 'cloud', error: '' })
    try {
      const task = kind === 'draft' ? '起草' : '回答'
      const ok = await confirm('请 ' + provider + ' ' + task + '？',
        '仅发送预览中的问题和选中的 ' + sources.length + ' 条资料摘要。请确认没有账号、票码、密钥或账本等隐私信息。', '确认发送')
      if (!this.alive || !ok || this.data.review !== review || !this.available(kind)) return
      const active = () => this.alive && this.data.review === review
      const reply = await remote.request(kind, { question, sources }, active)
      if (active()) this.setData({
        review: null, cloudText: reply.text, responseCount: countText(reply.text),
        cited: sources.filter(s => reply.sources.includes(s.id)).map(s => s.title)
      })
    } catch (e) {
      if (this.alive && this.data.review === review) this.setData({ error: e.message || '云端暂时不可用，本机结果仍可查看。' })
    } finally {
      if (this.alive) this.setData({ busy: '' })
    }
  },
  editDraft(e) { this.setData({ draft: e.detail.value, draftCount: countText(e.detail.value), editing: true }) },
  async useCloud() {
    const { busy, cloudText, draft, editing } = this.data
    if (busy || !cloudText) return
    if (editing && draft.trim() && !await confirm('替换已编辑的草稿？', '当前草稿会被替换。如需保留，请先复制。', '替换草稿')) return
    if (this.alive && this.data.cloudText === cloudText && this.data.draft === draft) {
      this.setData({ draft: cloudText, draftCount: countText(cloudText), editing: true })
    }
  },
  copyDraft() {
    const data = this.data.draft.trim()
    if (data) wx.setClipboardData({ data })
  },
  copySource(e) {
    const source = this.data.result && this.data.result.sources[e.currentTarget.dataset.index]
    if (source && /^https?:\/\/[^\s]+$/.test(source.url)) wx.setClipboardData({ data: source.url })
  },
  details() { this.setData({ expanded: !this.data.expanded }) },
  open(e) {
    const action = this.data.result && this.data.result.actions[e.currentTarget.dataset.index]
    if (action && internal(action.url) && !this.data.busy) go(action.url)
  },
  async pick() {
    if (this.data.busy || this.data.recording) return
    if (!remote.enabled('image')) return notice('图片识别未启用，请先输入文字')
    this.stopPlayback()
    this.setData({ busy: 'pick', error: '' })
    try {
      const path = await input.photo()
      if (this.alive && path) this.setData({ ...empty, media: { kind: 'image', path } })
    } catch (e) {
      if (this.alive) this.setData({ error: e.message })
    } finally {
      if (this.alive) this.setData({ busy: '' })
    }
  },
  record() {
    if (this.data.busy) return
    if (this.data.recording) return this.stopRecording(false)
    if (!remote.enabled('voice')) return notice('语音识别未启用，请先输入文字')
    this.stopPlayback()
    this.setData({ ...empty, recording: true })
    try {
      this.stopRecording = input.record(r => {
        this.stopRecording = null
        if (!this.alive) return
        this.setData({
          recording: false, error: r.error || '', micDenied: !!r.permissionDenied,
          media: r.path ? { kind: 'voice', path: r.path, seconds: r.seconds } : null
        })
        if (r.error && !r.permissionDenied && wx.getSetting) wx.getSetting({
          success: state => {
            if (this.alive && this.data.error === r.error && state.authSetting && state.authSetting['scope.record'] === false) {
              this.setData({ micDenied: true })
            }
          }
        })
      })
    } catch (e) { this.setData({ recording: false, error: e.message || '录音不可用，请检查微信版本。' }) }
  },
  settingsChanged(e) {
    if (e.detail.authSetting && e.detail.authSetting['scope.record']) {
      this.setData({ micDenied: false, error: '', note: '已允许录音，点「语音」重新开始。' })
    }
  },
  correctPlace() {
    const { correction, question, busy } = this.data
    if (!busy && correction && correction === placeCorrection(question)) {
      this.setData({ question: correction, correction: '', note: '已采用地名建议，仍可编辑。' })
    }
  },
  stopPlayback() {
    const audio = this.audio
    if (!audio) return
    this.audio = null
    audio.destroy()
    if (this.alive) this.setData({ playing: false })
  },
  preview() {
    const media = this.data.media
    if (!media || this.data.busy) return
    if (this.audio) return this.stopPlayback()
    this.setData({ previewed: false })
    const seen = () => {
      if (this.alive && this.data.media === media) this.setData({ previewed: true })
    }
    if (media.kind === 'image') return wx.previewImage({
      current: media.path, urls: [media.path], success: seen, fail: () => notice('预览失败，请重新选择照片')
    })
    try {
      const audio = this.audio = wx.createInnerAudioContext()
      const end = () => { if (this.audio === audio) this.stopPlayback() }
      audio.onEnded(() => { if (this.audio === audio) { seen(); end() } })
      audio.onError(() => { if (this.audio === audio) { end(); notice('回听失败，请重新录制') } })
      audio.src = media.path
      this.setData({ playing: true })
      audio.play()
    } catch (e) { this.stopPlayback(); notice('请重试回听') }
  },
  discard() {
    if (this.data.busy) return
    this.stopPlayback()
    this.setData({ media: null, previewed: false, error: '' })
  },
  async recognize() {
    const { media, busy, previewed } = this.data
    if (!this.alive || !media || busy || !previewed || !this.available(media.kind)) return
    const visit = this.visit
    this.stopPlayback()
    this.setData({ busy: 'media', error: '' })
    try {
      const label = media.kind === 'voice' ? '录音' : '照片'
      const ok = await confirm('确认发送' + label + '？',
        '仅将这次' + label + '通过微信云函数发给 ' + this.data.provider + ' 识别。请确认其中没有人脸、证件、账号、票码、密钥或账本。识别后仅回填文字。', '发送识别')
      if (!ok || !this.alive || this.visit !== visit || !this.available(media.kind)) return
      const active = () => this.alive && this.visit === visit && this.data.media === media
      const { text } = await remote.request(media.kind, { path: media.path }, active)
      if (active()) this.setData({
        ...empty, question: text, correction: media.kind === 'voice' ? placeCorrection(text) : '',
        note: text.length > 1000 ? '请先把识别结果精简至 1000 字以内。' : '请核对识别文字，再点本机查询。'
      })
    } catch (e) {
      if (this.alive && this.visit === visit) this.setData({ error: e.message || '识别失败，请重试。' })
    } finally {
      if (this.alive) this.setData({ busy: '' })
    }
  }
})
