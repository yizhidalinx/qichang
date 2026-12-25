'use strict'

// Offline end-to-end check for the school schedule. Uses a temporary loopback port
// and the real proxy and service code, backed by one in-memory document.
const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const {createCloudServer} = require('../campus-server/cloud-proxy')
const {create} = require('../cloudfunctions/qichangCampus/service')
const engine = require('../miniprogram/core/campus-engine')

async function main() {
  const proof = crypto.randomBytes(32).toString('hex')
  const config = {appid:'mock',env:'test',claimBefore:Date.now()+60000,secret:crypto.randomBytes(32).toString('hex'),
    ownerDigest:crypto.createHash('sha256').update(proof).digest('hex')}
  let row
  const handle = create({config,engine,store:{
    read:async()=>row,
    commit:async(version,next)=>{ if ((row?.revision || 0) !== version) return false; row=next; return true }
  }})
  const mini = actor => async(action='view',payload={})=>{
    const result = await handle({action,payload},actor)
    assert.ok(result.ok,action+' '+result.error)
    return result.data
  }
  const owner = mini('owner'), student = mini('member'), org = mini('organizer')
  await owner('setupOwner',{proof})
  for (const [user,name,number] of [[student,'测试学生','TEST01'],[org,'测试负责人','TEST02']]) {
    const {me} = await user('profile',{name,number,school:'测试大学'})
    await owner('verify',{userId:me.id,applicationRevision:me.profileRevision,approve:true})
  }
  const applicant = (await org('applyClub',{club:'测试社团'})).me
  await owner('verifyClub',{userId:applicant.id,applicationRevision:applicant.clubRevision,approve:true})
  await mini('pending')('profile',{name:'待审核',number:'TEST03',school:'测试大学'})
  const server = createCloudServer({invoke:event=>handle({...event,client:'web'},'')})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  let browser
  try {
    const errors = []
    browser = await chromium.launch({channel:process.env.QC_BROWSER||'msedge',headless:true})
    const p = await browser.newPage({viewport:{width:1280,height:800},timezoneId:'America/Los_Angeles'})
    p.setDefaultTimeout(5000)
    p.on('pageerror',e=>errors.push(e.message))
    const loc = s=>p.locator(s)
    const click = s=>loc(s).click()
    const field = name=>loc('dialog [name='+name+']')
    const modalDone = async()=>{
      await click('dialog [type=submit]')
      await loc('dialog').waitFor({state:'hidden'})
      await loc('body.busy').waitFor({state:'hidden'})
    }
    const login = async(user)=>{
      await loc('#login input[name=code]').fill((await user('pairCode')).pairCode)
      await click('#login [type=submit]')
      await loc('.nav-item').first().waitFor()
    }
    const nav = id=>click('.nav-item[data-id='+id+']')
    const group = '计科一班'
    const date = days=>new Date(Date.now()+days*86400000+8*3600000).toISOString().slice(0,10)
    const first = date(1), last = date(29)
    await p.goto('http://127.0.0.1:'+server.address().port+'/')
    await login(owner)
    await nav('classes')
    assert.equal(await loc('tbody tr').count(),2)
    const studentRow = loc('tbody tr').filter({hasText:'TEST01'})
    await studentRow.locator('[data-act=assignClass]').click()
    await field('className').fill(group)
    await modalDone()
    assert.equal((await student()).me.className,group)
    assert.equal((await org()).me.className,'')
    await nav('schedules')
    await click('[data-act=scheduleForm]')
    for (const [key,value] of Object.entries({title:'高等数学',teacher:'王老师',audience:group,place:'教一 202',
      date:first,startTime:'09:00',endTime:'10:30',note:'复习第 1 章'})) await field(key).fill(value)
    assert.match(await loc('#audience-preview').innerText(),/1 名成员/)
    await field('repeat').selectOption('2')
    await field('untilDate').fill(date(8))
    assert.equal(await field('untilDate').evaluate(el=>el.checkValidity()),false)
    await field('untilDate').fill(last)
    await modalDone()
    const course = (await student()).schedules[0]
    assert.equal(course.start,Date.parse(first+'T09:00:00+08:00'))
    assert.equal(course.until,Date.parse(last+'T00:00:00+08:00'))
    assert.equal(course.repeat,2)
    assert.equal((await org()).schedules.length,0)
    await loc('#query').fill('王老师')
    assert.equal(await loc('tbody tr').count(),1)
    await loc('#query').fill('未知')
    assert.equal(await loc('tbody tr').count(),0)
    await click('.tools [data-act=reset]')
    await click('[data-act=scheduleInfo]')
    assert.match(await loc('dialog').innerText(),/复习第 1 章/)
    await click('.dialog-foot [data-act=cancel]')
    await click('[data-act=scheduleEdit]')
    await field('place').fill('教二 203')
    await modalDone()
    assert.equal((await student()).schedules[0].place,'教二 203')
    await click('[data-act=scheduleForm]')
    assert.equal(await field('audience').inputValue(),group)
    await field('title').fill('英语考试')
    await field('place').fill('考场一')
    await field('repeat').selectOption('1')
    await field('kind').selectOption('exam')
    assert.equal(await field('repeat').isDisabled(),true)
    assert.equal(await field('untilDate').isVisible(),false)
    await modalDone()
    const exam = (await student()).schedules.find(s=>s.kind==='exam')
    assert.equal(exam.repeat,0)
    assert.equal(exam.until,0)
    // An old dialog must not withdraw someone else's more recent edit.
    await click('[data-act=withdrawSchedule]')
    await owner('publishSchedule',{...exam,place:'新考场'})
    await click('dialog [type=submit]')
    await loc('dialog .error').waitFor()
    assert.match(await loc('dialog .error').innerText(),/更新/)
    await click('.dialog-foot [data-act=cancel]')
    const refresh = p.waitForResponse(r=>r.url().endsWith('/api/campus') && r.request().postDataJSON().action==='view')
    await click('[data-act=refresh]')
    await refresh
    await loc('tbody').getByText('新考场').waitFor()
    await click('[data-act=withdrawSchedule]')
    await modalDone()
    assert.deepEqual((await student()).schedules.map(r=>r.id),[course.id])
    await p.setViewportSize({width:375,height:740})
    await click('.tools [data-act=reset]')
    const fits = async()=>assert.ok(await p.evaluate(()=>{
      const box = document.querySelector('.academic-list .table-wrap')
      return document.documentElement.scrollWidth <= window.innerWidth && box.scrollWidth <= box.clientWidth
    }))
    await fits()
    await click('[data-act=scheduleEdit]')
    assert.ok(await loc('dialog').evaluate(el=>el.scrollWidth <= el.clientWidth))
    await field('audience').fill('计科二班')
    assert.match(await loc('#audience-preview').innerText(),/原班级.*移除/)
    await modalDone()
    assert.equal((await student()).schedules.length,0)
    await click('.mobile[data-act=menu]')
    await nav('classes')
    await fits()
    await studentRow.locator('[data-act=assignClass]').click()
    await field('className').fill('计科二班')
    await modalDone()
    assert.equal((await student()).schedules[0].id,course.id)
    await studentRow.locator('[data-act=clearClass]').click()
    await click('.dialog-foot [data-act=cancel]')
    assert.equal((await student()).me.className,'计科二班')
    await studentRow.locator('[data-act=clearClass]').click()
    await modalDone()
    assert.equal((await student()).schedules.length,0)
    assert.equal((await student()).me.className,'')
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth),true)
    await p.setViewportSize({width:1280,height:800})
    await click('[data-act=logout]')
    await login(org)
    assert.equal(await loc('.nav-item[data-id=schedules],.nav-item[data-id=classes]').count(),0)
    assert.deepEqual(errors,[])
    console.log('OK Edge + in-memory schedule: assign, class isolation, repeat, search, edit, exam, stale withdrawal, withdraw, transfer, unassign, mobile, roles')
  } finally {
    if (browser) await browser.close()
    server.close()
  }
}
main().catch(err=>{ console.error(err); process.exitCode=1 })
