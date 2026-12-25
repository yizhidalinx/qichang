'use strict'
// Decorative, original screen-print illustrations. No geographic claims or labels.
// Run with Node.js and sharp installed, from any working directory.
const fs = require('node:fs')
const path = require('node:path')
const sharp = require('sharp')
const output = path.resolve(__dirname, '../miniprogram/assets/yb')
let seed=2212
const rand=()=>((seed=seed*16807%2147483647)/2147483647)
const many=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('')
const box=(x,y,w,h,c,r=0)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'" rx="'+r+'"/>'
const oval=(x,y,w,h,c)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+w+'" ry="'+h+'" fill="'+c+'"/>'
const sun=(x,y,r,c='#f27e46')=>oval(x,y,r,r,c)
const p=(d,c,s='none',w=1)=>'<path d="'+d+'" fill="'+c+'" stroke="'+s+'" stroke-linejoin="round" stroke-linecap="round" stroke-width="'+w+'"/>'
const line=(d,s,w=1)=>p(d,'none',s,w)
const tr=(move,a)=>'<g transform="'+move+'">'+a+'</g>'
const at=(x,y,s,a)=>tr('translate('+x+','+y+') scale('+s+')',a)
const grad=(id,a,b)=>'<linearGradient id="'+id+'" x2="0" y2="1"><stop stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></linearGradient>'
const clip=(id,d,a)=>'<clipPath id="'+id+'">'+p(d,'black')+'</clipPath><g clip-path="url(#'+id+')">'+a+'</g>'
const paper='#fff1cd',dark='#103642',teal='#136367',red='#b74330'
const cloud=(x,y,s,c=paper)=>at(x,y,s,p('M0 0H82C89 -1 89 -10 73 -10H45C26 -10 28 -25 56 -25H101C107 -39 132 -47 147 -28Q179 -30 180 -13H225C251 -13 256 -6 220 -6H190Q182 -4 196 0Z',c))
const birds=(x,y,s,c=dark)=>at(x,y,s,[[0,16,1],[56,-9,1.23],[103,19,.79],[24,49,.55]].map(([a,b,k])=>at(a,b,k,p('M0 0Q11 0 18 6Q22 -4 38 -6Q23 -1 20 11Q17 14 15 8Z',c))).join(''))
const fir=(x,y,w,h,c)=>tr('translate('+x+','+y+') scale('+w/24+','+h/48+')',p('M-2 0V-8L-12 -7L-5 -17L-10 -15L-4 -26L-8 -24L-3 -34L-5 -33L0 -48L6 -33L4 -34L9 -24L4 -26L10 -15L5 -17L12 -7L2 -8V0Z',c))
function woods(x,y,length,amplitude,c,count,height){
 return many(count,i=>{
   const t=i/count,h=height*(.42+.75*rand())
   return fir(x+t*length,y+Math.sin(4.7*t)*amplitude+rand()*8,h*(.3+rand()*.3),h,c)
 })
}
const ripples=(x,y,w,h,n,c)=>many(n,()=>box(x+rand()*w,y+rand()*h,2+w*rand()*.13,rand()*1.6+.6,c,1))
function pine(x,y,s,c,bark,mirror=false){
 const tufts=[[4,-246,52],[32,-209,48],[-63,-207,53],[-108,-172,65],[69,-149,50],[-39,-138,45],[114,-109,43],[-86,-83,65]]
 const trunk=p('M-6 0Q4 -45 -16 -96L-31 -153Q-33 -167 -15 -194L6 -246L-4 -199Q-25 -156 -19 -146L0 -97Q16 -37 14 0Z',bark)
 +line('M-19 -134L-68 -180L-68 -208M-68 -180L-104 -171M-14 -190L32 -208M-22 -146L14 -166L62 -149M5 -63L31 -98L115 -109M-7 -96L-37 -137M-1 -58L-78 -84',bark,6)
 +line('M-1 -1Q8 -36 -14 -97L-26 -154','#ffffff50',2)
 const top=tufts.map(([a,b,r])=>at(a,b,r/50,
   p('M-51 6Q-57 -7 -37 -9Q-33 -22 -17 -18Q-2 -44 20 -20Q43 -24 41 -8Q57 -5 55 6Q32 14 12 8Q-15 16 -51 6',c)+
   p('M-50 3Q-56 -7 -37 -9Q-32 -22 -17 -18Q-1 -45 20 -20Q43 -24 41 -8L20 -14L16 -10Q-4 -22 -19 -10L-28 -12Z','#ffffff26')+
   many(20,()=>{const a=rand()*82-41,b=rand()*10-9;return line('M'+a+' '+b+'l'+a*.095+' -5','#fff0cb38',1)}))).join('')
 return tr('translate('+x+','+y+') scale('+(mirror?-s:s)+','+s+')',trunk+top)
}
function flowers(x,y,s,pink='#fa946c',center='#ffc456'){
 return at(x,y,s,many(5,i=>tr('rotate('+i*72+')',oval(0,-6,4.2,6.5,pink)))+sun(0,0,4,center))
}
const blossoms=(x,y,s)=>at(x,y,s,line('M0 60L44 15L87 6M20 42L21 6M49 13L67 -21',dark,3)+[[21,4,1],[35,24,.9],[68,-21,1.2],[53,9,1],[87,6,.84],[7,32,.6],[84,-9,.55]].map(([a,b,k])=>flowers(a,b,k)).join(''))

