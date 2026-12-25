'use strict'
function choose(){
  return new Promise((resolve,reject)=>{
    const fail=err=>/cancel/i.test(err.errMsg||'')?resolve(''):reject(new Error('无法读取照片，请检查相机或相册权限'))
    function save(tempFilePath){
      wx.getFileSystemManager().saveFile({tempFilePath,
        success:r=>resolve(r.savedFilePath),
        fail:()=>reject(new Error('保存照片失败，请检查本机空间或选择较小的图片'))})
    }
    if(wx.chooseMedia){
      wx.chooseMedia({count:1,mediaType:['image'],sizeType:['compressed'],sourceType:['camera','album'],success:r=>save(r.tempFiles[0].tempFilePath),fail})
    }else{
      wx.chooseImage({count:1,sizeType:['compressed'],success:r=>save(r.tempFilePaths[0]),fail})
    }
  })
}
function preview(path,paths){
  if(!path)return
  wx.previewImage({current:path,urls:(paths||[path]).filter(Boolean),fail:()=>wx.showToast({title:'照片不可用，请重新拍摄',icon:'none'})})
}
function forget(path){
  if(!path||typeof wx==='undefined'||!wx.getFileSystemManager)return
  try{wx.getFileSystemManager().removeSavedFile({filePath:path,fail:()=>{}})}catch(e){}
}
module.exports={choose,preview,forget}
