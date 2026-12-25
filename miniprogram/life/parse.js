'use strict'

// Only draft a single item. Keep amounts as strings for the confirmation form.
const DAY = 86400000
const pad = n => ('0' + n).slice(-2)
const key = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate())
const digit = c => '零一二三四五六七八九'.indexOf(c)
const edge = /^[\s，,。；;：:、]+|[\s，,。；;：:、]+$/g
const trim = s => s.replace(edge, '')

function number(s) {
  if (/^\d+$/.test(s)) return Number(s)
  s = s.replace(/两/g, '二').replace(/〇/g, '零')
  if (/^[零一二三四五六七八九]+$/.test(s)) return Number(s.split('').map(digit).join(''))
  const m = /^(?:([一二三四五六七八九])千)?(?:零?([一二三四五六七八九])百)?(?:零?([一二三四五六七八九]?)十)?零?([一二三四五六七八九])?$/.exec(s)
  if (!m) return NaN
  return 1000 * digit(m[1] || '零') + 100 * digit(m[2] || '零')
    + (m[3] == null ? 0 : 10 * digit(m[3] || '一')) + digit(m[4] || '零')
}

function calendar(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d))
  return y >= 1900 && y <= 9999 && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt : null
}

// All date calculations operate on the caller's local calendar date, without timezone conversion.
function datePart(s, now) {
  const year = now.getUTCFullYear(), month = now.getUTCMonth() + 1
  let repeat = 'none', explicit = false, when = () => ''
  const series = /每(?:个)?(天|日|周|星期|礼拜|月|年)/.exec(s)
  if (series) {
    repeat = ({天:'day', 日:'day', 周:'week', 星期:'week', 礼拜:'week', 月:'month', 年:'year'})[series[1]]
    const hasWeekday = repeat === 'week' && /^[一二三四五六日天1-7]/.test(s.slice(series.index + series[0].length))
    s = s.replace(series[0], hasWeekday ? '周' : ' ')
    when = () => repeat === 'day' ? key(now) : ''
  }
  const offset = days => () => {
    const dt = new Date(now.getTime() + days * DAY)
    return dt.getUTCFullYear() >= 1900 && dt.getUTCFullYear() <= 9999 ? key(dt) : null
  }
  const absolute = /(?:(\d{4})[年/-])?(\d{1,2})[月/-](\d{1,2})(?![\d元块件份瓶包盒个克])(?:日|号)?/.exec(s)
  const byDay = /(上月|上个月|本月|这个月|下月|下个月)?([零一二两三四五六七八九十\d]{1,3})[号日](?!期|线|楼|柜|车|口)/.exec(s)
  const weekday = /(下下|上|本|这|下)?(?:星期|周|礼拜)([一二三四五六日天1-7])/.exec(s)
  const relative = /(大后天|前天|昨天|昨日|今天|今日|明天|明日|后天)/.exec(s)
  const delay = /(?:还剩|还有|剩余|再过|剩)([零一二两三四五六七八九十百\d]{1,4})天后?|([零一二两三四五六七八九十百\d]{1,4})天(?:以后|后)/.exec(s)
  const match = absolute || weekday || relative || delay || byDay
  if (match) {
    explicit = true
    s = s.replace(match[0], ' ')
    if (absolute) {
      const [,y,m,d] = absolute
      when = future => {
        if (y) return calendar(+y,+m,+d) ? key(calendar(+y,+m,+d)) : null
        for (let i = 0; i <= 8; i++) {
          const dt = calendar(year + (future ? i : -i),+m,+d)
          if (dt && (future ? dt >= now : dt <= now)) return key(dt)
        }
        return null
      }
    } else if (weekday) {
      const target = /[1-7]/.test(weekday[2]) ? +weekday[2] - 1 : '一二三四五六日'.indexOf(weekday[2].replace('天','日'))
      const diff = target - (now.getUTCDay() + 6) % 7
      when = future => {
        const weeks = weekday[1] ? ({上:-1,本:0,这:0,下:1,下下:2})[weekday[1]] : future ? (diff < 0 ? 1 : 0) : (diff > 0 ? -1 : 0)
        return offset(weeks * 7 + diff)()
      }
    } else if (relative) {
      when = offset(({前天:-2,昨天:-1,昨日:-1,今天:0,今日:0,明天:1,明日:1,后天:2,大后天:3})[relative[0]])
    } else if (delay) {
      const days = number(delay[1] || delay[2])
      if (!Number.isInteger(days)) return null
      when = offset(days)
    } else {
      const d = number(byDay[2])
      when = future => {
        const fixed = byDay[1] && ({上月:-1,上个月:-1,本月:0,这个月:0,下月:1,下个月:1})[byDay[1]]
        for (let i = 0; i <= 2; i++) {
          const md = new Date(Date.UTC(year,month-1+(fixed != null ? fixed : future ? i : -i),1))
          const dt = calendar(md.getUTCFullYear(),md.getUTCMonth()+1,d)
          if (dt && (fixed != null || (future ? dt >= now : dt <= now))) return key(dt)
          if (fixed != null) break
        }
        return null
      }
    }
  }
  return {s,repeat,explicit,when}
}