// A tiled roof and wooden lattice, drawn as a decorative motif.
function house(x,y,s) {
 const tiles='M45 0Q177 35 333 0Q347 62 432 77Q250 126 -46 78Q19 66 45 0Z'
 const front=box(6,87,359,144,'#733729')+box(16,125,338,103,'#ebaf65')+
 many(4,i=>at(21+i*84,125,1,
  box(0,0,74,97,'#572e25')+box(4,4,66,86,'#ffda8a')+
  many(7,k=>box(4+k*10,5,2.1,85,'#6d3924'))+
  many(8,k=>box(3,7+k*10,66,2,'#814125'))+
  box(34,4,5,86,'#63342b')+box(3,67,68,5,'#643123')+
  many(2,k=>line('M'+(11+k*29)+' 20v32h21v-24h-11v15','#6d3924',3))))+
 many(5,i=>at(9+i*86,93,1,box(-8,15,18,120,red)+box(-6,9,5,124,'#ed8251')+box(-10,121,24,16,'#9c412c')+box(-12,132,28,9,'#b4a282')))+
 box(-6,107,379,16,teal)+box(-7,122,381,4,'#e4a34e')+
 many(9,i=>at(8+i*43,109,1,p('M-15 -2L0 -8L15 -2L0 7Z','#9cceaa')+sun(0,-1,4,red)))+
 box(-11,232,389,7,'#542e22')+box(-17,239,405,9,'#cea065')+box(-26,248,425,8,'#936946')
 const roof=p('M-40 77Q177 113 420 76L386 104Q151 132 -24 96Z',dark)+
 many(28,i=>{
  const t=i/27
  return at(-19+t*418,87+4*t*(1-t)*21,1,box(-6,0,11,10,'#5eafa0')+p('M-5 10h11l-3 6h-6Z','#e8b265'))
 })+
 p(tiles,'url(#roof)')+
 clip('tiles',tiles,many(36,i=>{
   const t=i/35,top=46+t*286,down=-39+460*t
   const d='M'+top+' 2Q'+((top*2+down)/3)+' 57 '+down+' '+(78+4*t*(1-t)*27)
   return line(d,dark,6)+line(d,'#76a8a3',2)
 }))+
 line('M-47 76Q183 123 431 76',dark,15)+line('M-47 76Q183 123 431 76','#7b9e92',5)+
 many(36,i=>{const t=i/35;return sun(-40+464*t,80+4*t*(1-t)*22,3.9,dark)+sun(-40+464*t,80+4*t*(1-t)*22,1.85,'#94b99d')})+
 line('M-47 75Q17 67 44 0Q187 30 334 0Q352 63 433 75',dark,10)+
 line('M-48 71Q17 63 43 -4Q187 25 335 -4Q354 61 434 71','#7cacaa',3)+
 p('M37 -17L52 -10L55 5L41 3ZM343 -17L327 -10L324 6L338 3Z',dark)
 return at(x,y,s,front+roof)
}
function hero(){
 return box(0,0,1200,600,'url(#sky)')+
 sun(925,164,134,'#f1ab73')+sun(925,164,117,'#ef804e')+
 cloud(572,111,1.25,'#fff5da')+cloud(976,194,1.2,'#ffedcc')+cloud(734,206,.78,'#ffdca8')+
 birds(641,141,1.02,'#355f62')+
 p('M-4 469L124 447L215 462L385 410L467 421L640 308L695 321L744 253L819 277L877 239L974 285L1083 166L1139 188L1200 121V600H0Z','#bfd6c3')+
 p('M179 491L397 426L461 469L656 352L702 358L741 300L796 331L882 265L964 298L1061 181L1114 234L1200 152V600H212Z','#88b6af')+
 p('M694 359L741 300L796 331L760 324L757 338L733 323L720 347ZM989 276L1061 181L1114 234L1070 207L1057 230L1052 214Z','#f8e9d2')+
 cloud(439,407,1.45,'#ffedc6')+cloud(81,468,1.1,'#fff3cf')+
 p('M0 499 Q76 461 176 488T430 482Q514 469 661 394T846 330T1024 341Q1063 245 1200 208V600H0Z','#5b9c98')+
 p('M0 492Q81 510 190 491L324 524L541 470L678 425L847 421L1200 371V600H0Z','#327b7b')+
 box(0,506,1200,94,'url(#water)')+ripples(10,512,745,80,65,'#fff6d893')+
 p('M0 478Q94 483 160 515L305 531H0Z','#438e87')+
 p('M354 520Q448 512 568 457L633 428L736 398L1200 346V600H832Z','#195d60')+
 p('M407 511Q454 476 505 472Q561 464 642 486L603 541Z','#195d60')+
 woods(409,523,255,-47,'#195d60',55,55)+
 pine(715,446,.79,'#25605a','#314e45')+
 pine(1146,396,1.26,'#165559','#263b37',true)+
 p('M571 575L699 494L762 476L1200 431V600H487Z','#324e44')+
 house(751,256,1.06)+
 p('M665 551Q775 514 902 525L1200 507V600H613Z','#a38359')+
 many(4,i=>box(861-i*12,530+i*17,180+i*24,17,i%2?'#d4b57f':'#ecd1a0'))+
 tr('translate(611,429)',many(22,i=>sun(rand()*179,33+rand()*88,11+rand()*21,['#d86732','#dc9e39','#a7422c','#ecad56'][i%4])))+
 p('M355 600Q450 561 535 572Q652 520 750 563L837 600 M1010 600L1084 548L1200 493V600Z','#163e40')+
 pine(1199,571,.98,'#0c4143','#183433',true)+
 blossoms(606,551,1.5)+blossoms(1097,564,1.3)+
 p('M0 600V522L65 553L123 555L200 600Z','#1f6262')+woods(0,585,127,32,'#1a4a4c',15,81)
}

