'use strict'

// The caller supplies identity, time and a ticket generator. None are read from
// the action payload. State is JSON data, shared by the local and server adapters.
const DAY = 86400000
const HOLD = DAY
const POSTER_LIMIT = 100 * 1024
const teams = require('./campus-teams')
const trips = require('./campus-trips')
const ops = require('./campus-ops')
const growth = require('./campus-growth')
const { routes } = require('./yanbian-lite')

function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

function text(value, label, limit, optional) {
  if (optional && value == null) return ''
  requireThat(typeof value === 'string', '请填写' + label)
  const result = value.trim()
  requireThat(optional || result, '请填写' + label)
  requireThat(result.length <= limit, label + '最多 ' + limit + ' 字')
  requireThat(!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(result), label + '有无效字符')
  return result
}

function integer(value, label, max) {
  requireThat(Number.isSafeInteger(value) && value >= 1 && value <= max, label + '须为 1 至 ' + max + ' 的整数')
  return value
}

function flag(value) {
  requireThat(typeof value === 'boolean', '请选择有效的审核选项')
  return value
}

function poster(value) {
  if (value == null || value === '') return ''
  const message = '请使用不超过 100 KiB 的 JPEG 或 PNG 海报'
  requireThat(typeof value === 'string' && value.length <= 4 * Math.ceil(POSTER_LIMIT / 3) + 24, message)
  const match = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
  requireThat(match, message)
  const data = match[2]
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
  requireThat(data.length % 4 === 0 && data.length / 4 * 3 - padding <= POSTER_LIMIT, message)
  requireThat(data.startsWith(match[1] === 'png' ? 'iVBORw0KGgo' : '/9j/'), message)
  return value
}

function find(list, id, label) {
  const row = list.find(r => r.id === id)
  requireThat(row, '未找到' + label)
  return row
}

function person(id, name = '', number = '', role = 'student', club = '') {
  return {
    id, name, school: name ? '齐场示范大学' : '', number, role,
    status: name ? 'approved' : 'none', club, clubStatus: club ? 'approved' : 'none'
  }
}

function actor(state, actorId) {
  requireThat(typeof actorId === 'string' && actorId.length <= 160 && actorId && actorId.trim() === actorId,
    '请先登录校园账号')
  return state.users.find(u => u.id === actorId) || person(actorId)
}

function seed(now = Date.now(), demo = true) {
  const state = {
    nextId: 1, users: [person('admin', '校园管理员', '', 'admin')],
    events: [], signups: [], books: [], loans: [], schedules: []
  }
  if (!demo) {
    state.users[0].school = ''
    return state
  }
  state.users.push(person('guest'), person('student', '林小禾', 'S2026001'),
    person('org', '陈星野', 'S2026002', 'org', '创想社'), person('peer', '周言', 'S2026003'))
  const hour = 3600000
  const events = [
    ['创意市集体验日', '社团', '大学生活动中心一楼', 32, false, '体验旧物改造和手作印章。签到后领取材料包，可自带旧帆布袋。'],
    ['校园夜景摄影小队', '艺术', '东湖栈桥入口', 12, true, '沿湖学习构图和长曝光。自备手机或相机，现场分组，报名后由社团审核。'],
    ['操场飞盘公开课', '运动', '南区田径场', 24, false, '从正手传盘到小组对抗，零基础也可参加。请穿运动鞋，现场提供飞盘。'],
    ['旧书修补志愿行动', '公益', '图书馆二楼研习室', 16, true, '跟随馆员学习书脊加固和书页修补，为漂流书架整理旧书。']
  ]
  events.forEach(([title, category, place, capacity, review, description], index) => {
    const start = now + (7 + index * 2) * DAY
    state.events.push({
      id: 'demoEvent' + index, title, category, place, capacity, review, description,
      owner: index < 2 ? 'org' : 'admin', organizer: ['创想社', '创想社', '校体育部', '校图书馆'][index],
      deadline: start - hour, start, end: start + 2 * hour, closed: false
    })
  })
  const books = [
    ['乡土中国', '费孝通', '图书馆二楼 C 区', 4, 'library', '从乡土社会的日常关系入手，理解熟人社会与地方秩序。'],
    ['小王子', '圣埃克苏佩里', '文科楼一楼阅读角', 1, 'peer', '一本带插画的小书。请保留书套，归还时约在阅读角交接。'],
    ['算法图解', '阿迪蒂亚·巴尔加瓦', '图书馆三楼 TP 区', 2, 'library', '用图示讲解查找、排序与图算法，适合编程入门。'],
    ['植物知道生命的答案', '丹尼尔·查莫维茨', '北区共享书架', 1, 'peer', '从植物对光线和触碰的反应认识植物生理学。']
  ]
  books.forEach(([title, author, location, total, source, description], index) => {
    const library = source === 'library'
    state.books.push({
      id: 'demoBook' + index, title, author, location, total, source, description, isbn: '',
      days: library ? 30 : 14, owner: library ? 'admin' : 'peer',
      ownerName: library ? '校图书馆' : '周言', active: true
    })
  })
  return state
}

