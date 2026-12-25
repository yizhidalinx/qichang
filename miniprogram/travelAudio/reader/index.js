Page({
  data:{story:null,large:true},
  onLoad(){
    const stack=getCurrentPages()
    const player=stack[stack.length-2]
    if(player&&player.route==='travel/listen/index'&&player.data.current){
      this.setData({story:player.data.current})
    }
  },
  change(){this.setData({large:!this.data.large})},
  back(){wx.navigateBack()}
})
