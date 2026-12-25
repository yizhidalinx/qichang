'use strict'
const assert=require('node:assert/strict')
const test=require('node:test')
const engine=require('../miniprogram/core/campus-engine')
const {routes}=require('../miniprogram/core/yanbian-lite')
const api=require('../miniprogram/core/campus')
const DAY=86400000
const now=Date.UTC(2026,11,21,4)
function lab(){
  let db=engine.seed(now,true), sequence=1234567890
  const read=(who='student',time=now)=>engine.view(db,who,time)
  const act=(action,payload,who='student',time=now)=>{
    db=engine.apply(db,who,action,payload,time,()=>String(sequence++),true)
    return read(who,time)
  }
  function walk(index,time){
    const route=routes[index]
    const t=act('tripCreate',{routeId:route.id,solo:true,meet:route.ids[0]},'student',time).trips.find(r=>!r.archived&&r.routeId===route.id)
    const ref={tripId:t.id,routeId:route.id}
    for(const stop of route.ids)act('tripMark',{...ref,stop,arrived:true},'student',time)
    act('tripReview',{...ref,note:'个人复盘，仅本人可见'},'student',time)
    return act('tripClose',ref,'student',time).membership
  }
  return {act,read,walk}
}
test('月卡按生效时刻结算，同一条路线走两次不重复奖励，按时到期不降级',()=>{
  const {act,read,walk}=lab()
  assert.equal(walk(0,now).score,10)
  const pass=act('passStart',{lastId:''}).membership.pass
  assert.throws(()=>act('passStart',{lastId:''}),/生效/)
  assert.equal(walk(0,now).score,10)
  assert.equal(walk(1,pass.end-1).score,30)
  const expired=read('student',pass.end).membership
  assert.deepEqual([expired.level,expired.multiplier,expired.score],[2,1,30])
  assert.equal(walk(2,pass.end).score,40)
  assert.equal(read('peer').membership.score,0)
  assert.equal(read('peer').trips.length,0)
})
test('月卡退款只撤本期加速，过期、重复或冒用请求均拒绝',()=>{
  const {act,read,walk}=lab()
  const id=act('passStart',{lastId:''}).membership.pass.id
  assert.equal(walk(0,now).score,20)
  assert.equal(act('passExpire',{id}).membership.score,20)
  assert.throws(()=>act('passRefund',{id}),/刷新/)
  const next=act('passStart',{lastId:id}).membership.pass.id
  assert.throws(()=>act('passRefund',{id}),/刷新/)
  assert.throws(()=>act('passRefund',{id:next},'peer'),/刷新/)
  assert.equal(walk(1,now).score,40)
  const v=act('passRefund',{id:next}).membership
  assert.deepEqual([v.score,v.multiplier,v.history[0].base,v.history[0].bonus,v.history[0].refunded],[30,1,10,0,true])
  assert.throws(()=>act('passRefund',{id:next}),/刷新/)
  assert.equal(read('student',now+60*DAY).membership.score,30)
  assert.throws(()=>engine.apply(engine.seed(now,false),'admin','passStart',{lastId:'',rehearsal:true},now),/本机演示/)
})
test('会员页演示隔离，查看关注、动态、换角色、到期和退款均走实际操作',async()=>{
  let version='release',modal,confirm=true,url,remote=0
  const db=new Map()
  global.wx={
    getAccountInfoSync:()=>({miniProgram:{envVersion:version}}),
    getStorageSync:key=>structuredClone(db.get(key)||''),
    setStorageSync:(key,v)=>db.set(key,structuredClone(v)),
    showModal:o=>{modal=o.success({confirm})},showToast(){},
    reLaunch:o=>{url=o.url}, navigateTo:o=>{url=o.url},
    cloud:{init(){remote++},callFunction(){remote++}}
  }
  assert.throws(()=>api.setRehearsal(true),/开发版/)
  version='develop'
  api.setRehearsal(true)
  const page=async q=>{
    let p
    global.Page=raw=>{p=raw}
    const path=require.resolve('../miniprogram/pages/member/index')
    delete require.cache[path];require(path)
    p.setData=patch=>Object.assign(p.data,patch)
    p.onLoad(q);await p.onShow()
    return p
  }
  const el=dataset=>({currentTarget:{dataset}})
  try{
    const p=await page({event:'demoEvent0'})
    assert.equal(p.data.focus.name,'创想社')
    confirm=false
    p.follow(el({}));await modal
    assert.equal(p.data.unread,0)
    confirm=true
    p.follow(el({}));await modal
    assert.equal(p.data.unread,2)
    await p.open(el({index:0,id:'demoEvent0',type:'event'}))
    assert.equal(url,'/pages/campus-events/index?id=demoEvent0&channel=feed')
    assert.equal(p.data.unread,1)
    await p.readAll();assert.equal(p.data.unread,0)
    p.pass(el({key:'passStart'}));await modal
    assert.equal(p.data.member.multiplier,2)
    p.pass(el({key:'passExpire'}));await modal
    assert.equal(p.data.member.pass.status,'expired')
    p.pass(el({key:'passStart'}));await modal
    p.pass(el({key:'passRefund'}));await modal
    assert.equal(p.data.member.pass.status,'refunded')
    p.role(el({id:'peer'}));await modal
    assert.equal(p.data.follows.length,0)
    assert.equal(p.data.member.pass,null)
    const peer=await page({route:'culture'})
    peer.follow(el({}));await modal
    assert.equal(peer.data.focus.followed,true)
    assert.equal(peer.data.feed.length,1)
    peer.follow(el({index:0}));await modal
    assert.equal(peer.data.feed.length,0)
    assert.equal(peer.data.stats,null)
    peer.role(el({id:'admin'}));await modal
    assert.equal(peer.data.stats.followers,1)
    assert.equal(peer.data.stats.d7,'观察中')
    assert.equal(peer.data.stats.rows.length,4)
    peer.toggleLab();await modal
    assert.equal(api.isRehearsing(),false)
    assert.equal(remote,0)
    assert.equal(db.size,1)
  }finally{api.setRehearsal(false)}
})
