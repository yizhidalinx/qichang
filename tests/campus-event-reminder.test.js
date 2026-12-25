'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {selectTemplates} = require('../cloudfunctions/qichangReminder/templates')
const {createAdapter} = require('../cloudfunctions/qichangReminder/adapter')
const {wxIdentity,vault} = require('../cloudfunctions/qichangCampus/service')
const calendar = require('../miniprogram/core/campus-calendar')
const engine = require('../miniprogram/core/campus-engine')
const campus = require('../miniprogram/core/campus')
const MIN = 60000
const START = Date.parse('2026-12-25T15:00:00+08:00')
const template = {
  title:'活动开始提醒', type:2, priTmplId:'event-fixture',
  content:'活动名称：{{thing5.DATA}}\n活动开始时间：{{time4.DATA}}\n活动地点：{{thing8.DATA}}'
}

function fixture() {
  const secret='1'.repeat(64)
  const config={appid:'wx-test',env:'test',secret,trigger:'qcr'+'b'.repeat(32)}
  const as=id=>({environment:{WX_APPID:config.appid,WX_OPENID:id}})
  const student=as('student-only'), owner=as('owner-only'), peer=as('peer-only')
  const sid=wxIdentity(student,config.appid)
  const db=new Map()
  const box=vault(secret,'wx-test:test')
  const f={
    student,owner,peer,sid,rows:[template],time:START-90*MIN,sent:[],
    state:engine.seed(START,false),
    replace() {
      const revision=(db.get('campus_v1')?.revision||0)+1
      db.set('campus_v1',{revision,blob:box.pack({campus:f.state,owner:wxIdentity(owner,config.appid)},revision)})
    },
    act(actor,action,p) {
      f.state=engine.apply(f.state,actor,action,p,f.time,()=>String(f.state.nextId).padStart(10,'Z'))
      f.replace()
    },
    signup() {
      f.act(sid,'signup',{eventId:f.event.id})
      f.payload={id:f.event.id,version:1,start:START,kind:'event',signupId:f.state.signups[0].id,
        templateId:template.priTmplId,envVersion:'trial'}
    },
    approve() { f.act('admin','reviewSignup',{signupId:f.payload.signupId,approve:true}) },
    sub(p={},runtime=student) { return f.run({action:'subscribe',payload:{...f.payload,...p}},runtime) },
    tick() { return f.run({Type:'Timer',TriggerName:config.trigger},{}) }
  }
  f.state.users.push({id:sid,role:'student',status:'approved',name:'测试同学',number:'student-number'},
    {id:wxIdentity(peer,config.appid),role:'student',status:'approved'})
  f.act('admin','createEvent',{title:'测试开放日',category:'社团',place:'测试地点',capacity:2,review:true,
    start:START,end:START+60*MIN,deadline:START-15*MIN,description:'内部说明'})
  f.event=f.state.events[0]
  f.signup()
  f.run=createAdapter({
    config,calendar,vault,wxIdentity,now:()=>f.time,
    list:async()=>({errCode:0,data:f.rows}),
    storage:{
      read:async id=>db.get(id),
      async commit(id,version,next) {
        assert.equal(id,'reminders_v1')
        if((db.get(id)?.revision||0)!==version)return false
        db.set(id,next)
        return true
      }
    },
    deliver:async body=>{ f.sent.push(body);return {errCode:0} }
  })
  return f
}

test('仅匹配同用途一次性活动提醒模板，活动报名结果与取消通知不会混用',()=>{
  for(const title of ['活动开始提醒','活动提醒','校园活动即将开始通知']) {
    assert.equal(selectTemplates([{...template,title}]).event.id,template.priTmplId)
  }
  for(const change of [{title:'活动报名提醒'},{title:'活动取消通知'},{title:'活动审核通过提醒'},
    {type:3},{content:template.content+'\n姓名{{name1.DATA}}'},
    {content:'活动名称{{thing1.DATA}}\n开考时间{{time2.DATA}}'}]) {
    assert.equal(selectTemplates([{...template,...change}]).event,undefined)
  }
})

test('校园活动开始提醒按申请的三字段生成消息，晚订阅也只为该场活动生成一次',async()=>{
  const f=fixture()
  f.approve()
  f.rows=[{...template,title:'校园活动开始提醒',
    content:'活动名称:{{thing1.DATA}}\n活动时间:{{time2.DATA}}\n活动地点:{{thing3.DATA}}\n'}]
  f.time=START-9*MIN
  assert.equal((await f.sub()).ok,true)
  assert.equal((await f.tick()).data.sent,1)
  assert.equal((await f.tick()).data.sent,0)
  assert.equal(f.sent.length,1)
  assert.equal(f.sent[0].page,'pages/campus-events/index?id='+f.event.id)
  assert.deepEqual(f.sent[0].data,{thing1:{value:f.event.title},time2:{value:'2026年12月25日 15:00'},thing3:{value:f.event.place}})
})

