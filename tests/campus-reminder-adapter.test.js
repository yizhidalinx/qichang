'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {createAdapter}=require('../cloudfunctions/qichangReminder/adapter')
const {wxIdentity,vault}=require('../cloudfunctions/qichangCampus/service')
const calendar=require('../miniprogram/core/campus-calendar')
const engine=require('../miniprogram/core/campus-engine')
function fixture(){
  let time=Date.UTC(2026,11,20,5,0)
  const config={secret:'3'.repeat(64),trigger:'qcr'+'a'.repeat(32),appid:'wx-test',env:'testing'}
  const auth=openid=>({environment:{WX_OPENID:openid,WX_APPID:'wx-test'}})
  const owner=auth('mock-owner'),student=auth('mock-student')
  const sid=wxIdentity(student,config.appid)
  const box=vault(config.secret,'wx-test:testing')
  const memory=new Map()
  const storage={
    read:async id=>memory.get(id),
    commit:async(id,revision,next)=>{
      if(id!=='reminders_v1'||(memory.get(id)?.revision||0)!==revision)return false
      memory.set(id,next);return true
    }
  }
  const campus=engine.seed(time,false)
  campus.users.push({id:sid,role:'student',status:'approved',className:'一班',classVersion:1})
  const state=engine.apply(campus,'admin','publishSchedule',{kind:'course',place:'东楼 302',title:'大学英语',
    audience:'一班',start:time+30*60000,end:time+90*60000,repeat:0,until:0},time)
  memory.set('campus_v1',{revision:5,blob:box.pack({owner:wxIdentity(owner,config.appid),campus:state},5)})
  const {id,start,version}=state.schedules[0]
  const payload={id,start,version,templateId:'testTemplate',envVersion:'develop'}
  const timer={Type:'Timer',TriggerName:config.trigger}
  const sent=[]
  const options={calendar,config,storage,wxIdentity,vault,now:()=>time,
    list:async()=>({errCode:0,data:[{title:'上课提醒',type:2,priTmplId:'testTemplate',
      content:'课程名称{{thing1.DATA}}\n上课时间{{time2.DATA}}\n上课地点{{thing3.DATA}}'}]}),
    deliver:async data=>{sent.push(data);return {errCode:0}}}
  const run=createAdapter(options)
  return {run,owner,auth,student,options,payload,timer,memory,sent,advance:m=>{time+=m*60000}}
}
test('已有课考模板时，新增活动模板 15 秒后可重新识别',async()=>{
  const f=fixture()
  const rows=(await f.options.list()).data
  rows.push({title:'考试提醒',type:2,priTmplId:'examTest',content:'考试科目{{thing1.DATA}}\n考试时间{{time2.DATA}}\n考试地点{{thing3.DATA}}'})
  const run=createAdapter({...f.options,list:async()=>({errCode:0,data:rows.slice()})})
  const read=async()=> (await run({action:'view'},f.student)).data.templates
  assert.deepEqual(await read(),{course:'testTemplate',exam:'examTest'})
  rows.push({title:'活动开始提醒',type:2,priTmplId:'eventTest',content:'活动名称{{thing1.DATA}}\n活动时间{{time2.DATA}}\n活动地点{{thing3.DATA}}'})
  f.advance(0.25)
  assert.equal((await read()).event,'eventTest')
})
test('已验证微信身份订阅，云定时发送一次，已配对网页及其他账号不能伪造接收人',async()=>{
  const f=fixture()
  const request={action:'subscribe',payload:{...f.payload,openid:'someone-else',title:'伪造'}}
  assert.equal((await f.run(request,{})).ok,false)
  assert.equal((await f.run(request,f.owner)).ok,false)
  assert.equal((await f.run(request,f.auth('unknown'))).ok,false)
  assert.equal((await f.run({action:'inspect'},f.student)).ok,false)
  const out=await f.run(request,f.student)
  assert.equal(out.ok,true,out.error)
  assert.equal(out.data.jobs.length,1)
  assert.ok(!JSON.stringify(out).includes('mock-student'))
  assert.ok(!JSON.stringify(f.memory.get('reminders_v1')).includes('mock-student'))
  assert.equal((await f.run({action:'view'},f.owner)).data.jobs.length,0)
  assert.equal((await f.run(f.timer,f.student)).ok,false)
  assert.equal((await f.run({...f.timer,TriggerName:'fake'},{})).ok,false)
  assert.equal((await f.run(f.timer,{})).data.sent,0)
  f.advance(15)
  await Promise.all([f.run(f.timer,{}),f.run(f.timer,{})])
  assert.equal(f.sent.length,1)
  assert.equal(f.sent[0].touser,'mock-student')
  assert.equal(f.sent[0].data.thing1.value,'大学英语')
  assert.equal(f.sent[0].data.thing3.value,'东楼 302')
  assert.equal(f.sent[0].miniprogramState,'developer')
  const result=await f.run({action:'view'},f.student)
  assert.equal(result.data.jobs[0].status,'sent')
  const admin=await f.run({action:'inspect'},f.owner)
  assert.equal(admin.data.summary.sent,1)
  assert.ok(!JSON.stringify(admin).includes('mock-student'))
  assert.equal(f.memory.get('campus_v1').revision,5)
})
test('微信明确拒绝与未知结果分开，任何一种都不会被自动重复发送',async()=>{
  for(const [err,status] of [[{errCode:43101},'failed'],[new Error('socket timeout'),'unknown']]){
    const f=fixture()
    let calls=0
    const run=createAdapter({...f.options,deliver:async()=>{calls++;throw err}})
    await run({action:'subscribe',payload:f.payload},f.student)
    f.advance(16)
    await run(f.timer,{})
    await run(f.timer,{})
    const result=await run({action:'view'},f.student)
    assert.equal(result.data.jobs[0].status,status)
    if(status==='failed')assert.equal(result.data.jobs[0].code,43101)
    assert.equal(calls,1)
  }
})
test('定时空跑只留加密心跳，缺少模板时禁止排队，服务异常不泄露堆栈',async()=>{
  const f=fixture()
  const run=createAdapter({...f.options,list:async()=>({errCode:0,data:[]})})
  await run(f.timer,{})
  assert.ok((await run({action:'inspect'},f.owner)).data.pulse)
  assert.equal((await run({action:'subscribe',payload:f.payload},f.student)).ok,false)
  const fail=createAdapter({...f.options,storage:{read(){throw Error('internal diagnostic')}}})
  assert.ok(!JSON.stringify(await fail({action:'view'},f.owner)).includes('internal'))
})
