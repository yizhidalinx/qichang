'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {exportAdmin}=require('../tools/export-campus-admin')
test('独立后台可以单独载入，导出目录没有 CLI、凭据、云端部署文件或演示库',async t=>{
  const dest=fs.mkdtempSync(path.join(os.tmpdir(),'qichang-export-'))
  const out=exportAdmin(path.join(dest,'admin'))
  t.after(()=>fs.rmSync(dest,{recursive:true,force:true}))
  const files=fs.readdirSync(out,{recursive:true}).filter(p=>fs.statSync(path.join(out,p)).isFile())
  assert.equal(files.length,11)
  assert.ok(!files.some(f=>/node_modules|tcb-cli|cloud-cli|cli-transport|\.key$|\.sqlite|deployment|claim-/.test(f)))
  assert.throws(()=>exportAdmin(out),/EEXIST/)
  const {transport,checkConnection}=require(path.join(out,'campus-server/cloud.js'))
  let n=0
  const invoke=transport({env:'test-env',getPublicKey:()=> 'test-public-key',send:async(url,options)=>{
    ++n
    assert.equal(JSON.parse(options.body).client,'web')
    assert.equal(options.method,'POST')
    return {ok:true,json:async()=>({ok:false,status:401,error:'请重新配对'})}
  }})
  await checkConnection(invoke)
  assert.equal(n,1)
})
