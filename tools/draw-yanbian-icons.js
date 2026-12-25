// Regenerate local icons with NODE_PATH pointing to lucide and sharp.
const fs=require('fs'), path=require('path'), sharp=require('sharp'), icons=require('lucide')
const out=path.join(__dirname,'../miniprogram/assets/yb')
fs.mkdirSync(out,{recursive:true})
const names={play:'Play',pause:'Pause',prev:'SkipBack',next:'SkipForward',headphones:'Headphones',book:'BookOpen',chevron:'ChevronRight',route:'Route',pass:'Ticket',shop:'ShoppingBag',pin:'MapPin',phone:'Phone',copy:'Copy',check:'Check',search:'Search',add:'Plus',up:'ArrowUp',down:'ArrowDown',remove:'Trash2',plan:'MapPinned',date:'CalendarDays',close:'X',list:'ClipboardList',arrow:'ArrowRight',heart:'Heart',map:'Map'}
async function main(){
 for(const [suffix,color] of [['','#11695c'],['-active','#c44e27']]){
  const svg='<svg width="90" height="114" viewBox="0 0 30 38" xmlns="http://www.w3.org/2000/svg"><path fill="'+color+'" stroke="white" stroke-width="2" d="M15 36C12 32 2 22 2 15a13 13 0 1 1 26 0c0 7-10 17-13 21Z"/><circle cx="15" cy="15" r="5" fill="white"/></svg>'
  await sharp(Buffer.from(svg)).png({palette:true}).toFile(path.join(out,'marker'+suffix+'.png'))
 }
 for(const [k,i] of Object.entries(names)){
  for(const white of [false,true]){
   const color=white?'#ffffff':'#11695c'
   const inside=icons[i].map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).map(([key,v])=>key+'="'+v+'"').join(' ')+'/>').join('')
   const svg='<svg width="84" height="84" viewBox="0 0 24 24" fill="'+(['play','pause','prev','next'].includes(k)?color:'none')+'" stroke="'+color+'" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">'+inside+'</svg>'
   await sharp(Buffer.from(svg)).png({palette:true}).toFile(path.join(out,k+(white?'-w':'')+'.png'))
  }
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
