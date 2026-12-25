'use strict'

const units = ['件','个','包','片','次','克','千克','毫升','升','米','厘米','张','卷','瓶']
// 规格保留三位小数。在同一量纲里，把各方案换算到相同的比较口径。
const scales = {
  '克': ['100克', 1], '千克': ['100克', 1000],
  '毫升': ['100毫升', 1], '升': ['100毫升', 1000],
  '厘米': ['米', 1], '米': ['米', 100]
}

function ensure(ok, message) {
  if (!ok) throw new Error(message)
}

function safe(n, field) {
  ensure(Number.isSafeInteger(n), field + '过大')
  return n
}

function blank(v) { return v == null || (typeof v === 'string' && !v.trim()) }

// 直接解析十进制字符串，避免 1.15 * 100 的浮点误差。
function number(value, places, label) {
  const s = typeof value === 'string' ? value.trim() : ''
  ensure(s, '请填写' + label)
  ensure(places ? /^(?:\d+|\d*\.\d+)$/.test(s) : /^\d+$/.test(s), label + (places ? '格式有误' : '须为正整数'))
  const [major, minor = ''] = s.split('.')
  if (places === 2) ensure(major.length <= 8, label + '最多8位整数')
  ensure(minor.length <= places, label + '最多' + places + '位小数')
  const n = safe(Number(major + (minor + '000').slice(0, places)), label)
  if (places !== 2) ensure(n > 0, label + '须大于零')
  return n
}

function money(cents) {
  const fraction = cents % 100
  return '¥' + ((cents - fraction) / 100) + '.' + ('0' + fraction).slice(-2)
}

function average(cents, count) {
  if (cents > 0 && cents < count) return '低于¥0.01'
  const rem = cents % count
  const rounded = (cents - rem) / count + (rem >= count - rem ? 1 : 0)
  return (rem ? '约' : '') + money(rounded)
}

// 比较 a/b 和 c/d。用余数继续比较，避免大额多件商品交叉相乘溢出。
function compareRatio(a, b, c, d) {
  const r = a % b, s = c % d
  const diff = (a - r) / b - (c - s) / d
  if (diff) return diff
  if (!r || !s) return r - s
  return -compareRatio(b, r, d, s)
}

function quote(offer, uses, limit) {
  ensure(offer && typeof offer.name === 'string' && offer.name.trim(), '请填写商品名称')
  const { name, unit = '件', qty = '1', size = '1' } = offer
  ensure(units.includes(unit), '请选择规格单位')
  const price = number(offer.price, 2, '标价')
  const count = number(qty, 0, '份数')
  const [base, factor] = scales[unit] || [unit, 1]
  const volume = safe(number(size, 3, '每份规格') * factor * count, '总规格')
  const fee = (value, field) => blank(value) ? 0 : number(value, 2, field)
  const shipping = fee(offer.shipping, '运费')
  const discount = fee(offer.discount, '额外优惠')
  const threshold = fee(offer.threshold, '满减门槛')
  const cut = fee(offer.cut, '满减金额')
  ensure(Boolean(threshold) === Boolean(cut), '请补全满减门槛和减额')
  ensure(cut <= threshold, '减额不能超过门槛')
  const subtotal = safe(price * count, '商品小计')
  const applied = subtotal >= threshold ? cut : 0
  ensure(discount <= subtotal - applied, '优惠合计超过商品小计')
  const total = safe(subtotal - applied - discount + shipping, '到手价')
  // 保证比价结果可直接转入生活管家的记账表单。
  ensure(total < 10000000000, '到手价最多8位整数')
  const basis = scales[unit] ? 100000 : 1000
  const unitText = average(safe(total * basis, '到手价'), volume) + ' / ' + base
  let formula = money(price) + ' × ' + count
  if (applied) formula += ' − 满减' + money(applied)
  if (discount) formula += ' − 优惠' + money(discount)
  if (shipping) formula += ' + 运费' + money(shipping)
  formula += ' = ' + money(total)
  let note = ''
  if (threshold) {
    const rule = '满' + money(threshold) + '减' + money(cut)
    note = applied ? rule + '，已抵扣一次' : rule + '，小计还差' + money(threshold - subtotal) + '，未抵扣'
  }
  const usageText = uses ? '预计用' + uses + '次，' + average(total, uses) + ' / 次' : ''
  return {
    base, volume,
    row: {name: name.trim(), total, unitText, formula, note, usageText, within: limit === null || total <= limit}
  }
}