test('常规提醒函数仅允许管理员检查已选模板，拒绝临时模板管理操作',async()=>{
  const f=fixture()
  assert.equal((await f.run({action:'inspect'},f.owner)).ok,true)
  for(const action of ['templateCategories','templateTitles','templateKeywords','templateAdd']) {
    const result=await f.run({action,payload:{}},f.owner)
    assert.deepEqual(result,{ok:false,error:'无效的提醒操作'})
  }
  assert.equal(f.sent.length,0)
})

test('报名通过才可订阅，学生自己授权，提前 30 分钟一次发送，关闭报名仍保留活动',async()=>{
  const f=fixture()
  assert.equal((await f.sub()).ok,false)
  f.approve()
  assert.equal((await f.sub({},f.peer)).ok,false)
  for(const bad of [{signupId:'other'},{version:2},{start:START+MIN},{templateId:'wrong'},{kind:'exam'}])
    assert.equal((await f.sub(bad)).ok,false)
  const accepted=await f.sub({title:'伪造标题',due:0,openid:'other'})
  assert.equal(accepted.ok,true,accepted.error)
  assert.equal(accepted.data.jobs[0].due,START-30*MIN)
  assert.equal((await f.sub()).data.jobs.length,1)
  assert.equal((await f.run({action:'view'},f.peer)).data.jobs.length,0)
  assert.equal((await f.run({action:'inspect'},f.owner)).data.event,true)
  f.act('admin','closeEvent',{eventId:f.event.id})
  f.time=START-30*MIN-1
  assert.equal((await f.tick()).data.sent,0)
  f.time++
  await Promise.all([f.tick(),f.tick()])
  assert.deepEqual(f.sent,[{
    touser:'student-only',templateId:template.priTmplId,lang:'zh_CN',miniprogramState:'trial',
    page:'pages/campus-events/index?id='+f.event.id,
    data:{thing5:{value:'测试开放日'},time4:{value:'2026年12月25日 15:00'},thing8:{value:'测试地点'}}
  }])
})

test('退订、活动取消、删除、提前签到、报名取消或取消后重新报名均拦截原授权',async()=>{
  for(const scenario of ['cancel','removed','withdrawn','checked','signupCancelled','rejoined','rescheduled']) {
    const f=fixture()
    f.approve()
    assert.equal((await f.sub()).ok,true)
    if(scenario==='cancel')assert.equal((await f.run({action:'cancel',payload:f.payload},f.student)).ok,true)
    if(scenario==='removed')f.state.events=[]
    if(scenario==='withdrawn')f.state.events[0].cancelled=true
    if(scenario==='rescheduled')f.state.events[0].start+=MIN
    if(scenario==='checked')f.act('admin','checkin',{eventId:f.event.id,code:f.state.signups[0].code})
    if(['signupCancelled','rejoined'].includes(scenario))f.act(f.sid,'cancelSignup',{signupId:f.payload.signupId})
    if(scenario==='rejoined'){f.signup(); f.approve()}
    f.replace()
    assert.deepEqual((await f.run({action:'view'},f.student)).data.jobs,[],scenario)
    f.time=START-30*MIN
    assert.equal((await f.tick()).data.sent,0,scenario)
    assert.equal(f.sent.length,0,scenario)
  }
})

const flush=()=>new Promise(resolve=>setImmediate(resolve))
function mount(t,options={}) {
  const f=fixture()
  const old={wx:global.wx,Page:global.Page}
  const ctx={f,requests:[],prompts:[],visits:[],urls:[],result:'accept'}
  const file=require.resolve('../miniprogram/pages/campus-events/index')
  t.mock.method(Date,'now',()=>f.time)
  t.mock.method(campus,'visit',async payload=>{ctx.visits.push(payload)})
  t.mock.method(campus,'run',async()=>({
    ...engine.view(f.state,ctx.actor || f.sid,f.time),ops:{},demo:!!ctx.demo,mode:ctx.demo?'local':'cloud'
  }))
  t.mock.method(campus,'isRehearsing',()=>!!ctx.demo)
  const store=new Map()
  global.wx={
    getStorageSync(key){ return store.get(key) },
    setStorageSync(key,value){ store.set(key,structuredClone(value)) },
    setNavigationBarTitle(){}, getAccountInfoSync(){return {miniProgram:{envVersion:'trial'}}},
    showToast({title}){ctx.toast=title},showModal(o){ctx.confirmation=o},
    navigateTo(o){ctx.urls.push(o.url)},
    requestSubscribeMessage(o){ctx.prompts.push(o);if(ctx.result)o.success({[o.tmplIds[0]]:ctx.result})},
    cloud:{async callFunction({name,data}){
      assert.equal(name,'qichangReminder')
      ctx.requests.push(data)
      return {result:await f.run(data,f.student)}
    }}
  }
  global.Page=p=>{ctx.page=p}
  delete require.cache[file]
  require(file)
  ctx.page.setData=patch=>Object.assign(ctx.page.data,patch)
  ctx.page.onLoad({id:f.event.id,...options})
  t.after(()=>{ ctx.page.onUnload();global.Page=old.Page;global.wx=old.wx;delete require.cache[file] })
  return ctx
}