function managesEvent(me, event) {
  return me.role === 'admin' || (me.role === 'org' && event.owner === me.id)
}

function managesBook(me, book) {
  return me.role === 'admin' || (book.source === 'peer' && book.owner === me.id)
}

function seats(state, eventId) {
  let joined = 0
  let pending = 0
  for (const entry of state.signups) {
    if (entry.eventId !== eventId) continue
    if (entry.status === 'pending') pending++
    if (entry.status === 'approved' || entry.status === 'checked') joined++
  }
  return { joined, pending }
}

function loanStatus(loan, now) {
  return loan.status === 'reserved' && loan.expiresAt <= now ? 'expired' : loan.status
}

function occupies(loan, now) {
  const status = loanStatus(loan, now)
  return status === 'reserved' || status === 'borrowed'
}

function available(state, book, now) {
  return book.total - state.loans.filter(l => l.bookId === book.id && occupies(l, now)).length
}

function view(state, actorId, now = Date.now()) {
  const me = actor(state, actorId)
  const events = state.events.map(event => ({
    ...event, ...seats(state, event.id), canManage: managesEvent(me, event)
  }))
  const books = state.books.map(book => ({
    ...book, available: available(state, book, now), canManage: managesBook(me, book)
  }))
  const managedEvents = new Set(events.filter(e => e.canManage).map(e => e.id))
  const managedBooks = new Set(books.filter(b => b.canManage).map(b => b.id))
  const signups = state.signups.filter(s => s.userId === actorId || managedEvents.has(s.eventId))
    .map(s => ({ ...s, code: s.userId === actorId && s.status === 'approved' ? s.code : '' }))
  const loans = state.loans.filter(l => l.userId === actorId || managedBooks.has(l.bookId))
    .map(l => {
      const status = loanStatus(l, now)
      return { ...l, status, code: l.userId === actorId && status === 'reserved' ? l.code : '' }
    })
  const member = u => ({ className: '', classVersion: 0, ...u })
  return { me: member(me), users: me.role === 'admin' ? state.users.map(member) : [],
    teams: teams.view(state, me, now), trips: trips.view(state, me, now),
    membership: growth.view(state, me, now), ops: ops.view(state, me, now),
    ...scheduleView(state, me),
    events, signups, books, loans }
}

function authenticated(me) {
  requireThat(me.status === 'approved', '请先完成校园身份认证')
}

