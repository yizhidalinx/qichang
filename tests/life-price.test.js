'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {units, analyze} = require('../miniprogram/life/price')

const offer = (price, size = '1', unit = '件', name = '商品') => ({name, price, size, unit})
const small = offer('12.50', '500', '克', '小袋')
const large = offer('22', '1', '千克', '大袋')

test('消费决策按商品小计满减一次，再叠加额外优惠和整单运费', () => {
  const form = {offers:[
    {...offer('39.90'), qty:'3', shipping:'3', threshold:'110', cut:'10', discount:'15'},
    {...offer('1.15'), qty:'3', threshold:'1', cut:'0.05'},
    {...offer('9.99'), shipping:'2', threshold:'10', cut:'1'}
  ]}
  const [a,b,c] = analyze(form).rows
  assert.equal(a.total, 9770)
  assert.equal(a.formula, '¥39.90 × 3 − 满减¥10.00 − 优惠¥15.00 + 运费¥3.00 = ¥97.70')
  assert.equal(b.total, 340)
  assert.match(b.note, /一次/)
  assert.equal(c.total, 1199)
  assert.match(c.note, /还差¥0.01，未抵扣/)
})

test('区分单位成本和到手总价，明确多付多少，不虚构节省金额', () => {
  const result = analyze({offers:[small, large]})
  assert.equal(result.comparable, true)
  assert.equal(result.best, 1)
  assert.equal(result.cheapest, 0)
  assert.equal(result.limit, null)
  assert.deepEqual(result.rows.map(r => r.unitText), ['¥2.50 / 100克','¥2.20 / 100克'])
  assert.match(result.reasons.join(''), /多付¥9.50/)
  assert.match(result.reasons.join(''), /约 88%/)
  assert.doesNotMatch(result.reasons.join(''), /节省/)
})

test('按总规格比较多份商品，统一升毫升、米厘米，单位成本相同优先总价低', () => {
  const drink = analyze({offers:[{...offer('2', '250', '毫升'), qty:'3'}, offer('4', '0.5', '升')]})
  assert.equal(drink.best, 1)
  assert.equal(drink.rows[0].unitText, '¥0.80 / 100毫升')
  assert.match(drink.reasons.join(''), /单位成本相同/)
  const fabric = analyze({offers:[offer('7', '1.25', '米'), offer('3', '50', '厘米')]})
  assert.equal(fabric.best, 0)
  assert.deepEqual(fabric.rows.map(r => r.unitText), ['¥5.60 / 米','¥6.00 / 米'])
  assert.equal(analyze({offers:[small, small]}).best, 0)
})

test('不跨量纲或假定包装换算，四个方案也保留总价排序', () => {
  assert.deepEqual(units, ['件','个','包','片','次','克','千克','毫升','升','米','厘米','张','卷','瓶'])
  for (const offers of [[small, offer('2','500','毫升')], [small, offer('8','1','包'), large, offer('12','1','瓶')], [offer('4','1','件'),offer('3','1','个')]]) {
    const result = analyze({offers})
    assert.equal(result.comparable, false)
    assert.equal(result.best, -1)
    assert.equal(result.cheapest, 1)
    assert.equal(result.wait, true)
  }
})

test('同时考虑本次预算和可用额，优先预算内方案，零与负余额独立处理', () => {
  const offers = [small, large]
  for (const [budget, available, limit] of [['25',1250,1250],['13.50',2300,1350],['12.5',null,1250],['',2000,2000]]) {
    const r = analyze({offers, budget}, available)
    assert.equal(r.limit, limit)
    assert.equal(r.best, 0)
    assert.deepEqual(r.rows.map(row=>row.within), [true,false])
  }
  const over = analyze({offers, budget:'0', need:'急用'})
  assert.equal(over.best, -1)
  assert.equal(over.wait, true)
  const debt = analyze({offers}, -55)
  assert.equal(debt.limit, -55)
  assert.equal(debt.best, -1)
  assert.match(debt.reasons.join(''), /超出¥0.55/)
  const free = analyze({budget:'0', offers:[{...small, threshold:'12.5', cut:'10', discount:'2.50'}]})
  assert.equal(free.rows[0].total, 0)
  assert.equal(free.best, 0)
})

test('结合需求、替代品和预计次数给出建议，零与低于一分的单次成本可辨别', () => {
  const form = {offers:[{name:' 课程卡 ',price:'10'}], budget:'10', uses:'3'}
  const r = analyze(form,1200)
  assert.equal(r.wait, false)
  assert.equal(r.rows[0].name,'课程卡')
  assert.equal(r.rows[0].usageText, '预计用3次，约¥3.33 / 次')
  assert.match(r.reasons.join(''), /还剩¥2.00/)
  assert.equal(analyze({...form, need:'想要'}).wait, true)
  assert.equal(analyze({...form, hasAlternative:true}).wait, true)
  assert.equal(analyze({...form, need:'急用', hasAlternative:true}).wait, false)
  assert.match(analyze({offers:[offer('0.01')], uses:'2'}).rows[0].usageText, /低于¥0.01/)
  assert.match(analyze({offers:[offer('0')], uses:'2'}).rows[0].usageText, /¥0.00/)
})

test('单位成本显示值相同仍按真实比值比较，大数交叉乘积相差1也能判断', () => {
  const a = offer('99999999.98','9999999.997')
  const b = offer('99999999.99','9999999.998')
  // n / (n - 1) > (n + 1) / n
  const r = analyze({offers:[a,b]})
  assert.equal(r.rows[0].unitText, r.rows[1].unitText)
  assert.equal(r.best, 1)
  assert.equal(r.cheapest, 0)
  assert.match(r.headline, /接近/)
  assert.match(r.reasons.join(''), /不到一分钱/)
  assert.equal(analyze({offers:[offer('1','0.001','千克')]}).rows[0].unitText,'¥100.00 / 100克')
})

test('拒绝不完整或过高的优惠，并指明具体方案', () => {
  for (const fields of [{cut:'3'}, {threshold:'3'}, {threshold:'3',cut:'4'}, {discount:'12.51',shipping:'20'}, {threshold:'10',cut:'5',discount:'8'}]) {
    assert.throws(() => analyze({offers:[large, {...small,...fields}]}), /方案2/)
  }
})

test('缺项、负数、精度超限、超大值和错误格式不会静默进入计算', () => {
  for (const fields of [{name:' '}, {price:''}, {qty:''}, {qty:'0'}, {qty:'1.1'}, {size:'0'}, {size:'1.0001'}, {price:'9.999'}, {shipping:'-1'}, {discount:'1e2'}, {unit:'盒'}, {price:'99999999',qty:'2'}, {size:'99999999999999'}, {qty:'999999999999999999999'}]) {
    assert.throws(() => analyze({offers:[{...small,...fields}]}), /方案1/)
  }
  for (const fields of [{offers:[]}, {offers:Array(5).fill(small)}, {need:'非常'}, {budget:'-1'}, {uses:'0'}, {uses:'1.2'}]) {
    assert.throws(() => analyze({offers:[small], ...fields}))
  }
  assert.throws(() => analyze({offers:[small]}, 95.5), /可用额/)
})