function analyze(form, availableCents = null) {
  ensure(form && Array.isArray(form.offers) && form.offers.length >= 1 && form.offers.length <= 4, '请填写 1 至 4 个方案')
  ensure(availableCents === null || Number.isSafeInteger(availableCents), '本月可用额异常')
  const {need = '需要', hasAlternative = false} = form
  ensure(['想要','需要','急用'].includes(need), '请选择购买需求')
  ensure(typeof hasAlternative === 'boolean', '请确认是否有替代品')
  const budget = blank(form.budget) ? null : number(form.budget, 2, '本次预算')
  const uses = blank(form.uses) ? null : number(form.uses, 0, '使用次数')
  const limit = availableCents === null ? budget : budget === null ? availableCents : Math.min(budget, availableCents)
  const offers = Array.from(form.offers, (offer, i) => {
    try { return quote(offer, uses, limit) }
    catch (err) { throw new Error('方案' + (i + 1) + ' ' + err.message) }
  })
  const rows = offers.map(o => o.row)
  const comparable = offers.every(o => o.base === offers[0].base)
  const cheapest = rows.reduce((i, r, j) => r.total < rows[i].total ? j : i, 0)
  const eligible = rows.map((r,i) => i).filter(i => rows[i].within)
  const byUnit = (i,j) => compareRatio(rows[i].total, offers[i].volume, rows[j].total, offers[j].volume)
  if (comparable) eligible.sort((i,j) => byUnit(i,j) || rows[i].total - rows[j].total || i - j)
  const best = comparable && eligible.length ? eligible[0] : -1
  const chosen = best === -1 ? cheapest : best
  const item = rows[chosen]
  const label = i => '方案' + (i + 1) + '「' + rows[i].name + '」'
  const reasons = []
  let headline
  const tied = best >= 0 && eligible.length > 1 && byUnit(best,eligible[1]) === 0
  const close = best >= 0 && eligible.length > 1 && !tied &&
    rows[eligible[1]].unitText.replace('约','') === item.unitText.replace('约','')
  const wait = !eligible.length || !comparable || need === '想要' || (hasAlternative && need !== '急用')
  if (!eligible.length) headline = '超出可用预算，建议暂缓'
  else if (hasAlternative && need !== '急用') headline = '先试试现有替代品'
  else if (need === '想要') headline = '先放一天，再决定'
  else if (!comparable) headline = '先统一规格，再比较'
  else if (rows.length === 1) headline = limit === null ? '先核对能否负担' : '预算内，可以按需购买'
  else if (tied && item.total === rows[eligible[1]].total) headline = '有同价方案，再看实际需求'
  else if (close) headline = '单位成本接近，按需选量'
  else headline = '优先考虑方案' + (best + 1)

  if (hasAlternative) reasons.push(need === '急用' ? '急用时，先确认已有物品能否及时替代。' : '已有替代品，确认它满足不了需求再买。')
  if (need === '想要') reasons.push('这次是想要，建议等明天仍然想买时再看预算。')
  if (!comparable) {
    reasons.push('规格单位无法换算。' + label(cheapest) + '到手总价最低，不能据此判断单位成本。')
  } else if (!eligible.length) {
    reasons.push(label(cheapest) + '到手' + money(item.total) + (limit >= 0 ? '，仍超出' + money(item.total - limit) : '') + '。')
  } else if (rows.length > 1) {
    if (eligible.length === 1) reasons.push('仅' + label(best) + '在预算内。')
    else if (tied) reasons.push(label(best) + '和' + label(eligible[1]) + '单位成本相同，优先少付或按需选量。')
    else if (close) reasons.push('按未取整的单价算，' + label(best) + '每' + offers[best].base + '比' + label(eligible[1]) + '低不到一分钱。')
    else reasons.push(label(best) + (eligible.length < rows.length ? '在预算内' : '') + '单位成本最低，' + item.unitText + '。')
    if (item.total > rows[cheapest].total) {
      // 同量纲、总价更高但单价更低。按低总价方案全部用完算，比较实际消耗的单位成本。
      const ratio = (item.total / rows[cheapest].total) * (offers[cheapest].volume / offers[best].volume)
      const pct = Math.round(ratio * 1000) / 10
      const threshold = pct >= 100 ? '几乎全部' : pct < 0.1 ? '不到 0.1%' : '约 ' + pct + '%'
      reasons.push('选它要比' + label(cheapest) + '多付' + money(item.total - rows[cheapest].total) + '。假设方案' + (cheapest+1) + '能全部用完，方案' + (best+1) + '要用掉' + threshold + '，实际单位成本才持平。')
    }
  }
  if (budget !== null) reasons.push('本次预算' + money(budget) + (item.total > budget ? '，到手价已超出。' : '。'))
  if (availableCents !== null) {
    if (availableCents < 0) reasons.push('计入待缴账单后，本月预算已超出' + money(-availableCents) + '。')
    else reasons.push('本月可用' + money(availableCents) + (item.total <= availableCents
      ? '，买入' + label(chosen) + '后还剩' + money(availableCents - item.total) + '。'
      : '，不足以支付' + label(chosen) + '。'))
  }
  if (limit === null) reasons.push('未设置预算，无法评估这笔支出是否影响本月开销。')
  if (uses) reasons.push(label(chosen) + item.usageText + (item.total && uses > 1 ? '，用得越少，每次成本越高。' : '。'))
  return {rows, comparable, best, cheapest, headline, reasons, wait, limit}
}

module.exports = {units, analyze}
