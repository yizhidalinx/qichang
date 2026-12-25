'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const campus = require('../miniprogram/core/campus')
const reminders = require('../miniprogram/core/campus-reminder')
const MIN = 60000, DAY = MIN*1440, WEEK = 7*DAY
const MON = Date.parse('2026-12-21T00:00:00+08:00')
const course = {id:'schedule1', kind:'course', version:1, scope:'school', title:'高数', place:'A302',
  start:MON+8*60*MIN, end:MON+9*60*MIN, repeat:1, until:MON+5*WEEK, audience:'甲班'}
const exam = {id:'schedule2', kind:'exam', version:3, scope:'personal', title:'英语', place:'A101',
  start:MON+DAY+45*MIN, end:MON+DAY+2*60*MIN, repeat:0, until:0}
const tap = dataset=>({currentTarget:{dataset}})
const templates = {course:'demo-course', exam:'demo-exam'}
const flush = () => new Promise(resolve=>setImmediate(resolve))
const queued = row=>({id:row.id, version:row.version, start:row.start,
  due:row.start-(row.kind==='exam'?60:15)*MIN, status:'queued'})

function mount(t, options={}) {
  const prior = {wx:global.wx, Page:global.Page}
  const ctx = {
    now:MON+7*60*MIN, actor:'student', mode:'cloud', status:'approved', jobs:[], requests:[],
    messages:[], prompts:[], schedules:[course,exam], templates:{...templates},
    request(o){o.success({[o.tmplIds[0]]:'accept'})},
    result(){return {result:{ok:true,data:{templates:{...ctx.templates},jobs:ctx.jobs.slice()}}}},
    async call({action,payload}){
      if(action==='subscribe') {
        const row=ctx.schedules.find(r=>r.id===payload.id)
        ctx.jobs.push(queued({...row,start:payload.start}))
      }
      if(action==='cancel')ctx.jobs=ctx.jobs.filter(j=>reminders.key(j)!==reminders.key(payload))
      return ctx.result()
    }
  }
  t.mock.timers.enable({apis:['setTimeout']})
  t.mock.method(Date,'now',()=>ctx.now)
  t.mock.method(campus,'run',async()=>({
    mode:ctx.mode, demo:ctx.mode!=='cloud', me:{id:ctx.actor, role:ctx.actor==='admin'?'admin':'student',status:ctx.status},
    users:[], schedules:ctx.actor==='admin'?[exam]:ctx.schedules, schoolSchedules:[course]
  }))
  global.wx={
    getAccountInfoSync:()=>({miniProgram:{envVersion:'trial'}}),
    showToast({title}){ctx.messages.push(title)},
    stopPullDownRefresh(){},
    requestSubscribeMessage(o){ctx.prompts.push(o);ctx.request(o)},
    cloud:{callFunction(options){
      assert.equal(options.name,'qichangReminder')
      ctx.requests.push(options.data)
      return ctx.call(options.data)
    }}
  }
  global.Page=p=>{ctx.page=p}
  const file=require.resolve('../miniprogram/pages/campus-schedule/index')
  delete require.cache[file]
  require(file)
  t.after(()=>{
    ctx.page.onUnload()
    global.wx=prior.wx
    global.Page=prior.Page
    delete require.cache[file]
  })
  ctx.page.setData=patch=>Object.assign(ctx.page.data,patch)
  ctx.page.onLoad(options)
  return ctx
}

test('点击才同步申请单模板，接受后仅提交本次课次及模板环境，取消不再申请',async t=>{
  const c=mount(t), p=c.page
  await p.onShow()
  assert.deepEqual(c.requests,[{action:'view',payload:{}}])
  p.open(tap(course))
  assert.equal(c.prompts.length,0)
  assert.equal(p.data.reminder.when,'12月21日 07:45')
  assert.equal(p.data.reminder.label,'上课前 15 分钟')
  const request=p.changeReminder()
  assert.deepEqual(c.prompts[0].tmplIds,[templates.course])
  assert.equal(c.requests.length,1)
  await p.changeReminder()
  await request
  assert.equal(c.prompts.length,1)
  assert.deepEqual(c.requests[1],{action:'subscribe',payload:{
    id:course.id, version:course.version, start:course.start, templateId:templates.course, envVersion:'trial'
  }})
  assert.equal(p.data.reminder.action,'cancel')
  assert.equal(p.data.week.groups[0].rows[0].notify,'已订阅')
  p.close()
  p.shift(tap({step:1}))
  assert.equal(p.data.week.groups[0].rows[0].notify,'')
  p.shift(tap({step:-1}))
  p.open(tap(course))
  await p.changeReminder()
  assert.equal(c.prompts.length,1)
  assert.equal(p.data.week.groups[0].rows[0].notify,'')
  assert.deepEqual(c.requests[2],{action:'cancel',payload:{id:course.id,version:course.version,start:course.start}})
  assert.equal(p.data.reminder.action,'subscribe')
})

