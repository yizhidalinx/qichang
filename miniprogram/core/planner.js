const {clone,pick,suggest}=require('./catalog')
const extras=[
  [/雨天|有雨|下雨|防雨/,'雨伞','随身包'],
  [/过夜|住宿|住店/,'洗漱包','行李箱'],
  [/户外|露天|草坪/,'防晒帽','随身包'],
  [/摄影|拍照|拍摄|拍片/,'备用存储卡','配件袋'],
  [/演讲|答辩|投影/,'翻页笔','设备包'],
  [/跑步|体育|运动会/,'运动毛巾','随身包'],
  [/展板|宣传|招新/,'宣传海报','物料袋']
]
// Explicit equipment mentions take priority over the suggested quantity.
const gear=[
  ['无线麦克风|麦克风|话筒','无线麦克风','设备包'],
  ['便携音箱|音箱|音响','便携音箱','设备包'],
  ['翻页激光笔|翻页笔','翻页笔','设备包'],
  ['投影仪','投影仪','设备包'],
  ['插线板|排插|插排','插线板','设备包'],
  ['展板','展板','物料袋'],
  ['白板笔','白板笔','文具盒'],
  ['剪刀','剪刀','文具盒'],
  ['笔记本电脑|电脑|笔电','笔记本电脑','电脑包'],
  ['无线鼠标|鼠标','无线鼠标','电脑包'],
  ['充电宝|移动电源','充电宝','随身包'],
  ['充电器|充电头','充电头','配件袋'],
  ['数据线|充电线','数据线','配件袋'],
  ['扩展坞','扩展坞','配件袋'],
  ['耳机','耳机','随身包'],
  ['相机','相机','摄影包'],
  ['三脚架','三脚架','摄影包'],
  ['帐篷','帐篷','营地装备'],
  ['睡袋','睡袋','营地装备']
]
function explicitGear(query,items){
  for (const [names,name,group] of gear){
    const mention=new RegExp(names).exec(query)
    if(!mention)continue
    const prefix=query.slice(0,mention.index).trim()
    const qtyMatch=prefix.match(/(?:^|[^0-9])([1-9]\d{0,2}|[一二两三四五六七八九十])\s*[个台件套顶支只把根条副部张块对]?$/)
    const qty=qtyMatch&&(Number(qtyMatch[1])||'零一二三四五六七八九十'.indexOf(qtyMatch[1].replace('两','二')))
    const index=items.findIndex(row=>new RegExp(names).test(row.name))
    const pre=qtyMatch?prefix.slice(0,prefix.lastIndexOf(qtyMatch[1])).trim():prefix
    if(/(?:不用带|无需带|不带|别带|不要带|不需要|不要)$/.test(pre)){
      if(index>=0)items.splice(index,1)
      continue
    }
    if(index>=0){
      if(qty)items[index].qty=qty
    }else if(items.length<30)items.push({name,qty:qty||1,group,role:'gear'})
  }
}
function planLocal(text,fallback){
  const query=String(text||'').trim()
  const selected=pick(suggest(query)||fallback)
  if(!selected)return null
  const t=clone(selected)
  const head=query.match(/(?:^|[^0-9])([1-9]\d{0,2})\s*(?:名|位|人)/)
  const people=head?Number(head[1]):0
  if(people&&t.id==='aid'){
    t.items.forEach(r=>{if(r.name==='瓶装水'||r.name==='一次性雨衣')r.qty=people})
  }
  if(people>1&&t.id==='tour')t.items.forEach(r=>{if(r.name==='无线讲解器')r.qty=people})
  extras.forEach(([pattern,name,group])=>{
    if(pattern.test(query)&&!t.items.some(r=>r.name.includes(name)||name==='雨伞'&&r.name.includes('伞')||name==='洗漱包'&&r.name.includes('洗漱'))){
      t.items.push({name,group,qty:1,role:'gear'})
    }
  })
  if(people>1&&t.scene==='campus')t.items.push({name:'签到贴',qty:people,group:'物料袋',role:'supply'})
  explicitGear(query,t.items)
  return t
}
module.exports={planLocal}
