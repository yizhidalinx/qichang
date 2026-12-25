'use strict'
const cloud=require('wx-server-sdk')
const {parseContext}=require('@cloudbase/node-sdk')
const {create,wxIdentity}=require('./service')
const engine=require('./campus-engine')
const config=require('./deployment.json')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})
const col=cloud.database().collection('qichang_campus')
const id='campus_v1'
const read=async()=>{const result=await col.where({_id:id}).limit(1).get();return result.data[0]||null}
const store={
  read,
  async commit(version,next){
    if(!version){
      try{await col.add({data:{_id:id,...next}});return true}
      catch(error){if(await read())return false;throw error}
    }
    const out=await col.where({_id:id,revision:version}).update({data:next})
    return out.stats.updated===1
  }
}
const handle=create({store,engine,config})
exports.main=async(event,context)=>{
  let wxid=''
  if(event&&event.client!=='web'){
    let parsed
    try{parsed=parseContext(context)}catch{return {ok:false,status:401,error:'微信调用上下文缺失'}}
    wxid=wxIdentity(parsed,config.appid)
  }
  return handle(event,wxid)
}
