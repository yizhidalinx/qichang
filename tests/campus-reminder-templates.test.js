'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {selectTemplates, message} = require('../cloudfunctions/qichangReminder/templates')

test('本次选用的三个字段按实际关键字编号发送，不依赖平台排序',()=>{
  const rows=[{"title":"上课提醒","type":2,"content":"课程名称:{{thing5.DATA}}\n上课时间:{{time3.DATA}}\n上课地点:{{thing2.DATA}}\n","priTmplId":"fake-0"},{"title":"考试提醒","type":2,"content":"考试地点:{{thing3.DATA}}\n考试时间:{{time2.DATA}}\n考试科目:{{thing1.DATA}}\n","priTmplId":"fake-1"}]
  const selected=selectTemplates(rows)
  const start=Date.parse('2026-12-19T15:33:00+08:00')
  for (const kind of ['course','exam']) {
    const target=selected[kind]
    const entry={id:'schedule3',kind,version:1,start,end:start+1800000,title:'大学英语',place:'第二教学楼'}
    const payload=message(target,{...entry,templateId:target.id,openid:'fixture',envVersion:'develop'},entry)
    const [titleKey,timeKey,roomKey]=kind==='course'?['thing5','time3','thing2']:['thing1','time2','thing3']
    assert.deepEqual(payload.data,{
      [titleKey]:{value:'大学英语'},[timeKey]:{value:'2026年12月19日 15:33'},[roomKey]:{value:'第二教学楼'}
    })
  }
})

const course = {
  type:2, priTmplId:'course-one', title:'上课提醒',
  content:'课程名称{{thing1.DATA}}\n上课时间{{time2.DATA}}\n上课地点{{thing3.DATA}}'
}
const exam = {
  type:2, priTmplId:'exam-two', title:'考试提醒通知',
  content:'考试科目：{{thing5.DATA}}\r\n考试日期: {{date2.DATA}}\r\n开始时间：{{time3.DATA}}\r\n结束时间：{{time4.DATA}}\r\n考场：{{thing1.DATA}}\r\n'
}
const first = Date.parse('2026-12-25T00:30:00+08:00')
const entry = {
  id:'schedule11', version:3, kind:'course', title:'高等数学', place:'教学楼 A101', teacher:'任课教师示例',
  start:first, end:first+90*60000, note:'不应发送的备注', audience:'不应发送的班级', owner:'不应发送的账号'
}
const job = {
  id:entry.id, version:entry.version, start:first+7*86400000, openid:'test-recipient', envVersion:'trial',
  templateId:course.priTmplId, note:'私密字段', title:'忽略来路不明的字段'
}

test('仅选一次性课程、考试提醒，优先名称、时间和地点齐全的模板',()=>{
  const basic={...course,priTmplId:'basic',content:'课程名: {{thing1.DATA}}\n开始时间: {{time2.DATA}}'}
  const extended={...course,priTmplId:'extended',content:course.content+'\n下课时间{{time4.DATA}}'}
  for (const rows of [[basic,extended,exam,course],[course,exam,extended,basic]]) {
    const templates=selectTemplates(rows)
    assert.equal(templates.course.id,course.priTmplId)
    assert.equal(templates.exam.id,exam.priTmplId)
  }
  assert.equal(selectTemplates([basic]).course.id,'basic')
  assert.deepEqual(selectTemplates(null),{course:null,exam:null})
})

test('拒绝不相关、长期、缺项、未知、混用或重复字段的模板',()=>{
  const rows=[
    null, {...course,type:3}, {...exam,type:undefined}, {...exam,priTmplId:''},
    {...exam,title:'考试成绩通知'},{...course,title:'课程取消提醒'},{...course,title:'考试提醒'},
    {...course,title:'排课修改通知'},{...course,content:'课程名{{thing1.DATA}}'},
    {...course,content:'上课时间{{time2.DATA}}\n上课地点{{thing3.DATA}}'},
    {...exam,content:'考试科目{{thing1.DATA}}\n考试时间{{date2.DATA}}'},
    {...course,content:'课程名{{thing1.DATA}}\n课程开始时间{{thing1.DATA}}'},
    {...course,content:course.content+'\n上课地点{{thing7.DATA}}'},
    {...course,content:course.content+'\n教师{{name4.DATA}}'},
    {...exam,content:exam.content+'学号{{character_string8.DATA}}'},
    {...exam,content:exam.content+'备注{{thing8.DATA}}'},
    {...course,content:course.content+'\n未知文字'},
    {...course,content:'上课时间{{time3.DATA}}\n课程名称{{thing2.DATA}} 备注{{thing8.DATA}}'}
  ]
  for(const row of rows) assert.deepEqual(selectTemplates([row]),{course:null,exam:null})
})

test('重复课取本次北京时间，试用版跳转保留版本且内容仅含允许的字段',()=>{
  const {course:descriptor}=selectTemplates([course])
  assert.deepEqual(message(descriptor,job,entry),{
    touser:job.openid,templateId:course.priTmplId,miniprogramState:'trial',lang:'zh_CN',
    page:'pages/campus-schedule/index?id=schedule11&start='+job.start+'&version=3',
    data:{thing1:{value:'高等数学'},time2:{value:'2027年01月01日 00:30'},thing3:{value:'教学楼 A101'}}
  })
})

test('考试模板的日期和起止时间分别填入正确位置，处理消息长度与换行',()=>{
  const {exam:descriptor}=selectTemplates([exam])
  const schedule={...entry,kind:'exam',title:'数字电路'.repeat(10),place:' 北楼\r\n  305室 '}
  const result=message(descriptor,{...job,start:first,templateId:exam.priTmplId,envVersion:'release'},schedule)
  assert.equal(result.miniprogramState,'formal')
  assert.deepEqual(result.data,{
    thing5:{value:'数字电路'.repeat(5)},date2:{value:'2026年12月25日'},
    time3:{value:'00:30'},time4:{value:'02:00'},thing1:{value:'北楼 305室'}
  })
})

test('开发版和短模板支持真实的时间文本与已编码跳转参数',()=>{
  const {course:d}=selectTemplates([{...course,type:'2',content:'课程名称：{{thing2.DATA}}\n开课时间：{{thing4.DATA}}'}])
  const id='course&version=9'
  const out=message(d,{...job,envVersion:'develop',id},{...entry,id,place:''})
  assert.equal(out.miniprogramState,'developer')
  assert.equal(out.data.thing4.value,'2027年01月01日 00:30')
  assert.equal(out.page,'pages/campus-schedule/index?id=course%26version%3D9&start='+job.start+'&version=3')
})

test('模板、用户、日程或版本不一致时停止构造消息，不生成假地点',()=>{
  const {course:d}=selectTemplates([course])
  for(const change of [{templateId:exam.priTmplId},{version:1},{id:'other'},{openid:''},{envVersion:'unknown'},{start:NaN}]) {
    assert.throws(()=>message(d,{...job,...change},entry))
  }
  for(const change of [{kind:'exam'},{place:'  '},{title:''},{end:first}]) {
    assert.throws(()=>message(d,job,{...entry,...change}))
  }
  assert.throws(()=>message(null,job,entry))
})