function village(){
 return box(0,0,420,340,'#fbe0ad')+sun(266,57,40,'#ea845a')+
 cloud(5,63,.68)+cloud(257,74,.79)+birds(152,42,.52)+
 p('M0 105L77 69L115 82L219 63L314 114L420 74V340H0Z','#c8c493')+
 p('M0 148L105 95L181 129L320 98L420 139V340H0Z','#819d78')+
 pine(378,221,.76,'#15554d','#24443b',true)+
 pine(74,226,.7,'#58816a','#404732')+
 house(104,95,.59)+
 box(0,248,420,92,'#f1c576')+
 p('M131 340L184 253L263 250L337 340Z','#f3d6a0')+
 many(4,i=>p('M'+(158+i*7)+' '+(333-i*21)+'l'+(121-i*10)+' -4l-6 -12l-'+(100-i*9)+' 1Z','#ae8960'))+
 many(2,i=>at(i?290:-27,i?232:217,1,box(0,0,160,116,'#5d5141')+
   many(6,j=>many(5,k=>box((j%2?10:0)+k*33,j*18,29,16,['#9e9173','#a88d6b','#b4ab91','#cec294'][Math.floor(rand()*4)],5)))+
   box(-8,-5,176,10,dark)+many(18,k=>sun(-7+k*10,-6,6,'#236067')+sun(-7+k*10,-6,3,dark))))+
 pine(21,258,.88,'#204d49','#654425')+
 many(2,i=>tr('translate('+(i?127:328)+' 291)',oval(3,24,27,7,'#613d26')+oval(0,0,20,27,'#91442e')+oval(0,-22,14,6,'#572516')+box(-14,-22,28,6,'#5c351f')+line('M-13 -11L12 -11M-17 9H17','#ec9670',2)))+
 blossoms(343,270,1.05)+blossoms(47,284,.72)+
 p('M0 272L32 292L67 286L94 303L147 340H0ZM420 281L340 301L309 340H420Z','#1d6554')+
 blossoms(-22,302,.95)+blossoms(340,334,.86)
}
function lake(){
 return box(0,0,420,340,'url(#cold)')+sun(191,58,32,'#ffeecc')+
 cloud(-33,36,.63,'#deefe5')+cloud(218,74,.68,'#ebf4e7')+
 p('M0 94L38 80L68 89L121 41L142 64L169 43L225 97L279 56L313 86L343 70L420 102V340H0Z','#78a5b4')+
 p('M0 96L40 78L64 85L119 39L142 60L169 41L232 100L199 84L178 60L188 86L164 66L150 76L136 67L132 80L113 61L99 81L80 85L39 101Z','#faffef')+
 p('M253 79L279 54L308 81L343 68L399 96L345 80L321 100L277 70L282 83Z','#ecf6e7')+
 p('M0 76L51 94L104 106L188 140L262 117L337 101L420 78V330H0Z','#367488')+
 p('M0 104Q72 112 128 144L210 174L420 112V340H0Z','#1f5c71')+
 woods(13,162,137,-11,'#1f5c71',32,32)+woods(293,156,128,-14,'#1f5c71',31,32)+
 box(0,154,420,186,'url(#lake)')+
 p('M0 147L96 153L156 154L214 159L0 191ZM420 150L267 155L193 163L420 172Z','#286371')+
 p('M-10 167Q47 179 98 181L176 193L101 191L49 187L-10 202M420 164L349 169L244 184L282 187L420 181Z','#4c9499')+
 ripples(32,175,311,83,71,'#defff084')+birds(287,39,.49)+
 p('M0 115Q84 157 70 181L187 233L91 245L0 271ZM420 130L362 184L290 197L420 210Z','#145568')+
 woods(310,191,134,-14,'#145568',33,48)+
 pine(42,277,.72,'#1a4656',dark)+
 p('M0 237L51 257L146 300L241 340H0ZM420 202L370 245L289 286L213 340H420Z',dark)+
 woods(0,304,131,-25,dark,19,79)+woods(298,308,133,-23,dark,18,128)+
 fir(350,295,46,147,'#0a3849')+fir(398,284,68,230,'#0a3849')+
 p('M0 299L73 287L146 313L214 340H0ZM420 249L353 318L263 340H420Z','#f1f9e8')+
 p('M0 317L80 299L173 340H0ZM420 285L331 340H420Z','#75afb7')
}
function river(){
 return box(0,0,420,340,'url(#warm)')+
 sun(282,81,58,'#fff4bf')+cloud(150,88,.6,'#f9ca87')+
 cloud(-60,53,.77,'#ffedc5')+cloud(323,55,.64,'#f8dfa1')+
 birds(96,77,.95,'#733c34')+birds(317,28,.39,'#67362a')+
 p('M0 119L40 89L106 119L173 102L230 127L268 106L307 129L377 82L420 106V339H0Z','#ce805f')+
 p('M0 113Q96 120 198 153Q258 139 285 145Q336 104 417 117V340H0Z','#9e5f58')+
 p('M0 140L136 163L271 154L344 135L420 125V340H0Z','#664c51')+
 p('M0 150L236 167L192 151L328 166L420 144V340H0Z','#59444e')+
 p('M420 143L179 159L12 164L188 169Q63 178 201 200Q324 214 170 226Q67 227 -10 238L-10 295L-5 340L214 347Q121 314 286 273Q463 211 211 187Q121 174 225 172L317 171L245 163Z','url(#stream)')+
 p('M10 166L143 165L205 169L139 170ZM232 205L310 218L252 210ZM241 235Q122 236 9 267Q123 247 241 235M116 315L161 285L230 274L165 292Z','#ffecbb')+
 ripples(0,236,203,79,65,'#ffd68c')+
 p('M0 149Q51 182 162 206L120 216L194 219L106 225L0 248ZM420 149L275 183Q327 182 402 203L420 212ZM420 223Q383 260 247 285L171 340H420Z','#343d4c')+
 woods(357,197,73,-12,'#343d4c',14,34)+
 p('M0 272L173 340H0ZM420 243L361 255L297 303L227 340H420Z','#222e3d')+
 pine(18,336,.82,'#232f3a','#202d35')+pine(400,309,.49,'#272e40','#20282e')+
 many(17,i=>at(rand()*422,355-rand()*29,rand()*.5+.4,line('M0 0Q8 -54 -12 -60','#a85125',2)+tr('translate(-8,-57) rotate(-46)',oval(0,0,5,17,'#df8535'))))
}
function city(){
 function fruit(x,y,size,skin,shine){
  return at(x,y,size,oval(0,4,13,13,'#673426')+sun(0,0,13,skin)+
    p('M2 -11Q7 -23 17 -19Q14 -7 2 -11','#186245')+
    p('M-9 -1Q-8 -9 -1 -9L-5 -5L-6 -2Z',shine))
 }
 function crate(x,y,c,a,b){
   return at(x,y,1,box(0,0,132,79,'#703b24')+
     many(3,j=>many(5,i=>fruit(14+i*25+rand()*4,j*21+21+rand()*4,.87+.28*rand(),j%2?a:b,'#ffe7a2')))+
     box(-4,69,140,17,c)+box(-4,75,140,3,'#b36c37'))
 }
 const melon=at(221,230,1,
   p('M-77 -28Q-42 73 42 18Q61 4 65 -43Z','#083b39')+
   p('M-76 -37Q-42 64 46 3Q61 -9 64 -46Z','#dfe6a2')+
   p('M-71 -38Q-29 48 44 -5L61 -46Z','#de4b31')+
   many(10,i=>oval(-47+i*9,-25+Math.sin(i*1.8)*8,1.7,3,dark)))
 return box(0,0,420,340,'#fce6bb')+
   box(0,57,420,159,'#28564b')+
   box(0,80,420,137,'#ae6134')+
   box(9,80,405,130,'#753b22')+
   many(20,i=>box(13+i*21,97,15,90,'#bc7c43'))+
   many(3,i=>box(0,116+i*31,420,7,'#472f26'))+
   many(2,i=>box(i?378:25,34,16,221,'#5b2c24')+box(i?385:30,39,7,221,'#ce7039'))+
   many(3,i=>at(79+134*i,115,i===1?.84:1,line('M0 -34V74','#462318',3)+oval(0,11,24,31,'#df4625')+
     many(7,j=>{const t=j*7;return line('M-19 '+(t-10)+'q19 9 38 0','#fba648',1.65)})+
     box(-9,39,18,8,'#4f2117')+box(-9,-23,18,8,'#482717')+
     many(4,j=>box(j*3-6,45,2,15+i,'#ffab4b'))))+
   many(10,i=>{
    const xpos=i*50-40,x2=i*40+10
    return p('M'+x2+' 0l40 0L'+(xpos+50)+' 71H'+xpos+'Z',i%2?'#eb5934':'#ffcf75')+
      at(xpos,68,1,p('M0 0H50V15Q30 43 0 15Z',i%2?'#bb3b2a':'#f5e4ac')+line('M0 0H49',i%2?'#f38453':'#ffefbe',5))
   })+
   box(0,4,420,9,'#713020')+
   crate(4,173,'#e7a755','#6aab48','#8aa93c')+
   crate(140,172,'#f9bc51','#507e38','#71a742')+
   crate(277,173,'#d59843','#cc402d','#ef5f35')+
   melon+
   crate(-36,259,'#a78049','#b73c23','#d84729')+
   crate(104,257,'#c09348','#eb8222','#ecad36')+
   crate(243,249,'#c0894c','#e38b28','#df5826')+
   many(9,i=>tr('translate('+(367+i*6)+',338) rotate('+(i*7-43)+')',oval(0,-30,12,53,i%2?'#68ab4e':'#2c7b4c')+line('M0 0V-68','#fce0a3',2)))+
   box(0,333,420,9,'#994a27')
}

