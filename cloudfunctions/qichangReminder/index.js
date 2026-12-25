'use strict'
const cloud = require('wx-server-sdk')
const {parseContext} = require('@cloudbase/node-sdk')
const {wxIdentity,vault} = require('./service')
const {createAdapter} = require('./adapter')
const calendar = require('./campus-calendar')
const config = require('./deployment.json')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})
const col = cloud.database().collection('qichang_campus')
const read = async id => (await col.where({_id:id}).limit(1).get()).data[0] || null
const storage = {
  read,
  async commit(id,version,next) {
    if (!version) {
      try { await col.add({data:{_id:id,...next}});return true }
      catch(e) { if (await read(id)) return false;throw e }
    }
    const result = await col.where({_id:id,revision:version}).update({data:next})
    return result.stats.updated === 1
  }
}
const handle=createAdapter({
  storage,calendar,config,vault,wxIdentity,
  list:()=>cloud.openapi.subscribeMessage.getTemplateList({}),
  deliver:payload=>cloud.openapi.subscribeMessage.send(payload)
})
exports.main=async(event,context)=>{
  let runtime
  try { runtime=parseContext(context) } catch { return {ok:false,error:'未取得微信调用环境'} }
  return handle(event,runtime)
}
