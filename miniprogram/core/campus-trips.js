'use strict'
// Only the route and stop IDs in the bundled guide are accepted. The caller
// supplies the authenticated account, the server clock and the code generator.
const {routes}=require('./yanbian-lite')
const DAY=86400000
const MAX_MEMBERS=12
const routeBy=id=>routes.find(r=>r.id===id)
const active=(t,now)=>!t.archived&&t.ends>now
const seatOf=(t,id)=>t.members.find(m=>m.id===id)
const seat=(id,n)=>({id,seat:n,arrived:[]})
function check(ok,message){
  if(!ok)throw Error(message)
}
function codeFor(rows,trip,now,newCode){
  for(let i=0;i<5;i++){
    const code=newCode()
    if(typeof code!=='string'||!/^[A-Z0-9]{10}$/.test(code))continue
    const invite='YB-'+trip.routeId.toUpperCase()+'-'+code
    if(!rows.some(t=>t.invite===invite)){
      trip.invite=invite
      trip.inviteUntil=Math.min(now+DAY,trip.ends)
      return
    }
  }
  throw Error('口令生成失败，请重试')
}
function apply(next,me,action,p,now,newCode){
  const route=routeBy(p.routeId)
  check(route,'请选择已收录的延边路线')
  const rows=next.trips=next.trips.filter(t=>t.archived||active(t,now))
  if(action==='tripCreate'||action==='tripJoin'){
    check(!rows.some(t=>!t.archived&&t.routeId===route.id&&seatOf(t,me.id)),'你已在这条路线的行程中，请先查看我的队伍')
    if(action==='tripCreate'){
      check(route.ids.includes(p.meet),'请选择路线中的集合站')
      check(p.solo===undefined||typeof p.solo==='boolean','请选择出行方式')
      const trip={id:'trip'+next.nextId++,routeId:route.id,meet:p.meet,solo:!!p.solo,
        ends:now+30*DAY,members:[seat(me.id,1)],nextSeat:2}
      if(!trip.solo)codeFor(rows,trip,now,newCode)
      rows.unshift(trip)
    }else{
      const invite=typeof p.invite==='string'&&p.invite.trim().toUpperCase()
      const target=rows.find(t=>!t.archived&&!t.solo&&t.routeId===route.id&&t.invite===invite)
      check(invite&&target&&now<target.inviteUntil,'口令无效或已过期，请联系队长')
      check(target.members.length<MAX_MEMBERS,'队伍已满 12 人')
      target.members.push(seat(me.id,target.nextSeat++))
    }
    return
  }
  const trip=rows.find(t=>!t.archived&&t.id===p.tripId&&t.routeId===route.id)
  const member=trip&&seatOf(trip,me.id)
  check(member,'未加入该行程，或队伍已结束，请刷新')
  const leader=trip.members[0]===member
  const review=rows.find(t=>t.archived&&t.reviewer===me.id&&t.routeId===route.id)
  switch(action){
    case 'tripMark':
      check(route.ids.includes(p.stop)&&typeof p.arrived==='boolean','请核对本站和到达状态')
      check(!review||review.id!==trip.id,'本次已复盘，到达记录已固定')
      if(!p.arrived)member.arrived=member.arrived.filter(id=>id!==p.stop)
      else if(!member.arrived.includes(p.stop))member.arrived.push(p.stop)
      return
    case 'tripMeet':
      check(leader&&!trip.solo,'只有队长可以更换集合站')
      check(route.ids.includes(p.meet),'请选择路线中的集合站')
      trip.meet=p.meet
      return
    case 'tripRenew':
      check(leader&&!trip.solo,'只有队长可以更新口令')
      return codeFor(rows,trip,now,newCode)
    case 'tripLeave':
      check(!trip.solo&&(!leader||trip.members.length>1),'请直接结束本次行程')
      trip.members=trip.members.filter(m=>m!==member)
      // The departing captain must not be able to re-enter with the old code.
      if(leader)codeFor(rows,trip,now,newCode)
      return
    case 'tripClose':
      check(leader,'只有队长可以解散队伍')
      rows.splice(rows.indexOf(trip),1)
      return
    case 'tripReview':{
      check(route.ids.every(id=>member.arrived.includes(id)),'请先标记本人到达的全部站点')
      check(!review||review.id!==trip.id,'本次行程已经复盘')
      const note=typeof p.note==='string'&&p.note.trim()
      check(note&&note.length<=400&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(note),'请填写 1 到 400 字的个人复盘')
      // A private, bounded record per account and route survives dissolution.
      const entry={archived:true,id:trip.id,reviewer:me.id,routeId:route.id,note,time:now}
      if(review)rows.splice(rows.indexOf(review),1)
      rows.unshift(entry)
      return
    }
    default:throw Error('不支持的出行操作')
  }
}

function view(state,me,now=Date.now()){
  const rows=state.trips||[]
  const personal=rows.filter(t=>t.archived&&t.reviewer===me.id)
  const result=[]
  for(const t of rows){
    const route=routeBy(t.routeId)
    if(!route||!active(t,now))continue
    const mine=seatOf(t,me.id)
    if(!mine)continue
    const leader=mine===t.members[0],review=personal.find(r=>r.id===t.id)
    const canInvite=!t.solo&&leader&&now<t.inviteUntil
    result.push({
      id:t.id,routeId:t.routeId,name:route.name,meet:t.meet,ends:t.ends,leader,solo:t.solo,
      invite:canInvite?t.invite:'',inviteUntil:canInvite?t.inviteUntil:0,
      arrived:mine.arrived.slice(),review:review?review.note:'',
      members:t.members.map((m,i)=>({seat:m.seat,leader:i===0,self:m===mine,arrived:m.arrived.slice()}))
    })
  }
  for(const entry of personal){
    const route=routeBy(entry.routeId)
    if(!route||result.some(t=>t.id===entry.id))continue
    result.push({id:entry.id,routeId:entry.routeId,name:route.name,archived:true,leader:false,
      invite:'',arrived:route.ids.slice(),review:entry.note,members:[],time:entry.time})
  }
  return result
}
module.exports={apply,view}
