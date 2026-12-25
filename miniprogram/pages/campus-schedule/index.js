'use strict'
const api = require('../../core/campus')
const cal = require('../../core/campus-calendar')
const study = require('../../core/campus-study')
const reminders = require('../../core/campus-reminder')
const {go} = require('../../core/view')
const ui = require('../campus-common')
const DAY = study.DAY
const tabs = [{id:'week',name:'周课表'},{id:'exams',name:'考试'},{id:'all',name:'全部安排'}]
const prep = ['核对考试时间与考场','带好规定证件','备齐允许携带的文具']
Page({
  data:{tabs,tab:'week',ready:false,busy:false,error:'',selected:0,keyword:'',focus:null,history:false},
  onLoad(options = {}) {
    this.anchor = cal.dayStart(Date.now())
    if (options.id || options.start) this._noticeTarget = options
    if (options.tab === 'exams') this.setData({tab:'exams'})
    if (wx.hideShareMenu) wx.hideShareMenu()
  },
  onShow() {
    this._visible = true
    if (this.saved) {
      const saved = this.saved
      this.saved = null
      this.anchor = cal.dayStart(saved.start)
      this.classFilter = ''
      this.setData({focus:null,keyword:'',selected:0,tab:saved.kind==='exam'?'exams':'week',history:saved.end<=Date.now()})
      api.toast('个人安排已保存')
    }
    return this.refresh()
  },
  afterSave(item) { this.saved = item },
  onHide() {
    this._visible = false
    this._request = null
    this._reminderRequest = this._reminders = null
    clearTimeout(this._timer)
    this.setData({busy:false,ready:false,reminder:null})
  },
  onUnload() { this._visible=false; this._request=null; this._reminderRequest=null; clearTimeout(this._timer) },
  async onPullDownRefresh() {
    try { await this.refresh() } finally { wx.stopPullDownRefresh() }
  },
  async refresh() {
    if (this.data.busy) return
    const request = this._request = {}
    this.setData({busy:true,error:''})
    try {
      const view = await api.run()
      if (request !== this._request) return
      if (!Array.isArray(view.schedules)) throw Error('校园服务尚未更新，请联系管理员')
      if (this.view && this.view.me.id !== view.me.id) {
        this.classFilter = ''
        this.setData({focus:null,keyword:'',selected:0})
      }
      this.view = view
      this._reminderRequest=null
      this._reminders=reminders.available(view)?{pending:true}:null
      if(this._noticeTarget) {
        const row = reminders.available(view) && reminders.occurrence(view.schedules,this._noticeTarget)
        this._noticeTarget = null
        if(row) {
          this.anchor = cal.dayStart(row.start)
          this.classFilter = ''
          this.setData({focus:row,tab:row.kind==='exam'?'exams':'week',selected:0,history:row.end<=Date.now()})
        } else api.toast('安排已变更、撤回或不可见，请核对当前课表')
      }
      this.render()
      if(this._reminders&&!this.classFilter)return this.loadReminders()
    } catch(e) {
      if (request === this._request) this.setData({ready:false,error:e.message||'读取课表失败'})
    } finally {
      if (request === this._request) { this._request=null; this.setData({busy:false}) }
    }
  },
  render() {
    clearTimeout(this._timer)
    const v = this.view, now = Date.now()
    if (!v || !this._visible) return
    const admin = v.me.role === 'admin'
    const classes = admin ? Array.from(new Set(v.schoolSchedules.map(x=>x.audience).concat(v.users.map(u=>u.className)).filter(Boolean))).sort() : []
    if (!classes.includes(this.classFilter)) this.classFilter=''
    const list = this.items = this.classFilter ? v.schoolSchedules.filter(r=>r.audience===this.classFilter) : v.schedules
    const {selected,keyword,history,tab} = this.data
    const next = cal.nextItem(list,now)
    const exams = study.examList(list,now)
    const upcoming = exams.filter(e=>!e.ended)
    const past = exams.filter(e=>e.ended).reverse()
    const all = tab === 'all' ? list.filter(r => ui.matches([r.title,r.place,r.teacher,r.note],keyword))
      .map(r=>{
        if(!r.repeat)return r
        const first=cal.nextItem([r],now)
        if(!first)return r
        return first.start>now?first:cal.nextItem([r],first.end)||first
      })
      .sort((a,b)=>a.start-b.start).map(r=>study.describe(r,now,[])) : []
    const week = study.weekly(list,this.anchor,selected,now)
    const state=this.classFilter?null:this._reminders
    if(state && state.jobs){
      for(const group of week.groups)for(const row of group.rows)row.notify=reminders.badge(state,row)
      for(const row of exams)row.notify=reminders.badge(state,row)
    }
    const focus = this.data.focus
    const current = focus && list.find(r=>r.id===focus.id)
    const detail = current && current.version===focus.version ?
      study.describe({...current,start:focus.start,end:focus.end}, now, cal.occurrences(list,focus.start,focus.end)) : null
    if (focus && !detail) api.toast('安排有变化，请重新查看')
    this.setData({
      ready:true, verified:v.me.status==='approved', admin, classOptions:['我的安排'].concat(classes),
      classIndex:classes.indexOf(this.classFilter)+1, preview:!!this.classFilter, className:this.classFilter||v.me.className||'',
      week, anchor:cal.dateKey(this.anchor), today:cal.dayStart(now), selected, all, count:list.length,
      showReminders:!!state, reminder:reminders.panel(state,detail,now),
      exams:history?past:upcoming, pastCount:past.length, examCount:upcoming.length,
      next:next?study.describe(next,now,[]):null, focus:detail, prep:detail&&detail.exam?this.checks(detail):[]
    })
    this._timer=setTimeout(()=>{
      if(!this._visible || !this.data.ready)return
      this.render()
      if(!state || !state.jobs || this.data.busy || this._reminderRequest)return
      const due=Array.from(state.jobs.values()).some(job =>
        ['queued','sending'].includes(job.status)&&job.due<=Date.now()&&job.start>Date.now()-60000)
      if(due)this.loadReminders()
    },60000-now%60000)
  },
  async loadReminders() {
    if(!this._visible || !this._reminders || this.classFilter || this._reminderRequest)return
    const request=this._reminderRequest={}
    try {
      const state=await reminders.call('view')
      if(request===this._reminderRequest)this._reminders=state
    }catch(e){
      if(request===this._reminderRequest)this._reminders={error:e.message}
    }finally{
      if(request===this._reminderRequest){
        this._reminderRequest=null
        if(this.data.ready)this.render()
      }
    }
  },
  async changeReminder() {
    const row=this.data.focus, state=this._reminders
    if(!row || !state || !this._visible || !this.data.ready || this.data.busy ||
      this._reminderRequest || this.classFilter || !reminders.available(this.view))return
    const panel=reminders.panel(state,row,Date.now())
    const displayed=this.data.reminder
    if(!panel || !displayed || panel.late!==displayed.late || panel.action!==displayed.action){
      this.render()
      return api.toast('时间或状态已改变，请重新确认')
    }
    const action=panel.action
    if(action==='refresh')return this.refresh()
    if(!action)return
    const request=this._reminderRequest={}
    this.setData({busy:true})
    try{
      const options={}
      if(action==='subscribe'){
        options.templateId=state.templates[row.kind]
        options.envVersion=reminders.environment()
        await reminders.authorize(options.templateId)
        if(request!==this._reminderRequest)return
        if(row.start<=Date.now())return api.toast('本次已开始，未设置提醒')
      }
      const updated=await reminders.call(action,row,options)
      if(request!==this._reminderRequest)return
      this._reminders=updated
      const job=reminders.find(updated,row)
      if(action==='cancel'&&!job)api.toast('本次提醒已取消')
      else if(action==='subscribe'&&job&&job.status==='queued')api.toast('已订阅本次提醒')
      else if(!job)this._reminders={error:'未找到本次提醒，请刷新确认'}
    }catch(e){
      if(request===this._reminderRequest){
        api.toast(e)
        if(e.uncertain)this._reminders={error:e.message}
      }
    }finally{
      if(request===this._reminderRequest){
        this._reminderRequest=null
        this.setData({busy:false})
        this.render()
      }
    }
  },
  classChange(e) {
    this.classFilter=this.data.classOptions[Number(e.detail.value)]||''
    this.setData({focus:null,keyword:'',selected:0,history:false})
    this.render()
    if(!this.classFilter && this._reminders && this._reminders.pending)this.loadReminders()
  },
  switchTab(e) {
    this.setData({tab:e.currentTarget.dataset.tab,selected:0,history:false,keyword:''})
    this.render()
  },
  togglePast() { this.setData({history:!this.data.history}); this.render() },
  search(e) { this.setData({keyword:e.detail.value}); this.render() },
  shift(e) {
    const delta=Number(e.currentTarget.dataset.step)
    const next=delta?this.anchor+delta*7*DAY:cal.dayStart(Date.now())
    if(next<study.toTime('2000-01-01','00:00')||next>study.toTime('2099-12-31','00:00'))return
    this.anchor=next
    this.setData({selected:0})
    this.render()
  },
  jump(e) {
    this.anchor=study.toTime(e.detail.value,'00:00')
    this.setData({selected:this.anchor})
    this.render()
  },
  chooseDay(e) {
    const day=Number(e.currentTarget.dataset.day)
    this.setData({selected:this.data.selected===day?0:day})
    this.render()
  },
  add() {
    if(this.data.preview)return
    const date=cal.dateKey(this.data.tab==='week'?(this.data.selected||this.anchor):Date.now())
    go('/pages/campus-plan/index?kind='+(this.data.tab==='exams'?'exam':'course')+'&date='+date)
  },
  open(e) {
    const {id,start}=e.currentTarget.dataset
    const row=this.items.find(r=>r.id===id)
    if(!row)return
    const at=start==null ? (cal.nextItem([row],Date.now())||row).start : Number(start)
    const focus=reminders.occurrence([row],{id,start:at})
    if(!focus)return api.toast('课次已变更，请刷新课表')
    this.setData({focus})
    this.render()
  },
  close() { this.setData({focus:null,prep:[],reminder:null}) },
  noop() {},
  edit() {
    const entry=this.data.focus
    if(entry&&entry.scope==='personal')go('/pages/campus-plan/index?id='+encodeURIComponent(entry.id))
  },
  remove() {
    const row=this.data.focus
    const view=this.view
    if(!row||row.scope!=='personal'||this.data.busy)return
    wx.showModal({title:'删除个人安排？',content:row.title+(row.repeat?' 的全部重复课次将一并移除。':' 将从个人安排中移除。'),confirmText:'删除',confirmColor:'#bf343d',
      success:async result=>{
        if(!result.confirm||!this._visible||this.data.busy||view!==this.view)return
        const request=this._request={}
        this.setData({busy:true})
        try{
          const v=await api.run('deleteSchedule',{id:row.id,version:row.version})
          if(request!==this._request)return
          this.view=v
          this.close()
          this.render()
          api.toast('已删除')
        }catch(e){if(request===this._request)api.toast(e)}finally{
          if(request===this._request){this._request=null;this.setData({busy:false})}
        }
      }})
  },
  checkKey(row) {
    return ['qc.exam.prep',this.view.mode,this.view.me.id,row.id,row.version].join('.')
  },
  checks(row) {
    let checked=[]
    try {checked=wx.getStorageSync(this.checkKey(row))||[]}catch(e){}
    return prep.map((name,id)=>({id,name,done:Array.isArray(checked)&&checked.includes(id)}))
  },
  toggleCheck(e) {
    const row=this.data.focus
    if(!row||!row.exam||this.data.preview)return
    const id=Number(e.currentTarget.dataset.id)
    const items=this.data.prep.map(i=>i.id===id?{...i,done:!i.done}:i)
    try{
      wx.setStorageSync(this.checkKey(row),items.filter(i=>i.done).map(i=>i.id))
      this.setData({prep:items})
    }catch(e){api.toast('本机保存失败，请检查可用空间')}
  },
  verify(){ui.identity()}
})
