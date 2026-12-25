'use strict'
const {createQueue}=require('./queue')
const {selectTemplates,message}=require('./templates')
const MAIN='campus_v1'
const REMINDERS='reminders_v1'

function responseCode(value) {
  const code=value && (value.errCode ?? value.errcode)
  if(typeof code==='number' && Number.isSafeInteger(code))return code
  if(typeof code==='string' && /^-?\d+$/.test(code))return Number(code)
  return null
}
function createAdapter({config,storage,calendar,vault,wxIdentity,list,deliver,now=Date.now}){
  const domain=config.appid+':'+config.env
  const mainBox=vault(config.secret,domain)
  const reminderBox=vault(config.secret,domain+':'+REMINDERS)
  let cache
  async function discover(force=false){
    if(!force && cache && cache.expires>now())return cache
    let rows=[],code=null
    try{
      const r=await list()
      code=responseCode(r)
      if(code===0 && Array.isArray(r.data))rows=r.data
    }catch(e){code=responseCode(e)}
    // Optional, explicitly supplied account templates for environments without list access.
    if(code!==0 && Array.isArray(config.templates))rows=config.templates
    const chosen=selectTemplates(rows)
    cache={chosen,code,rows,expires:now()+(chosen.course&&chosen.exam&&chosen.event?300000:15000)}
    return cache
  }
  async function loadCampus(){
    const row=await storage.read(MAIN)
    if(!row)throw Error('校园服务还未初始化')
    return mainBox.unpack(row.blob,row.revision)
  }
  async function readQueue(){
    const row=await storage.read(REMINDERS)
    if(!row)return {revision:0,jobs:[],pulse:0}
    return {...reminderBox.unpack(row.blob,row.revision),revision:row.revision}
  }
  const save=(expected,jobs,pulse)=>storage.commit(REMINDERS,expected,{
    revision:expected+1,blob:reminderBox.pack({jobs,pulse},expected+1)
  })
  return async function handle(event,runtime){
    const fail=error=>({ok:false,error})
    if(!event || typeof event!=='object')return fail('无效操作')
    const env=runtime?.environment||runtime?.environ||{}
    const wxid=wxIdentity(runtime||{},config.appid)
    const timer=event.Type==='Timer' && event.TriggerName===config.trigger &&
      /^qcr[a-f0-9]{32}$/.test(config.trigger) && !env.WX_OPENID && !env.TCB_UUID
    if(!wxid&&!timer)return fail('请从微信小程序打开提醒')
    try{
      let pulse=0,latest,selected,initial
      async function getTemplates(){
        const result=await discover()
        if(result.code!==0 && !result.rows.length)throw Error('暂时无法读取微信订阅模板')
        selected=result.chosen
        return {course:selected.course?.id||'',exam:selected.exam?.id||'',event:selected.event?.id||''}
      }
      const queue=createQueue({
        calendar,now,templates:getTemplates,
        readCampus:async()=>{
          const db=initial||await loadCampus()
          initial=null
          return db.campus
        },
        readQueue:async()=>{
          latest=await readQueue()
          pulse=timer?now():latest.pulse
          return latest
        },
        commit:async(expected,jobs)=>{
          const ok=await save(expected,jobs,pulse)
          if(ok)latest=null
          return ok
        },
        send:async(job,entry)=>{
          const descriptor=selected[entry.kind]
          const body=message(descriptor,job,entry)
          if(job.start<=now())return {errCode:1}
          try {
            const result=await deliver(body)
            return {errCode:responseCode(result)}
          }catch(e){
            const code=responseCode(e)
            if(code>0)return {errCode:code}
            throw e
          }
        }
      })
      if(timer){
        const summary=await queue.tick()
        // Record a sparse encrypted heartbeat, even when no user has subscribed.
        if(latest && now()-latest.pulse>=900000)await save(latest.revision,latest.jobs,now())
        return {ok:true,data:summary}
      }
      initial=await loadCampus()
      const actor=initial.owner===wxid?'admin':wxid
      const person=initial.campus.users.find(u=>u.id===actor)
      if(!person||person.status!=='approved')return fail('请先完成校园认证')
      if(event.action==='inspect' && actor==='admin'){
        const [catalog,stored]=await Promise.all([discover(true),readQueue()])
        const matches=catalog.rows.filter(row=>/课|考|活动/.test(row.title||''))
        const summary=stored.jobs.reduce((stats,j)=>{
          if(!stats[j.status])stats[j.status]=0
          stats[j.status]++
          if(Number.isSafeInteger(j.code))stats['code'+j.code]=(stats['code'+j.code]||0)+1
          return stats
        },{})
        return {ok:true,data:{code:catalog.code,total:catalog.rows.length,
          matched:matches.slice(0,15).map(r=>({title:r.title,type:r.type,content:r.content})),
          course:!!catalog.chosen.course,exam:!!catalog.chosen.exam,event:!!catalog.chosen.event,
          pulse:stored.pulse,revision:stored.revision,summary}}
      }
      const identity={actor,openid:env.WX_OPENID}
      const data=await queue.user(identity,event.action,event.payload)
      return {ok:true,data}
    }catch(e){
      const safe=typeof e.message==='string' && /^[\u4e00-\u9fff，。0-9 ]{2,60}$/.test(e.message)
      return fail(safe?e.message:'微信提醒暂时不可用，请稍后刷新')
    }
  }
}
module.exports={createAdapter,responseCode}
