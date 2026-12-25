const campus=require('../../core/campus')
const QR=require('../../vendor/qr/index')
function codeRows(code){
  const qr=new QR(1,0)
  qr.addData(code)
  qr.make()
  return qr.modules.map((row,y)=>({y,cells:row.map((dark,x)=>({x,dark}))}))
}
const SYNC_MS=15000
const CLEAR={ready:false,code:'',rows:[],title:'',type:'',status:'',error:'',loading:false,done:false}
const states={checked:'已签到',borrowed:'已取书',returned:'已归还',cancelled:'已取消',expired:'预约已过期',rejected:'未通过',pending:'待审核'}
Page({
  data:{...CLEAR,demo:false},
  onLoad(){this.ticket=campus.takeTicket()},
  onShow(){
    this.reset()
    this._visible=true
    if(wx.hideShareMenu)wx.hideShareMenu()
    return this.refresh()
  },
  onHide(){this.reset()},
  onUnload(){this.reset();this.ticket=null},
  reset(){
    this._visible=false
    this._request=null
    this.stopTimers()
    this.setData({...CLEAR})
  },
  stopTimers(){
    clearTimeout(this._timer)
    clearTimeout(this._expiry)
    this._timer=this._expiry=null
  },
  async onPullDownRefresh(){
    try{await this.refresh()}finally{wx.stopPullDownRefresh()}
  },
  expire(status){
    this.stopTimers()
    this._request=null
    this.setData({...CLEAR,status})
  },
  async refresh(trigger){
    if(!this._visible||this._request)return
    clearTimeout(this._timer)
    const request=this._request={}
    this.setData({loading:true,error:''})
    try{
      const ticket=this.ticket
      if(!ticket)throw Error('请从我的报名或借阅记录打开凭证')
      const v=await campus.run()
      if(this._request!==request)return
      const item=v.signups.concat(v.loans).find(i=>i.userId===v.me.id&&
        (ticket.recordId?i.id===ticket.recordId:ticket.code&&i.code===ticket.code))
      if(!item)throw Error('当前账号没有这张凭证，请返回查看最新记录')
      this.ticket={recordId:item.id}
      const event=!!item.eventId
      const meta={title:item.title,type:event?'活动签到':'预约取书',demo:v.demo}
      this.stopTimers()
      if(item.status!==(event?'approved':'reserved')||!item.code){
        const done=['checked','borrowed','returned'].includes(item.status)
        this.setData({...CLEAR,...meta,done,status:states[item.status]||'凭证已失效'})
        return
      }
      const activity=event&&v.events.find(e=>e.id===item.eventId)
      const remaining=(event?(activity&&activity.end):item.expiresAt)-Date.now()
      const expired=event?'活动已结束':'预约已过期'
      if(trigger==='deadline'||!(remaining>0))return this.expire(expired)
      const patch={...meta,loading:false,ready:true,code:item.code,status:'',done:false}
      if(item.code!==this.data.code)patch.rows=codeRows(item.code)
      this.setData(patch)
      // Keep expiration independent of a delayed network response. Avoid overflowing long timers.
      if(remaining<2147483647){
        // Clear immediately, then check for a redemption since the last poll.
        const timer=this._expiry=setTimeout(()=>{
          if(!this._visible||this._expiry!==timer)return
          this.expire('')
          this.refresh('deadline')
        },remaining)
      }
      if(remaining>SYNC_MS)this._timer=setTimeout(()=>this.refresh(),SYNC_MS)
    }catch(e){
      if(this._request!==request)return
      this.stopTimers()
      this.setData({...CLEAR,error:e.message||'查验失败，请重试'})
    }finally{
      if(this._request===request)this._request=null
    }
  },
  async copy(){
    if(!this._visible||!this.data.ready||this._request)return
    await this.refresh()
    if(this._visible&&this.data.ready&&this.data.code)wx.setClipboardData({data:this.data.code})
  }
})
module.exports={codeRows}