function identity(state, me, action, p) {
  if (action === 'profile') {
    requireThat(me.status !== 'approved', '已认证的身份不能重复提交')
    const school = text(p.school, '学校', 60)
    const name = text(p.name, '姓名', 32)
    const number = text(p.number, '学号', 32).toUpperCase()
    requireThat(/^[A-Z0-9_-]{2,32}$/.test(number) && /[A-Z0-9]/.test(number), '请填写有效的校园学号')
    requireThat(!/^\d{17}[\dX]$/.test(number), '请填写学号，请勿填写身份证号')
    requireThat(!state.users.some(u => u.status === 'approved' && u.number === number), '此学号已认证')
    if (me.status === 'none' && !state.users.includes(me)) state.users.push(me)
    Object.assign(me, { school, name, number, status: 'pending', profileRevision: (me.profileRevision || 0) + 1 })
    return
  }
  if (action === 'applyClub') {
    authenticated(me)
    requireThat(me.role === 'student' && me.clubStatus !== 'approved', '当前身份无需申请社团负责人')
    me.club = text(p.club, '社团名称', 48)
    me.clubStatus = 'pending'
    me.clubRevision = (me.clubRevision || 0) + 1
    return
  }
  requireThat(me.role === 'admin', '仅管理员可审核认证')
  const user = find(state.users, p.userId, '申请人')
  const approve = flag(p.approve)
  // Before revision tracking, pending applications were stored without a number.
  // Compare against the latest row on every retry, including a concurrent resubmission.
  const current = (action === 'verify' ? user.profileRevision : user.clubRevision) || 0
  requireThat(p.applicationRevision === current, '申请已更新，请刷新后重新核对')
  if (action === 'verify') {
    requireThat(user.status === 'pending', '该身份申请不在待审核状态')
    if (approve) {
      requireThat(!state.users.some(u => u.status === 'approved' && u.number === user.number), '此学号已认证')
    }
    user.status = approve ? 'approved' : 'rejected'
    return
  }
  requireThat(user.status === 'approved' && user.clubStatus === 'pending', '该社团申请不在待审核状态')
  user.clubStatus = approve ? 'approved' : 'rejected'
  if (approve) user.role = 'org'
}

function ticket(state, newCode) {
  requireThat(typeof newCode === 'function', '缺少票码生成服务')
  for (let i = 0; i < 5; i++) {
    const code = newCode()
    requireThat(typeof code === 'string' && /^[A-Z0-9]{10}$/.test(code), '生成的票码格式错误')
    if (!state.signups.some(s => s.code === code) && !state.loans.some(l => l.code === code)) return code
  }
  throw new Error('票码重复，请重新操作')
}

function readCode(value) {
  const code = text(value, '票码', 10).toUpperCase()
  requireThat(/^[A-Z0-9]{10}$/.test(code), '请填写 10 位票码')
  return code
}

function participant(me) {
  return { userId: me.id, name: me.name, number: me.number }
}

function publishEvent(state, me, p, now) {
  requireThat(me.role === 'admin' || me.role === 'org', '仅管理员和认证社团负责人可发布活动')
  const { deadline, start, end } = p
  requireThat([deadline, start, end].every(t => Number.isSafeInteger(t) && t <= 8640000000000000),
    '请输入有效的活动时间')
  requireThat(now < deadline && deadline <= start && start < end, '报名截止须在未来且不晚于开始时间，结束须晚于开始')
  const event = {
    id: 'event' + state.nextId++, title: text(p.title, '活动名称', 80), category: text(p.category, '活动类别', 24),
    place: text(p.place, '活动地点', 100), start, end, deadline, capacity: integer(p.capacity, '活动名额', 9999),
    review: flag(p.review), description: text(p.description, '活动说明', 1500, true),
    owner: me.id, organizer: me.club || me.name, closed: false
  }
  if (p.poster) event.poster = poster(p.poster)
  state.events.unshift(event)
}

