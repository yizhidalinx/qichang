'use strict'
// Growth is awarded by the server after a verified domain transition. It is
// never an amount supplied by the mini program. Passes exist in rehearsal only.
const DAY = 86400000
const TIERS = [
  [0, '初见'], [30, '同行'], [80, '探索'], [180, '领航'], [360, '星耀']
]
const trialActions = ['passStart', 'passExpire', 'passRefund']
function ledger(state) { return state.growth || { passes: [], rewards: [] } }
function active(p,now) { return !!p && p.status === 'active' && p.start <= now && now < p.end }
function award(state,userId,type,id,title,now) {
  const book=state.growth
  if (book.rewards.some(r=>r.userId===userId && r.type===type && r.id===id)) return
  const pass=book.passes.find(p=>p.userId===userId && active(p,now))
  const base=type==='event'?20:10
  book.rewards.unshift({userId,type,id,title,at:now,base,pass:pass?pass.id:''})
}
function apply(state,me,action,p,now,rehearsal) {
  if (!rehearsal || !trialActions.includes(action)) throw Error('月卡仅在本机演示中开放')
  const book=state.growth
  const last=book.passes.find(o=>o.userId===me.id)
  if (action==='passStart') {
    if (active(last,now)) throw Error('已有生效中的模拟月卡')
    if (p.lastId!==(last?last.id:'')) throw Error('月卡状态已更新，请刷新')
    book.passes.unshift({id:'demo'+state.nextId++,userId:me.id,start:now,end:now+30*DAY,status:'active'})
  } else {
    if (!last || last.id!==p.id || !active(last,now)) throw Error('月卡状态已更新，请刷新')
    last.status=action==='passExpire'?'expired':'refunded'
    last.endedAt=now
  }
}
function view(state,me,now) {
  const book=ledger(state)
  const passes=book.passes.filter(p=>p.userId===me.id)
  const refunds=new Set(passes.filter(p=>p.status==='refunded').map(p=>p.id))
  const last=passes[0]
  const enabled=active(last,now)
  const history=book.rewards.filter(r=>r.userId===me.id).map(r=>{
    const {type,id,title,base,at}=r
    const refunded=refunds.has(r.pass)
    const bonus=r.pass&&!refunded?base:0
    return {type,id,title,base,at,bonus,refunded,points:base+bonus}
  })
  const score=history.reduce((s,r)=>s+r.points,0)
  const index=TIERS.filter(t=>t[0]<=score).length-1
  const next=TIERS[index+1]
  return {score,level:index+1,name:TIERS[index][1],min:TIERS[index][0],next:next?next[0]:0,
    nextName:next?next[1]:'',history,multiplier:enabled?2:1,pass:last?{id:last.id,
      start:last.start,end:last.end,status:enabled?'active':last.status==='refunded'?'refunded':'expired'}:null}
}
module.exports={trialActions,award,view,apply}