function timePart(s) {
  const m = /(凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)?\s*([零〇一二两三四五六七八九十\d]{1,3})(?::(\d{1,2})(?!\d)|[点时](半|三刻|一刻|[零〇一二两三四五六七八九十\d]{1,3}分?)?)/.exec(s)
  if (!m) return {s,time:''}
  let h = number(m[2])
  const value = m[3] || m[4] || '0'
  const min = ({半:30,一刻:15,三刻:45})[value] || number(value.replace('分',''))
  if (!Number.isInteger(h) || !Number.isInteger(min) || h > 23 || min > 59) return null
  const nextDay = /晚上|夜里/.test(m[1]) && (h === 12 || h === 0)
  if (nextDay) h = 0
  else if (/下午|晚上|傍晚|夜里/.test(m[1]) && h < 12) h += 12
  if (m[1] === '中午' && h <= 4) h += 12
  if (/凌晨|上午/.test(m[1]) && h === 12) h = 0
  return {s:s.replace(m[0],' '),time:pad(h)+':'+pad(min),nextDay}
}

const expenses = [
  ['交通',/打车|出租车|公交|加油|高铁|火车|地铁|骑车|单车|车费|机票|停车|滴滴/],
  ['餐饮',/餐|小吃|午饭|中饭|晚饭|早饭|夜宵|宵夜|外卖|食堂|吃饭|奶茶|咖啡|水果|牛奶|买菜|饮料|面包|零食/],
  ['居家',/水费|电费|燃气|房租|物业|网费|话费|水电|日用|宽带|月租/],
  ['学习',/学费|课程|书费|教材|买书|文具|培训|考试|打印/],
  ['娱乐',/会员|视频|电影|游戏|音乐|演出|门票|健身/],
  ['医疗',/医药|医院|看病|挂号|买药|体检/],
  ['购物',/买|购物|超市|快递费|淘宝|衣服|手机|鞋子|京东|耳机/]
]
const incomes = [['退款',/退款|退回/],['兼职',/兼职|家教/],['工资',/工资|薪水|薪酬|奖金/]]
const money = /(?:[¥￥]\s*)?(\d+(?:\.\d+)?|[零一二两三四五六七八九十百千]+)\s*(?:元钱?|块钱|块(?![\u3400-\u9fff\d]))|[¥￥]\s*(\d+(?:\.\d+)?)/g
const payment = /花了?|付了?|支出|消费|支付|花费|付款|记账|记一笔|扣款|总共|一共/
const chores = /提醒|待办|取快递|跑步|开会|打卡|上课|出发|复习|交作业|取件|洗衣服|买菜|还书/