function activities(state, me, action, p, now, newCode) {
  if (action === 'createEvent') return publishEvent(state, me, p, now)
  const bySignup = ['cancelSignup', 'reviewSignup', 'feedback'].includes(action)
  const entry = bySignup && find(state.signups, p.signupId, '报名记录')
  const event = find(state.events, bySignup ? entry.eventId : p.eventId, '活动')
  if (action === 'signup') {
    requireThat(!event.closed && now < event.deadline, '报名已截止')
    requireThat(!state.signups.some(s => s.eventId === event.id && s.userId === me.id &&
      ['pending', 'approved', 'checked'].includes(s.status)), '请勿重复报名')
    requireThat(seats(state, event.id).joined < event.capacity, '活动名额已满')
    state.signups.unshift({
      id: 'signup' + state.nextId++, eventId: event.id, title: event.title, ...participant(me),
      status: event.review ? 'pending' : 'approved', code: ticket(state, newCode), rating: 0, feedback: ''
    })
    return
  }
  if (action === 'cancelSignup' || action === 'feedback') {
    requireThat(entry.userId === me.id, '仅可操作本人的报名记录')
    if (action === 'cancelSignup') {
      requireThat(['pending', 'approved'].includes(entry.status) && now < event.end, '该报名已无法取消')
      entry.status = 'cancelled'
    } else {
      requireThat(entry.status === 'checked' && now >= event.end, '请在签到且活动结束后评价')
      requireThat(!entry.rating, '该活动已评价')
      entry.rating = integer(p.rating, '评分', 5)
      entry.feedback = text(p.feedback, '评价内容', 500, true)
    }
    return
  }
  requireThat(managesEvent(me, event), '没有该活动的管理权限')
  requireThat(now < event.end, '活动已结束')
  if (action === 'closeEvent') {
    requireThat(!event.closed, '已停止报名')
    event.closed = true
  } else if (action === 'reviewSignup') {
    requireThat(entry.status === 'pending', '该报名不在待审核状态')
    const approve = flag(p.approve)
    if (approve) requireThat(seats(state, event.id).joined < event.capacity, '活动名额已满')
    entry.status = approve ? 'approved' : 'rejected'
  } else {
    const code = readCode(p.code)
    const row = state.signups.find(s => s.eventId === event.id && s.code === code && s.status === 'approved')
    requireThat(row, '票码无效或已核销')
    row.status = 'checked'
    row.checkedAt = now
    growth.award(state, row.userId, 'event', event.id, event.title, now)
  }
}

function publishBook(state, me, p) {
  requireThat(p.source === 'library' || p.source === 'peer', '请选择图书来源')
  const library = p.source === 'library'
  requireThat(!library || me.role === 'admin', '仅管理员可发布馆藏')
  state.books.unshift({
    id: 'book' + state.nextId++, title: text(p.title, '书名', 100), author: text(p.author, '作者', 80),
    isbn: text(p.isbn, 'ISBN', 32, true), location: text(p.location, '取书地点', 100),
    days: integer(p.days, '借期天数', 365), total: integer(p.total, '册数', 9999),
    description: text(p.description, '图书说明', 1000, true),
    source: p.source, owner: me.id, ownerName: library ? '校图书馆' : me.name, active: true
  })
}

function circulation(state, me, action, p, now, newCode) {
  if (action === 'createBook') return publishBook(state, me, p)
  const byLoan = ['cancelLoan', 'renew', 'returnBook'].includes(action)
  const loan = byLoan && find(state.loans, p.loanId, '借阅记录')
  const book = find(state.books, byLoan ? loan.bookId : p.bookId, '图书')
  if (action === 'reserve') {
    requireThat(book.active, '该书已暂停预约')
    requireThat(book.source !== 'peer' || book.owner !== me.id, '不能预约自己的共享书')
    requireThat(!state.loans.some(l => l.userId === me.id && l.bookId === book.id && occupies(l, now)),
      '已有预约或在借记录')
    requireThat(available(state, book, now) > 0, '该书暂无可借库存')
    state.loans.unshift({
      id: 'loan' + state.nextId++, bookId: book.id, title: book.title, ...participant(me),
      status: 'reserved', code: ticket(state, newCode), expiresAt: now + HOLD, dueAt: 0, renewed: false
    })
    return
  }
  if (action === 'cancelLoan' || action === 'renew') {
    requireThat(loan.userId === me.id, '仅可操作本人的借阅记录')
    if (action === 'cancelLoan') {
      requireThat(loan.status === 'reserved', '仅可取消有效预约')
      loan.status = 'cancelled'
    } else {
      requireThat(loan.status === 'borrowed', '取书后才可续借')
      requireThat(!loan.renewed, '每次借阅只能续借一次')
      requireThat(now < loan.dueAt, '该书已到期，请先归还')
      loan.dueAt += book.days * DAY
      loan.renewed = true
    }
    return
  }
  requireThat(managesBook(me, book), '没有该图书的管理权限')
  if (action === 'toggleBook') {
    book.active = !book.active
  } else if (action === 'checkout') {
    const code = readCode(p.code)
    const row = state.loans.find(l => l.bookId === book.id && l.code === code && l.status === 'reserved')
    requireThat(row, '取书码无效、已过期或已核销')
    row.status = 'borrowed'
    row.dueAt = now + book.days * DAY
  } else {
    requireThat(loan.status === 'borrowed', '该记录没有待归还的图书')
    loan.status = 'returned'
  }
}

