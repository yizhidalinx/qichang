'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {parse} = require('../miniprogram/life/parse')

const today = '2026-12-22' // Tuesday
const draft = text => parse(text,today)
function check(text,kind,title,fields) {
  assert.deepEqual(draft(text), {
    kind,title,amount:'',date:'',time:'',category:'其他',repeat:'none',note:'',...fields
  }, text)
}

test('生成可复核的收支、续费、日程、到期和选购草稿', () => {
  check('今天午饭18.5元','out','午饭',{amount:'18.5',date:today,category:'餐饮'})
  check('昨天打车23','out','打车',{amount:'23',date:'2026-12-21',category:'交通'})
  check('收到兼职费200元','in','兼职费',{amount:'200',date:today,category:'兼职'})
  check('每月8号视频会员25元','bill','视频会员',{amount:'25',date:'2027-01-08',repeat:'month',category:'娱乐'})
  check('明天下午三点取快递','task','取快递',{date:'2026-12-23',time:'15:00'})
  check('牛奶还有3天过期','expiry','牛奶',{date:'2026-12-25',category:'餐饮'})
  check('每周五晚上七点跑步','task','跑步',{date:'2026-12-25',time:'19:00',repeat:'week'})
  check('想买耳机预算300元','buy','耳机',{amount:'300',category:'购物'})
})

test('按本地日历跨周、月、年及闰日推算，不将过去的记账算至明年', () => {
  assert.equal(parse('牛奶还剩三天过期','2028-02-26').date,'2028-02-29')
  assert.equal(parse('昨天午饭20元','2027-01-01').date,'2026-12-31')
  assert.equal(parse('每月三十一号房租1000元','2027-02-05').date,'2027-03-31')
  assert.equal(draft('每年1月2日视频会员续费99元').date,'2027-01-02')
  assert.equal(draft('1月2日午饭10元').date,'2026-01-02')
  assert.equal(draft('周日看展').date,'2026-12-27')
  assert.equal(draft('上周日打车21元').date,'2026-12-20')
  assert.equal(draft('下周一出发').date,'2026-12-28')
  assert.equal(draft('下个月2号打卡').date,'2027-01-02')
  assert.equal(draft('2027-03-03面包过期').date,'2027-03-03')
})

test('时间、全角字符与备注中的其他信息分开处理', () => {
  check('明天下午３：３０去开会，备注：带午餐25元，18:00前返回','task','去开会',
    {date:'2026-12-23',time:'15:30',note:'带午餐25元，18:00前返回'})
  check('每早八点半跑步','task','跑步',{date:today,repeat:'day',time:'08:30'})
  check('今晚七点一刻去3号楼','task','去3号楼',{date:today,time:'19:15'})
  check('每周跑步','task','跑步',{repeat:'week'})
  check('明天10:00提醒我取快递','task','取快递',{date:'2026-12-23',time:'10:00'})
})

test('识别收支类别，已付账单记支出，保留物品数量与型号', () => {
  check('买了2盒牛奶共25元','out','2盒牛奶',{date:today,amount:'25',category:'餐饮'})
  check('工资到账￥5000','in','工资',{date:today,amount:'5000',category:'工资'})
  check('淘宝退款38.88元','in','淘宝退款',{date:today,amount:'38.88',category:'退款'})
  check('昨天已付房租1500元','out','房租',{date:'2026-12-21',amount:'1500',category:'居家'})
  check('买书二十块钱','out','买书',{date:today,amount:'20',category:'学习'})
  check('挂号，１２．５元','out','挂号',{date:today,amount:'12.5',category:'医疗'})
  check('想买iPhone 16','buy','iPhone 16',{category:'购物'})
  check('我想买iPhone 16，预算￥3000','buy','iPhone 16',{category:'购物',amount:'3000'})
  assert.equal(draft('明天吃两块蛋糕').amount,'')
  assert.equal(draft('明天取快递1234').amount,'')
})

test('无法确定金额、日期、时间或标题时不生成误导性草稿', () => {
  for (const input of [null,{},123,'','   ','无关文本','今天','昨天18元','买了iPhone16','买了2瓶牛奶',
    '买了两块巧克力','午饭0元','午饭-3元','午饭18.123元','午饭1,200元','午饭10块5',
    '咖啡18元，打车15元','午饭￥25，打车￥15','打车100000000元','2027年2月29日看展',
    '2月30日跑步','本月32号取件','明天24:00取件','明天12:60还书','后天过期','明天'+'跑'.repeat(240)]) {
    assert.equal(draft(input),null,String(input))
  }
  for (const invalidToday of ['','2027-2-3','2027-02-29',null,undefined,['2026-01-01']]) {
    assert.equal(parse('打车30元',invalidToday),null)
  }
})

test('未来或周期性带金额的安排保留时间、重复和备注，避免预先记成支出', () => {
  check('明天下午三点买菜30元','task','买菜',{date:'2026-12-23',time:'15:00',category:'餐饮',note:'金额 30 元'})
  check('每周五下午6点游泳30元','task','游泳',{date:'2026-12-25',time:'18:00',repeat:'week',note:'金额 30 元'})
  check('明天买牛奶50元，备注：买两盒','task','买牛奶',{date:'2026-12-23',category:'餐饮',note:'金额 50 元，买两盒'})
  check('今天提醒我买菜25元','task','买菜',{date:today,category:'餐饮',note:'金额 25 元'})
  check('每月8号视频会员自动扣款25元','bill','视频会员',{date:'2027-01-08',amount:'25',category:'娱乐',repeat:'month'})
  check('明天交房租1200元','bill','交房租',{date:'2026-12-23',amount:'1200',category:'居家'})
})

test('明确发生过的消费仍归入实际收支，矛盾的未来实付不生成草稿', () => {
  check('买菜花了30元','out','买菜',{date:today,amount:'30',category:'餐饮'})
  check('今天下午三点买菜花了30元','out','买菜',{date:today,time:'15:00',amount:'30',category:'餐饮'})
  check('昨天会员续费花了25元','out','会员续费',{date:'2026-12-21',amount:'25',category:'娱乐'})
  check('昨天网费已扣款20元','out','网费已扣款',{date:'2026-12-21',amount:'20',category:'居家'})
  check('花了18元','out','其他支出',{date:today,amount:'18'})
  assert.equal(draft('明天已支付房租30元'),null)
})

test('晚上十二点按次日零点排期，保留分钟并跨月和跨年', () => {
  check('今晚十二点提醒我交作业','task','交作业',{date:'2026-12-23',time:'00:00'})
  check('明天晚上12点半取快递','task','取快递',{date:'2026-12-24',time:'00:30'})
  check('明天中午12点取快递','task','取快递',{date:'2026-12-23',time:'12:00'})
  check('明天凌晨12点取快递','task','取快递',{date:'2026-12-23',time:'00:00'})
  assert.equal(parse('今晚12:15交作业','2026-12-31').date,'2027-01-01')
  assert.equal(parse('今晚十二点跑步','2028-02-28').date,'2028-02-29')
  assert.equal(parse('今晚十二点跑步','9999-12-31'),null)
})
