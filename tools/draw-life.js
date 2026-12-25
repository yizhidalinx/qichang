'use strict'
// Original vector spot illustrations for the life subpackage. Run with Node and sharp.
const fs = require('node:fs')
const path = require('node:path')
const sharp = require('sharp')

const out = path.resolve(__dirname, '../miniprogram/life/art')
const ink = '#203673', indigo = '#485bd9', mint = '#2da992', amber = '#ffad52', milk = '#fff8e4'
const tag = (name, fields, inner = '') => '<' + name + Object.entries(fields)
  .map(([k, v]) => ' ' + k + '="' + v + '"').join('') + '>' + inner + '</' + name + '>'
const fill = c => c[0] === '#' || c === 'none' ? c : 'url(#' + c + ')'
const p = (d, c, opacity = 1) => tag('path', { d, fill: fill(c), opacity })
const stroke = (d, c, width, opacity = 1, dash) => tag('path', {
  d, stroke: fill(c), fill: 'none', 'stroke-width': width, opacity,
  ...(dash ? { 'stroke-dasharray': dash } : {})
})
const rect = (x, y, width, height, rx, c, opacity = 1) =>
  tag('rect', { x, y, width, height, rx, fill: fill(c), opacity })
const oval = (cx, cy, rx, ry, c, opacity = 1) =>
  tag('ellipse', { cx, cy, rx, ry, fill: fill(c), opacity })
const dot = (x, y, r, c, o) => oval(x, y, r, r, c, o)
const group = (transform, ...pieces) => tag('g', { transform }, pieces.join(''))
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('')
const gloss = (x, y, s, c) => group('translate('+x+' '+y+') scale('+s+')',
  p('M-1.9 -21 Q0 -28 1.9 -21 C4 -7 7 -4 21 -2 Q27 0 21 2 C7 4 4 7 2 21 Q0 28 -2 21 C-4 7 -7 4 -21 2 Q-27 0 -21 -2 C-7 -4 -4 -7 -1.9 -21Z', c))
const shadow = (x, y, w, h) => oval(x,y,w,h,'shadow')
const palette = {
  blue:['#8497ff', indigo, '#3145ae'], dark:['#4455b2', '#2b3c86', '#18275f'],
  jade:['#8ce7c8', '#4cc6ac', mint], pine:['#3ec5ad', '#228674', '#166766'],
  honey:['#fff09e', '#ffd065', amber], gold:['#ffc456', '#fc9830', '#e97430'],
  rust:['#ffab66','#f37b50','#d45740'], cream:['#fffef7', milk, '#ffe7b7'],
  paper:['#ffffff', '#fffdf3', '#fff3cf'], frost:['#ffffff', '#e6f3fe', '#c1d5fa'],
  glass:['#d7faff', '#a3ebea', '#6cbbd2'], metal:['#ffd85b', '#fff4af', '#ffbc37', '#ed8322'],
  lilac:['#acb9ff','#7e92fe','#6276df']
}
const defs = '<defs>' + Object.entries(palette).map(([id, list]) =>
  tag('linearGradient', { id, x1:0, y1:0, x2:0.6, y2:1 }, list.map((color, i) =>
    tag('stop', { offset:i / (list.length - 1), 'stop-color':color })).join(''))).join('') +
  '<radialGradient id="shadow"><stop stop-color="#293b8a" stop-opacity=".24"/><stop offset=".62" stop-color="#293b8a" stop-opacity=".105"/><stop offset="1" stop-color="#293b8a" stop-opacity="0"/></radialGradient>' +
  '<pattern id="hatch" patternUnits="userSpaceOnUse" width="11" height="11"><path d="M-1 10L10 -1 M1 12L12 1" stroke="#263e87" stroke-width="2.6" opacity=".21"/></pattern></defs>'