// A personal entry belongs only to the signed-in actor. A school entry is
// stored once, so edits to a class schedule are reflected on every device.
const schoolTime = 8 * 3600000
function localDay(time) { return Math.floor((time + schoolTime) / DAY) * DAY - schoolTime }
function scheduleFields(p, school) {
  const { kind, start, end, repeat, until } = p
  requireThat(kind === 'course' || kind === 'exam', '请选择课程或考试')
  const valid = x => Number.isSafeInteger(x) && x >= Date.UTC(2000,0,1) - schoolTime &&
    x < Date.UTC(2100,0,1) - schoolTime && x % 60000 === 0
  requireThat(valid(start) && valid(end) && start < end && localDay(start) === localDay(end),
    '请填写同一天的起止时间，结束时间须晚于开始时间')
  requireThat([0,1,2].includes(repeat) && (kind === 'course' || !repeat), '考试仅支持单次，课程可每周或隔周重复')
  if (repeat) {
    requireThat(valid(until) && until === localDay(until) && until >= localDay(start) + 7 * repeat * DAY &&
      until <= localDay(start) + 366 * DAY, '请将截止日设在第二次上课当天或之后，跨度最多 366 天')
  } else requireThat(until === 0, '单次安排无需设置截止日')
  return {
    kind, start, end, repeat, until,
    title: text(p.title, '名称', 60), place: text(p.place, '地点', 60),
    teacher: text(p.teacher, '教师', 32, true), note: text(p.note, '备注', 180, true),
    audience: school ? className(p.audience, false) : ''
  }
}
function className(value, optional) {
  const label = text(value, '班级名称', 48, optional)
  requireThat(!/[\r\n\t]/.test(label), '班级名称请填写一行文字')
  return label
}
function scheduleView(state, me) {
  const schedules = [], schoolSchedules = []
  if (me.status === 'approved') {
    for (const item of state.schedules || []) {
      const { owner, ...entry } = item
      if (entry.scope === 'school') {
        if (me.role === 'admin') schoolSchedules.push(entry)
        else if (me.className && me.className === entry.audience) {
          schedules.push(entry)
          schoolSchedules.push({ ...entry })
        }
      } else if (owner === me.id) schedules.push(entry)
    }
  }
  return { schedules, schoolSchedules }
}
function changeSchedule(state, me, action, p) {
  if (action === 'assignClass') {
    requireThat(me.role === 'admin', '仅学校管理员可分班')
    const user = find(state.users, p.userId, '学生')
    requireThat(user.role !== 'admin' && user.status === 'approved', '请为已认证学生分班')
    requireThat((user.classVersion || 0) === p.classVersion, '分班已更新，请刷新后确认')
    requireThat(typeof p.className === 'string', '请指定班级名称')
    user.className = className(p.className, true)
    user.classVersion = (user.classVersion || 0) + 1
    return
  }
  const publish = action === 'publishSchedule' || action === 'withdrawSchedule'
  if (publish) requireThat(me.role === 'admin', '仅学校管理员可发布或撤回安排')
  const scope = publish ? 'school' : 'personal'
  const writing = action === 'publishSchedule' || action === 'saveSchedule'
  const list = state.schedules
  let current
  if (!writing || p.id !== undefined) {
    current = list.find(r => r.id === p.id && r.scope === scope && (scope === 'school' || r.owner === me.id))
    requireThat(current, '安排不存在或已被移除，请刷新')
    requireThat(current.version === p.version, '安排已更新，请刷新后确认')
  }
  if (!writing) {
    state.schedules = list.filter(r => r !== current)
    return
  }
  const fields = scheduleFields(p, publish)
  const owner = publish ? 'admin' : me.id
  const own = list.filter(r => r.owner === owner && r.scope === scope)
  requireThat(!own.some(r => r !== current && r.start === fields.start && r.end === fields.end &&
    r.kind === fields.kind && r.title === fields.title && r.place === fields.place &&
    r.audience === fields.audience), '已有相同安排，请勿重复添加')
  if (current) Object.assign(current, fields, { version: current.version + 1 })
  else {
    requireThat(own.length < (publish ? 240 : 100), '安排数量已达上限，请先整理旧记录')
    list.unshift({ id: 'schedule' + state.nextId++, owner, scope, version: 1, ...fields })
  }
}

