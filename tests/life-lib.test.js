'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const life = require('../miniprogram/life/lib')

const TODAY = '2024-02-29'
const MONTH = '2024-02'
const KEY = 'qc:life:v1'
const bill = {kind:'bill', title:'会员续费', date:TODAY, amount:'20', category:'娱乐'}
const task = {kind:'task', title:'取快递', date:TODAY}
const entry = {kind:'out', title:'会员续费', date:TODAY, amount:'20', category:'娱乐'}
const compare = {title:'选书', offers:[{name:'简装',price:'28'}, {name:'套装',price:'30',qty:'2',discount:'5',shipping:'2'}]}
const source = row => ({type:row.kind === 'bill' ? 'bill' : 'plan', id:row.id, rev:row.rev})

// 把设备时间固定在本地闰日正午，避免跨月用例依赖运行时的时区或真实日期。
function fixture(t, data = '') {
  const Clock = global.Date
  const oldWx = global.wx
  const now = new Clock(2024,1,29,12,0,0).getTime()
  global.Date = class extends Clock {
    constructor(...args) { super(...(args.length ? args : [now])) }
    static now() { return now }
  }
  let writes = 0
  global.wx = {
    getStorageSync(key) {
      assert.equal(key, KEY)
      return data
    },
    setStorageSync(key, value) {
      assert.equal(key, KEY)
      data = JSON.parse(JSON.stringify(value))
      writes++
    }
  }
  t.after(() => {
    global.Date = Clock
    if (oldWx === undefined) delete global.wx
    else global.wx = oldWx
  })
  function reject(action, reason) {
    const before = JSON.stringify(data), count = writes
    assert.throws(action, reason)
    assert.equal(writes, count)
    assert.equal(JSON.stringify(data), before)
  }
  return {reject, writes:() => writes}
}

test('生活数据首开为空，读出的对象相互隔离，隐藏金额开关可持久化', t => {
  const {writes} = fixture(t)
  assert.equal(life.today(), TODAY)
  assert.equal(life.month(), MONTH)
  assert.deepEqual(life.upcoming(), [])
  assert.equal(life.stats().available, null)
  assert.equal(writes(), 0)
  assert.equal(life.toggleHidden(), true)
  const snapshot = life.read()
  snapshot.hidden = false
  snapshot.items.push(task)
  assert.equal(life.read().hidden, true)
  assert.deepEqual(life.read().items, [])
  assert.equal(life.toggleHidden(), false)
})

test('未知存储版本会阻止覆盖，保留原记录', t => {
  const {reject} = fixture(t, {version:9, entries:[entry]})
  reject(() => life.saveItem(task), /数据格式/)
  reject(() => life.setBudget(MONTH, '100'), /数据格式/)
})

test('金额用整数分计算，拒绝小于一分、非十进制和超限输入', () => {
  assert.equal(life.cents(' 1.15 '), 115)
  assert.equal(life.cents('0.1') + life.cents('0.20'), 30)
  assert.equal(life.cents('99999999.99'), 9999999999)
  assert.equal(life.money(-1), '-¥0.01')
  assert.equal(life.yuan(105), '1.05')
  assert.equal(life.cents('0', true), 0)
  for (const raw of ['',null,'0','0.00','-1','0.005','1e2','100000000','NaN']) {
    assert.throws(() => life.cents(raw), /金额/)
  }
})

test('无预算、零预算和清空预算可区分，不把收入直接算成消费额度', t => {
  const {reject} = fixture(t)
  life.saveEntry({...entry,kind:'in',category:'兼职',title:'翻译',amount:'90'})
  life.saveEntry({...entry,date:'2024-01-31',amount:'300'})
  life.saveEntry({...entry,date:'2024-02-01',amount:'10',category:'交通'})
  life.saveEntry(entry)
  assert.equal(life.stats().available, null)
  life.setBudget(MONTH, '0')
  const sum = life.stats()
  assert.deepEqual([sum.budget,sum.spent,sum.income,sum.balanceText,sum.available,sum.pct], [0,3000,9000,'¥60.00',-3000,100])
  assert.deepEqual(sum.breakdown.map(r => [r.name,r.value,r.pct]), [['娱乐','¥20.00',66.7],['交通','¥10.00',33.3]])
  assert.equal(sum.entries[sum.entries.length-1].date, '2024-02-01')
  life.setBudget(MONTH, '50')
  assert.equal(life.stats().available, 2000)
  assert.equal(life.stats(life.read(),'2024-01').spent, 30000)
  life.setBudget(MONTH, '')
  assert.equal(life.stats().budget, null)
  reject(() => life.setBudget('2024-13','100'), /日期/)
  reject(() => life.setBudget(MONTH,'-20'), /金额/)
})

