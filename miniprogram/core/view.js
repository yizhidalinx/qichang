const {meta,stamp,phases}=require('./catalog')
const {stats}=require('./domain')
function simple(task){
  const s=stats(task)
  return Object.assign({},s,{id:task.id,scene:task.scene,tag:meta(task.scene),title:task.title,time:stamp(task.updatedAt),phase:task.phase,label:phases[task.phase],hint:s.blockers[0]||(task.phase==='done'?'已生成回执':task.phase==='prepare'?'可以开始任务':'可以确认完成')})
}
function go(url){wx.navigateTo({url,fail:()=>wx.redirectTo({url})})}
function notice(msg){wx.showToast({title:msg,icon:'none',duration:2300})}
module.exports={simple,go,notice}