function shop() {
  const front = 'M133 194L408 157L421 363Q422 377 410 380L124 422Q113 423 114 411Z'
  return [
    shadow(270,400,264,47), shadow(431,405,116,24),
    gloss(466,94,1.05,amber), gloss(63,100,.72,mint), dot(500,130,7,indigo),
    dot(45,272,8,'#83a7fc'), gloss(503,233,.53,mint),
    // The back wall stays visible through the opening between the handles.
    stroke('M132 158C117 7 273 6 272 144',ink,17),
    stroke('M130 154C117 11 265 12 269 137',indigo,8),
    p('M84 159L330 118L408 157L133 205Z','#c6682e'),
    stroke('M88 160L330 119L405 156','#ffcf78',7),
    group('rotate(10 331 119)',
      rect(261,63,130,145,14,'pine'), rect(256,58,130,145,14,'jade'),
      stroke('M272 77L339 77','#eaffed',5,.75), stroke('M272 91L322 91','#eaffed',5,.75)),
    group('rotate(-19 197 136)',
      rect(118,70,143,155,15,'#d69b57'), rect(114,65,143,155,15,'paper'),
      rect(128,79,115,83,8,'#d4eafa'), dot(213,101,12,'honey'),
      p('M128 144L155 113Q160 107 166 112L212 162H135Q128 162 128 155Z','jade'),
      p('M166 162L203 126Q209 121 216 126L243 149V156Q243 162 236 162Z','blue'),
      stroke('M138 179H199',ink,8,.65)),
    p('M83 156L134 194L118 420L63 379Q57 373 60 360Z','gold'),
    p('M83 156L101 197L87 330L59 368Z','#b55630',.4),
    p('M84 157L101 197L87 330L59 368Z','hatch',.62),
    p('M59 368L87 330L116 419Z','#ffb55c'),
    stroke('M84 159L133 194L408 157','#fff5c0',7),
    p(front,'honey'),
    p('M136 396L273 376L419 243L420 354L405 373L119 417Z','#ff8827',.17),
    stroke('M134 195L406 158','#fff2a4',7),
    stroke('M126 405L404 364','#fff5bd',4,.85,'9 10'),
    stroke('M138 219L125 368','#fff6bf',6,.67),
    dot(199,215,17,'#e99134'), dot(342,196,17,'#e99134'),
    stroke('M200 216C202 55 330 38 343 196','#ce681d',22,.32),
    stroke('M198 213C193 48 328 36 341 194','dark',19),
    stroke('M195 211C190 47 324 39 338 191',indigo,11),
    stroke('M207 134Q222 94 263 91','#9db1ff',5,.88),
    // Rounded badge on a short cord.
    stroke('M199 213Q201 243 175 263',ink,5),
    group('rotate(15 178 278)',
      p('M152 279L179 253Q185 248 191 253L220 279V341Q220 350 211 350H161Q152 350 152 341Z','#9b472a',.24),
      p('M145 272L172 247Q179 240 185 247L213 272V335Q213 343 204 343H154Q145 343 145 335Z','paper'),
      dot(179,264,7,ink), gloss(179,305,.86,'rust')),
    // Loupe, visible edge and the green check under its glass.
    shadow(390,362,122,30),
    stroke('M427 322L498 394',ink,42),
    stroke('M431 318L502 390','blue',34),
    stroke('M449 332L505 388','#8da1ff',7,.85),
    stroke('M431 335L446 320','#ffda75',14),
    dot(380,279,89,ink), dot(380,272,89,'blue'),
    dot(380,272,72,ink),dot(380,275,69,'glass'),
    p('M313 261A69 69 0 0 1 418 217L327 319A69 69 0 0 1 313 261Z','#fff',.36),
    stroke('M305 248A79 79 0 0 1 386 194','#cbd9ff',5,.73),
    stroke('M331 257A53 53 0 0 1 363 225','#fff',9,.86),
    stroke('M349 277L374 299L413 252',ink,14),
    gloss(284,351,.65,milk)
  ].join('')
}