test('账单预留含本月欠款和所有重复次数，查下月时只算下月，历史月不追溯', t => {
  fixture(t)
  life.setBudget(MONTH,'300')
  life.saveItem({...bill,date:'2024-01-31',repeat:'month'})
  life.saveItem({...bill,date:'2024-02-27',amount:'1',repeat:'day'})
  life.saveItem({...bill,date:'2024-02-01',amount:'2',repeat:'week'})
  life.saveItem({...bill,date:'2024-01-01',amount:'3'})
  life.saveItem({...bill,date:'2024-03-01',amount:'4'})
  life.saveItem({...bill,date:'2020-02-29',amount:'5',repeat:'year'})
  life.saveItem(task)
  const state = life.read()
  assert.equal(life.stats(state,'2024-01').reserved, 0)
  assert.equal(life.stats().reserved, (2*20 + 3*1 + 5*2 + 3 + 5*5)*100)
  assert.equal(life.stats().available, 21900)
  assert.equal(life.stats(state,'2024-03').reserved, (20 + 31*1 + 4*2 + 4)*100)
})

test('跨年区间与最后支持月份只计要求的时间段，日循环不因月份长度偏移', t => {
  fixture(t)
  const daily = {...bill,date:'2024-12-31',repeat:'day'}
  assert.equal(life.occurrences(daily,'2025-01',true),32)
  assert.equal(life.occurrences(daily,'2025-01',false),31)
  assert.equal(life.occurrences(daily,'2025-02',false),28)
  assert.equal(life.occurrences(daily,'9999-12',false),31)
})

test('每月 31 日经过大小月和闰年仍沿用原始日期，主动改日才切换锚点', t => {
  fixture(t)
  let item = life.saveItem({...task,date:'2024-01-31',repeat:'month'})
  for (const date of ['2024-02-29','2024-03-31','2024-04-30','2024-05-31']) {
    item = life.complete(item.id,item.rev)
    assert.equal(item.date, date)
    assert.equal(item.done, false)
  }
  item = life.saveItem({...item,date:'2024-05-13'})
  assert.equal(life.complete(item.id,item.rev).date, '2024-06-13')
  assert.equal(life.addMonths('2025-01-31',1), '2025-02-28')
  assert.equal(life.addDays('2024-12-31',1), '2025-01-01')
})

test('闰日年循环可恢复到 29 日，撤销只回退一期并拒绝重复操作', t => {
  const {reject} = fixture(t)
  let item = life.saveItem({...task,repeat:'year'})
  for (const date of ['2025-02-28','2026-02-28','2027-02-28','2028-02-29']) {
    item = life.complete(item.id,item.rev)
    assert.equal(item.date, date)
  }
  life.undo(item.id,item.rev)
  const restored = life.read().items[0]
  assert.equal(restored.date, '2027-02-28')
  reject(() => life.undo(item.id,item.rev), /已更新/)
  reject(() => life.undo(item.id,restored.rev), /付款记录|撤销/)
})

test('物品到期为一次性事件，可提前提示，完成隐藏且支持撤销', t => {
  const {reject} = fixture(t)
  const item = life.saveItem({...task,kind:'expiry',title:'牛奶',repeat:'month',lead:2,date:'2024-03-02'})
  assert.equal(item.repeat, 'none')
  const view = life.upcoming()[0]
  assert.deepEqual([view.days,view.late,view.attention], [2,false,true])
  const done = life.complete(item.id,item.rev)
  assert.equal(done.done,true)
  assert.deepEqual(life.upcoming(), [])
  reject(() => life.saveItem({...done,title:'更新'}), /修改/)
  life.undo(done.id,done.rev)
  assert.equal(life.upcoming()[0].id, item.id)
})

test('待办按日期与时间排序，当天有时间的事项只在过时后标逾期', t => {
  fixture(t)
  life.saveItem({...task,title:'下午',time:'15:00'})
  life.saveItem({...task,title:'昨天',date:'2024-02-28'})
  life.saveItem({...task,title:'上午',time:'09:00'})
  life.saveItem({...task,title:'全天'})
  assert.deepEqual(life.upcoming().map(r => [r.title,r.late]), [['昨天',true],['上午',true],['下午',false],['全天',false]])
})