test('详情页审批通过后由本人点击才唤起授权，拒绝不排队，再次点击同意，可主动退订',async t=>{
  const c=mount(t,{channel:'share'})
  const {page:p,f}=c
  await p.onShow()
  assert.equal(p.data.pendingReminder,true)
  assert.equal(c.requests.length,0)
  f.approve()
  await p.refresh();await flush()
  assert.equal(c.prompts.length,0)
  assert.equal(p.data.reminder.label,'活动开始前 30 分钟')
  assert.equal(p.data.reminder.when,'12月25日 14:30')
  c.result='reject'
  await p.changeReminder()
  assert.equal(c.requests.length,1)
  assert.match(c.toast,/未同意/)
  c.result='accept'
  const call=p.changeReminder()
  assert.deepEqual(c.prompts[1].tmplIds,[template.priTmplId])
  await p.changeReminder()
  await call
  assert.equal(c.prompts.length,2)
  assert.equal(c.requests.length,2)
  assert.deepEqual(c.requests[1],{action:'subscribe',payload:f.payload})
  assert.equal(p.data.reminder.badge,'已订阅')
  await p.changeReminder()
  assert.equal(p.data.reminder.action,'subscribe')
  assert.equal(c.prompts.length,2)
  assert.deepEqual(c.visits,[{channel:'share',eventId:f.event.id}])
  assert.deepEqual(p.onShareAppMessage(),{title:f.event.title,imageUrl:'/assets/campus-event-0.png',
    path:'/pages/campus-events/index?id='+f.event.id+'&channel=share'})
  p.teams();p.follow();p.assistant()
  assert.deepEqual(c.urls,['/pages/teams/index?id='+f.event.id,'/pages/member/index?event='+f.event.id,
    '/pages/assistant/index?scene=campus&id='+f.event.id])
})

test('缺少活动模板仅提示，授权后用户已离页不再提交',async t=>{
  const c=mount(t)
  const {page:p,f}=c
  f.approve()
  f.rows=[]
  await p.onShow();await flush()
  assert.match(p.data.reminder.message,/暂未开通/)
  assert.equal(p.data.reminder.badge,'未开通')
  assert.match(p.data.reminder.message,/不会发送/)
  assert.equal(p.data.reminder.when,'')
  assert.equal(p.data.reminder.action,'refresh')
  await p.changeReminder();await flush()
  assert.equal(c.prompts.length,0)
  f.rows=[template]
  f.time+=MIN
  await p.refresh();await flush()
  assert.equal(p.data.reminder.badge,'')
  assert.equal(p.data.reminder.when,'12月25日 14:30')
  assert.equal(p.data.reminder.action,'subscribe')
  c.result=null
  const pending=p.changeReminder()
  p.onHide()
  c.prompts[0].success({[template.priTmplId]:'accept'})
  await pending
  assert.ok(c.requests.every(r=>r.action==='view'))
})

test('本机演示按角色和报名记录隔离模拟订阅，全程没有云调用或微信授权',async t=>{
  const c=mount(t)
  const {page:p,f}=c
  c.demo=true
  f.approve()
  await p.onShow()
  assert.equal(p.data.reminder.button,'模拟订阅本次提醒')
  await p.changeReminder()
  await p.refresh()
  assert.equal(p.data.reminder.badge,'已模拟订阅')
  c.actor=wxIdentity(f.peer,'wx-test')
  f.act(c.actor,'signup',{eventId:f.event.id})
  f.act('admin','reviewSignup',{signupId:f.state.signups[0].id,approve:true})
  await p.refresh()
  assert.equal(p.data.reminder.button,'模拟订阅本次提醒')
  c.actor=f.sid
  await p.refresh()
  assert.equal(p.data.reminder.action,'cancel')
  await p.changeReminder()
  assert.equal(p.data.reminder.action,'subscribe')
  await p.changeReminder()
  f.act(f.sid,'cancelSignup',{signupId:f.payload.signupId})
  f.signup();f.approve()
  await p.refresh()
  assert.equal(p.data.reminder.action,'subscribe')
  assert.equal(c.requests.length,0)
  assert.equal(c.prompts.length,0)
})

test('报名确认前按个人课表展开重复课程，其他人日程和相邻时间不计冲突',async t=>{
  const c=mount(t,{channel:'ignored'})
  const {page:p,f}=c
  f.act(f.sid,'cancelSignup',{signupId:f.payload.signupId})
  const course={id:'s',kind:'course',scope:'personal',owner:f.sid,title:'测试课程',start:START-7*86400000,
    end:START-7*86400000+MIN,repeat:1,until:calendar.dayStart(START)}
  f.state.schedules=[course,{...course,id:'s2',owner:'another',title:'其他人的课'},
    {...course,id:'s3',start:course.start-MIN,end:course.start}]
  await p.onShow()
  assert.match(p.data.conflict.note,/仅核对齐场课表/)
  p.register()
  assert.match(c.confirmation.title,/冲突/)
  assert.match(c.confirmation.content,/测试课程/)
  assert.doesNotMatch(c.confirmation.content,/其他人的课|等 2 项/)
  assert.deepEqual(c.visits,[{channel:'direct',eventId:f.event.id}])
  assert.equal(c.requests.length,0)
})
