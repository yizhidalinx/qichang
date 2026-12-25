'use strict'
const crypto=require('crypto')
const zlib=require('zlib')
const alphabet='23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const webActions=new Set(['view','logout','pairLogin','verify','verifyClub','createEvent','closeEvent','reviewSignup','checkin','createBook','toggleBook','checkout','returnBook'])
for(const action of ['assignClass','publishSchedule','withdrawSchedule'])webActions.add(action)
function reject(message,status=400){throw Object.assign(new Error(message),{status})}
function ticket(){return Array.from({length:10},()=>alphabet[crypto.randomInt(alphabet.length)]).join('')}
function sha(text){return crypto.createHash('sha256').update(text).digest('hex')}
function wxIdentity(runtime,appid){
  // Only the parsed context of this invocation. Avoid stale process.env and all user supplied identities.
  const env=runtime.environment||runtime.environ||{}
  if(!env.WX_OPENID||env.WX_APPID!==appid||typeof env.WX_OPENID!=='string')return ''
  return 'u'+sha(appid+'\n'+env.WX_OPENID).slice(0,36)
}
function vault(secret,scope){
  const key=Buffer.from(secret,'hex')
  if(key.length!==32)throw Error('缺少部署配置')
  return {
    pack(data,version){
      const iv=crypto.randomBytes(12)
      const cipher=crypto.createCipheriv('aes-256-gcm',key,iv)
      cipher.setAAD(Buffer.from(scope+':'+version))
      const raw=Buffer.from(JSON.stringify(data))
      const compressed=zlib.deflateRawSync(raw)
      const out=Buffer.concat([iv,cipher.update(compressed),cipher.final(),cipher.getAuthTag()]).toString('base64')
      if(out.length>850000||raw.length>880000)reject('本学期数据接近容量上限，请减少海报大小并联系管理员',413)
      return out
    },
    unpack(data,version){
      const bytes=Buffer.from(data,'base64')
      const decipher=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12))
      decipher.setAAD(Buffer.from(scope+':'+version))
      decipher.setAuthTag(bytes.subarray(-16))
      const blob=Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()])
      return JSON.parse(zlib.inflateRawSync(blob).toString('utf8'))
    }
  }
}
function create({engine,store,config,now=Date.now}){
  if(!config||!config.appid||!config.env||!Number.isSafeInteger(config.claimBefore)||config.claimBefore<=0||
    ![config.secret,config.ownerDigest].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))throw Error('缺少部署配置')
  const box=vault(config.secret,config.appid+':'+config.env)
  async function execute(event,wxid){
    const {action,payload={},session}=event
    if(!payload||typeof payload!=='object'||Array.isArray(payload)||typeof action!=='string')reject('无效请求')
    const web=event.client==='web'
    if(web&&!webActions.has(action))reject('后台不支持此操作',403)
    if(!web&&!wxid)reject('未取得微信身份，请确认当前为本小程序微信登录',401)
    if(!web&&['pairLogin','logout','switchActor','adminLogin'].includes(action))reject('登录方式不可用',403)
    if(web&&action!=='pairLogin'&&(typeof session!=='string'||!/^[0-9a-f]{64}$/.test(session)))reject('请重新配对',401)
    const stamp=now()
    if(action==='setupOwner'&&(web||typeof payload.proof!=='string'||sha(payload.proof)!==config.ownerDigest||stamp>config.claimBefore))reject('管理员初始化凭证无效或已过期',403)
    for(let attempt=0;attempt<4;attempt++){
      const row=await store.read()
      if(!row&&action==='view'&&!web){
        const v=engine.view(engine.seed(stamp,false),wxid,stamp)
        return {ok:true,data:{...v,actor:wxid,demo:false,mode:'cloud',needsSetup:true,revision:0}}
      }
      if(!row&&action!=='setupOwner')reject('请先完成首位管理员绑定',409)
      if(row&&action==='setupOwner')reject('首位管理员已绑定',409)
      const version=row?row.revision:0
      const db=row?box.unpack(row.blob,version):{owner:wxid,campus:engine.seed(stamp,false),codes:[],sessions:[]}
      db.codes=db.codes.filter(c=>c.expiresAt>stamp)
      db.sessions=db.sessions.filter(c=>c.expiresAt>stamp)
      let actor=wxid===db.owner?'admin':wxid
      let issued='',pair=null
      if(web){
        if(action==='pairLogin'){
          const input=typeof payload.code==='string'?payload.code.toUpperCase().trim():''
          const grant=/^[A-Z0-9]{10}$/.test(input)&&db.codes.find(g=>g.hash===sha(input))
          if(!grant)reject('配对码无效、已使用或已过期',401)
          actor=grant.actor
          db.codes=db.codes.filter(c=>c!==grant)
          issued=crypto.randomBytes(32).toString('hex')
          db.sessions=db.sessions.filter(s=>s.actor!==actor)
          db.sessions.push({actor,hash:sha(issued),expiresAt:stamp+8*3600000})
        }else{
          const entry=db.sessions.find(s=>s.hash===sha(session))
          if(!entry)reject('登录已失效，请在小程序重新配对',401)
          actor=entry.actor
          if(action==='logout')db.sessions=db.sessions.filter(s=>s!==entry)
        }
      }
      if(web||action==='pairCode'){
        const me=db.campus.users.find(u=>u.id===actor)
        if(!me||!['admin','org'].includes(me.role)||me.status!=='approved')reject('需要已认证的管理身份',403)
      }
      if(action==='pairCode'){
        const code=ticket()
        const expiresAt=stamp+120000
        db.codes=db.codes.filter(c=>c.actor!==actor)
        db.codes.push({actor,hash:sha(code),expiresAt})
        pair={pairCode:code,pairExpiresAt:expiresAt}
      }else if(!['view','pairLogin','logout','setupOwner'].includes(action)){
        try{db.campus=engine.apply(db.campus,actor,action,payload,stamp,ticket)}
        catch(e){reject(e.message||'请检查提交信息')}
      }
      if(action!=='view'){
        const next={revision:version+1,blob:box.pack(db,version+1)}
        if(!await store.commit(version,next))continue
      }
      if(action==='logout')return {ok:true,data:{}}
      const v=engine.view(db.campus,actor,stamp)
      // The paired administration console never needs anyone's private timetable.
      if(web) {
        v.schedules=[]
        // Paired staff can redeem a presented ticket, never obtain one from the roster.
        for(const row of [...v.signups,...v.loans])row.code=''
        if(v.ops)v.ops={stats:v.ops.stats}
        delete v.teams
        delete v.trips
        delete v.membership
      }
      const response={ok:true,data:{...v,actor,mode:'cloud',demo:false,revision:version+(action==='view'?0:1),...pair}}
      if(issued)response.session=issued
      return response
    }
    reject('数据已更新，请刷新后重试',409)
  }
  return async (event,wxid)=>{
    try{return await execute(event||{},wxid)}
    catch(e){
      if(e.status&&e.status>=400&&e.status<500)return {ok:false,status:e.status,error:e.message}
      return {ok:false,status:500,error:'云端读写异常，请核对环境配置或稍后重试'}
    }
  }
}
module.exports={create,wxIdentity,vault}
