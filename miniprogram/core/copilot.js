'use strict'

// This planner has no device or network dependencies. Only the returned public
// references may accompany the question to a provider. Actions are page links.
const { places, routes } = require('./yanbian-lite')
const { pick } = require('./catalog')
const calendar = require('./campus-calendar')
const { analyze } = require('./life-price')
const DAY = 86400000
const link = (label, url) => ({ label, url })
const eventList = link('查看校园活动', '/pages/campus-events/index')
const schedule = link('查看课程与考试', '/pages/campus-schedule/index')
const routesList = link('挑选延边路线', '/travel/routes/index')
const verifiedId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,70}$/.test(id)
const list = value => Array.isArray(value) ? value : []
const trim = value => typeof value === 'string' ? value.trim() : ''
const unique = items => Array.from(new Set(items))
const when = ms => calendar.dateKey(ms) + ' ' + calendar.clock(ms)
const range = (a, b) => when(a) + ' 至 ' + (calendar.dateKey(a) === calendar.dateKey(b) ? calendar.clock(b) : when(b))

function result(steps, answer, sources, actions, draft) {
  const output = { steps, answer, sources: sources.slice(0, 6), actions, kind: draft ? 'draft' : 'ask' }
  if (draft) output.draft = draft
  return output
}
function source(id, title, text, url) {
  const row = { id, title: title.slice(0, 120), text: text.slice(0, 1200) }
  if (/^https?:\/\//.test(url)) row.url = url
  return row
}
function grams(str) {
  const chunks = str.toLowerCase().match(/[a-z0-9]+|[\u3400-\u9fff]+/g) || []
  const units = []
  for (const chunk of chunks) {
    if (/^[a-z0-9]/.test(chunk)) units.push(chunk)
    else for (let i = 0; i < chunk.length - 1; ++i) units.push(chunk.slice(i, i + 2))
  }
  return unique(units)
}
function hits(terms, text) {
  const target = text.toLowerCase()
  return terms.filter(s => target.includes(s)).length
}

function windowFor(q, now) {
  const day = calendar.dayStart(now)
  const week = calendar.weekStart(now)
  const evening = 18 * 3600000
  if (/今晚|今天晚上/.test(q)) return [day + evening, day + DAY]
  if (/明晚|明天晚上/.test(q)) return [day + DAY + evening, day + 2 * DAY]
  if (/今天|今日/.test(q)) return [day, day + DAY]
  if (/明天/.test(q)) return [day + DAY, day + 2 * DAY]
  if (/后天/.test(q)) return [day + 2 * DAY, day + 3 * DAY]
  const weekday = q.match(/([这本下]?)(?:周|星期)([一二三四五六日天])/)
  if (weekday) {
    const index = Math.min(6, '一二三四五六日天'.indexOf(weekday[2]))
    const start = week + (index + (weekday[1] === '下' ? 7 : 0)) * DAY
    return [start, start + DAY]
  }
  if (/下周末/.test(q)) return [week + 12 * DAY, week + 14 * DAY]
  if (/周末/.test(q)) return [week + 5 * DAY, week + 7 * DAY]
  if (/下周/.test(q)) return [week + 7 * DAY, week + 14 * DAY]
  if (/本周|这周/.test(q)) return [week, week + 7 * DAY]
  return null
}
function statusOf(e, now) {
  if (e.end <= now) return '活动已结束'
  if (e.closed || e.deadline <= now) return '报名已截止'
  if (e.joined >= e.capacity) return '名额已满'
  return ''
}
function conflictList(event, view, events, own) {
  const clashes = []
  for (const c of calendar.occurrences(view.schedules, event.start, event.end)) {
    clashes.push((c.kind === 'exam' ? '考试' : '课程') + '「' + c.title + '」 ' + when(c.start))
  }
  for (const s of own) {
    if (s.eventId === event.id) continue
    const other = events.find(e => e.id === s.eventId)
    if (other && event.start < other.end && event.end > other.start) {
      clashes.push((s.status === 'pending' ? '待审核活动' : '活动') + '「' + other.title + '」 ' + when(other.start))
    }
  }
  return clashes
}
function localCheck(event, view, events, own) {
  if (!view.me || view.me.status !== 'approved') return '完成校园认证后才能核对个人课表和报名。'
  if (!Array.isArray(view.schedules) || !Array.isArray(view.signups)) return '缺少课表或报名数据，请手动确认时间。'
  // Courses can repeat weekly or fortnightly. An event can span several days.
  if (event.end - event.start > 366 * DAY) return '活动跨度超过一年，请在课表中分段核对。'
  const clashes = conflictList(event, view, events, own)
  if (clashes.length) return '有时间冲突，与' + clashes.slice(0, 3).join('、') + (clashes.length > 3 ? '等 ' + clashes.length + ' 项' : '') + '重叠。'
  return view.schedules.length ? '与已同步的课表、考试和报名未发现冲突。' : '已同步的报名未发现冲突。课表为空，请另核对上课和考试时间。'
}
function activity(q, id, view, now) {
  if (!id && /图书(?!馆)|借阅|借书|还书|续借|取书/.test(q) && !/活动|报名/.test(q)) {
    const guide = '在图书借阅里选书，查看可借册数后预约。到取书地点后，在「我的借阅」出示本次取书码。借阅中若详情显示「续借」，可点按后确认。交回实物后，由管理方确认归还，再核对借阅状态。'
    const personal = /我的|我借|到期|还剩|库存|哪本|几本|几册/.test(q)
    return result(['查阅借还流程'], guide, personal ? [] : [source('help-loan', '齐场 · 校园借还流程', guide)],
      [link('查看图书借阅', '/pages/campus-books/index')])
  }
  if (!id && /^(?:请问)?(?:校园)?(?:活动)?(?:如何|怎么)(?:报名|签到|组队)(?:校园)?(?:活动|参加)?[啊呀呢吗？?。！!]*$/.test(q)) {
    const guide = '完成校园认证后，打开活动详情核对时间和地点，自己提交报名。需要审核的活动请等结果。可单独参加，也可创建队伍或凭口令加入，队员仍需各自报名。到场后从「我的报名」出示本场签到码，工作人员核销后查看签到状态。'
    return result(['查阅报名与签到流程'], guide, [source('help-join', '齐场 · 报名与签到', guide)], [eventList])
  }
  if (!id && /考试|课表|上课|课程/.test(q) && !/活动|报名|冲突|讲座|比赛|社团/.test(q)) {
    return result(['识别课表需求'], '课程与考试助手中可看本周课表、个人安排和考试倒计时。', [], [schedule])
  }
  const steps = ['检索校园活动']
  if (!view || !Array.isArray(view.events)) {
    return result(steps, '还没取得校园活动数据。请先打开校园活动，确认连接后再查询。', [], [eventList])
  }
  const events = view.events.filter(e => e && verifiedId(e.id) && trim(e.title) && trim(e.place) &&
    [e.start, e.end, e.deadline].every(t => Number.isSafeInteger(t) && calendar.dateKey(t)) && e.start < e.end)
  const previous = events.find(e => e.id === id)
  if (id && !previous) return result(steps, '这项活动不在当前可见列表中，请刷新后再试。', [], [eventList])
  const own = list(view.signups).filter(s => s && view.me && s.userId === view.me.id && ['approved', 'checked', 'pending'].includes(s.status))
  const mine = /我的报名|我已报|我报了|报名记录|我报名的/.test(q)
  const next = /下一?场|下期|下一个|下一?次/.test(q)
  const free = /不冲突|没冲突|没有冲突|无冲突|不撞|避开/.test(q)
  const ready = /可以报|能报|可报名|还有名额|邀请|宣传|招募/.test(q) || next || free
  const dates = windowFor(q, now)
  // Remove intent words before matching a topic. No fuzzy fallback to the
  // earliest event when the requested topic is absent or out of date.
  const terms = grams(q
    .replace(/[这本下]?(?:周|星期)[一二三四五六日天]|[这本下]?周末|这周|本周|下周|今日|今天|今晚|明天|明晚|后天|晚上|最近|近期|现在|当前|还有|下一?场|下一?次|下一个|下期/g, ' ')
    .replace(/课表|课程|上课|考试|时间|冲突|撞课|撞期|安排|报名|能报|可报|学校|校园|活动|名额|截止|参加|组队|签到|提醒|通过|审核|记录|状态/g, ' ')
    .replace(/帮我|帮忙|看看|看下|查找|查一下|一下|查询|搜索|推荐|适合|详情|查看|找出|检查|核对|邀请|文案|朋友|同学|好友|宣传|生成|撰写|招募|招人|招新|制作|海报|一段|一份|一篇|通知/g, ' ')
    .replace(/信息|列表|开始|结束|这场|一场|避开|可以|有没有|是否|哪些|什么时候|什么|哪里|在哪|怎么|有无|还有|没有|多少|几个|一起|我想|我要|我已报|我报了|有啥|好玩的?|有趣的?/g, ' ')
    .replace(/[请找查想能可写看去我你他来一这有的还有吗呢和与会在要]/g, ' '))
  const candidates = []
  for (const e of events) {
    const named = q.includes(e.title)
    const exact = previous && !next ? e === previous : named && !next
    if (previous && (next ? e === previous || e.start <= previous.start : e !== previous)) continue
    if (mine && !own.some(s => s.eventId === e.id)) continue
    if (!exact && ready && !mine && own.some(s => s.eventId === e.id)) continue
    if (!exact && !mine && (ready ? statusOf(e, now) : e.end <= now)) continue
    if (free && !exact && (e.end - e.start > 366 * DAY || conflictList(e, view, events, own).length)) continue
    if (dates && !previous && (e.start < dates[0] || e.start >= dates[1])) continue
    const score = hits(terms, e.title + ' ' + trim(e.category)) * 4 + hits(terms, trim(e.organizer) + ' ' + e.place + ' ' + trim(e.description))
    const related = next && previous && e.owner === previous.owner && e.organizer === previous.organizer
    candidates.push({ e, score: (exact ? 100000 : 0) + (related ? 10000 : 0) + score, named })
  }
  candidates.sort((a, b) => b.score - a.score || a.e.start - b.e.start)
  const top = candidates[0]
  const unknown = top && !top.score && !previous && terms.length
  if (!top || unknown) {
    const message = mine ? '没有找到符合条件的个人报名。' : '可见列表里没有找到符合条件的活动。换个日期或关键词再试。'
    return result(steps, message, [], [eventList, schedule])
  }
  const e = top.e
  const status = statusOf(e, now)
  const personal = own.find(s => s.eventId === e.id)
  const slots = Number.isInteger(e.capacity) && Number.isInteger(e.joined) ? '，还剩 ' + Math.max(0, e.capacity - e.joined) + ' 个名额' : ''
  const rule = e.review ? '报名后需审核' : '报名后无需审核'
  const detail = range(e.start, e.end) + '，' + e.place + '。' + (status || rule + slots) + '。报名截止 ' + when(e.deadline) + '。'
  const lines = ['「' + e.title + '」', detail]
  if (next && previous && (previous.owner !== e.owner || previous.organizer !== e.organizer)) lines.unshift('未找到同一主办方的后续场次，另有这项活动可选。')
  if (personal) lines.push('我的状态 · ' + ({ checked: '已签到', approved: '已报名', pending: '报名待审核' })[personal.status])
  steps.push('核对报名状态')
  if (view.me && view.me.status === 'approved' && Array.isArray(view.schedules) && Array.isArray(view.signups)) steps.push('本机检查时间冲突')
  lines.push(localCheck(e, view, events, own))
  // Event descriptions, organizers, roster, identity, private schedule, and
  // ticket codes never enter the public context, even in an admin's snapshot.
  const sources = [source('event-' + e.id, '校园活动 · ' + e.title, e.title + '。' + detail)]
  const actions = [link('查看活动详情', '/pages/campus-events/index?id=' + e.id + '&channel=assistant')]
  if (!status || personal) actions.push(link('查看活动组队', '/pages/teams/index?id=' + e.id))
  actions.push(mine ? link('我的报名', '/pages/campus-events/index?tab=mine') : schedule)
  const write = /招募|宣传|邀请|文案|海报文|招新|招人/.test(q)
  let draft
  if (write) {
    if (status) lines.push('当前不接受新报名，已跳过招募文案。')
    else {
      steps.push('生成邀请草稿')
      draft = '一起参加「' + e.title + '」吧！\n' + range(e.start, e.end) + '，在' + e.place +
        '见。\n请在 ' + when(e.deadline) + ' 前到齐场活动详情自行报名。' + rule + '，也可以单独参加。'
    }
  } else if (!id && !top.named && !next && !mine) {
    const other = candidates.slice(1).filter(row => !top.score || row.score).slice(0, 2)
    if (other.length) {
      lines.push('其他场次可在活动列表查看。')
      for (const { e: r } of other) {
        sources.push(source('event-' + r.id, '校园活动 · ' + r.title, r.title + '，' + when(r.start) + '，' + r.place + '。' + (statusOf(r, now) || '报名截止 ' + when(r.deadline))))
      }
      actions.push(eventList)
    }
  }
  const mask = s => s.replace(/(?:学号|票码|签到码|微信号|核销码|取书码|手机|身份证)[：:\s]*[A-Za-z0-9_-]+|1[3-9]\d{9}|\b[A-Z0-9]{10}\b/gi, '〔已隐藏〕')
  const safe = sources.map(s => source(s.id, mask(s.title), mask(s.text)))
  return result(steps, lines.join('\n'), safe, actions, draft && mask(draft))
}

const aliases = {
  museum: ['延吉博物馆', '延边州博物馆', '贞孝公主'], folk: ['民俗园'], market: ['西市场'],
  wall: ['网红墙', '弹幕墙'], water: ['水上市场', '早市'], tumen: ['图们口岸'],
  mingdong: ['尹东柱'],
  sun: ['日光山'], fangchuan: ['防川'], hunchun: ['东方第一村', '防川民俗村'],
  piyan: ['琵岩山'], laolike: ['老里克湖'], mantianxing: ['满天星'], xiaowangqing: ['小汪清'],
  liuding: ['六鼎山', '六顶山', '贞惠公主'], dunhua: ['寒葱岭'], changbai: ['长白山', '天池'], antu: ['魔界']
}
const place = id => places.find(p => p.id === id)
function mentioned(q) {
  const found = places.filter(p => [p.name].concat(aliases[p.id] || []).some(term => q.includes(term)))
  if (/(^|[，。！\s去逛看到问游想查先和在])博物馆/.test(q)) found.push(place('museum'))
  if (/防川民俗村/.test(q) && !/防川景区/.test(q)) return found.filter(p => p.id !== 'fangchuan')
  return unique(found)
}
function reference(doc, r, text) {
  return source('yb-' + doc.id + '-' + doc.sources.indexOf(r),
    doc.name + ' · ' + r.org + '《' + r.title + '》' + (r.date ? ' ' + r.date : ''), text, r.url)
}
function placeRefs(p, intent, text) {
  const terms = {
    ticket: /票|入场|免费|预约|收费|营业|入园|入校/,
    address: /新址|地址|位置|门牌|山门|停车|换乘/,
    story: /./
  }
  const docs = p.sources.filter(s => s.for !== '地图标点')
  const primary = docs.filter(s => terms[intent].test(s.for))
  const candidates = primary.length ? primary : docs.filter(s => /咨询电话|位置|地址|看点/.test(s.for))
  const selected = (candidates.length ? candidates : docs).slice(0, 2)
  const channel = intent === 'ticket' && p.ticket.channel && selected.length === 2 &&
    selected.find(s => /预约操作|购票平台/.test(s.for))
  return selected.map(s => {
    const excerpt = channel ? (s === channel ? p.ticket.channel : p.ticket.info) : text
    return reference(p, s, p.name + ' · ' + s.for + '\n' + excerpt)
  })
}
function lineFor(q, targets, id, needsPlace) {
  if (id && !place(id)) return routes.find(r => r.id === id)
  const cities = unique(places.map(p => p.city.slice(0, -1))).filter(c => q.includes(c))
  const terms = grams(q)
  const themes = q.match(/研学|亲子|冬季|冰雪|民俗|历史|乡村|沿边|两日|两天|市区|周末|自驾|边境|山水/g) || []
  if (!targets.length && !routes.some(r => q.includes(r.name))) {
    if (needsPlace || /博物馆|延边大学/.test(q)) return null
    if (!cities.length && !/延边/.test(q) && !themes.some(t => !['周末', '两日', '两天', '市区'].includes(t))) return null
  }
  const matches = routes.filter(r => targets.every(p => r.ids.includes(p.id)))
    .map(r => {
      const sites = r.ids.map(place)
      const score = (q.includes(r.name) ? 200 : 0) + (targets.length && r.ids[0] === targets[0].id ? 10 : 0) +
        hits(themes, r.name + r.tag + r.excerpt) * 35 +
        (cities.length && sites.every(p => cities.includes(p.city.slice(0, -1))) ? 25 : 0) +
        sites.filter(p => cities.includes(p.city.slice(0, -1))).length * 3 +
        hits(terms, [r.name, r.tag, r.excerpt].concat(sites.map(p => p.name)).join(' '))
      return { r, score }
    }).sort((a, b) => b.score - a.score)
  if (!matches.length) return null
  return targets.length || matches[0].score || /延边/.test(q) ? matches[0].r : null
}
function routeNames(r) {
  return r.ids.map((id, i) => (r.days[i] && r.days[i] !== r.days[i - 1] ? '第' + r.days[i] + '天 ' : '') + place(id).name).join(' → ')
}
function travel(input, id) {
  const parts = input.split(/\n我的复盘[：:]/)
  const q = parts[0]
  const review = parts.slice(1).join('\n').trim()
  const steps = ['检索延边导览']
  const journal = /游记|复盘|旅行日记/.test(q)
  const gear = /装备|准备什么|带什么|行李|打包|物品清单/.test(q)
  const tickets = /预约|门票|多少钱|购票|入场|票价|营业|开放|开门|买票|余票|有票|免费|收费|订票|电话/.test(q)
  const address = /地址|搬|新址|位置|在哪|怎么走|导航|怎么去/.test(q)
  const live = /实时|路况|天气|现在|余票|有票|排队|人流|今日|今天|明天|几点开|开门|闭馆|剩余|还剩/.test(q)
  const refs = mentioned(q)
  const targets = place(id) ? [place(id)] : refs
  const route = lineFor(q, targets, id, tickets || address || live)
  if (id && !route && !place(id)) return result(steps, '没有找到这条路线或景点，请重新选择。', [], [routesList])
  const isRoute = route && (route.id === id || q.includes(route.name) || !targets.length ||
    targets.length > 1 || /路线|线路|安排|先.+再|行程|两日|一日|组队|结伴|串联|规划/.test(q))
  const first = targets[0] || (route && place(route.ids[0]))
  if (!first) return result(steps, '请补充延边的城市、景点名或已收录的路线名，例如“延边博物馆怎么预约”。', [], [routesList])
  const sources = [], actions = [], lines = []
  if (live) lines.push('这里没有实时余票、天气、路况或开闭园数据，请在出发前向场馆核实。')
  if (!route && targets.length > 1) lines.push('收录的路线里没有同时包含这些地点的线路。请分别核对，不推算交通时间。')
  if (isRoute) {
    steps.push('比对站点和顺序')
    const detail = '「' + route.name + '」' + route.excerpt + '\n' + routeNames(route) + '\n' + route.note
    lines.push(detail)
    for (const r of route.sources) sources.push(reference(route, r, detail))
    actions.push(link('核对路线', '/travel/routes/index?route=' + route.id), link('结伴出发', '/travel/group/index?route=' + route.id))
  }
  if (tickets || address || live || !isRoute) {
    const intent = tickets || live ? 'ticket' : address ? 'address' : 'story'
    steps.push(({ ticket: '查找票务与预约依据', address: '核对地址', story: '查找讲解出处' })[intent])
    for (const p of (targets.length ? targets : [first]).slice(0, 2)) {
      const info = [p.ticket.info, p.ticket.channel, /电话|联系|咨询/.test(q) ? p.ticket.phone : ''].filter(Boolean).join('\n')
      const content = intent === 'ticket' ? info : intent === 'address' ? p.address : p.talk
      lines.push(p.name + '\n' + (address && intent === 'ticket' ? p.address + '\n' : '') + content)
      sources.push(...placeRefs(p, intent, content))
      if (address && intent === 'ticket') {
        for (const doc of placeRefs(p, 'address', p.address)) {
          const existing = sources.find(s => s.id === doc.id)
          if (existing) existing.text += '\n' + p.address
          else sources.push(doc)
        }
      }
    }
    if (tickets || live) actions.push(link('核实票务', '/travel/pass/index?id=' + first.id))
    actions.push(link('查看' + first.name, '/travel/place/index?id=' + first.id))
  }
  if (!isRoute) actions.push(routesList)
  const paragraphs = []
  const heading = isRoute ? route.name : first.name
  if (journal) {
    steps.push('整理游记草稿')
    const outline = isRoute ? route.ids.map((k, i) => (i + 1) + '. ' + place(k).name + ' · ' + place(k).spot).join('\n') : first.spot
    paragraphs.push('延边手记 · ' + heading + '\n' + outline + '\n' + (review || '最难忘的片段〔填入亲历的故事〕\n给下次出发的建议〔补充〕'))
  }
  if (gear) {
    steps.push('整理装备草稿')
    const pack = pick('trip').items.map(item => item.name)
    if ((isRoute ? route.ids : [first.id]).some(k => ['laolike', 'antu', 'changbai'].includes(k))) pack.push('按天气选保暖层和防滑鞋')
    paragraphs.push(heading + ' · 出发清单\n' + pack.map(name => '□ ' + name).join('\n') + '\n□ 核对各站预约要求和开放情况')
    sources.push(source('kit-trip', '齐场 · 周末旅行模板', pick('trip').items.map(i => i.name).join('、')))
  }
  if (!journal && /邀请|文案|招募/.test(q)) {
    steps.push('整理同行邀请')
    paragraphs.push('想一起去' + (isRoute ? routeNames(route) : first.name) + '吗？\n集合时间〔待商量〕，集合地点〔待确认〕。出发前各自确认预约和门票。')
  }
  return result(steps, lines.join('\n\n'), sources, actions, paragraphs.join('\n\n'))
}

const comparePage = link('打开消费决策助手', '/life/compare/index')
function prices(q) {
  // Only handle simple whole offers. Do not infer bundle prices or discounts.
  if (/运费|邮费|满减|满\d|券|优惠|折|预算|赠|[*×]|[-+−]|买.+送/.test(q)) return null
  const pattern = /(\d+(?:\.\d+)?)\s*(千克|公斤|克|kg|g|毫升|升|ml|l|片|件|包|瓶|个|卷|张|次)\s*(?:卖|售价|价格|要|只要|为|一共|共|是|[，,：:])?\s*(\d+(?:\.\d+)?)\s*(?:元|块)/gi
  const offers = []
  const rest = q.replace(pattern, (all, size, measure, price) => {
    const unit = ({ 公斤: '千克', kg: '千克', g: '克', ml: '毫升', l: '升' })[measure.toLowerCase()] || measure
    offers.push({ name: size + unit, size, unit, price })
    return ' '
  })
  if (offers.length < 2 || offers.length > 4 || /[0-9.]/.test(rest)) return null
  try {
    const a = analyze({ offers })
    return a.rows.map((r, i) => '方案' + (i + 1) + ' · ' + r.name + '，' + r.unitText).join('\n') +
      '\n' + a.reasons.slice(0, -1).join('') + '\n按输入的整份总价比较，未计运费、优惠和预算。'
  } catch (_) { return null }
}
function life(q) {
  if (/续费|待办|到期|提醒|账单|记账|日程|保质期/.test(q) && !/比价/.test(q)) {
    const kind = /续费|账单/.test(q) ? 'bill' : /到期|保质期/.test(q) ? 'expiry' : 'task'
    const actions = [link('打开生活管家', '/life/manager/index'), link('查看账本', '/life/ledger/index')]
    if (!/记账/.test(q)) actions.unshift(link('添加' + ({ bill: '账单', expiry: '到期物品', task: '待办' })[kind], '/life/item/index?kind=' + kind))
    const guide = ({
      bill: '在生活管家新建账单，填写每期金额、分类、日期和重复规则。待缴金额会从预算中预留，实际缴费后再记账。管家不会代扣或取消续费。',
      expiry: '在生活管家添加到期物品。可填到期日，也可按起算日和期限推算，短月取月末。实际日期以商品标注或凭证为准。',
      task: '在生活管家新建待办，核对日期、时间和重复规则。完成后在列表里标记完成。'
    })[kind] + '保存后可按需把本次事项添加到手机日历。'
    const general = /怎么|如何|操作|流程|教程/.test(q) && !/我的|我有|我家|我该|\d|记账/.test(q)
    return result(['匹配生活工具'], /记账/.test(q) ? '打开账本，按实际消费记录支出。' : guide,
      general ? [source('help-' + kind, '齐场 · 生活管家操作说明', guide)] : [], actions)
  }
  const calculation = prices(q)
  const rule = '到手价包含商品小计、符合条件的一次满减、额外优惠和运费。比较同一量纲的单位成本，再看总支出、预算与预计用量。'
  return result(calculation ? ['提取规格和整份总价', '调用本地比价计算器'] : ['匹配比价工具'],
    calculation || '请按“500克12元和1千克20元”的格式提供两到四个方案。若有运费、优惠或预算，请在消费决策助手逐项填写。',
    [source('life-price', '齐场 · 比价规则', rule)], [comparePage])
}
function community(q) {
  const template = pick(/义卖|集市|市集|摆摊/.test(q) ? 'fair' : 'aid')
  const contents = template.items.map(i => i.group + ' · ' + i.name + ' × ' + i.qty).join('\n')
  const draft = /招募|招人|邀请|通知|文案/.test(q)
    ? template.title + '招募\n时间〔待确认〕，地点〔待确认〕，人数〔待确认〕。\n请按组核对物资，结束后登记发放量和余量。\n' + contents
    : template.title + '物资草稿\n' + contents + '\n服务前确认库存，结束时核对发放量和余量。'
  return result(['匹配公益模板', '整理分组草稿'], '已按「' + template.title + '」整理草稿。数量来自示例模板，请按人数和库存调整。',
    [source('kit-' + template.id, '齐场 · ' + template.title + '模板', contents)],
    [link('核对公益清单', '/pages/community/index?tpl=' + template.id)], draft)
}
function inferScene(question) {
  const q = trim(question).slice(0, 1000)
  if (/报名|签到|校园|考试|课程|课表|图书|借阅|借书|还书|续借|取书|上课|社团/.test(q)) return 'campus'
  if (/延边|延吉|旅游|景区|游记|路线|门票|行程|旅行|导览/.test(q) || mentioned(q).length) return 'tour'
  if (/公益|义卖|志愿|义工/.test(q)) return 'public'
  if (/比价|元|预算|待办|提醒|账单|记账|日程|到期|续费|划算|值不值得买|消费|保质期|便宜/.test(q)) return 'life'
  if (/活动|招募|讲座|(?:周末|周[一二三四五六日天]|今天|明天).*(?:好玩|有趣)/.test(q)) return 'campus'
  return ''
}
function plan({ scene, question, view, id, now = Date.now() } = {}) {
  const q = trim(question).slice(0, 1000)
  if (!q && !id) return result(['等待输入'], '说说想找的活动、出行地点或需要准备的物品。', [], [])
  const intent = ['campus', 'tour', 'life', 'public'].includes(scene) ? scene : inferScene(q)
  if (!intent) return result(['识别需求'], '请选一个场景，再说说要查的活动、目的地或商品。', [], [])
  if (intent === 'campus') return activity(q, id, view, now)
  if (intent === 'tour') return travel(q, id)
  if (intent === 'life') return life(q)
  return community(q)
}

module.exports = { plan, inferScene }
