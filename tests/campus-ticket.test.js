'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const campus=require('../miniprogram/core/campus')
const engine=require('../miniprogram/core/campus-engine')

const now=1900000000000
const code='QCTEST2345'
function mount(t,kind='event'){
  const before={wx:global.wx,Page:global.Page}
  const event=kind==='event'
  let state=engine.apply(engine.seed(now),'student',event?'signup':'reserve',
    event?{eventId:'demoEvent0'}:{bookId:'demoBook0'},now,()=>code)
  const record=(event?state.signups:state.loans)[0]
  let page,url
  const ctx={
    copies:[],refreshes:0,reads:0,
    view:()=>engine.view(state,'student',now),
    admin(action,args){state=engine.apply(state,'admin',action,args,now+1)},
    read:()=>ctx.view()
  }
  t.mock.timers.enable({apis:['setTimeout']})
  t.mock.method(Date,'now',()=>now)
  t.mock.method(campus,'run',async()=>{ctx.reads++;return ctx.read()})
  global.wx={
    navigateTo(o){url=o.url},
    hideShareMenu(){},
    stopPullDownRefresh(){ctx.refreshes++},
    setClipboardData(o){ctx.copies.push(o.data)}
  }
  global.Page=p=>{page=p}
  const file=require.resolve('../miniprogram/pages/campus-ticket/index')
  delete require.cache[file]
  require(file)
  t.after(()=>{
    page.onUnload()
    global.wx=before.wx
    global.Page=before.Page
    delete require.cache[file]
  })
  page.setData=patch=>Object.assign(page.data,patch)
  campus.ticket(code,record.title,record.id)
  assert.equal(url,'/pages/campus-ticket/index')
  page.onLoad()
  assert.deepEqual(page.ticket,{recordId:record.id})
  ctx.page=page
  return ctx
}
function blank(page){
  assert.equal(page.data.ready,false)
  assert.equal(page.data.code,'')
  assert.deepEqual(page.data.rows,[])
}
const flush=()=>new Promise(resolve=>setImmediate(resolve))

test('出示期间管理员签到，前台轮询清除票码并停止继续请求',async t=>{
  const ctx=mount(t),p=ctx.page
  await p.onShow()
  assert.equal(p.data.code,code)
  assert.equal(p.data.rows.length,21)
  ctx.admin('checkin',{eventId:'demoEvent0',code})
  t.mock.timers.tick(14999)
  assert.equal(ctx.reads,1)
  t.mock.timers.tick(1)
  await flush()
  blank(p)
  assert.equal(p.data.status,'已签到')
  t.mock.timers.tick(60000)
  assert.equal(ctx.reads,2)
})

test('复制时重新查验，取书后不复制旧码，下拉能看到归还结果',async t=>{
  const ctx=mount(t,'book'),p=ctx.page
  await p.onShow()
  await p.copy()
  assert.deepEqual(ctx.copies,[code])
  ctx.admin('checkout',{bookId:'demoBook0',code})
  await p.copy()
  assert.deepEqual(ctx.copies,[code])
  blank(p)
  assert.equal(p.data.status,'已取书')
  ctx.admin('returnBook',{loanId:ctx.view().loans[0].id})
  await p.onPullDownRefresh()
  assert.equal(ctx.refreshes,1)
  assert.equal(p.data.status,'已归还')
  blank(p)
})

test('切出时立即清码，早先的慢响应不能覆盖重新进入后已签到的结果',async t=>{
  const ctx=mount(t),p=ctx.page
  await p.onShow()
  const stale=ctx.view()
  let finish
  ctx.read=()=>new Promise(resolve=>{finish=resolve})
  const pending=p.refresh()
  p.onHide()
  blank(p)
  ctx.admin('checkin',{eventId:'demoEvent0',code})
  ctx.read=()=>ctx.view()
  await p.onShow()
  finish(stale)
  await pending
  blank(p)
  assert.equal(p.data.status,'已签到')
  assert.equal(p._timer,null)
  assert.equal(p._expiry,null)
})

test('服务异常与账号不匹配时清除凭证，手动重试只显示本人的记录',async t=>{
  const ctx=mount(t),p=ctx.page
  await p.onShow()
  ctx.read=()=>{throw Error('网络中断')}
  await p.onPullDownRefresh()
  blank(p)
  assert.equal(p.data.error,'网络中断')
  assert.equal(ctx.refreshes,1)
  ctx.read=()=>({...ctx.view(),me:{id:'another'}})
  await p.refresh()
  blank(p)
  assert.equal(p.data.title,'')
  ctx.read=()=>ctx.view()
  await p.refresh()
  assert.equal(p.data.code,code)
  p.onHide()
  blank(p)
  t.mock.timers.tick(60000)
  assert.equal(ctx.reads,4)
})

test('网络延迟期间预约到期，本机清码后旧响应不能恢复取书码',async t=>{
  const ctx=mount(t,'book'),p=ctx.page
  const view=ctx.view()
  view.loans[0].expiresAt=now+16000
  ctx.read=()=>view
  await p.onShow()
  let finish
  ctx.read=()=>new Promise(resolve=>{finish=resolve})
  t.mock.timers.tick(15000)
  assert.equal(p.data.loading,true)
  ctx.read=()=>view
  t.mock.timers.tick(1000)
  blank(p)
  await flush()
  assert.equal(p.data.status,'预约已过期')
  finish(view)
  await flush()
  blank(p)
  assert.equal(p.data.status,'预约已过期')
  t.mock.timers.tick(60000)
  assert.equal(ctx.reads,3)
})

test('最后十秒完成取书，到点先隐藏取书码再确认借阅结果',async t=>{
  const ctx=mount(t,'book'),p=ctx.page
  ctx.read=()=>{
    const view=ctx.view()
    view.loans[0].expiresAt=now+10000
    return view
  }
  await p.onShow()
  t.mock.timers.tick(5000)
  ctx.admin('checkout',{bookId:'demoBook0',code})
  t.mock.timers.tick(5000)
  blank(p)
  await flush()
  assert.equal(p.data.status,'已取书')
  t.mock.timers.tick(60000)
  assert.equal(ctx.reads,2)
})

test('临近截止的签到已生效，超时返回的旧轮询结果被忽略',async t=>{
  const ctx=mount(t),p=ctx.page
  const old=ctx.view()
  old.events.find(e=>e.id==='demoEvent0').end=now+16000
  ctx.read=()=>old
  await p.onShow()
  let finish
  ctx.read=()=>new Promise(resolve=>{finish=resolve})
  t.mock.timers.tick(15000)
  ctx.admin('checkin',{eventId:'demoEvent0',code})
  ctx.read=()=>ctx.view()
  t.mock.timers.tick(1000)
  blank(p)
  await flush()
  assert.equal(p.data.status,'已签到')
  finish(old)
  await flush()
  blank(p)
  assert.equal(p.data.status,'已签到')
  assert.equal(ctx.reads,3)
})