function home() {
  const roof = 'M194 57L357 79Q368 80 376 89L500 198L337 176Z'
  const plant = [
    p('M103 355C85 311 50 329 35 282C34 279 37 278 41 278C95 278 108 327 103 355Z','pine'),
    p('M98 348C102 303 63 266 89 220Q92 216 97 221C144 261 121 306 98 348Z','jade'),
    p('M104 359Q98 304 158 279Q167 278 165 286C154 344 119 323 104 359Z','pine'),
    stroke('M103 354Q102 292 96 253 M101 341Q93 313 61 294 M105 346Q115 317 144 302','#145d66',4,.66),
    p('M65 350H142L133 406Q132 413 122 413H85Q76 413 75 405Z','rust'),
    p('M119 350H142L133 406Q132 413 122 413H110Z','hatch'),
    rect(59,339,89,19,7,'gold'),stroke('M79 370L83 396','#fff2b2',5,.71)
  ].join('')
  const calendar=group('rotate(8 397 345)',
    rect(299,271,203,150,23,ink),rect(294,266,203,150,23,'blue'),
    rect(287,261,203,148,22,'frost'),rect(287,252,203,148,22,'paper'),
    p('M287 274Q287 252 309 252H468Q490 252 490 274V295H287Z','gold'),
    stroke('M291 293H486','#dc752b',5,.72),
    times(2,i=>group('translate('+(330+117*i)+' 0)',dot(0,272,11,'#cb6a31'),
      stroke('M0 238V269',ink,13),stroke('M-2 239V258','#9aabff',4))),
    times(2,y=>times(4,x=>rect(308+x*43,311+y*37,25,22,6,'#c2ccef'))),
    dot(404,358,23,mint),stroke('M393 357L401 366L417 350',milk,6))
  return [
    shadow(268,400,260,47),shadow(414,415,123,33),
    gloss(80,117,.91,amber),gloss(470,82,.68,mint),dot(114,81,6,indigo),dot(511,249,7,amber),
    // Side elevation, attic, warm front wall.
    p('M246 139L469 194L464 358L312 392L141 350Z','gold'),
    p('M310 157L467 194L464 337L312 386Z','hatch',.47),
    p('M116 179L197 74L321 173L321 390L115 373Z','cream'),
    p('M116 178L197 78L321 176V216L201 112L115 217Z','#db9452',.24),
    p('M115 367L321 382V394L115 377Z','#e99549'),
    // Chimney peeks out beyond the roof.
    p('M318 55L362 63V130L318 117Z','rust'),
    p('M362 63L381 54V123L362 130Z','#bb584f'),
    p('M311 51L329 41L387 50L368 61Z','#ffcc82'),
    p('M311 51L368 61V77L311 67Z','#ff9457'),
    p('M368 61L387 50V66L368 77Z','#bc5750'),
    p(roof,'blue'),
    p('M216 61L261 68L394 182L355 179Z','#e8efff',.16),
    times(5,i=>stroke('M'+(235+28*i)+' '+(65+i*4)+'l130 116',ink,3,.28)),
    p('M337 174L501 196V208Q501 214 496 214L336 193Z','dark'),
    stroke('M194 58L358 81','#a2b4ff',6),
    stroke('M86 196L194 73L336 191',ink,30),
    stroke('M85 186L194 64L337 183','blue',27),
    stroke('M78 185L191 55L335 174','#889fff',7),
    dot(207,171,32,ink),dot(207,171,24,'honey'),
    stroke('M208 148V195 M184 171H230',ink,6),
    group('matrix(1 .08 0 1 137 222)',
      rect(0,0,74,80,10,ink),rect(8,8,58,64,4,'honey'),
      p('M8 59L52 8H66V18L22 72H8Z','#fffcca',.75),
      stroke('M37 5V75 M5 41H70',ink,6),
      rect(-6,78,86,11,5,'#ffb34e')),
    group('matrix(1 .08 0 1 237 231)',
      rect(0,0,65,134,25,'pine'),rect(0,62,65,73,2,'pine'),
      p('M7 132V38Q7 3 39 5Q65 8 65 40V132Z','jade'),
      dot(49,78,7,ink),dot(49,76,5,'honey')),
    p('M220 365L307 371L300 393L205 384Z','frost'),
    p('M205 384L300 393V405L205 395Z','#97ade5'),
    plant, calendar,gloss(524,315,.49,'#8e9ffd')
  ].join('')
}

function coin() {
  const disk=(x,y,s,angle)=>group('translate('+x+' '+y+') rotate('+angle+') scale('+s+')',
    oval(5,9,71,77,'gold'),oval(0,0,71,77,'metal'),
    oval(0,0,57,62,'gold'),oval(0,4,56,58,'honey'),
    stroke('M-54 -40Q-34 -76 7 -72','#fffce4',6,.88),
    gloss(0,8,1.53,'#e9922a'),gloss(-2,3,1.5,'#fff6b1'))
  const stack=times(3,i=>group('translate(122 '+(374-i*28)+')',
    p('M-74 0H74V19C74 52 -74 52 -74 19Z','gold'),
    times(13,j=>{
      const x=-67+j*11
      const y=Math.sqrt(1-(x/74)**2)*23
      return stroke('M'+x+' '+y+'v14','#ba5426',3,.55)
    }),
    oval(0,0,74,24,'honey'),oval(0,0,56,17,'#ee952f'),oval(0,3,54,14,'#ffdb6b')))
  return [
    shadow(264,394,256,49),shadow(119,407,111,32),
    gloss(69,143,.9,amber),gloss(478,82,.67,mint),dot(494,176,8,indigo),
    dot(52,208,6,mint),dot(213,46,6,'#819ffc'),gloss(511,317,.72,amber),
    group('rotate(-7 279 271)',
      rect(78,126,378,245,40,'dark'),
      rect(91,141,345,176,29,'#1a2d69'),
      group('rotate(-19 244 172)',
        rect(135,81,255,147,20,'pine'),
        rect(135,75,255,147,20,'jade'),
        rect(150,91,224,116,13,'#b2f7d9'),
        rect(159,100,206,98,11,'jade'),
        dot(254,151,42,'#1c927e'),dot(254,151,33,'#77dcba')),
      group('rotate(-5 246 166)',
        rect(108,126,258,115,14,'#d99a46'),
        rect(105,119,258,115,14,'cream'),
        rect(105,142,258,26,0,'#ed9352')),
      p('M87 178Q92 198 126 198H430Q459 198 459 226V364Q459 397 424 397H120Q78 397 78 351V174Z','dark'),
      p('M79 160Q85 188 120 188H420Q448 188 448 215V350Q448 383 414 383H119Q78 383 78 345Z','blue'),
      p('M448 252V350Q448 383 414 383H199L321 188H401Z','#213387',.16),
      stroke('M98 203Q108 208 131 208H410Q430 208 430 225V341Q430 366 403 366H183','#abb9ff',4,.92,'8 10'),
      stroke('M104 189L414 189','#b8caff',6,.56),
      gloss(249,289,1.37,'#9fb3ff'),gloss(284,257,.52,'#d2daff'),
      rect(332,250,132,86,35,'#162862',.68),
      rect(325,239,139,86,31,'dark'),
      rect(325,237,139,78,31,'lilac'),
      stroke('M336 264Q341 243 359 243H435','#ccd9ff',4,.75),
      dot(371,279,22,'#3243a9'),dot(371,274,19,'metal'),dot(369,273,13,'#ffe38e')),
    disk(399,125,.95,22), disk(140,91,.5,-19),
    stack,gloss(35,306,.6,mint)
  ].join('')
}