function parse(text,today) {
  if (typeof text !== 'string' || !text.trim() || text.length > 240 || typeof today !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(today)) return null
  const now = calendar(...today.split('-').map(Number))
  if (!now) return null
  let s = text.trim().replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/：/g,':').replace(/．/g,'.')
  const notes = /(?:备注|附注)\s*:?\s*(.*)$/.exec(s)
  if (notes) s = s.slice(0,notes.index)
  s = s.replace(/([昨今明])([早晚])/g,(_,d,t)=>d+'天'+(t==='早'?'早上':'晚上'))
    .replace(/每([早晚])/g,(_,t)=>'每天'+(t==='早'?'早上':'晚上')).replace(/每周周/,'每周')
  const d = datePart(s,now)
  if (!d) return null
  const t = timePart(d.s)
  if (!t) return null
  s = trim(t.s)
  const buy = /想买|想入手|打算买|准备买|值不值|比价|要不要买|预算|选购/.test(s)
  const paid = /已付|已支付|已交|已缴|已扣|付了|交了|缴了|买了|扣了|扣款了|支出|实付|花了|花费了/.test(s)
  const income = /收到|收款|入账|收入|到账|工资|薪水|兼职|退款|赚了|奖金/.test(s)
  const expiry = /到期|过期|保质期|有效期|失效|临期/.test(s)
  const recurring = d.repeat !== 'none'
  const ledgerDate = d.when(false)
  const future = ledgerDate > today || t.nextDay && (!ledgerDate || ledgerDate === today)
  const bill = !paid && (/账单|订阅|续费|缴费|交费|还款|交房租|还信用卡/.test(s) ||
    /扣款|扣费/.test(s) && (recurring || future) ||
    /会员|网费|房租|话费|月租|水电|电费|水费|宽带|物业|月供|燃气/.test(s) && (recurring || expiry || d.explicit || /缴|要交/.test(s)))
  const cat = (income ? incomes : expenses).find(row=>row[1].test(s))
  const task = recurring || d.explicit || t.time || chores.test(s)
  // Bare trailing numbers are money only with an expense cue. Leave model
  // numbers and counts in the item title, e.g. 想买 iPhone 16、取快递 1234.
  if (/[-负]\s*[¥￥]?\s*\d|[.]\d+[.]\d+|[元块]\d|[¥￥]?\d+万[元块]/.test(s)) return null
  const matches = s.match(money) || []
  if (matches.length > 1) return null
  const m = money.exec(s)
  money.lastIndex = 0
  const bare = !m && !expiry && !/(?:取件|取快递|订单号|尾号|跑步|开会|打卡|数量|型号|[xX×*]\s*\d+$)/.test(s) &&
    (buy ? /预算/.test(s) : income || bill || payment.test(s) || (cat && cat[0] !== '购物' && !/[A-Za-z]\s*\d+$/.test(s))) &&
    /(\d+(?:\.\d+)?)\s*$/.exec(s)
  const hit = m || bare
  let amount = ''
  if (hit) {
    const raw = hit[1] || hit[2]
    if (/[.\d]$|\d[,，]$/.test(s.slice(0,hit.index)) || !/^\d+(?:\.\d{1,2})?$|^[零一二两三四五六七八九十百千]+$/.test(raw)) return null
    const val = /^\d/.test(raw) ? Number(raw) : number(raw)
    if (!(val > 0 && val < 100000000)) return null
    amount = String(val)
    s = trim(s.replace(hit[0],' '))
  }
  let kind
  // 已付金额才进账本。未来安排和周期待办把金额留在备注，不预扣预算。
  const scheduled = !paid && (recurring || /提醒|待办|记得/.test(s) || future)
  if (buy) kind = 'buy'
  else if (bill) kind = 'bill'
  else if (expiry) kind = 'expiry'
  else if (scheduled) kind = 'task'
  else if (amount) kind = income ? 'in' : 'out'
  else if (task) kind = 'task'
  else return null
  const ledger = kind === 'out' || kind === 'in'
  let date = ledger ? ledgerDate : d.when(true)
  if (date === null) return null
  if (t.nextDay) {
    const base = date ? calendar(...date.split('-').map(Number)) : now
    const next = new Date(base.getTime() + DAY)
    if (next.getUTCFullYear() > 9999) return null
    date = key(next)
  }
  if (ledger && date > today) return null
  let note = notes ? notes[1].trim() : ''
  if (kind === 'task' && amount) {
    note = '金额 ' + amount + ' 元' + (note ? '，' + note : '')
    amount = ''
  }
  s = trim(s.replace(/^(?:请|帮我|提醒我|记得|记一下|记一笔|记账|设置|待办|我)+\s*/,''))
  if (kind === 'buy') s = s.replace(/(?:想入手|想买|打算买|准备买|要不要买|比价|选购|值不值得买|值不值|预算(?:是|为)?|买入)/g,' ')
  if (kind === 'out') s = s.replace(/^(?:花了|付了|支付了?|支出|消费|买了|已付|已交|已缴|交了|缴了|为了?)\s*/,'')
  if (kind === 'in') s = s.replace(/^(?:收到(?:了)?|收款|入账|收入|到账|赚了)\s*/,'')
  if (kind === 'expiry' || kind === 'bill') s = s.replace(/(?:保质期|有效期|即将|过期|到期|失效|临期|账单|自动续费|自动扣款|自动扣费|续费)/g,' ')
  const title = trim(s.replace(/(?:花了?|花费|付了?|支付了?|合计|共计|总共|一共|共|收入|到账|支出|消费|预算)[\s，,。；;：:、]*$/,'').replace(/\s+/g,' ')) ||
    (kind === 'out' && paid ? '其他支出' : '')
  if (!title || !/[\u3400-\u9fffA-Za-z]/.test(title)) return null
  return {kind,title,amount,date:date || (ledger?today:''),time:t.time,
    category:cat?cat[0]:'其他',repeat:d.repeat,note}
}

module.exports={parse}