test('考试前 60 分钟可跨午夜，临近考试提示尽快发送，已开考不再申请',async t=>{
  const c=mount(t), p=c.page
  await p.onShow()
  p.open(tap(exam))
  assert.equal(p.data.reminder.when,'12月21日 23:45')
  assert.equal(p.data.reminder.label,'开考前 60 分钟')
  c.now=exam.start-5*MIN
  await p.changeReminder()
  assert.equal(c.prompts.length,0)
  assert.match(p.data.reminder.button,/尽快/)
  await p.changeReminder()
  assert.deepEqual(c.prompts[0].tmplIds,[templates.exam])
  assert.equal(p.data.exams[0].notify,'已订阅')
  c.jobs=[]
  c.now=exam.start
  await p.refresh()
  await p.changeReminder()
  assert.equal(p.data.reminder,null)
  assert.equal(c.prompts.length,1)
})

test('前台只在已排队且到达提醒时间时刷新结果，已受理后停止自动查询',async t=>{
  const c=mount(t),p=c.page
  const job=queued(course)
  c.jobs=[job]
  c.now=job.due-2*MIN
  await p.onShow()
  p.open(tap(course))
  c.now+=MIN
  t.mock.timers.tick(MIN)
  await flush()
  assert.equal(c.requests.length,1)
  c.jobs=[{...job,status:'sent'}]
  c.now+=MIN
  t.mock.timers.tick(MIN)
  await flush()
  assert.equal(c.requests.length,2)
  assert.equal(p.data.reminder.badge,'已发送')
  c.now+=MIN
  t.mock.timers.tick(MIN)
  await flush()
  assert.equal(c.requests.length,2)
})

test('课次超出 366 天或个人队列已满时不浪费微信授权',async t=>{
  const c=mount(t),p=c.page
  const later={...exam,start:exam.start+366*DAY,end:exam.end+366*DAY}
  c.schedules=[course,later]
  await p.onShow()
  p.open(tap(later))
  assert.match(p.data.reminder.message,/366/)
  await p.changeReminder()
  c.jobs=Array.from({length:50},(_,i)=>queued({...course,id:'schedule'+(i+10)}))
  p.close()
  await p.refresh()
  p.open(tap(course))
  assert.match(p.data.reminder.message,/50/)
  await p.changeReminder()
  assert.equal(c.prompts.length,0)
})

test('正在上课时从全部安排打开每周重复课程，订阅目标是下一课次',async t=>{
  const c=mount(t),p=c.page
  c.now=course.start+MIN
  await p.onShow()
  p.switchTab(tap({tab:'all'}))
  const item=p.data.all.find(r=>r.id===course.id)
  assert.equal(item.start,course.start+WEEK)
  p.open(tap(item))
  await p.changeReminder()
  assert.equal(c.requests[1].payload.start,course.start+WEEK)
})

test('拒绝、禁用、同名过滤、其他模板同意、授权失败均不排队',async t=>{
  const c=mount(t), p=c.page
  await p.onShow()
  p.open(tap(course))
  for(const [value,message] of [['reject',/未同意/],['ban',/停用/],['filter',/过滤/],['missing',/未取得/]]){
    c.request=o=>o.success({[templates.course]:value,[templates.exam]:'accept'})
    await p.changeReminder()
    assert.match(c.messages.at(-1),message)
  }
  c.request=o=>o.fail({errCode:20004})
  await p.changeReminder()
  assert.match(c.messages.at(-1),/设置/)
  assert.equal(c.requests.length,1)
  assert.equal(p.data.busy,false)
})

test('缺模板或设备不支持时无授权，查询故障不影响课表，恢复后可申请',async t=>{
  const c=mount(t), p=c.page
  c.templates.course=''
  await p.onShow()
  p.open(tap(course))
  assert.match(p.data.reminder.message,/模板/)
  await p.changeReminder()
  assert.equal(c.prompts.length,0)
  c.templates.course=templates.course
  const request=wx.requestSubscribeMessage
  delete wx.requestSubscribeMessage
  await p.refresh()
  assert.match(p.data.reminder.message,/支持/)
  assert.equal(p.data.reminder.action,undefined)
  wx.requestSubscribeMessage=request
  const call=c.call
  c.call=async()=>{throw Error('network')}
  await p.refresh()
  assert.equal(p.data.ready,true)
  assert.equal(p.data.reminder.action,'refresh')
  c.call=call
  await p.changeReminder()
  assert.equal(p.data.reminder.action,'subscribe')
})

