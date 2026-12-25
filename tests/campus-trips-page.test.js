'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const engine=require('../miniprogram/core/campus-engine')
const campus=require('../miniprogram/core/campus')
const travel=require('../miniprogram/travel/lib')
const tap=(dataset={},value)=>({currentTarget:{dataset},detail:{value}})

function setup(t){
  let state=engine.seed(),actor='alice',modalResult
  let id=0
  const events={visits:[],allow:true}
  t.mock.method(campus,'visit',payload=>events.visits.push(payload))
  t.mock.method(campus,'run',async(action,p)=>{
    if(action!=='view')state=engine.apply(state,actor,action,p,Date.now(),()=>String(++id).padStart(10,'9'))
    return engine.view(state,actor)
  })
  global.wx={
    getStorageSync:()=>null,
    showToast:o=>{events.toast=o.title},
    showModal:o=>{modalResult=o.success({confirm:events.allow})},
    openLocation:o=>{events.map=o},
    setClipboardData:o=>{events.clip=o.data},
    navigateTo:o=>{
      events.url=o.url
      if(o.success)o.success({eventChannel:{emit:(name,body)=>{events.emitted={name,body}}}})
    }
  }
  global.getCurrentPages=()=>[]
  t.after(()=>{delete global.wx;delete global.getCurrentPages;delete global.Page})
  async function load(q={},name='group'){
    let p
    global.Page=def=>{p=def}
    const file=require.resolve('../miniprogram/travel/'+name+'/index.js')
    delete require.cache[file]
    require(file)
    p.setData=patch=>Object.assign(p.data,patch)
    p.onLoad(q)
    await p.onShow()
    return p
  }
  return {load,events,wait:()=>modalResult,login:id=>{actor=id}}
}
test('邀请只含公开路线和口令，入队有二次确认，同步成员进度和集合站',async t=>{
  const {load,events,login,wait}=setup(t)
  const owner=await load({route:'culture'})
  assert.equal(owner.data.current,null)
  assert.equal(owner.data.markers.length,3)
  owner.setMeet(tap({},1))
  owner.create(tap({mode:'team'}))
  await wait()
  assert.equal(owner.data.current.meet,'market')
  const share=owner.onShareAppMessage({from:'button'})
  assert.match(share.path,/^\/travel\/group\/index\?route=culture&invite=YB-CULTURE-[A-Z0-9]{10}$/)
  assert.equal(owner.onShareAppMessage({from:'menu'}).path,'/travel/routes/index?route=culture')
  owner.copy()
  assert.equal(events.clip,owner.data.current.invite)
  login('bob')
  const guest=await load(Object.fromEntries(new URLSearchParams(share.path.split('?')[1])))
  assert.deepEqual(events.visits.at(-1),{routeId:'culture',channel:'team'})
  assert.equal(guest.data.current,null)
  assert.ok(guest.data.markers.every(p=>!p.callout.content.includes('集合')))
  events.allow=false
  guest.join()
  await guest.refresh()
  assert.equal(guest.data.current,null)
  events.allow=true
  guest.join()
  await wait()
  assert.equal(guest.data.current.members.length,2)
  assert.equal(guest.data.current.invite,'')
  assert.equal(guest.data.meet.geo.name,travel.byId('market').geo.name)
  guest.pin({detail:{markerId:2}})
  assert.equal(events.map.name,travel.byId('market').geo.name)
  guest.mark(tap({id:'market'}))
  await wait()
  login('alice')
  await owner.refresh()
  assert.equal(owner.data.stops[1].count,1)
  assert.equal(owner.data.stops[1].done,false)
  owner.close()
  await wait()
  login('bob')
  await guest.refresh()
  assert.equal(guest.data.current,null)
  assert.equal(guest.data.rows.length,0)
})
test('扫码只有路线参数时仍展示口令加入框，允许粘贴带空格的小写口令',async t=>{
  const {load,login,wait}=setup(t)
  const owner=await load({route:'culture'})
  owner.create(tap({mode:'team'})); await wait()
  login('student')
  const guest=await load({route:'culture'})
  const markup=require('node:fs').readFileSync(require('node:path').join(__dirname,'../miniprogram/travel/group/index.wxml'),'utf8')
  assert.match(markup,/<view class="panel join-panel">/)
  assert.ok(!markup.includes('!route || invite'))
  guest.code(tap({},' '+owner.data.current.invite.toLowerCase().replaceAll('-',' － ')+' '))
  guest.join();await wait()
  assert.equal(guest.data.current.members.length,2)
  assert.equal(guest.data.current.leader,false)
})
test('单人出行支持未标点地址，复盘只在确认后通过页面通道传入助手',async t=>{
  const {load,events,wait}=setup(t)
  const p=await load()
  p.select(tap({},0))
  assert.equal(p.data.route.id,'yan')
  p.locate(tap({id:'water'}))
  assert.match(events.clip,/参花街2599号/)
  assert.equal(events.map,undefined)
  p.create(tap({mode:'solo'}))
  await wait()
  const id=p.data.current.id
  for(const stop of p.data.stops){
    p.mark(tap({id:stop.id}))
    await wait()
  }
  assert.ok(p.data.allDone)
  const note='自己的私人笔记'
  p.input(tap({},note))
  await p.refresh()
  assert.equal(p.data.note,note)
  p.review()
  await wait()
  assert.equal(p.data.current.review,note)
  p.close()
  await wait()
  const saved=await load({trip:id})
  assert.equal(saved.data.current.archived,true)
  assert.ok(!JSON.stringify(saved.onShareAppMessage({from:'button'})).includes(note))
  events.allow=false
  saved.journal()
  assert.equal(events.emitted,undefined)
  events.allow=true
  saved.journal()
  assert.equal(events.url,'/pages/assistant/index?scene=tour&id=yan&mode=journal')
  assert.deepEqual(events.emitted,{name:'tripJournal',body:{note}})
  saved.member()
  assert.equal(events.url,'/pages/member/index?route=yan')
})
test('旧云无组队接口时保留路线和地图，不进入虚假队伍',async t=>{
  const {load}=setup(t)
  campus.run.mock.mockImplementation(async()=>({me:{id:'guest'}}))
  const p=await load({route:'culture'})
  assert.equal(p.data.ready,false)
  assert.match(p.data.error,/尚未更新/)
  assert.equal(p.data.markers.length,3)
  assert.equal(p.data.current,null)
})
test('路线直达及首次展开触发独立访问统计，支持关注和组队入口',async t=>{
  const {load,events}=setup(t)
  const p=await load({route:'culture'},'routes')
  const card=tap({id:'yan'})
  for(let i=0;i<3;i++)p.expand(card)
  assert.deepEqual(events.visits,[{routeId:'culture',channel:'direct'},{routeId:'yan',channel:'direct'}])
  p.group(card)
  assert.equal(events.url,'/travel/group/index?route=yan')
  p.follow(card)
  assert.equal(events.url,'/pages/member/index?route=yan')
  p.group(tap())
  assert.equal(events.url,'/travel/group/index')
})
