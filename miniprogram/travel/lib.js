'use strict'
const voice=require('./data/voice')
const extended=require('./data/extra')
const geo=require('./data/geo')
const {photosFor}=require('../core/yanbian-photos')
const fieldReport=require('./data/field-reports')
const art={museum:'museum',liuding:'museum',dunhua:'museum',xiaowangqing:'museum',folk:'village',piyan:'lake',guangdong:'village',jindalai:'village',mingdong:'village',hunchun:'village',fangchuan:'river',tumen:'river',sun:'river',laolike:'lake',changbai:'lake',antu:'river',mantianxing:'lake'}
const places=[...require('./data/yanji'),...require('./data/east'),...require('./data/south'),...require('./data/west')].map(p=>{
 const marker=geo[p.id]
 const channel=p.ticket.channel
 const match=channel.match(/「([^」]+)」/)
 const keyword=match?match[1]:channel
 const photos=photosFor(p.id)
 const report=fieldReport(p.id)
 const sources=p.sources.slice()
 if(report&&!sources.some(s=>s.url===report.url))sources.push(report)
 if(marker)sources.push({org:'高德地图',title:marker.name,url:marker.url,date:'',for:'地图标点'})
 const artLabel=photos.length?(p.id==='water'?'2023 年旧址':photos[0].year+' 年实拍'):'主题插画'
 return {...p,keyword,seconds:voice[p.id],audio:(extended.includes(p.id)?'/travelAudio/':'/travel/audio/')+p.id+'.mp3',
   art:photos.length?photos[0].src:'/assets/yb/'+(art[p.id]||'city')+'.jpg',artLabel,photoCount:photos.length,geo:marker||null,
   report,sources}
})
const goods=require('./data/goods').map(g=>({...g,exhibit:!g.address}))
const routes=require('./data/routes')
const cities=['全部','延吉市','珲春市','图们市','龙井市','和龙市','汪清县','敦化市','安图县']
const byId=id=>places.find(i=>i.id===id)
const KEY='qc:yanbian:v1'
function clean(ids,list){
 return Array.isArray(ids)?ids.filter((id,i)=>list.some(p=>p.id===id)&&ids.indexOf(id)===i):[]
}
function read(){
 const data=wx.getStorageSync(KEY)||{}
 const dates={},checked={}
 for(const p of places){
   const date=data.dates&&data.dates[p.id]
   if(typeof date==='string'&&/^\d{4}-\d\d-\d\d$/.test(date))dates[p.id]=date
   if(data.checked&&data.checked[p.id]===true)checked[p.id]=true
 }
 return {plan:clean(data.plan,places).slice(0,12),likes:clean(data.likes,goods),dates,checked}
}
function toast(title){wx.showToast({title,icon:'none'})}
function write(data){
 try{wx.setStorageSync(KEY,data);return true}
 catch(_){toast('保存失败，请检查本机存储');return false}
}
function getPlan(){return read().plan.map(byId)}
function add(ids){
 const s=read()
 const next=clean(s.plan.concat(ids),places)
 if(next.length>12){toast('行程最多 12 站，请先调整');return false}
 if(next.length===s.plan.length){toast('已在行程中');return false}
 const count=next.length-s.plan.length
 s.plan=next
 if(!write(s))return false
 toast('已添加 '+count+' 站')
 return true
}
function edit(id,delta){
 const s=read(), i=s.plan.indexOf(id)
 if(i<0)return false
 if(delta===0)s.plan.splice(i,1)
 else if(Math.abs(delta)===1&&i+delta>=0&&i+delta<s.plan.length){
   s.plan.splice(i,1)
   s.plan.splice(i+delta,0,id)
 }else return false
 return write(s)
}
function mark(id,date){
 if(!byId(id))return false
 const s=read()
 if(date===undefined)s.checked[id]=!s.checked[id]
 else if(date!==s.dates[id]){s.dates[id]=date;s.checked[id]=false}
 return write(s)
}
function like(id){
 if(!goods.some(g=>g.id===id))return
 const s=read()
 if(s.likes.includes(id))s.likes=s.likes.filter(a=>a!==id)
 else s.likes.push(id)
 return write(s)
}
function filter(text,city='全部',tag='全部'){
 const q=(text||'').trim().toLowerCase()
 return places.filter(p=>(city==='全部'||p.city===city)&&(tag==='全部'||p.tag===tag)&&
   [p.name,p.city,p.spot,p.tag,p.address,p.talk].join(' ').toLowerCase().includes(q))
}
function go(page,params={}){
 const query=Object.keys(params).filter(k=>params[k]).map(k=>k+'='+encodeURIComponent(params[k])).join('&')
 const url='/travel/'+page+'/index'+(query?'?'+query:'')
 if(getCurrentPages().length>=9)return wx.redirectTo({url})
 wx.navigateTo({url})
}
function copy(value){
 if(value)wx.setClipboardData({data:value,fail:()=>toast('复制失败，请重试')})
}
function phone(number){
 if(!number)return
 wx.makePhoneCall({phoneNumber:number,fail:r=>{if(!/cancel/i.test(r.errMsg||''))toast('无法拨号，请手动拨打')}})
}
function locate(p){
 if(!p.geo)return copy(p.address)
 const {name,latitude,longitude}=p.geo
 wx.openLocation({name,latitude,longitude,address:name===p.name?p.address:name,scale:16,fail:r=>{
   if(!/cancel/i.test(r.errMsg||''))wx.showModal({title:'地图暂时打不开',content:p.address,confirmText:'复制地址',success:v=>{if(v.confirm)copy(p.address)}})
 }})
}
module.exports={places,cities,routes,goods,byId,read,getPlan,add,edit,mark,like,filter,go,copy,phone,locate,toast}