test('模拟模式、未认证身份和管理员班级预览不显示订阅，管理员个人安排可订阅',async t=>{
  const c=mount(t),p=c.page
  for(const [mode,status] of [['local','approved'],['server','approved'],['cloud','pending']]){
    c.mode=mode
    c.status=status
    await p.onShow()
    p.open(tap(course))
    assert.equal(p.data.reminder,null)
    p.onHide()
  }
  assert.equal(c.requests.length,0)
  c.status='approved'
  c.actor='admin'
  await p.onShow()
  p.classChange({detail:{value:1}})
  p.open(tap(course))
  await p.changeReminder()
  assert.equal(p.data.reminder,null)
  assert.equal(c.prompts.length,0)
  p.classChange({detail:{value:0}})
  p.open(tap(exam))
  await p.changeReminder()
  assert.equal(p.data.reminder.action,'cancel')
})

test('发送中、已发送、结果未知、明确失败按状态回显，未核实前禁止重复发送',async t=>{
  const c=mount(t),p=c.page
  await p.onShow()
  p.open(tap(course))
  for(const [status,code,message,action] of [
    ['sending',0,/提交/,'refresh'],['sent',0,/已受理/,undefined],['unknown',0,/待核实/,'refresh'],
    ['failed',43101,/授权/,'subscribe'],['failed',40037,/模板/,'refresh'],
    ['failed',47003,/内容/,'refresh'],['failed',41030,/跳转/,'refresh'],['failed',12345,/12345/,'subscribe']
  ]){
    c.jobs=[{...queued(course),status,code}]
    await p.refresh()
    assert.equal(p.data.reminder.action,action)
    assert.match(p.data.reminder.message,message)
    if(action!=='subscribe')await p.changeReminder()
  }
  assert.equal(c.prompts.length,0)
})

test('考试通知只能打开本人当前有效安排，重复课次按通知的实际开始时间定位',async t=>{
  const c=mount(t,{id:course.id,version:'1',start:String(course.start+2*WEEK)}),p=c.page
  await p.onShow()
  assert.equal(p.data.anchor,'2027-01-04')
  assert.equal(p.data.focus.start,course.start+2*WEEK)
  assert.equal(p.data.focus.end,course.end+2*WEEK)
  p.close()
  await p.refresh()
  assert.equal(p.data.focus,null)
  for(const target of [{...course,id:'notMine'},{...course,start:course.start+MIN},{...course,version:'2'},
    {...course,start:course.start+7*WEEK},{...course,start:'bad'}]){
    p.onLoad(target)
    await p.refresh()
    assert.equal(p.data.focus,null)
    assert.match(c.messages.at(-1),/变更/)
  }
  p.onLoad({id:exam.id,start:String(exam.start)})
  await p.refresh()
  assert.equal(p.data.tab,'exams')
  assert.equal(p.data.focus.id,exam.id)
})

test('全部安排定位下一次上课，更新后的版次不重用旧订阅',async t=>{
  const c=mount(t),p=c.page
  c.now=course.end+DAY
  c.jobs=[queued({...course,start:course.start+WEEK,version:2})]
  await p.onShow()
  p.switchTab(tap({tab:'all'}))
  const row=p.data.all.find(x=>x.id===course.id)
  assert.equal(row.start,course.start+WEEK)
  p.open(tap(row))
  assert.equal(p.data.reminder.action,'subscribe')
  await p.changeReminder()
  assert.equal(c.requests[1].payload.start,course.start+WEEK)
  assert.equal(p.data.reminder.badge,'已订阅')
})

test('切换账号后过时的授权结果不能对新账号发起订阅，旧查询也不能覆盖新状态',async t=>{
  const c=mount(t),p=c.page
  c.request=()=>{}
  await p.onShow()
  p.open(tap(course))
  const grant=p.changeReminder()
  p.onHide()
  c.actor='another'
  await p.onShow()
  c.prompts[0].success({[templates.course]:'accept'})
  await grant
  assert.ok(c.requests.every(r=>r.action==='view'))
  assert.equal(p.data.focus,null)
  const read=c.call
  let resolveOld
  c.call=()=>new Promise(resolve=>{resolveOld=resolve})
  const pending=p.refresh()
  await flush()
  p.onHide()
  c.actor='student'
  c.call=read
  await p.onShow()
  p.open(tap(course))
  resolveOld({result:{ok:true,data:{templates,jobs:[queued(course)]}}})
  await pending
  assert.equal(p.data.reminder.action,'subscribe')
})

test('授权后云端响应丢失，先刷新已保存状态避免重复订阅',async t=>{
  const c=mount(t),p=c.page
  await p.onShow()
  p.open(tap(course))
  const read=c.call
  c.call=async args=>{await read(args);throw Error('response lost')}
  await p.changeReminder()
  assert.equal(c.jobs.length,1)
  assert.equal(p.data.reminder.action,'refresh')
  c.call=read
  await p.changeReminder()
  assert.equal(p.data.reminder.action,'cancel')
  assert.equal(c.prompts.length,1)
})
