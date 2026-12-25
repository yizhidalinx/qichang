'use strict'
const domain=require('./domain')
const media=require('./media')
const KEY='qichang.v1.cards'
function list(){
  const raw=wx.getStorageSync(KEY)
  if(raw===''||raw==null)return []
  if(!Array.isArray(raw))throw new Error('本地记录格式异常，请保留数据并检查')
  const tasks=[],retired=[]
  for(const task of raw){
    if(domain.isRetired(task))retired.push(task)
    else tasks.push(task)
  }
  if(retired.length){
    // Commit first. If storage fails the original tasks still need their photos.
    persist(tasks)
    clean(retired,tasks)
  }
  return JSON.parse(JSON.stringify(tasks)).sort((a,b)=>b.updatedAt-a.updatedAt)
}
function get(id){return list().find(t=>t.id===id)||null}
function persist(tasks){
  try{wx.setStorageSync(KEY,tasks)}catch(e){throw new Error('保存失败，请检查本地存储空间')}
}
function create(data){
  const tasks=list(),task=domain.create(data)
  if(data.scene==='campus'&&data.campusEvent&&data.campusOwner){
    task.campusEvent=data.campusEvent
    task.campusOwner=data.campusOwner
  }
  persist([task].concat(tasks))
  return task
}
function photos(t){
  const issues=Array.isArray(t.issues)?t.issues:[]
  return Object.values(t.shots||{}).concat(issues.map(i=>i&&i.photo)).filter(p=>typeof p==='string'&&p)
}
function clean(removed,tasks){
  const paths=new Set()
  removed.forEach(t=>photos(t).forEach(p=>paths.add(p)))
  tasks.forEach(t=>photos(t).forEach(p=>paths.delete(p)))
  paths.forEach(p=>media.forget(p))
}
function act(id,action,version){
  const all=list(),n=all.findIndex(t=>t.id===id)
  if(n<0)throw new Error('任务不存在')
  const old=all[n]
  if(version!==undefined&&old.version!==version)throw new Error('任务已更新，请重新核对')
  const task=domain.apply(old,action)
  all[n]=task
  persist(all)
  if(action.type==='shot')clean([old],all)
  return task
}
function remove(id){
  const all=list(),old=all.find(t=>t.id===id)
  if(!old)return
  const next=all.filter(t=>t.id!==id)
  persist(next)
  clean([old],next)
}
module.exports={list,get,create,act,remove}