function museum(){
 const curve='M180 53H235C230 82 237 96 266 115C313 141 300 223 250 273L248 285H167L164 273C111 214 106 142 151 115Q182 97 180 53Z'
 return box(0,0,420,340,'#194e58')+
 sun(211,156,152,'#e8af65')+sun(211,156,142,'#edc58a')+
 cloud(-100,159,.95,'#af8156')+cloud(275,204,.99,'#d59651')+
 p('M0 175L107 229L221 226L337 169L420 245V340H0Z','#a34f32')+
 box(0,272,420,98,'#103846')+
 oval(212,290,139,21,'#061e2e')+box(95,276,231,13,'#8c613c')+oval(210,277,115,15,'#b58459')+
 oval(209,275,79,11,'#684320')+
 p(curve,'url(#celadon)',dark,2.5)+
 clip('jar',curve,
  p('M199 38Q207 111 247 122Q307 156 204 272L172 292L346 294V75Z','#17596138')+
  many(3,j=>line('M148 '+(83+j*5)+'Q199 '+(102+j*5)+' 259 '+(83+j*5),teal,2))+
  many(4,j=>line('M96 '+(114+j*7)+'Q185 '+(160+j*7)+' 324 '+(114+j*7),teal,j%2?2:5))+
  many(3,j=>line('M108 '+(232+j*6)+'Q206 '+(255+j*6)+' 305 '+(232+j*6),teal,j===1?6:2))+
  many(7,j=>at(134+j*25,153+Math.sin(j*.51)*7,.86,
     p('M-14 -4Q0 19 14 -4Q0 5 -14 -4Z','#145464')+sun(0,0,2.6,paper)))+
  at(211,201,1,sun(0,0,35,teal)+sun(0,0,32,'#d8e7cb')+
    many(8,i=>tr('rotate('+(i*45)+')',p('M0 -30Q-13 -16 0 -9Q12 -16 0 -30ZM-2 -26L0 -15L3 -20Z',teal)))+sun(0,0,7,teal))+
  many(2,i=>tr('translate('+(i?285:137)+',195) scale('+(i?-1:1)+',1)',line('M0 -20Q25 -23 24 2T9 14T14 -3L16 3M4 42L15 32',teal,4)))+
  many(9,i=>line('M'+(169+i*10)+' 253l-2 23',teal,3))+
  p('M138 139Q158 124 173 150T156 218Q135 172 138 139','#ffffff33'))+
 box(173,49,71,11,'#76bdb1',4)+oval(209,50,36,6,'#d3e6c8')+oval(209,50,28,3,dark)+
 blossoms(15,278,1.36)+blossoms(302,276,1.45)+
 many(2,i=>at(65+i*290,87,.95,p('M-6 0Q0 -3 0 -13Q0 -3 7 0Q0 3 0 13Q0 2 -6 0','#fff8d1')))
}
function gift(){
 const purse='M-66 -36L-55 -46H55L66 -36C37 -16 104 8 88 64Q79 109 0 109Q-77 109 -87 64C-101 5 -42 -13 -66 -36Z'
 return box(0,0,420,340,'#f6c49b')+
   many(24,i=>tr('rotate('+(i*15)+' 213 150)',p('M208 145L124 -185L177 -188Z','#ffd8a7')))+
   sun(209,154,134,'#ffedcf')+
   box(0,267,420,80,'#c15a3b')+
   oval(218,297,184,29,'#922e32')+
   tr('translate(122 201) rotate(-7)',
    box(-75,-58,153,153,teal,4)+box(-81,-58,166,44,'#287e74',5)+
    box(-75,-15,153,10,'#054755')+
    many(11,i=>tr('translate('+(-66+i*14)+',68)',p('M0 0l-7 -7l7 -7l7 7Z','#e7bc75')))+
    box(-15,-57,35,152,'#ffb849')+box(-5,-57,5,152,'#ffe4a3')+
    many(2,i=>tr('scale('+(i?1:-1)+' 1)',p('M0 -58C-7 -93 41 -128 53 -98Q71 -74 0 -58ZM16 -71Q50 -81 43 -94Q31 -103 16 -71','#e5603a','#b34027',2)))+
    sun(0,-65,14,'#ffb231'))+
   tr('translate(270 171) rotate(6) scale(1.16)',p(purse,'#cc433c','#a83b2e',2)+
     clip('bag',purse,many(7,i=>line('M'+(i*17-51)+' -61L'+(i*19-57)+' -12','#8b3540',4))+
     p('M-72 -26Q-16 -18 75 -26L72 -16Q0 -6 -79 -16Z','#ffcd76')+
     p('M-89 47Q0 150 89 47L100 106L0 134L-110 92Z','#a62c36'))+
     many(2,i=>tr('scale('+(i?1:-1)+' 1)',line('M3 64Q66 65 68 21Q63 3 58 22T74 35','#f6c35e',3)+
       p('M35 58Q27 45 46 37L46 51ZM39 59Q60 45 73 54Q61 65 39 59','#6ebd90')+
       line('M23 -25Q61 -64 78 -50T53 -26Q117 -21 85 -6L56 -22','#215554',4)))+
     many(8,i=>tr('translate(0 29) rotate('+(i*45)+')',oval(0,-19,10,19,i%2?'#f8bb42':'#fde4aa')))+
     sun(0,29,17,teal)+flowers(0,29,1,'#ffe4a2','#dc5a3c')+
     line('M62 -22Q110 -22 94 44',dark,4)+
     sun(94,46,7,'#faca5e')+p('M94 51L82 94L106 94Z',teal))+
   flowers(46,84,1.3,'#d45140')+flowers(218,68,.69,'#e5734e')+flowers(372,85,.84,'#ec6641')
}
const defs='<defs>'+[
 ['sky','#fff4df','#f7e7c7'],['roof','#235664','#143844'],['water','#f9e5b9','#6db7af'],
 ['cold','#82c6d7','#f7ffe4'],['lake','#84d8cf','#208a9d'],['warm','#f68c55','#f8d68e'],
 ['stream','#fff1b2','#ed9461'],['celadon','#deedd7','#4ca49a']
].map(arr=>grad(...arr)).join('')+'</defs>'
async function main(){
 fs.mkdirSync(output,{recursive:true})
 let total=0
 for(const [name,art] of Object.entries({hero,village,city,lake,river,museum,gift})){
  const [width,height]=name==='hero'?[1200,600]:[420,340]
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'">'+defs+art()+'</svg>'
  const raw=await sharp(Buffer.from(svg),{density:144}).resize(width,height).removeAlpha().raw().toBuffer()
  for(let i=0;i<raw.length;i+=3){
   const d=(rand()+rand()-1)*7
   for(let n=i;n<=i+2;n++)raw[n]=Math.max(0,Math.min(255,Math.round(raw[n]+d)))
  }
  const data=await sharp(raw,{raw:{width,height,channels:3}}).jpeg({quality:84,mozjpeg:true}).toBuffer()
  fs.writeFileSync(path.join(output,name+'.jpg'),data)
  total+=data.length
  console.log(name,data.length)
 }
 console.log('Total',total)
}
main().catch(e=>{console.error(e);process.exitCode=1})

