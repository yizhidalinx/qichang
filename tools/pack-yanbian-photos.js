'use strict'
// Local asset packaging only. Supply a directory with credits.json and one <key>.photo per Commons file.
// Preserve each frame and its original aspect ratio so the point coordinates remain accurate.
const fs=require('node:fs')
const path=require('node:path')
const sharp=require('sharp')
const folder=path.resolve(process.argv[2]||'local/guide-source')
const root=path.resolve(__dirname,'../miniprogram')
const credits=JSON.parse(fs.readFileSync(path.join(folder,'credits.json'),'utf8'))
async function pack(){
 const out={}
 const previews=path.join(root,'assets/yb'),full=path.join(root,'travelView/images')
 fs.mkdirSync(full,{recursive:true})
 let small=0,large=0
 for(const [key,info] of Object.entries(credits)){
   if(!/^[a-z]+$/.test(key)||!info.licenseUrl.startsWith('https://creativecommons.org/licenses/'))throw Error(key)
   const photo=sharp(path.join(folder,key+'.photo'))
   const {width,height}=await photo.metadata()
   const ratio=width/height
   const panorama=ratio>3
   const build=(w,q)=>photo.clone().resize({width:w,withoutEnlargement:true}).jpeg({quality:q,mozjpeg:true})
   const preview=await build(panorama?2048:ratio>1.9?768:520,66).toFile(path.join(previews,'real-'+key+'.jpg'))
   const big=await build(panorama?2560:ratio<1?720:910,62).toFile(path.join(full,key+'.jpg'))
   out[key]={...info,ratio:+ratio.toFixed(5)}
   small+=preview.size
   large+=big.size
 }
 console.log(Object.keys(out).length+' photos, previews '+small+' B, full '+large+' B')
 if(small>865000||large>1780000)throw Error('Photo budget exceeded')
 fs.writeFileSync(path.join(root,'core/yanbian-credits.js'),'module.exports = '+JSON.stringify(out,null,2)+'\n')
}
pack().catch(e=>{console.error(e);process.exitCode=1})
