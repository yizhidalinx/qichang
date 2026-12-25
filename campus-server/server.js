'use strict'
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const {DatabaseSync}=require('node:sqlite')
const engine=require('../miniprogram/core/campus-engine')
const alphabet='23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
function newCode(){return Array.from({length:10},()=>alphabet[crypto.randomInt(alphabet.length)]).join('')}
function fail(message,status=400){throw Object.assign(new Error(message),{status})}
const root=path.join(__dirname,'public')
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'}
const allowed=new Set('profile verify applyClub verifyClub createEvent closeEvent signup cancelSignup reviewSignup checkin feedback createBook toggleBook reserve cancelLoan checkout renew returnBook'.split(' '))
for(const action of ['assignClass','publishSchedule','withdrawSchedule','saveSchedule','deleteSchedule'])allowed.add(action)
const personal=new Set(('teamCreate teamJoin teamLeave teamTransfer teamRenew opsFollow opsVisit opsRead '+
  'tripCreate tripJoin tripMeet tripMark tripRenew tripLeave tripClose tripReview').split(' '))
for(const action of personal)allowed.add(action)
async function bodyOf(req){
  let size=0,parts=[]
  for await(const part of req){
    size+=part.length
    if(size>160*1024)fail('提交内容过大，请缩小海报',413)
    parts.push(part)
  }
  try{
    const v=JSON.parse(Buffer.concat(parts).toString('utf8'))
    if(v&&typeof v.action==='string'&&v.payload&&typeof v.payload==='object'&&!Array.isArray(v.payload))return v
  }catch{}
  fail('请求格式有误')
}
async function exchangeLogin(code,env){
  if(typeof code!=='string'||!/^[a-zA-Z0-9_-]{5,180}$/.test(code))fail('请重新登录微信',401)
  const params=new URLSearchParams({appid:env.WX_APP_ID,secret:env.WX_APP_SECRET,js_code:code,grant_type:'authorization_code'})
  let result
  try{
    const res=await fetch('https://api.weixin.qq.com/sns/jscode2session?'+params,{signal:AbortSignal.timeout(8000),redirect:'error'})
    if(res.ok)result=await res.json()
  }catch{}
  if(!result||!result.openid||result.errcode)fail('微信登录失败，请重新登录',401)
  return result.openid
}
function createCampusServer(options={}){
  const env=options.env||process.env
  const demo=options.demo===undefined?env.QICHANG_MODE!=='production':options.demo
  if(!demo&&(!env.WX_APP_ID||!env.WX_APP_SECRET||!env.QICHANG_ADMIN_PASSWORD||env.QICHANG_ADMIN_PASSWORD.length<16))throw Error('正式模式需要 WX_APP_ID、WX_APP_SECRET 和至少 16 位的 QICHANG_ADMIN_PASSWORD')
  const filename=options.database||path.join(__dirname,'../local',demo?'campus-demo.sqlite':'campus-live.sqlite')
  if(filename!==':memory:')fs.mkdirSync(path.dirname(filename),{recursive:true})
  const db=new DatabaseSync(filename)
  db.exec('PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS campus(id INTEGER PRIMARY KEY, data TEXT NOT NULL, mode TEXT NOT NULL)')
  const read=db.prepare('SELECT data,mode FROM campus WHERE id=1')
  const save=db.prepare('UPDATE campus SET data=? WHERE id=1')
  if(!read.get())db.prepare('INSERT OR IGNORE INTO campus VALUES(1,?,?)').run(JSON.stringify(engine.seed(Date.now(),demo)),demo?'demo':'live')
  if(read.get().mode!==(demo?'demo':'live')){db.close();throw Error('数据环境不符')}
  const sessions=new Map(),pairs=new Map(),throttle=new Map()
  function limit(key,count){
    const now=Date.now()
    let row=throttle.get(key)
    if(!row||row.until<=now)row={n:0,until:now+60000}
    row.n++
    throttle.set(key,row)
    if(row.n>count)fail('操作过于频繁，稍后再试',429)
  }
  function mutate(actor,action,payload,now){
    db.exec('BEGIN IMMEDIATE')
    try{
      const old=JSON.parse(read.get().data)
      let state
      try{state=engine.apply(old,actor,action,payload,now,newCode)}
      catch(e){fail(e.message||'操作失败')}
      save.run(JSON.stringify(state))
      db.exec('COMMIT')
      return state
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  async function api(req,res){
    const send=data=>res.end(JSON.stringify({ok:true,data}))
    const mini=req.headers['x-qichang']==='mini'
    if(!mini&&req.headers['x-qichang']!=='campus')fail('无效的客户端',403)
    if(!/^application\/json\b/i.test(req.headers['content-type']||''))fail('请求格式有误',415)
    if(req.headers.origin){
      let u
      try{u=new URL(req.headers.origin)}catch{fail('来源无效',403)}
      if(u.host!==req.headers.host&&!(mini&&(u.hostname==='servicewechat.com'||(demo&&['localhost','127.0.0.1'].includes(u.hostname)))))fail('来源无效',403)
    }
    const {action,payload}=await bodyOf(req)
    const now=Date.now()
    for(const pool of [sessions,pairs,throttle])for(const [key,val] of pool)if(val.until<=now)pool.delete(key)
    let token=mini?String(req.headers.authorization||'').replace(/^Bearer /,''):((req.headers.cookie||'').match(/(?:^|;\s*)qc=([a-f0-9]+)/)||[])[1]
    const prev=sessions.get(token)
    let actor=prev&&prev.mini===mini?prev.actor:''
    let fresh=false
    function cookie(value,age){
      res.setHeader('Set-Cookie','qc='+value+'; HttpOnly; SameSite=Strict; Path=/api/; Max-Age='+age+(demo?'':'; Secure'))
    }
    if(action==='logout'){
      sessions.delete(token)
      if(!mini)cookie('',0)
      return send({})
    }
    if(action==='wxLogin'&&mini&&!demo){
      limit('login:'+req.socket.remoteAddress,100)
      const id=await (options.exchange||exchangeLogin)(payload.code,env)
      if(typeof id!=='string'||!id)fail('微信登录失败',401)
      actor=id===env.QICHANG_ADMIN_OPENID?'admin':'w'+crypto.createHash('sha256').update(env.WX_APP_ID+'\n'+id).digest('hex').slice(0,32)
      fresh=true
    }else if(action==='adminLogin'&&!mini&&!demo){
      limit('web:'+req.socket.remoteAddress,12)
      const actual=Buffer.from(String(payload.password||'')),expected=Buffer.from(env.QICHANG_ADMIN_PASSWORD)
      if(expected.length!==actual.length||!crypto.timingSafeEqual(expected,actual))fail('管理密码错误',401)
      actor='admin';fresh=true
    }else if(action==='pairLogin'&&!mini&&!demo){
      limit('web:'+req.socket.remoteAddress,12)
      const code=String(payload.code||'').trim().toUpperCase()
      const grant=pairs.get(code)
      if(!grant)fail('授权码无效或已过期',401)
      pairs.delete(code)
      actor=grant.actor;fresh=true
    }else if(action==='switchActor'&&demo){
      if(!['student','admin','guest','org','peer'].includes(payload.actor))fail('无此演示身份')
      actor=payload.actor;fresh=true
    }else if(!actor&&demo&&action==='view'){
      actor=mini?'student':'admin';fresh=true
    }else if(!actor)fail('请登录后继续',401)
    else if(!allowed.has(action)&&!['view','pairCode'].includes(action))fail('操作不可用',403)
    if(fresh){
      sessions.delete(token)
      token=crypto.randomBytes(32).toString('hex')
      sessions.set(token,{actor,mini,until:now+8*3600000})
      if(!mini)cookie(token,28800)
    }
    if(action==='checkout'||action==='checkin')limit('redeem:'+actor,50)
    if(!mini&&(['saveSchedule','deleteSchedule'].includes(action)||personal.has(action)))fail('个人安排请在小程序中操作',403)
    const state=allowed.has(action)?mutate(actor,action,payload,now):JSON.parse(read.get().data)
    const data=engine.view(state,actor,now)
    if(!mini){
      data.schedules=[]
      for(const row of [...data.signups,...data.loans])row.code=''
      data.ops={stats:data.ops.stats}
      delete data.teams
      delete data.trips
      delete data.membership
    }
    if(action==='pairCode'){
      if(demo||!mini||data.me.status!=='approved'||!['org','admin'].includes(data.me.role))fail('仅已认证的管理人员可授权',403)
      for(const [key,g] of pairs)if(g.actor===actor)pairs.delete(key)
      data.pairCode=newCode()
      pairs.set(data.pairCode,{actor,until:now+120000})
    }
    if(mini&&fresh)data.token=token
    return send({...data,actor,mode:'server',demo})
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    try{
      if(demo&&!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(req.headers.host||''))fail('本机演示仅限本机访问',403)
      const url=new URL(req.url,'http://localhost')
      if(url.pathname==='/api/campus'&&req.method==='POST')return await api(req,res)
      if(url.pathname==='/health'&&req.method==='GET')return res.end(JSON.stringify({ok:true,service:'qichang-campus',demo}))
      if(req.method!=='GET'&&req.method!=='HEAD')fail('不支持该请求',405)
      const file=url.pathname==='/'?'index.html':url.pathname.slice(1)
      const ext=path.extname(file)
      if(!/^[a-zA-Z0-9._-]+$/.test(file)||!mime[ext]||!fs.existsSync(path.join(root,file)))fail('资源不存在',404)
      res.setHeader('Content-Type',mime[ext])
      res.end(req.method==='HEAD'?undefined:fs.readFileSync(path.join(root,file)))
    }catch(e){
      res.statusCode=e.status||500
      res.end(JSON.stringify({ok:false,error:e.status?e.message:'服务异常，请稍后重试'}))
    }
  })
  server.on('close',()=>db.close())
  return server
}
if(require.main===module){
  const port=Number(process.env.QICHANG_PORT||8791)
  createCampusServer().listen(port,'127.0.0.1',()=>console.log('齐场校园后台 http://127.0.0.1:'+port+'  '+(process.env.QICHANG_MODE==='production'?'正式模式':'本机演示')))
}
module.exports={createCampusServer}
