Component({
  properties:{active:String},
  data:{tabs:[
    {id:'home',name:'首页',icon:'house'},{id:'tasks',name:'任务',icon:'list-checks'},
    {id:'check',name:'拍照核对',icon:'scan-line'},{id:'share',name:'协作',icon:'users-round'},{id:'profile',name:'我的',icon:'circle-user-round'}
  ]},
  methods:{openTab(e){
    const id=e.currentTarget.dataset.tab
    if(id===this.data.active)return
    const url='/pages/'+id+'/index'
    if(id==='check')wx.navigateTo({url})
    else wx.reLaunch({url})
  }}
})
