'use strict'
// Offline integration test. No real account, network gateway or customer database used.
const crypto=require('node:crypto')
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {createCloudServer}=require('../campus-server/cloud-proxy')
const {create}=require('../cloudfunctions/qichangCampus/service')
const engine=require('../miniprogram/core/campus-engine')
async function main(dual){
  const proof=crypto.randomBytes(32).toString('hex')
  const config={env:'test',appid:'mock',secret:crypto.randomBytes(32).toString('hex'),claimBefore:Date.now()+60000,
    ownerDigest:crypto.createHash('sha256').update(proof).digest('hex')}
  let row=null
  const handle=create({config,engine,store:{read:async()=>row,commit:async(version,next)=>{if((row?.revision||0)!==version)return false;row=next;return true}}})
  const user=(action,payload={})=>handle({action,payload},'test-owner')
  const student=dual?(action,payload={})=>handle({action,payload},'test-student'):user
  assert.ok((await user('setupOwner',{proof})).ok)
  const server=createCloudServer({invoke:event=>handle({...event,client:'web'},'')})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  let browser
  try{
    browser=await chromium.launch({channel:process.env.QC_BROWSER||'msedge',headless:true})
    const p=await browser.newPage({viewport:{width:1280,height:850}})
    p.setDefaultTimeout(4400)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.goto('http://127.0.0.1:'+server.address().port+'/')
    const code=(await user('pairCode')).data.pairCode
    await p.locator('#login input[name=code]').fill(code)
    assert.equal(await p.locator('[data-act=adminLogin]').count(),0)
    await p.locator('#login [type=submit]').click()
    await p.locator('.nav-item').first().waitFor()
    const refresh=async()=>{
      const done=p.waitForResponse(r=>r.url().endsWith('/api/campus')&&r.request().postDataJSON().action==='view')
      await p.locator('[data-act=refresh]').click()
      assert.equal((await done).status(),200)
      await p.locator('body.busy').waitFor({state:'hidden'})
    }
    const approve=async(tab,action)=>{
      await p.locator('.nav-item[data-id='+tab+']').click()
      await p.locator('tbody [data-act='+action+']').click()
      await p.locator('dialog [type=submit]').click()
      await p.locator('dialog').waitFor({state:'hidden'})
    }
    if(dual){
      assert.equal((await student('pairCode')).ok,false)
      const profile=await student('profile',{school:'内存测试学校',name:'测试学生',number:'LOCAL08'})
      assert.equal(profile.data.me.status,'pending')
      await refresh()
      await approve('identity','verify')
      const state=(await student('view')).data
      assert.equal(state.me.status,'approved')
      assert.equal(state.me.role,'student')
      assert.equal(state.users.length,0)
      assert.notEqual(state.me.id,(await user('view')).data.me.id)
    }
    const submit=async (tab,action,fields)=>{
      await p.locator('.nav-item[data-id='+tab+']').click()
      await p.locator('[data-act='+action+']').first().click()
      for(const [name,value] of Object.entries(fields))await p.locator('dialog [name='+name+']').fill(value)
      if(dual&&tab==='events')await p.locator('dialog [name=review]').check()
      await p.locator('dialog [type=submit]').click()
      await p.locator('dialog').waitFor({state:'hidden'})
    }
    await submit('events','eventForm',{title:'测试活动',category:'测试',place:'测试教室'})
    await submit('books','bookForm',{title:'测试图书',author:'测试同学',location:'测试书架'})
    const v=(await user('view')).data
    assert.equal(v.events[0].title,'测试活动');assert.equal(v.books[0].title,'测试图书')
    const registered=await student('signup',{eventId:v.events[0].id})
    const reserved=await student('reserve',{bookId:v.books[0].id})
    assert.equal(reserved.data.books[0].available,0)
    await refresh()
    if(dual){
      assert.equal(registered.data.signups[0].status,'pending')
      assert.equal(registered.data.signups[0].code,'')
      await approve('signups','reviewSignup')
      const manager=(await user('view')).data
      assert.equal(manager.signups[0].code,'')
      assert.equal(manager.loans[0].code,'')
    }
    const active=(await student('view')).data
    assert.equal(active.signups[0].status,'approved')
    assert.equal(active.loans[0].status,'reserved')
    await p.locator('.nav-item[data-id=signups]').click()
    await p.locator('tbody [data-act=checkin]').click()
    await p.locator('dialog [name=code]').fill(active.signups[0].code)
    await p.locator('dialog [type=submit]').click()
    await p.locator('dialog').waitFor({state:'hidden'})
    await p.locator('.nav-item[data-id=loans]').click()
    await p.locator('tbody [data-act=checkout]').click()
    await p.locator('dialog [name=code]').fill(active.loans[0].code)
    await p.locator('dialog [type=submit]').click()
    await p.locator('dialog').waitFor({state:'hidden'})
    const check=(await student('view')).data
    assert.equal(check.loans[0].status,'borrowed');assert.equal(check.signups[0].status,'checked')
    assert.equal(check.signups[0].code,'')
    assert.equal(check.loans[0].code,'')
    if(dual){
      assert.ok((await student('renew',{loanId:check.loans[0].id})).ok)
      await refresh()
      await p.locator('tbody').getByText('已续借',{exact:true}).waitFor()
    }
    await p.locator('tbody [data-act=returnBook]').click()
    await p.locator('dialog [type=submit]').click()
    await p.locator('dialog').waitFor({state:'hidden'})
    const closed=(await student('view')).data
    assert.equal(closed.loans[0].status,'returned')
    assert.equal(closed.books[0].available,1)
    assert.deepEqual(errors,[])
    console.log(dual?'OK Edge + in-memory student/admin: verify, review, tickets isolated, check in, checkout, renew, return, inventory=1':'OK Edge + in-memory admin: pair, publish, enroll, reserve, check in, checkout, return')
  }finally{
    if(browser)await browser.close()
    server.close()
  }
}
main(false).then(()=>main(true)).catch(e=>{console.error(e);process.exitCode=1})
