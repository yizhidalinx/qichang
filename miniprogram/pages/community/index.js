'use strict'
const {templates}=require('../../core/catalog')
const start=require('../../core/quick-list')
const programs=templates.filter(t=>t.scene==='public')
Page({
  data:{programs,selected:programs[0]},
  onLoad(options){this.setData({selected:programs.find(t=>t.id===options.tpl)||programs[0]})},
  choose(e){
    const selected=programs.find(t=>t.id===e.currentTarget.dataset.id)
    if(selected)this.setData({selected})
  },
  prepare(){return start(this,{template:this.data.selected.id})}
})
