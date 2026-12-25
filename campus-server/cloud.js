'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {createCloudServer}=require('./cloud-proxy')
const config=require('../miniprogram/core/campus-config')
const filename=path.resolve(__dirname,'../local/cloud-public.key')
function checkKey(key,env=config.cloudEnv){
  // Local type check only. CloudBase validates the signature on every request.
  const invalid=()=>Error('请使用当前校园环境的客户端 Publishable Key')
  if(!key||key.length>8192||!/^[-_a-zA-Z0-9]+\.[-_a-zA-Z0-9]+\.[-_a-zA-Z0-9]+$/.test(key))throw invalid()
  let claims
  try{claims=JSON.parse(Buffer.from(key.split('.')[1],'base64url'))}catch{throw invalid()}
  if(claims?.meta?.platform!=='PublishableKey'||claims.project_id!==env||claims.aud!==env||
    claims.is_system_admin!==false||!Number.isFinite(claims.exp)||claims.exp*1000<=Date.now())throw invalid()
  return key
}
function getKey(){
  return checkKey((process.env.QICHANG_PUBLISHABLE_KEY||(fs.existsSync(filename)?fs.readFileSync(filename,'utf8'):'')).trim())
}
function transport({getPublicKey=getKey,send=fetch,env=config.cloudEnv,name=config.functionName}={}){
  if(!/^[a-zA-Z0-9-]+$/.test(env)||name!=='qichangCampus')throw Error('请核对云开发环境和函数名')
  const url='https://'+env+'.api.tcloudbasegateway.com/v1/functions/'+name
  return async function invoke({action,payload={},session=''}){
    const key=getPublicKey()
    const response=await send(url,{
      method:'POST',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+key},
      body:JSON.stringify({action,payload,session,client:'web'}),
      redirect:'error',signal:AbortSignal.timeout(18000)
    })
    let body
    try{body=await response.json()}catch{throw Error('网关响应格式异常')}
    if(!response.ok){
      if(response.status===403&&body?.code==='EXCEED_AUTHORITY')return {ok:false,status:403,error:'请检查 qichangCampus 函数调用权限和网关鉴权策略'}
      if(response.status===403&&body?.code==='ACCESS_DENIED')return {ok:false,status:403,error:'请求被网关鉴权策略拒绝，请检查校园函数路径和访客权限'}
      if([401,403].includes(response.status))return {ok:false,status:403,error:'云开发网关拒绝访问，请检查客户端 Key 与函数权限'}
      throw Error('云端请求失败')
    }
    if(!body||typeof body.ok!=='boolean')throw Error('网关未返回校园数据')
    if(body.ok&&action!=='logout'&&(!body.data||body.data.mode!=='cloud'||body.data.demo!==false))throw Error('未取得真实云端数据')
    return body
  }
}
async function checkConnection(invoke=transport()){
  // A missing application session must be rejected by the function, after the gateway accepts the key.
  const r=await invoke({action:'view'})
  if(r?.ok===false&&r.status===401&&r.error==='请重新配对')return '直连成功，云函数已拒绝未配对的数据请求'
  if(r?.status===403)throw Error(r.error)
  throw Error('校园云函数未按预期验证配对身份')
}
function start({invoke,cli=false}={}){
  const port=Number(process.env.QICHANG_PORT||8791)
  if(config.demo!==false||!config.cloudEnv)throw Error('校园微信云开发尚未配置')
  if(!invoke){
    getKey()
    invoke=transport()
  }
  const server=createCloudServer({invoke,port,cli})
  server.listen(port,'127.0.0.1',()=>console.log('齐场校园 · 微信云开发 · http://127.0.0.1:'+port+'/'))
  return server
}
if(require.main===module){
  if(process.argv.includes('--check')){
    checkConnection().then(console.log).catch(e=>{
      console.error(e.message==='fetch failed'?'请检查网络及云端连接':e.message)
      process.exitCode=1
    })
  }else start()
}
module.exports={transport,start,checkKey,checkConnection}
