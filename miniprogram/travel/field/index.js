const {photosFor}=require('../../core/yanbian-photos')
const {copy,toast}=require('../lib')
Component({
 properties:{site:String,opening:String,point:Number},
 data:{photo:null,frames:[],photoIndex:0,active:0,left:0,wide:false,broken:false},
 observers:{
  'site,opening,point'(id,opening,point){
   this.photos=photosFor(id)
   const index=this.photos.findIndex(f=>f.key===opening)
   this.setData({frames:this.photos.map(p=>({key:p.key,title:p.title,src:p.src}))})
   this.select(Math.max(0,index))
   if(index>=0&&point>0)this.highlight(point)
  }
 },
 methods:{
  select(i){
   const photo=this.photos[i]
   if(!photo)return this.setData({photo:null})
   const wide=photo.ratio>2.6
   const height=wide?432:Math.min(570,Math.round(690/photo.ratio))
   const width=wide?Math.round(height*photo.ratio):Math.min(690,Math.round(height*photo.ratio))
   this.setData({photo,photoIndex:i,wide,width,height,left:0,active:0,broken:false})
   this.triggerEvent('frame',{site:this.data.site,key:photo.key})
  },
  change(e){
   const n=Number(e.currentTarget.dataset.n)
   if(this.photos[n]&&n!==this.data.photoIndex)this.select(n)
  },
  focus(e){
   this.highlight(Number(e.currentTarget.dataset.n))
  },
  highlight(n){
   const {photo,width,wide}=this.data
   if(!photo||!Number.isInteger(n)||!photo.points[n])return
   this.setData({active:n})
   this.triggerEvent('frame',{site:this.data.site,key:photo.key,point:n})
   if(!wide)return
   const info=wx.getWindowInfo?wx.getWindowInfo():wx.getSystemInfoSync()
   const x=width*photo.points[n].x/100-345
   const left=Math.round(Math.max(0,Math.min(width-690,x))*info.windowWidth/750)
   // Reset the target after a manual swipe, including another tap on the same label.
   this.setData({left:left+1},()=>this.setData({left}))
  },
  photoError(e){
   if(this.data.photo&&e.currentTarget.dataset.key===this.data.photo.key)this.setData({broken:true})
  },
  zoom(){
   const {site,photo}=this.data
   if(!photo)return
   if(getCurrentPages().length>=10)return toast('请返回一页后再打开大图')
   wx.navigateTo({url:'/travelView/full/index?id='+encodeURIComponent(site)+'&key='+photo.key,
    fail:()=>toast('大图加载失败，请联网重试')})
  },
  credit(){
   const f=this.data.photo
   if(!f)return
   wx.showModal({title:'照片与许可',content:f.file+'\n'+f.author+' · '+f.year+' 年\nWikimedia Commons · '+f.license+'\n按原比例缩小并压缩，沿用原图许可。编号为导览标注。',confirmText:'复制出处',cancelText:'关闭',
    success:r=>{if(r.confirm)copy([f.file,f.author+' · '+f.year,f.url,f.license,f.licenseUrl,'缩放与压缩，原许可不变'].join('\n'))}})
  }
 }
})
