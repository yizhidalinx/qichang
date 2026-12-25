'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const os=require('node:os')
const fs=require('node:fs/promises')
const {cliTransport}=require('../campus-server/cli-transport')
const config={demo:false,cloudEnv:'school-test',functionName:'qichangCampus'}
async function prepare(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'qc-cli-'))
  t.after(async()=>{assert.deepEqual(await fs.readdir(dir),[]);await fs.rmdir(dir)})
  return dir
}
test('本机 CLI 固定身份和调用目标，参数只走临时请求文件，成功后清理',async t=>{
  const dir=await prepare(t)
  const session='current-browser-session'
  const payload={title:'活动 & 含空格的目录名',client:'mini',role:'admin'}
  const run=async(file,args,opts)=>{
    assert.equal(opts.shell,false)
    assert.equal(file,process.execPath)
    assert.deepEqual(args.slice(1,7),['fn','invoke','qichangCampus','-e',config.cloudEnv,'-d'])
    assert.ok(!args.join(' ').includes(session))
    assert.ok(!args.join(' ').includes(payload.title))
    const body=JSON.parse(await fs.readFile(args[7].slice(1),'utf8'))
    assert.deepEqual(body,{client:'web',action:'createEvent',payload,session})
    return {stdout:JSON.stringify({data:{functionType:'Event',InvokeResult:0,RetMsg:JSON.stringify({ok:true,data:{mode:'cloud',demo:false}})}})}
  }
  const invoke=cliTransport({config,dir,run})
  assert.equal((await invoke({action:'setupOwner'})).status,403)
  assert.equal((await invoke({action:'createEvent',client:'mini',payload,session})).ok,true)
})
test('CLI 拒绝其他函数、跨环境、异常与演示响应，失败后也移除请求文件',async t=>{
  const dir=await prepare(t)
  assert.throws(()=>cliTransport({config:{...config,functionName:'another'}}))
  const data={functionType:'Event',InvokeResult:0,RetMsg:JSON.stringify({ok:true,data:{mode:'cloud',demo:false}})}
  for(const raw of [null,'invalid',{data,meta:{target:{envId:'elsewhere'}}},
    {data:{...data,InvokeResult:1}},{data:{...data,RetMsg:JSON.stringify({ok:true,data:{mode:'local',demo:true}})}}]){
    const run=async()=>{if(raw===null)throw Error('sensitive');return {stdout:JSON.stringify(raw)}}
    await assert.rejects(cliTransport({config,dir,run})({action:'view'}),/云开发 CLI/)
  }
})
