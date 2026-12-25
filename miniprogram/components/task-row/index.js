Component({properties:{task:Object},methods:{open(){
  wx.navigateTo({url:'/pages/detail/index?id='+this.data.task.id})
}}})