function empty() {
  return [
    shadow(220,266,204,36),dot(87,57,6,mint),dot(412,151,5,indigo),
    gloss(45,91,.65,amber),gloss(348,38,.6,mint),
    p('M65 99L210 106L377 98L413 259Q415 273 399 272Q296 260 229 286Q162 262 43 270Q30 270 31 258Z','dark'),
    p('M65 87L212 104L369 81L412 246Q412 261 398 260Q308 246 229 275Q145 249 47 258Q28 258 36 239Z','blue'),
    p('M67 99Q155 77 221 108L229 268Q137 236 51 248Z','frost'),
    p('M221 108Q280 72 368 86L396 246Q314 235 229 268Z','#aec4ec'),
    p('M81 70Q147 54 221 88L229 252Q136 219 55 235Z','cream'),
    p('M221 88Q275 51 358 60L392 230Q307 215 229 252Z','paper'),
    p('M190 76Q206 79 221 88L229 252L195 241Z','#c99254',.1),
    stroke('M221 90L229 249','#e3b875',4,.55),
    stroke('M61 238Q153 226 228 258Q312 225 389 234','#fffef7',6),
    times(3,i=>group('translate('+(99-i*5)+' '+(106+41*i)+')',
      rect(0,0,23,23,6,i===2?'#cbd9f4':'jade'),
      i<2?stroke('M5 11L10 16L20 6','#fff',4):'',
      stroke('M38 11Q64 11 94 19','#8fa0d9',7,.8))),
    times(3,i=>stroke('M257 '+(111+i*41)+'q35 -16 81 -14','#b1bde5',7,.82)),
    p('M260 241L293 234L298 294L280 284L265 300Z','rust'),
    group('translate(397 48) rotate(36)',
      rect(-19,5,42,165,10,'#554166',.16),
      p('M-21 163L0 210L21 163Z','#f4c88a'),
      p('M0 170L0 210L21 163Z','#e4a363'),
      p('M-7 194L0 210L7 194Z',ink),
      rect(-21,0,42,168,4,'gold'),rect(-21,10,15,158,5,'#fff095'),
      rect(-8,11,15,157,4,'#ffcf42'),rect(-21,-17,42,44,9,'rust'),
      rect(-22,15,44,19,4,'dark'),rect(-22,15,44,7,3,'#8299ff')),
    gloss(411,207,.48,mint)
  ].join('')
}

async function render(name, width, height, shapes) {
  const xml = tag('svg', {
    xmlns:'http://www.w3.org/2000/svg', width: width*2, height: height*2,
    viewBox:'0 0 '+width+' '+height, 'stroke-linejoin':'round', 'stroke-linecap':'round'
  }, defs + shapes)
  const { data, info } = await sharp(Buffer.from(xml))
    .resize(width,height).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  // A small, deterministic amount of grain softens banding on the flat faces.
  let seed = 321750
  for (let i=0; i<data.length; i+=4) {
    if (data[i+3] < 250) continue
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    const delta = (seed >>> 29)-3
    for (let j=i; j<i+3; j++) data[j]=Math.min(255, Math.max(0, data[j]+delta))
  }
  const img = await sharp(data,{raw:info}).png({palette:true,colours:240,dither:.18,effort:8})
    .toFile(path.join(out, name+'.png'))
  console.log(name,img.width+'x'+img.height,img.size)
}

async function main() {
  fs.mkdirSync(out,{recursive:true})
  for (const [name,draw] of Object.entries({shop,home,coin})) await render(name,560,460,draw())
  await render('empty',460,320,empty())
}
main().catch(err=>{console.error(err);process.exitCode=1})