function apply(state, actorId, action, payload = {}, now = Date.now(), newCode, rehearsal = false) {
  requireThat(payload && typeof payload === 'object' && !Array.isArray(payload), '操作参数无效')
  requireThat(Number.isSafeInteger(now) && now >= 0, '系统时间无效')
  // Every stored row contains primitives only. Copy each row so a failed update,
  // including a ticket collision, cannot alter the caller's original snapshot.
  const next = { nextId: state.nextId, schedules: (state.schedules || []).map(row => ({ ...row })) }
  // Nested collections may be absent in existing installations.
  const copy = data => JSON.parse(JSON.stringify(data))
  next.teams = copy(state.teams || [])
  next.trips = copy(state.trips || [])
  next.ops = copy(state.ops || {})
  next.growth = copy(state.growth || { passes: [], rewards: [] })
  for (const key of ['users', 'events', 'signups', 'books', 'loans']) {
    next[key] = state[key].map(row => ({ ...row }))
  }
  for (const loan of next.loans) loan.status = loanStatus(loan, now)
  const me = actor(next, actorId)
  if (['profile', 'verify', 'applyClub', 'verifyClub'].includes(action)) {
    identity(next, me, action, payload)
  } else if (['createEvent', 'closeEvent', 'signup', 'cancelSignup', 'reviewSignup', 'checkin', 'feedback'].includes(action)) {
    authenticated(me)
    activities(next, me, action, payload, now, newCode)
    if (next.teams.length && ['cancelSignup', 'reviewSignup'].includes(action)) teams.prune(next)
  } else if (typeof action === 'string' && action.startsWith('team')) {
    authenticated(me)
    teams.apply(next, me, action, payload, now, newCode)
  } else if (typeof action === 'string' && action.startsWith('trip')) {
    trips.apply(next, me, action, payload, now, newCode)
    if (action === 'tripReview') {
      const route = find(routes, payload.routeId, '路线')
      growth.award(next, me.id, 'route', route.id, route.name, now)
    }
  } else if (['opsFollow', 'opsVisit', 'opsRead'].includes(action)) {
    ops.apply(next, me, action, payload, now)
  } else if (growth.trialActions.includes(action)) {
    growth.apply(next, me, action, payload, now, rehearsal === true)
  } else if (['createBook', 'toggleBook', 'reserve', 'cancelLoan', 'checkout', 'renew', 'returnBook'].includes(action)) {
    authenticated(me)
    circulation(next, me, action, payload, now, newCode)
  } else if (['assignClass', 'publishSchedule', 'withdrawSchedule', 'saveSchedule', 'deleteSchedule'].includes(action)) {
    authenticated(me)
    changeSchedule(next, me, action, payload)
  } else {
    throw new Error('不支持该校园操作')
  }
  return next
}

module.exports = { seed, view, apply }
