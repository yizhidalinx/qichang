'use strict'
// Developer workstation only. Use CloudBase CLI's existing user session.
// Never pass any credential, ticket or form content on the command line.
const path=require('node:path')
const fs=require('node:fs/promises')
const crypto=require('node:crypto')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const execute=promisify(execFile)
const local=path.resolve(__dirname,'../local')
const bin=path.join(local,'tcb-cli/node_modules/@cloudbase/cli/bin/tcb')
const actions=new Set(['pairLogin','logout','view','verify','verifyClub','createEvent','closeEvent','reviewSignup','checkin','createBook','toggleBook','checkout','returnBook'])
for(const action of ['assignClass','publishSchedule','withdrawSchedule'])actions.add(action)
function cliTransport({config,run=execute,dir=local}){
  const {cloudEnv, functionName}=config
  if(config.demo!==false||!/^[a-zA-Z0-9-]+$/.test(cloudEnv)||functionName!=='qichangCampus')throw Error('请核对校园云配置')
  return async function invoke({action,payload={},session=''}){
    if(!actions.has(action))return {ok:false,status:403,error:'后台不支持此操作'}
    const file=path.join(dir,'invoke-'+crypto.randomUUID()+'.json')
    // This private request exists only while invoking the fixed campus function.
    await fs.writeFile(file,JSON.stringify({client:'web',action,payload,session}),{flag:'wx',mode:0o600})
    try{
      const result=await run(process.execPath,[bin,'fn','invoke',functionName,'-e',cloudEnv,'-d','@'+file,'--json'],{
        cwd:dir,timeout:26000,maxBuffer:8*1024*1024,windowsHide:true,shell:false,env:{...process.env,CI:'true'}
      })
      const raw=result.stdout
      const body=JSON.parse(raw.slice(raw.indexOf('{')))
      const {data,meta}=body
      if(data?.functionType!=='Event'||data.InvokeResult!==0||typeof data.RetMsg!=='string'||(meta?.target?.envId&&meta.target.envId!==cloudEnv))throw Error()
      const answer=JSON.parse(data.RetMsg)
      if(typeof answer?.ok!=='boolean'||(answer.ok&&action!=='logout'&&(answer.data?.mode!=='cloud'||answer.data.demo!==false)))throw Error()
      return answer
    }catch{
      throw Error('云开发 CLI 调用未成功，请检查当前登录和网络连接')
    }finally{await fs.unlink(file)}
  }
}
module.exports={cliTransport,bin}
