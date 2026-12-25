'use strict'
const fs=require('node:fs')
const path=require('node:path')
const sharp=require('sharp')
const icons=require('lucide')
const out=path.resolve(__dirname,'../miniprogram/life/icons')
const names={out:'Wallet',in:'HandCoins',task:'ListChecks',expiry:'PackageOpen',bill:'ReceiptText',wait:'Clock3',plan:'Bookmark',book:'BookOpen',compare:'Scale',calendar:'CalendarDays',add:'Plus',back:'ChevronLeft',next:'ChevronRight',arrow:'ArrowRight',ok:'Check',del:'Trash2',edit:'Pencil',down:'ChevronDown',box:'Package',wand:'Sparkles',eye:'Eye',hide:'EyeOff',pie:'ChartPie',search:'Search',check:'CircleCheck',close:'X',bag:'ShoppingBag',clock:'AlarmClock',settings:'SlidersHorizontal',history:'History',trip:'Briefcase',coffee:'Coffee',heart:'Heart',alert:'CircleAlert',repeat:'Repeat2'}
const special={task:'#347aaa',bill:'#bc621a',expiry:'#147d68',wait:'#9451a1',in:'#0f8066',del:'#b44044'}
fs.mkdirSync(out,{recursive:true})
async function main(){
 for(const [key,name] of Object.entries(names)){
  for(const white of [false,true]){
   const inside=icons[name].map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).map(([attr,v])=>attr+'="'+v+'"').join(' ')+'/>').join('')
   const svg='<svg xmlns="http://www.w3.org/2000/svg" width="84" height="84" viewBox="0 0 24 24" fill="none" stroke="'+(white?'#ffffff':special[key]||'#4458cc')+'" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+inside+'</svg>'
   await sharp(Buffer.from(svg)).png({palette:true}).toFile(path.join(out,key+(white?'-w':'')+'.png'))
  }
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
