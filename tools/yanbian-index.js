'use strict'
// Run after editing travel/data. The index uses the same records as the app.
const fs=require('fs')
const path=require('path')
const {places,goods,routes,byId}=require('../miniprogram/travel/lib')
const {photosFor}=require('../miniprogram/core/yanbian-photos')
const photoPlaces=places.filter(p=>p.photoCount)
const images=photoPlaces.flatMap(p=>photosFor(p.id))
const details=images.reduce((n,f)=>n+f.points.length,0)
const links=new Set([...places,...routes,...goods].flatMap(p=>p.sources).map(s=>s.url))
const proof=refs=>refs.map(s=>'- '+s.org+(s.date?' · '+s.date:'')+'　['+s.title+']('+s.url+')　'+s.for).join('\n')
const count=list=>list.length
const lines=[
 '# 齐场 · 延边文旅使用说明与资料索引',
 '## 实景导览',
 '从「文旅服务」点首页照片或「有实拍」。共 '+photoPlaces.length+' 处景点、'+images.length+' 张照片、'+details+' 个图中看点。点编号切换说明，点小图换视角。「防川景区」的江面宽幅可横向拖动。点「看大图」可以放大、拖动和还原。首次打开大图需下载照片分包。照片反映拍摄当年的景物，水上市场照片拍于搬迁前。',
 '从「路线推荐」点开一站，按页面上的上一站和下一站继续。从「我的行程」进入则跟随个人排序。照片上的编号用于指认画面里的细节。实际出行请看地图标点和现场指示。点「听讲解」可保留当前照片，播放页内能继续切图。离开播放页会停止收听。',
 '内置照片来自 Wikimedia Commons。各图保持原比例，仅缩放、压缩后打包，分别沿用下文标注的许可。导览编号叠加在照片上。点照片下方的「查看出处」可复制作者、原始文件及许可链接。'+places.filter(p=>!p.photoCount).map(p=>p.name).join('、')+'采用标明的主题插画和现场观察提示。详情页的「实景图文」可复制原文链接，在浏览器查看发布方的照片。',
 '## 从一条路线开始',
 '1. 从首页打开「文旅服务」，在「路线推荐」展开「从早市到民俗园」。可点各站查看详情，整条加入后到「我的行程」调整顺序。再次加入只追加缺少的站点。\n2. 点「按顺序听」收听行程，也可从任一地点进入讲解页。支持暂停、拖动、上一站、下一站和连续播放。离开页面停止播放。音频分两包下载，打开播放器预载第二包。首次加载需要联网。\n3. 「票务核对」可以选择各站出行日期。核实开放情况、证件和入场要求后再点「标记已核对」。修改日期后需要重新核对。\n4. 「文创导购」可按地区、品类、名称找作品。点「去哪找 · 怎么挑」查看报道中的门店和选购建议。收藏后可复制心愿单。\n5. 在「我的行程」按站点生成物品清单。确认后直接进入任务详情，准备阶段可点「调整清单」增删物品或修改站点。也能从导览页底部单独创建清单。',
 '## 数据说明',
 '本版于 2026 年 12 月 22 日整理。共 '+count(places)+' 个地点、'+count(routes)+' 条推荐路线或节选、'+count(goods)+' 款文创，引用 '+links.size+' 个不同的公开链接。来源网址可在景点、票务、线路和作品详情复制。原网页、店铺营业、开放区域与库存均可能变化，出发前请向运营方复核。',
 '延吉、珲春、图们、龙井、和龙、敦化、汪清、安图按出行方向分组。长白山北景区按安图方向检索，游客集散中心位于长白山保护开发区池北区。水上市场采用运营方 2026 年 7 月通告的新址。地图中有 '+count(places.filter(p=>p.geo))+' 个高德公开标点，坐标采用 [GCJ-02](https://lbs.amap.com/faq/advisory/others/39838)。景区、南门、停车场或内部观景点分别标明。地图需联网，页面不获取游客当前位置。',
 '路线标题由编辑拟定。路线按来源顺序选取，省略的路段在卡片中说明。时长只在原文有明确游览建议时展示。收藏景点后按路线与行程的重合站数优先展示，不推测行车用时。讲解是根据公开资料撰写并通过微软晓晓语音合成的普通话音频。',
 '票务页有 '+count(places.filter(p=>p.keyword))+' 处注明预约或售票渠道，'+count(places.filter(p=>p.ticket.phone))+' 处附公开咨询电话，部分共用咨询渠道。只收录能追溯的渠道和参考价。电话由用户点按后发起。购买、支付、出票和退款均在相应平台办理。齐场未接商户库存或支付接口。行程、日期、核对标记和心愿单保存在本机，存储键为 `qc:yanbian:v1`。核对标记仅供个人备忘。',
 '## 景点、讲解与票务来源'
]
for(const p of places){
 lines.push('### '+p.name,p.address+'　·　[收听讲解](../miniprogram'+p.audio+')　约 '+p.seconds+' 秒',p.talk,p.ticket.info,
 [p.ticket.channel,p.ticket.phone].filter(Boolean).join('　'),proof(p.sources),
 photosFor(p.id).map(f=>'- '+f.title+'　['+f.file+']('+f.url.replace(/\(/g,'%28').replace(/\)/g,'%29')+')　'+f.author+'，'+f.year+' 年　['+f.license+']('+f.licenseUrl+')').join('\n'))
}
lines.push('## 线路依据')
for(const r of routes)lines.push('### '+r.name+'　'+r.excerpt,r.stops.map(s=>(s.day?'第 '+s.day+' 天 · ':'')+byId(s.id).name+(s.hours?'（'+s.hours+' 小时）':'')).join(' → '),r.note,proof(r.sources))
lines.push('## 文创出处与门店线索')
for(const g of goods)lines.push('### '+g.name+'　'+(g.exhibit?'往届展品':'门店报道'),[g.shop,g.address].filter(Boolean).join('　'),g.story,g.channel,g.tip,proof(g.sources))
lines.push('## 图像维护',
'小图保存在 miniprogram/assets/yb，大图保存在 miniprogram/travelView/images。图片与署名已随项目打包，运行无需外部图片域名。维护时用上述链接核对原文件，将每张照片以对应的键名加 .photo 后缀保存到本地素材目录。将 miniprogram/core/yanbian-credits.js 导出的对象保存为该目录的 credits.json。安装 sharp 后运行 node tools/pack-yanbian-photos.js 素材目录。照片比例变化时需要重新核对 miniprogram/core/yanbian-photos.js 里的标记位置。',
'## 更新与验证',
'1. 在 miniprogram/travel/data 中更新地点、渠道、门店或路线并保留来源。地图与地址分别核对，避免把自驾入口和景区内部点混淆。\n2. 更改讲解词后按 tools/build-yanbian-voice.ps1 文件开头列出的依赖重建音频。可用 -CheckOnly 校验时长、解码和音频摘要。插画与图标重建所需的 sharp 和 lucide 仅用于开发。\n3. 合成使用 zh-CN-XiaoxiaoNeural，语速 -6%。合成时只向微软在线语音服务发送公开讲解文案。小程序内直接播放打包好的 MP3，用户数据不会传给合成服务。-CheckOnly 不调用语音服务。\n4. 运行下列命令重新生成索引，检查来源字段、路线、音频、行程数据及页面编译。下方为 0.6.0 的模拟器操作示意，音色与讲解文稿在 0.6.1 更新。\n\n```sh\nnode tools/yanbian-index.js\nnode --test tests/*.test.js\nnode tools/verify.js\n```',
 '## 微信开发者工具截图',
['home','map','place','routes','plan','listen','pass','shop'].map((s,i)=>'['+['导览','景点地图','景点详情','路线','行程','语音讲解','票务','文创'][i]+'](yb-'+s+'.jpg)').join('　·　'))
const doc=lines.filter(Boolean).join('\n\n')+'\n'
fs.writeFileSync(path.join(__dirname,'../docs/延边文旅.md'),doc)
console.log('Travel index:',places.length,'places,',routes.length,'routes,',goods.length,'goods,',links.size,'distinct sources')
