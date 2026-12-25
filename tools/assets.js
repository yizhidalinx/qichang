// Source drawings are local. Build once with sharp and lucide; runtime has no dependencies.
const fs=require('node:fs'), path=require('node:path')
const sharp=require('sharp'), lucide=require('lucide')
const dir=path.resolve(__dirname,'../miniprogram/assets')
const render=(name,svg,w)=>sharp(Buffer.from(svg)).resize({width:w}).png({palette:true,quality:95}).toFile(path.join(dir,name+'.png'))
const blue='#3659ed'
const keys='check plus minus camera arrow-right chevron-right package alert-circle clipboard-list trash-2 x share-2 arrow-left-right scan-line map-pin history check-circle-2 clock rotate-ccw user edit-3 box house list-checks users-round circle-user-round sparkles plus-circle arrow-up-right check-check chevron-down image refresh-cw shield-check copy settings-2 suitcase luggage graduation-cap heart-handshake tent-tree layers-3 backpack check-square-2 notebook-pen scan eye folder-open send link wand-sparkles pencil-line arrow-left arrow-up arrow-down archive info wifi-off list-restart search cloud circle-help lock-keyhole camera-off list-filter'.split(' ')
const alias={'alert-circle':'CircleAlert','edit-3':'PenLine','check-circle-2':'CircleCheck','check-square-2':'SquareCheck','suitcase':'Luggage','plus-circle':'CirclePlus','layers-3':'Layers','circle-help':'CircleQuestionMark'}
const iconBody=k=>(lucide[alias[k]||k.split('-').map(v=>v[0].toUpperCase()+v.slice(1)).join('')]||[]).map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).filter(([a])=>a!=='key').map(([a,b])=>a+'="'+b+'"').join(' ')+'/>').join('')
const wrap=(size,body)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+size+'">'+body+'</svg>'
async function main(){
  for(const k of keys) {
    const g=iconBody(k)
    if(!g){console.log('missing',k);continue}
    for(const [suffix,c] of [['',blue],['-w','#fff'],['-m','#8590A8']]){
      await render(k+suffix,wrap('24 24','<g fill="none" stroke="'+c+'" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9">'+g+'</g>'),68)
    }
  }
  const sets=[['campus','graduation-cap','#5c8aff','#304ee6'],['life','backpack','#ffb766','#f47926'],['tour','tent-tree','#4dd5be','#069e8b'],['public','heart-handshake','#ff8c94','#ee516d']]
  for(const [id,k,hi,lo] of sets) {
    const body='<defs><linearGradient id="g" x1="0" y1="0" x2=".7" y2="1"><stop stop-color="'+hi+'"/><stop offset="1" stop-color="'+lo+'"/></linearGradient></defs><rect x="12" y="14" width="76" height="76" rx="25" fill="'+lo+'" opacity=".12" transform="rotate(10 50 50)"/><rect x="8" y="8" width="78" height="78" rx="25" fill="url(#g)"/><path fill="#fff" opacity=".12" d="M8 33Q8 8 33 8H61Q85 8 86 29Q52 26 8 58Z"/><g transform="translate(21 21) scale(2.17)" fill="none" stroke="#fff" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.9">'+iconBody(k)+'</g>'
    await render('scene-'+id,wrap('96 96',body),150)
  }
  await render('logo',wrap('100 100','<rect x="2" y="2" width="96" height="96" rx="30" fill="#3659ed"/><path d="M27 39V26H42M58 26H73V39M73 61V74H58M42 74H27V61" fill="none" stroke="white" stroke-linecap="round" stroke-width="6.5"/><path d="M35 49L46 59L65 40" fill="none" stroke="#bcffa2" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/>'),150)
  const hero=fs.readFileSync(path.join(__dirname,'hero.svg'))
  await sharp(hero).resize(530).png({palette:true,quality:96}).toFile(path.join(dir,'hero.png'))
}
main().catch(err=>{console.error(err);process.exitCode=1})
