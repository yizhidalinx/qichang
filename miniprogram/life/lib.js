'use strict'
// 金额只以整数分落库，一次业务操作只写一个完整快照。
const KEY='qc:life:v1'
const categories={out:['餐饮','交通','购物','居家','学习','娱乐','医疗','其他'],in:['工资','兼职','退款','其他']}
const labels={task:'日程待办',bill:'账单续费',expiry:'物品到期',wait:'购买复盘'}
const repeats={none:'不重复',day:'每天',week:'每周',month:'每月',year:'每年'}
const pad=n=>String(n).padStart(2,'0')
const asDay=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
const today=()=>asDay(new Date())
const month=()=>today().slice(0,7)
function assert(ok,msg){if(!ok)throw Error(msg)}
function dateObj(day){
 const [y,m,d]=String(day).split('-').map(Number)
 const value=new Date(y,m-1,d,12)
 assert(asDay(value)===day&&y>=1900&&y<=9999,'请选择有效日期')
 return value
}
function addDays(day,n){
 const d=dateObj(day)
 d.setDate(d.getDate()+n)
 return asDay(d)
}
function addMonths(day,n,target){
 const d=dateObj(day)
 const date=target||d.getDate()
 d.setDate(1)
 d.setMonth(d.getMonth()+n)
 d.setDate(Math.min(date,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()))
 return asDay(d)
}
function endOfMonth(ym){return addMonths(ym+'-01',0,31)}
function distance(from,to){return Math.round((dateObj(to)-dateObj(from))/86400000)}
function nextDay(item){
 if(item.repeat==='day')return addDays(item.date,1)
 if(item.repeat==='week')return addDays(item.date,7)
 if(item.repeat==='month'||item.repeat==='year')return addMonths(item.date,item.repeat==='year'?12:1,item.anchor)
 return ''
}
function yuan(cents){return (cents/100).toFixed(2)}
function money(cents){return (cents<0?'-':'')+'¥'+yuan(Math.abs(cents))}
function cents(raw,zero=false){
 const text=String(raw==null?'':raw).trim()
 assert(/^\d{1,8}(?:\.\d{1,2})?$/.test(text),'请填金额，最多 8 位整数、2 位小数')
 const [big,small='']=text.split('.')
 const value=Number(big)*100+Number((small+'00').slice(0,2))
 assert(zero||value>0,'请输入大于零的金额')
 return value
}
function read(){
 const raw=wx.getStorageSync(KEY)
 if(raw==null||raw==='')return {version:1,items:[],entries:[],plans:[],budgets:{},hidden:false}
 assert(raw&&raw.version===1&&Array.isArray(raw.items)&&Array.isArray(raw.plans)&&Array.isArray(raw.entries)&&raw.budgets&&typeof raw.budgets==='object','生活数据格式异常，请保留数据')
 return JSON.parse(JSON.stringify(raw))
}
function update(fn){
 const state=read()
 const result=fn(state)
 try{wx.setStorageSync(KEY,state)}catch(_){throw Error('保存失败，请检查本机存储空间')}
 return result
}
let serial=0
function uid(){return Date.now().toString(36)+'-'+(++serial).toString(36)+'-'+Math.random().toString(36).slice(2,8)}
function get(rows,id,rev){
 const row=rows.find(i=>i.id===id)
 assert(row,'记录已不存在，请返回刷新')
 assert(rev===undefined||row.rev===rev,'记录已更新，请返回重新打开')
 return row
}
function clean(v,n){return String(v||'').trim().slice(0,n)}
function titleOf(input){
 const title=clean(input,48)
 assert(title,'请填写名称')
 return title
}
function setBudget(ym,raw){
 dateObj(ym+'-01')
 return update(s=>{
   if(String(raw).trim()==='')delete s.budgets[ym]
   else s.budgets[ym]=cents(raw,true)
 })
}
function toggleHidden(){return update(s=>{s.hidden=!s.hidden;return s.hidden})}
// 仅记录本机已成功提交的日期，保留两期供撤销。系统日历中的实际状态需用户核对。
function calendarAdded(row){return Array.isArray(row.calendarDates)&&row.calendarDates.includes(row.date)}
function markCalendar(id,rev){
 return update(s=>{
  const row=get(s.items,id,rev)
  assert(!row.done,'事项已处理')
  row.calendarDates=[row.date,...(row.calendarDates||[]).filter(d=>d!==row.date)].slice(0,2)
 })
}
function saveItem(form){
 return update(s=>{
  const {id,kind,date,time='',repeat='none'}=form
  assert(['task','expiry','bill'].includes(kind),'请选择事项类型')
  dateObj(date)
  assert(!time||/^([01]\d|2[0-3]):[0-5]\d$/.test(time),'时间格式有误')
  assert(Object.keys(repeats).includes(repeat),'重复周期有误')
  const old=id?get(s.items,id,form.rev):null
  assert(!old||(!old.done&&kind===old.kind),'请刷新后再修改')
  const lead=Number(form.lead||0)
  assert(Number.isInteger(lead)&&lead>=0&&lead<=365,'提前天数必须在 0 至 365 之间')
  const item={id:id||uid(),kind,title:titleOf(form.title),repeat:kind==='expiry'?'none':repeat,
    date,time,lead,anchor:old&&old.date===date&&old.repeat===repeat?old.anchor:Number(date.slice(-2)),
    amount:kind==='bill'?cents(form.amount):0,category:categories.out.includes(form.category)?form.category:'其他',
    note:clean(form.note,160),rev:(old?old.rev:0)+1,done:false}
  if(old&&old.last&&old.date===date&&old.repeat===repeat)item.last=old.last
  if(old&&old.calendarDates&&old.title===item.title&&old.time===time&&old.lead===lead)item.calendarDates=old.calendarDates
  if(old)s.items[s.items.indexOf(old)]=item
  else s.items.unshift(item)
  return item
 })
}
function advance(item,receipt){
 const next=nextDay(item)
 item.last={date:item.date,entryId:receipt||''}
 if(next)item.date=next
 else item.done=true
 item.rev++
}
function complete(id,rev){
 return update(s=>{
   const item=get(s.items,id,rev)
   assert(!item.done&&item.kind!=='bill','请打开账单确认付款')
   advance(item)
   return item
 })
}
function undo(id,rev){
 return update(s=>{
  const item=get(s.items,id,rev)
  assert(item.last&&!item.last.entryId,'付款记录请到收支明细处理')
  item.date=item.last.date
  item.done=false
  delete item.last
  item.rev++
 })
}
function remove(kind,id,rev){
 assert(['entries','items','plans'].includes(kind),'记录类型无效')
 return update(s=>{
  const list=s[kind], row=get(list,id,rev)
  if(kind==='entries'){
    const link=s.items.find(i=>i.last&&i.last.entryId===id)
    if(link){link.date=link.last.date;link.done=false;delete link.last;link.rev++}
    const plan=s.plans.find(i=>i.entryId===id)
    if(plan){plan.status='saved';plan.review='';delete plan.entryId;plan.rev++}
  }
  list.splice(list.indexOf(row),1)
 })
}
function writePlan(s,form,id,rev,index,status){
  const old=id?get(s.plans,id,rev):null
  assert(!old||old.status!=='bought','该方案已记账，请另建一份')
  assert(['saved','wait'].includes(status),'计划状态无效')
  const summary=require('./price').analyze(form,null)
  assert(summary.rows[index],'请先选择一件商品')
  const plan={id:id||uid(),rev:old?old.rev+1:1,title:clean(form.title,48)||summary.rows[index].name,
     index,total:summary.rows[index].total,selected:summary.rows[index].name,status,date:today(),
     review:status==='wait'?addDays(today(),1):'',form:JSON.parse(JSON.stringify(form))}
  if(old)s.plans[s.plans.indexOf(old)]=plan
  else s.plans.unshift(plan)
  return plan
}
function savePlan(form,id,rev,index,status='saved'){
 return update(s=>writePlan(s,form,id,rev,index,status))
}
function writeEntry(s,form,source){
  const {id,date,kind,category}=form
  const old=id?get(s.entries,id,form.rev):null
  const link=old?old.source:source
  assert(['in','out'].includes(kind)&&categories[kind].includes(category),'请选择收支分类')
  if(link)assert(kind==='out','关联记录应为支出')
  dateObj(date)
  assert(date<=today(),'实际收支日期不能晚于今天')
  const row={id:id||uid(),rev:old?old.rev+1:1,date,kind,category,title:titleOf(form.title),amount:cents(form.amount),note:clean(form.note,160)}
  if(link){
   assert(['bill','plan'].includes(link.type),'关联来源无效')
   row.source=link
   if(!old){
    if(link.type==='bill'){
     const bill=get(s.items,link.id,link.rev)
     assert(!bill.done&&bill.kind==='bill','此账单已处理')
     advance(bill,row.id)
    }else{
     const plan=get(s.plans,link.id,link.rev)
     assert(plan.status!=='bought','该计划已经记账')
     plan.status='bought'
     plan.review=''
     plan.entryId=row.id
     plan.rev++
    }
   }
  }
  if(old)s.entries[s.entries.indexOf(old)]=row
  else s.entries.unshift(row)
  return row
}
function saveEntry(form,source){
 return update(s=>writeEntry(s,form,source))
}
// 核对页取消时不保存计划，也不更改已有的复盘日期。实付与选中的报价一起提交。
function purchase(draft,entry){
 return update(s=>{
  assert(!entry.id,'请从购买计划新增支出')
  const plan=writePlan(s,draft.form,draft.id,draft.rev,draft.index,'saved')
  assert(plan.total>0,'零元无需记账')
  writeEntry(s,entry,{type:'plan',id:plan.id,rev:plan.rev})
  return plan.id
 })
}
// 汇总某个账单在月末前需要支付的次数，月底与闰日按首次日期对齐。
function occurrences(item,ym,includeArrears){
 const end=endOfMonth(ym),start=ym+'-01'
 if(item.done||item.kind!=='bill'||item.date>end)return 0
 function through(until){
  if(item.date>until)return 0
  if(item.repeat==='none')return 1
  if(item.repeat==='day'||item.repeat==='week')return 1+Math.floor(distance(item.date,until)/(item.repeat==='week'?7:1))
  const from=dateObj(item.date),to=dateObj(until)
  const gap=12*(to.getFullYear()-from.getFullYear())+to.getMonth()-from.getMonth()
  const step=item.repeat==='year'?12:1
  const n=Math.floor(gap/step)
  return n+(addMonths(item.date,n*step,item.anchor)<=until?1:0)
 }
 return through(end)-(includeArrears?0:through(addDays(start,-1)))
}
function stats(state=read(),ym=month()){
 const entries=state.entries.filter(r=>r.date.startsWith(ym+'-')).sort((a,b)=>b.date.localeCompare(a.date))
 const budget=state.budgets[ym]===undefined?null:state.budgets[ym]
 let spent=0,income=0,reserved=0
 const parts={}
 for(const r of entries){
   if(r.kind==='out'){spent+=r.amount;parts[r.category]=(parts[r.category]||0)+r.amount}
   else income+=r.amount
 }
 if(ym>=month())for(const item of state.items){
   const n=occurrences(item,ym,ym===month())
   if(n)reserved+=n*item.amount
 }
 const available=budget===null?null:budget-spent-reserved
 const breakdown=Object.keys(parts).sort((a,b)=>parts[b]-parts[a]).map((name,i)=>({
  name,value:money(parts[name]),pct:Math.round(1000*parts[name]/spent)/10,color:['#485bd9','#27a489','#f7a34d','#977bd8','#ec7388','#568dbf','#59b9c3','#9fa7be'][i]
 }))
 return {ym,entries,budget,spent,income,reserved,available,breakdown,
  incomeText:money(income),budgetText:budget===null?'未设置':money(budget),spentText:money(spent),
  reservedText:money(reserved),balanceText:money(income-spent),availableText:available===null?'未设置':money(available),
  pct:budget===null?0:budget?Math.min(100,Math.round(spent/budget*100)):spent?100:0}
}
function describe(row,now=today()){
 const days=distance(now,row.date)
 const due=days===0?'今天':days===1?'明天':days===-1?'昨天':days<0?'已过 '+(-days)+' 天':days+' 天后'
 const late=days<0||(days===0&&row.time&&row.time<new Date().toTimeString().slice(0,5))
 return {...row,label:labels[row.kind],days,late:!!late,attention:days<=(row.lead||0),due,
  meta:[row.date.slice(5).replace('-','/'),row.time,repeats[row.repeat]&&row.repeat!=='none'?repeats[row.repeat]:'',row.kind==='bill'?money(row.amount):''].filter(Boolean).join(' · ')}
}
function upcoming(state=read(),includePlans=true){
 const all=state.items.filter(i=>!i.done)
 if(includePlans)for(const p of state.plans)if(p.status==='wait')all.push({id:p.id,kind:'wait',date:p.review,title:p.title})
 return all.map(i=>describe(i)).sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'23:59').localeCompare(b.time||'23:59'))
}
function toast(title){wx.showToast({title,icon:'none',duration:2000})}
function guard(fn){try{return fn()}catch(err){toast(err.message||'请返回重试')}}
function modal(title,content,yes,confirmText='确认'){
 wx.showModal({title,content,confirmText,confirmColor:'#4054c6',success:r=>{if(r.confirm)guard(yes)}})
}
let pending
function go(page,params={},draft=null){
 const q=Object.keys(params).filter(k=>params[k]!=null).map(k=>k+'='+encodeURIComponent(params[k])).join('&')
 pending=draft?{page,draft}:null
 const url='/life/'+page+'/index'+(q?'?'+q:'')
 if(getCurrentPages().length>=9)wx.redirectTo({url})
 else wx.navigateTo({url})
}
function consume(page){
 const d=pending&&pending.page===page?pending.draft:null
 pending=null
 return d
}
function leave(){
 if(getCurrentPages().length>1)wx.navigateBack()
 else wx.reLaunch({url:'/life/home/index'})
}
function openRow(row){go(row.kind==='wait'?'compare':'item',{id:row.id})}
module.exports={categories,labels,repeats,asDay,today,month,dateObj,addDays,addMonths,distance,nextDay,yuan,money,cents,
 calendarAdded,markCalendar,
 read,get,setBudget,toggleHidden,saveItem,complete,undo,remove,savePlan,saveEntry,purchase,occurrences,stats,describe,upcoming,toast,guard,modal,go,consume,leave,openRow}