test('账单仅可确认付款后入账，付款写入一次，实际支出替换当期预留', t => {
  const {reject,writes} = fixture(t)
  life.setBudget(MONTH,'100')
  const item = life.saveItem(bill)
  assert.equal(life.stats().available, 8000)
  reject(() => life.complete(item.id,item.rev), /账单/)
  const count = writes()
  const payment = life.saveEntry({...entry,amount:'18.80'},source(item))
  assert.equal(writes(), count+1)
  assert.equal(life.stats().available, 8120)
  assert.equal(life.stats().reserved, 0)
  const paid = life.read().items[0]
  assert.equal(paid.done, true)
  reject(() => life.saveEntry(entry,source(item)), /已更新/)
  reject(() => life.saveEntry(entry,source(paid)), /已处理/)
  reject(() => life.undo(paid.id,paid.rev), /付款记录/)
  reject(() => life.saveEntry({...payment,kind:'in',category:'退款',amount:'18'}), /支出/)
  const corrected = life.saveEntry({...payment,amount:'17.50'})
  assert.deepEqual(corrected.source, source(item))
  assert.equal(life.stats().available, 8250)
  reject(() => life.remove('entries',payment.id,payment.rev), /已更新/)
  life.remove('entries',corrected.id,corrected.rev)
  assert.equal(life.stats().available, 8000)
  assert.equal(life.upcoming()[0].id, item.id)
})

test('补交月账单逐期抵扣，删除更早的收支不回拨新一期，到最新一期才恢复待缴', t => {
  const {reject} = fixture(t)
  const jan = life.saveItem({...bill,date:'2024-01-31',repeat:'month'})
  assert.equal(life.stats().reserved, 4000)
  const e1 = life.saveEntry(entry,source(jan))
  const feb = life.read().items[0]
  assert.equal(feb.date, TODAY)
  assert.equal(life.stats().reserved, 2000)
  reject(() => life.saveEntry(entry,source(jan)), /已更新/)
  const e2 = life.saveEntry(entry,source(feb))
  assert.equal(life.read().items[0].date, '2024-03-31')
  life.remove('entries',e1.id,e1.rev)
  assert.equal(life.read().items[0].date, '2024-03-31')
  life.remove('entries',e2.id,e2.rev)
  assert.equal(life.read().items[0].date, TODAY)
  assert.equal(life.stats().spent, 0)
  assert.equal(life.stats().reserved, 2000)
})

test('仅编辑周期账单备注保留付款关联，删除该笔支出可以恢复原到期日', t => {
  fixture(t)
  const jan = life.saveItem({...bill,date:'2024-01-31',repeat:'month'})
  const paid = life.saveEntry(entry,source(jan))
  const feb = life.read().items[0]
  life.saveItem({...feb,amount:life.yuan(feb.amount),note:'已核对'})
  life.remove('entries',paid.id,paid.rev)
  assert.equal(life.read().items[0].date, jan.date)
  assert.equal(life.read().items[0].note, '已核对')
  assert.equal(life.stats().reserved, 4000)
})

test('用户已重新排期后，旧页面不能覆盖新设置，删除旧流水不会推翻新日期', t => {
  const {reject} = fixture(t)
  const first = life.saveItem({...bill,date:'2024-01-31',repeat:'month'})
  const receipt = life.saveEntry(entry,source(first))
  const due = life.read().items[0]
  const entered = {...due,amount:'20',date:'2024-03-10'}
  life.saveItem(entered)
  reject(() => life.saveItem(entered), /已更新/)
  reject(() => life.remove('items',due.id,due.rev), /已更新/)
  reject(() => life.saveEntry(entry,source(due)), /已更新/)
  life.remove('entries',receipt.id,receipt.rev)
  assert.equal(life.read().items[0].date, '2024-03-10')
  assert.equal(life.stats().reserved, 0)
})

test('保存比价计划保留所选到手价，跨月明日复盘可取消，单纯保存不占预算', t => {
  const {reject} = fixture(t)
  life.setBudget(MONTH,'80')
  const saved = life.savePlan(compare,null,null,1)
  assert.deepEqual([saved.selected,saved.total,saved.status], ['套装',5700,'saved'])
  assert.deepEqual(life.upcoming(), [])
  const wait = life.savePlan(compare,saved.id,saved.rev,0,'wait')
  assert.equal(wait.review, '2024-03-01')
  assert.deepEqual(life.upcoming().map(r => [r.kind,r.id,r.due]), [['wait',saved.id,'明天']])
  assert.deepEqual(life.upcoming(life.read(),false), [])
  assert.equal(life.stats().available, 8000)
  reject(() => life.savePlan(compare,saved.id,saved.rev,0), /已更新/)
  reject(() => life.savePlan(compare,wait.id,wait.rev,4), /选择/)
  reject(() => life.savePlan(compare,wait.id,wait.rev,0,'bought'), /状态/)
  const revised = life.savePlan(compare,wait.id,wait.rev,0)
  assert.deepEqual(life.upcoming(), [])
  life.remove('plans',revised.id,revised.rev)
  assert.deepEqual(life.read().plans, [])
})

