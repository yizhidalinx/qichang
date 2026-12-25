'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {transport,checkKey,checkConnection}=require('../campus-server/cloud')
test('直连检查只接受云函数在未配对时的拒绝，不能用健康页、网关拒绝或公开数据冒充成功',async()=>{
 const response=await checkConnection(async request=>{
   assert.deepEqual(request,{action:'view'})
   return {ok:false,status:401,error:'请重新配对'}
 })
 assert.match(response,/直连成功/)
 for(const result of [{ok:true},{ok:false,status:401,error:'请登录微信'},{ok:false,status:403,error:'网关错误'},{ok:true,data:{mode:'cloud'}}]){
   await assert.rejects(checkConnection(async()=>result))
 }
})
test('默认命令仅加载直连后台，不加载 CLI 或子进程调用模块',()=>{
 const config=require('../package.json')
 assert.equal(config.scripts.campus,'node campus-server/cloud.js')
 const script=require('node:fs').readFileSync(require.resolve('../campus-server/cloud'),'utf8')
 assert.doesNotMatch(script,/child_process|cli-transport|QICHANG_TRANSPORT|@cloudbase\/cli/)
})
test('本地配置拦截环境 ID、服务端凭据、跨环境和已过期的客户端凭据',()=>{
 const token=(values={})=>'header.'+Buffer.from(JSON.stringify({
   meta:{platform:'PublishableKey'},aud:'test',project_id:'test',is_system_admin:false,
   exp:Math.ceil(Date.now()/1000)+60,...values
 })).toString('base64url')+'.signature'
 const good=token()
 assert.equal(checkKey(good,'test'),good)
 for(const bad of ['test','a.b.c',token({meta:{platform:'ServiceKey'}}),token({is_system_admin:true}),
   token({aud:'another'}),token({project_id:'another'}),token({exp:1})]){
   assert.throws(()=>checkKey(bad,'test'),/Publishable Key/)
 }
})
test('网页调用固定云函数，禁止重定向，不把鉴权凭据写入业务参数',async()=>{
 const send=async(url,req)=>{
   assert.equal(url,'https://test-abc.api.tcloudbasegateway.com/v1/functions/qichangCampus')
   assert.equal(req.redirect,'error')
   assert.equal(req.headers.Authorization,'Bearer test-public-key')
   assert.deepEqual(JSON.parse(req.body),{client:'web',action:'view',session:'mock',payload:{}})
   return {ok:true,json:async()=>({ok:true,data:{mode:'cloud',demo:false}})}
 }
 const fn=transport({env:'test-abc',send,getPublicKey:()=> 'test-public-key'})
 assert.ok((await fn({action:'view',session:'mock'})).ok)
})
test('电脑网关拒绝、意外返回本机数据时停止，不读演示库',async()=>{
 const request=(status,data)=>transport({env:'test-abc',getPublicKey:()=> 'key',send:async()=>({ok:status===200,status,json:async()=>data})})({action:'view'})
 assert.equal((await request(403,{error:'private_error'})).status,403)
 assert.match((await request(403,{code:'EXCEED_AUTHORITY'})).error,/鉴权策略/)
 assert.match((await request(403,{code:'ACCESS_DENIED'})).error,/被网关鉴权策略拒绝/)
 await assert.rejects(request(200,{ok:true,data:{mode:'server',demo:true}}))
 await assert.rejects(request(502,{}))
 assert.throws(()=>transport({env:'not/a/hostname'}))
})
test('微信小程序云模式使用真实云调用协议，不读取演示数据库，不回退到本地 HTTP',async t=>{
 const calls=[]
 let offline=false
 global.wx={cloud:{init(config){calls.push(config)},async callFunction(r){
   if(offline)throw {errCode:-1234}
   calls.push(r)
   return {result:{ok:true,data:{me:{id:'fake-current'},mode:'cloud',demo:false}}}
 }}}
 const api=require('../miniprogram/core/campus')
 const c=require('../miniprogram/core/campus-config')
 const old={...c}
 t.after(()=>Object.assign(c,old))
 Object.assign(c,{demo:false,cloudEnv:'test-env'})
 const result=await api.run('view')
 assert.equal(result.mode,'cloud')
 assert.deepEqual(calls[0],{env:c.cloudEnv,traceUser:false})
 assert.equal(calls[1].name,'qichangCampus')
 assert.deepEqual(calls[1].data,{client:'mini',action:'view',payload:{}})
 await assert.rejects(api.run('switchActor',{actor:'admin'}))
 offline=true
 await assert.rejects(api.run('view'),/-1234/)
})
