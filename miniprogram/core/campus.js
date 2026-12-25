'use strict'
const config=require('./campus-config')
const engine=require('./campus-engine')
const {go,notice}=require('./view')
const KEY='qc.campus.1.'
const MODE=KEY+'mode',LOCAL=KEY+'offline'
const TOKEN=KEY+'login.'+(config.demo?'demo.':'live.')+config.baseUrl
const alphabet='23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
let decision, pendingTicket, rehearsal=false
const LAB=KEY+'lab.08'
const visits=new Set()
function canRehearse(){
  const a=wx.getAccountInfoSync&&wx.getAccountInfoSync()
  return !!(a&&a.miniProgram&&['develop','trial'].includes(a.miniProgram.envVersion))
}
function setRehearsal(value){
  if(value&&!canRehearse())throw Error('仅开发版或体验版可进入本机演示')
  pendingTicket=null
  visits.clear()
  rehearsal=value===true
}
function isRehearsing(){return rehearsal}
const toast=e=>notice(e&&e.message||String(e||'操作失败'))
function devtools(){
  return (wx.getDeviceInfo?wx.getDeviceInfo():wx.getSystemInfoSync()).platform==='devtools'
}
function local(action,payload){
  const slot=rehearsal?LAB:LOCAL
  let data=wx.getStorageSync(slot)
  if(!data)data={state:engine.seed(Date.now(),true),actor:'student'}
  if(action==='switchActor'){
    if(!['guest','student','org','admin','peer'].includes(payload.actor))throw Error('无此演示身份')
    pendingTicket=null
    visits.clear()
    data.actor=payload.actor
  }else if(action!=='view'){
    const make=()=>Array.from({length:10},()=>alphabet[Math.floor(Math.random()*alphabet.length)]).join('')
    data.state=engine.apply(data.state,data.actor,action,payload,Date.now(),make,rehearsal)
  }
  if(!wx.getStorageSync(slot)||action!=='view')wx.setStorageSync(slot,data)
  return {...engine.view(data.state,data.actor),mode:'local',demo:true,actor:data.actor}
}
function request(action,payload,timeout=9000){
  const token=wx.getStorageSync(TOKEN)
  return new Promise((resolve,reject)=>wx.request({
    url:config.baseUrl+'/api/campus',method:'POST',timeout,
    header:{'content-type':'application/json','X-Qichang':'mini',Authorization:token?'Bearer '+token:''},
    data:{action,payload},
    success(r){
      const body=r.data||{}
      if(!body.ok||r.statusCode!==200){
        const error=Error(body.error||'校园服务响应异常')
        error.status=r.statusCode
        return reject(error)
      }
      const data=body.data
      if(data.demo!==config.demo)return reject(Error('校园数据环境不匹配'))
      if(data.token){wx.setStorageSync(TOKEN,data.token);delete data.token}
      resolve(data)
    },
    fail(){reject(Error(config.demo?'电脑后台未连接，请启动服务后重试':'暂时连不上校园服务'))}
  }))
}
function login(){
  return new Promise((resolve,reject)=>wx.login({timeout:8000,success:r=>r.code?resolve(r.code):reject(Error('微信登录失败')),fail:()=>reject(Error('请重新登录微信'))}))
}
function assertEnvironment(){
  if(!config.demo&&config.cloudEnv){
    if(!wx.cloud||!wx.cloud.init||!wx.cloud.callFunction)throw Error('当前微信版本不支持云开发，请更新微信')
    return
  }
  if(!config.demo){
    if(!/^https:\/\/[a-zA-Z0-9.-]+(?::\d+)?(?:\/[\w-]+)*$/.test(config.baseUrl))throw Error('请先配置校园 HTTPS 服务')
    return
  }
  const info=wx.getAccountInfoSync&&wx.getAccountInfoSync()
  if(info&&info.miniProgram&&info.miniProgram.envVersion==='release')throw Error('正式版请先配置校园登录服务')
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(config.baseUrl))throw Error('演示模式仅允许本机服务')
}
async function selectMode(){
  const chosen=wx.getStorageSync(MODE)
  if(chosen==='local'||chosen==='server')return chosen
  let mode='local'
  if(devtools()){
    try{await request('view',{},2200);mode='server'}catch{}
  }
  wx.setStorageSync(MODE,mode)
  return mode
}
async function mode(){
  if(rehearsal)return 'local'
  assertEnvironment()
  if(!config.demo&&config.cloudEnv)return 'cloud'
  if(!config.demo)return 'server'
  if(!decision)decision=selectMode()
  return decision
}
async function changeMode(choice){
  assertEnvironment()
  if(!config.demo||!['server','local'].includes(choice))throw Error('请选择演示方式')
  if(choice==='server'){
    if(!devtools())throw Error('请在电脑微信模拟器中连接本机后台')
    await request('view',{})
  }
  wx.setStorageSync(MODE,choice)
  decision=Promise.resolve(choice)
}
let initialized=false
async function callCloud(action,payload){
  if(['switchActor','adminLogin','pairLogin'].includes(action))throw Error('请使用当前微信账号')
  let response
  try{
    if(!initialized){wx.cloud.init({env:config.cloudEnv,traceUser:false});initialized=true}
    response=await wx.cloud.callFunction({name:config.functionName,config:{env:config.cloudEnv},data:{client:'mini',action,payload}})
  }catch(e){
    const detail=/errCode:\s*(-?\d+)/.exec(String(e.errMsg||e.message||''))
    const code=Number(detail?detail[1]:e.errCode)
    throw Error('校园云服务连接失败，请刷新重试'+(Number.isInteger(code)?'（'+code+'）':''))
  }
  const result=response&&response.result
  if(!result||!result.ok)throw Error(result&&result.error||'未收到云端响应')
  const view=result.data
  if(!view||!view.me||view.mode!=='cloud'||view.demo!==false)throw Error('校园数据来源异常')
  return view
}
async function run(action='view',payload={}){
  if(rehearsal)return local(action,payload)
  const origin=await mode()
  if(origin==='cloud')return callCloud(action,payload)
  if(origin==='local')return local(action,payload)
  if(!config.demo&&!wx.getStorageSync(TOKEN)){
    const data=await request('wxLogin',{code:await login()})
    if(action==='view')return data
  }
  try{return await request(action,payload)}
  catch(e){
    if(e.status===401){
      wx.removeStorageSync(TOKEN)
      if(action==='view'&&!config.demo)return request('wxLogin',{code:await login()})
      throw Error('请返回校园服务大厅重新登录')
    }
    throw e
  }
}
function ticket(code,title,recordId){
  // The next page fetches a fresh code for this record. Never put it in a page URL.
  pendingTicket=recordId?{recordId}:{code,title}
  go('/pages/campus-ticket/index')
}
function takeTicket(){const value=pendingTicket;pendingTicket=null;return value}
function scan(){
  return new Promise((resolve,reject)=>wx.scanCode({
    scanType:['qrCode'],success:r=>resolve(r.result),
    fail:e=>/cancel/i.test(e.errMsg||'')?resolve(''):reject(Error('扫码失败，请手动输入核销码'))
  }))
}
function materials(event){
  if(event&&event.canManage)go('/pages/campus-materials/index?id='+encodeURIComponent(event.id))
}
// Only updated servers accept visit actions. Read-only navigation still works
// against the previous backend. Never replay a failed visit as another actor.
async function visit(payload={},initial){
  const key=[rehearsal,Math.floor((Date.now()+28800000)/86400000),payload.eventId||'',payload.routeId||''].join(':')
  if(visits.has(key))return
  const scope=rehearsal
  visits.add(key)
  try{
    const v=initial||await run()
    if(v.ops&&scope===rehearsal)await run('opsVisit',payload)
  }catch(_){visits.delete(key)}
}
module.exports={run,mode,changeMode,devtools,ticket,takeTicket,toast,scan,materials,visit,canRehearse,setRehearsal,isRehearsing}