test('购买已复盘计划按实付入账，阻止重复确认，删除实际支出解锁方案', t => {
  const {reject,writes} = fixture(t)
  const wait = life.savePlan(compare,null,null,1,'wait')
  const count = writes()
  const payment = life.saveEntry({...entry,category:'购物',title:'套装',amount:'56'},source(wait))
  assert.equal(writes(), count+1)
  const bought = life.read().plans[0]
  assert.deepEqual([bought.entryId,bought.status,bought.total,bought.review], [payment.id,'bought',5700,''])
  assert.deepEqual(life.upcoming(), [])
  assert.equal(life.stats().spent, 5600)
  reject(() => life.saveEntry(entry,source(wait)), /已更新/)
  reject(() => life.saveEntry(entry,source(bought)), /已经记账/)
  reject(() => life.savePlan(compare,bought.id,bought.rev,0), /已记账/)
  life.remove('entries',payment.id,payment.rev)
  const restored = life.read().plans[0]
  assert.deepEqual([restored.status,restored.entryId,restored.review], ['saved',undefined,''])
  assert.equal(life.stats().spent, 0)
  assert.deepEqual(life.upcoming(), [])
  assert.equal(life.savePlan(compare,restored.id,restored.rev,0).total, 2800)
})

test('删除计划和账单不会误删真实支出，历史支出仍可独立维护', t => {
  fixture(t)
  const p = life.savePlan(compare,null,null,0)
  const item = life.saveItem(bill)
  const a = life.saveEntry({...entry,title:'简装',amount:'28'},source(p))
  const b = life.saveEntry(entry,source(item))
  life.remove('plans',p.id,life.read().plans[0].rev)
  life.remove('items',item.id,life.read().items[0].rev)
  assert.equal(life.stats().spent, 4800)
  life.saveEntry({...a,amount:'27'})
  life.remove('entries',b.id,b.rev)
  assert.equal(life.stats().spent, 2700)
  assert.deepEqual(life.upcoming(), [])
})

test('无效日期、提前量、收支分类和错误来源均不产生脏数据', t => {
  const {reject} = fixture(t)
  const item = life.saveItem(task)
  for (const date of ['2023-02-29','2024-02-30','2024-2-1','2024-13-01','']) {
    reject(() => life.saveItem({...task,date}), /日期/)
  }
  for (const lead of [-1,1.5,366,'明天']) reject(() => life.saveItem({...task,lead}), /提前/)
  reject(() => life.saveItem({...task,time:'24:00'}), /时间/)
  reject(() => life.saveItem({...task,repeat:'other'}), /重复/)
  reject(() => life.saveItem({...task,title:'    '}), /名称/)
  reject(() => life.saveEntry({...entry,category:'工资'}), /分类/)
  reject(() => life.saveEntry({...entry,date:'2024-03-01'}), /今天/)
  reject(() => life.saveEntry(entry,{...source(item),type:'bill'}), /账单/)
  reject(() => life.saveEntry(entry,{type:'other'}), /来源/)
  reject(() => life.remove('budgets',MONTH,1), /类型/)
  reject(() => life.remove('items','no-such-id',1), /不存在/)
})

test('联动付款写入失败时，原有账单和流水一起保持不变，重试仅入账一次', t => {
  const {reject} = fixture(t)
  const item = life.saveItem(bill)
  const write = wx.setStorageSync
  wx.setStorageSync = () => { throw new Error('quota exceeded') }
  reject(() => life.saveEntry(entry,source(item)), /保存失败/)
  assert.equal(life.stats().spent, 0)
  assert.equal(life.stats().reserved, 2000)
  wx.setStorageSync = write
  life.saveEntry(entry,source(item))
  assert.equal(life.stats().spent, 2000)
  assert.equal(life.stats().reserved, 0)
  assert.equal(life.read().entries.length, 1)
})

test('速记草稿只传给对应页面一次，不暴露在导航参数中或直接写进账本', t => {
  const {writes} = fixture(t)
  const pages = global.getCurrentPages
  t.after(() => {
    if (pages === undefined) delete global.getCurrentPages
    else global.getCurrentPages = pages
  })
  const urls = []
  wx.navigateTo = ({url}) => urls.push(url)
  global.getCurrentPages = () => [{}]
  life.go('entry',{},entry)
  assert.equal(urls[0], '/life/entry/index')
  assert.deepEqual(life.consume('entry'), entry)
  assert.equal(life.consume('entry'), null)
  life.go('entry',{},entry)
  assert.equal(life.consume('item'), null)
  assert.equal(life.consume('entry'), null)
  assert.equal(writes(), 0)
})
