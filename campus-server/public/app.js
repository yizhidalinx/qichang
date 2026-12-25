'use strict'
const app = document.querySelector('#app')
const modal = document.querySelector('#modal')
const notice = document.querySelector('#notice')
const campusArt = document.querySelector('#campus-art')
const icons = {
  home:'M3 3h7v9H3zM14 3h7v5h-7zM3 16h7v5H3zM14 12h7v9h-7z',
  identity:'M9 21v-1a6 6 0 0 0-6-6h9M7.5 4a3.5 3.5 0 1 0 .01 0M18 10l4 2v4q0 3-4 5-4-2-4-5v-4zM16.5 15l1.2 1.2 2-2',
  calendar:'M4 5h16q1 0 1 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 1-2M7 3v4m10-4v4M3 10h18M7 14h2m3 0h2m3 0h.1M7 17h2m3 0h2',
  timetable:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M3 9h18M3 14h13M9 9v11M15 9v11',
  people:'M9 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M2 21v-1a7 6 0 0 1 14 0v1M16 4a4 4 0 0 1 0 8m1 3q5 1 5 6',
  signups:'M8 5H5v16h14V5h-3M8 3h8v4H8zM8 14l3 3 5-6',
  growth:'M3 3v18h18M7 17v-5m5 5V7m5 10V9M6 8l5-5 5 2 4-3',
  books:'M12 6q-4-3-10-2v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15',
  loans:'M3 7h17l-4-4m4 14H3l4 4M3 7v6m17 4v-6',
  user:'M12 3a4 4 0 1 0 .01 0M4 21v-2a7 7 0 0 1 7-5h2a7 7 0 0 1 7 5v2',
  arrow:'M5 12h14m-6-6 6 6-6 6',
  next:'M9 5l7 7-7 7', left:'M15 5l-7 7 7 7',
  plus:'M5 12h14M12 5v14', close:'M6 6l12 12M6 18 18 6',
  search:'M10 3a7 7 0 1 0 .01 0M15 15l6 6',
  refresh:'M20 10A8 8 0 0 0 6 6L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  scan:'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M3 12h18',
  menu:'M3 6h18M3 12h18M3 18h18',
  logout:'M9 4H4v16h5m-1-8h13m-5-5 5 5-5 5',
  clock:'M12 3a9 9 0 1 0 .01 0M12 7v5l4 2',
  check:'M4 12l5 5L20 6',
  info:'M12 3a9 9 0 1 0 .01 0M12 11v5m0-9v.3',
  location:'M12 22Q4 14 4 10a8 8 0 1 1 16 0q0 4-8 12M12 7a3 3 0 1 0 .01 0'
}

// Only markup produced by this local tag is trusted. API strings are always text.
class Markup { constructor(value) { this.value = value } }
function escape(value) {
  if (value instanceof Markup) return value.value
  if (Array.isArray(value)) return value.map(escape).join('')
  return String(value == null ? '' : value).replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c])
}
function html(strings, ...values) {
  return new Markup(strings.reduce((s, part, index) => s + part + escape(values[index]), ''))
}
function icon(key, size=18) {
  return html`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[key]}"/></svg>`
}
const labels = {
  none:'未认证', pending:'待审核', approved:'已通过', rejected:'已驳回', cancelled:'已取消',
  checked:'已签到', reserved:'待取书', borrowed:'借阅中', returned:'已归还', expired:'已失效',
  open:'报名中', closed:'已停止', ended:'已结束', full:'已满员', overdue:'已逾期',
  course:'课程', exam:'考试', unassigned:'待分班', assigned:'已分班',
  library:'学校馆藏', peer:'同学共享', active:'在架', inactive:'已下架'
}
const roleNames = {admin:'管理员', org:'社团负责人', student:'学生', guest:'未认证访客'}
const pages = {
  home:['工作台','home'], identity:['身份审核','identity'], events:['活动管理','calendar'],
  classes:['学生分班','people'], schedules:['课程与考试','timetable'],
  signups:['报名与签到','signups'], growth:['增长与留存','growth'],
  books:['图书管理','books'], loans:['借还记录','loans']
}
const dateTime = new Intl.DateTimeFormat('zh-CN', { timeZone:'Asia/Shanghai', hour12:false,
  year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' })
const stamp = at => at ? dateTime.format(new Date(at)).replaceAll('/', '-') : '—'
const localTime = at => new Date(at + 8 * 3600000).toISOString().slice(0, 16)
const localDay = () => localTime(Date.now()).slice(0, 10)
const asTime = s => new Date(s + ':00+08:00').getTime()
const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0)
const percent = (value, total) => total > 0 ? Math.min(100,Math.round(100 * value / total)) : 0
function badge(status, label) {
  const kind = ['approved','checked','open','returned','active','peer'].includes(status) ? 'green'
    : ['rejected','overdue'].includes(status) ? 'red'
    : ['pending','reserved','full'].includes(status) ? 'orange'
    : ['borrowed','library'].includes(status) ? 'blue' : 'gray'
  return html`<span class="badge ${kind}">${label || labels[status] || '未知'}</span>`
}
function btn(action, text, id='', kind='link', symbol='') {
  return html`<button type="button" class="${kind}" data-act="${action}" data-id="${id}">${symbol ? icon(symbol,17) : ''}${text}</button>`
}
function eventState(e) {
  if (e.end <= Date.now()) return 'ended'
  if (e.closed || e.deadline <= Date.now()) return 'closed'
  return e.joined >= e.capacity ? 'full' : 'open'
}
function loanState(l) {
  return l.status === 'borrowed' && l.dueAt < Date.now() ? 'overdue' : l.status
}
function nameCell(name, info='') {
  return html`<div class="name">${name || '—'}</div>${info ? html`<div class="muted small">${info}</div>` : ''}`
}
function progress(value, total) {
  return html`<progress max="${Math.max(total,1)}" value="${value}"></progress>`
}
let data, page, filter, toastTimer, busy = false, loginMode = 'pairLogin'
let events, signups, books, loans, identities, admin, organizer
let cloudMode = false, cliMode = false, offline = false, lastSync = 0, lastActivity = Date.now()
let syncTimer, background
const POLL_MS = 60000, FOCUS_MS = 10000, IDLE_MS = 600000
const find = (rows, id) => rows.find(row => row.id === id)
function receive(v) {
  if (v.mode === 'cloud') cloudMode = true
  if (cloudMode && (v.mode !== 'cloud' || v.demo !== false)) throw new ConnectionError('服务模式已变更，请重新打开后台')
  lastSync = Date.now()
  offline = false
  data = v
  admin = v.me.role === 'admin'
  organizer = admin || (v.me.role === 'org' && v.me.clubStatus === 'approved')
  events = v.events.filter(e => e.canManage)
  books = v.books.filter(b => b.canManage)
  const eventIds = new Set(events.map(e => e.id)), bookIds = new Set(books.map(b => b.id))
  signups = v.signups.filter(s => eventIds.has(s.eventId))
  loans = v.loans.filter(l => bookIds.has(l.bookId))
  identities = []
  if (admin) for (const u of v.users) {
    if (u.role === 'admin') continue
    if (u.status !== 'none') identities.push({ ...u, kind:'verify', type:'学生身份' })
    if (u.clubStatus !== 'none') identities.push({ ...u, kind:'verifyClub', type:'社团负责人', status:u.clubStatus })
  }
  identities.sort((a,b) => Number(b.status === 'pending') - Number(a.status === 'pending'))
  scheduleSync()
}
function pendingReviews() {
  const live = new Set(events.filter(e => e.end > Date.now()).map(e => e.id))
  return signups.filter(s => s.status === 'pending' && live.has(s.eventId)).length
}
function toast(text, error=false) {
  clearTimeout(toastTimer)
  notice.textContent = text
  notice.hidden = false
  notice.className = error ? 'danger' : ''
  toastTimer = setTimeout(() => { notice.hidden = true }, 3500)
}
class ConnectionError extends Error {}
class LoginRequired extends Error {}
async function request(action='view', payload={}, controller=new AbortController()) {
  if (cloudMode && (action === 'adminLogin' || action === 'switchActor')) throw new Error('请使用小程序配对码登录')
  const timer = setTimeout(() => controller.abort(), cliMode ? 31000 : 21000)
  try {
    const health = action === 'health'
    const response = await fetch(health ? '/health' : '/api/campus', health
      ? { method:'GET', cache:'no-store', signal:controller.signal }
      : { method:'POST', credentials:'same-origin', cache:'no-store',
      headers:{ 'Content-Type':'application/json', 'X-Qichang':'campus' },
      body:JSON.stringify({ action, payload }), signal:controller.signal })
    const result = await response.json().catch(() => ({}))
    if (health) {
      if (!response.ok || result.ok !== true || result.service !== 'qichang-campus') throw new ConnectionError('校园服务暂不可用')
      return result
    }
    if (response.status === 401 && !['adminLogin','pairLogin'].includes(action)) throw new LoginRequired()
    if (response.status >= 500 || response.status === 429 || typeof result.ok !== 'boolean')
      throw new ConnectionError(result.error || '校园服务暂不可用')
    if (!response.ok || !result.ok) throw new Error(result.error || '请求未成功，请刷新后再试')
    return result.data
  } catch (err) {
    if (err.name === 'AbortError') throw new ConnectionError('连接超时，请刷新核对结果')
    if (err instanceof TypeError) throw new ConnectionError('连接失败，请检查校园服务')
    throw err
  } finally { clearTimeout(timer) }
}
function cloudBadge() {
  return html`<span class="cloud-badge">${cliMode ? '微信云开发 · 本机 CLI' : '微信云开发 · 直连'}</span>`
}
function connectionWarning() {
  if (!offline) return ''
  return html`<div class="connection" role="alert">
    <span>云端连接中断，当前显示上次同步的数据。请重连后核对操作结果。</span>
    <div class="actions">${btn('refresh','重试连接','','link','refresh')}${btn('logout','退出登录','','link red')}</div>
  </div>`
}
function disconnect() {
  if (!cloudMode || !data) return
  offline = true
  stopSync()
  const banner = document.querySelector('#connection')
  if (banner) banner.innerHTML = connectionWarning().value
}
function stopSync() {
  clearTimeout(syncTimer)
  if (background) background.abort()
  background = null
}
function foreground() {
  return document.visibilityState === 'visible' && document.hasFocus()
}
function canSync() {
  return cloudMode && data && !offline && !busy && !modal.open && foreground() &&
    Date.now()-lastActivity < IDLE_MS && !document.activeElement?.matches('input, textarea, select, [contenteditable]') &&
    !document.querySelector('.layout.expanded')
}
function scheduleSync() {
  clearTimeout(syncTimer)
  if (!cloudMode || !data || offline || !foreground() || Date.now()-lastActivity >= IDLE_MS) return
  // Base the next refresh on the last successful read, even during repeated navigation.
  const remaining = POLL_MS - (Date.now() - lastSync)
  syncTimer = setTimeout(sync, Math.max(remaining, canSync() ? 500 : 5000))
}
async function sync() {
  if (background) return
  if (!canSync() || Date.now()-lastSync < FOCUS_MS) return scheduleSync()
  const controller = background = new AbortController()
  try {
    const v = await request('view',{},controller)
    // A click, a new edit or a foreground request supersedes a delayed read.
    if (background !== controller || !canSync()) return
    const unchanged = JSON.stringify(data) === JSON.stringify(v)
    receive(v)
    if (unchanged) {
      const time = document.querySelector('#last-sync')
      if (time) time.textContent = syncLabel()
    } else render()
  } catch (err) {
    if (background !== controller) return
    if (err instanceof LoginRequired) showLogin()
    else disconnect()
  } finally {
    if (background === controller) {
      background = null
      scheduleSync()
    }
  }
}
function syncLabel() {
  return localTime(lastSync).slice(-5) + ' 已同步'
}
function brand() {
  return html`<div class="brand"><img src="./mark.svg" alt="" width="39" height="39"><div>齐场校园<small>校园管理后台</small></div></div>`
}
function showLogin(logoutFailed=false) {
  stopSync()
  if (cloudMode) loginMode = 'pairLogin'
  offline = false
  data = null
  page = filter = null
  events = signups = books = loans = identities = []
  if (modal.open) modal.close()
  modal.replaceChildren()
  app.innerHTML = html`<main class="center-screen login"><section class="login-box">
    <div class="space">${brand()}${cloudMode ? cloudBadge() : ''}</div><h1>登录管理后台</h1>
    ${logoutFailed ? html`<div class="error" role="alert">已隐藏本机页面。服务端退出尚未确认，请在网络恢复后重试。${btn('logout','重试退出')}</div>` : ''}
    ${cloudMode ? '' : html`<div class="tabs"><button class="${loginMode === 'pairLogin' ? 'selected' : ''}" data-act="pairLogin">小程序授权</button>
    <button class="${loginMode === 'adminLogin' ? 'selected' : ''}" data-act="adminLogin">管理员密码</button></div>`}
    <form id="login" data-action="${loginMode}">
      ${loginMode === 'pairLogin' ? html`<p class="muted">请在齐场小程序的身份页生成管理${cloudMode ? '配对码' : '授权码'}。社团负责人或管理员可在 120 秒内使用一次。</p>
        ${codeField(cloudMode ? '小程序配对码' : '管理授权码')}` : html`<label>管理员密码<input type="password" name="password" autocomplete="current-password" required maxlength="200"></label>`}
      <div class="error" role="alert"></div><button class="primary wide" type="submit">登录</button>
    </form>
  </section></main>`.value
  app.querySelector('input').focus()
}
function allowed(route) {
  if (['identity','classes','schedules'].includes(route)) return admin
  if (route === 'growth') return organizer && data.me.status === 'approved'
  if (route === 'events' || route === 'signups') return organizer
  if (route === 'books' || route === 'loans') return admin || data.me.status === 'approved'
  return route === 'home'
}
function navigate(route, values={}) {
  page = allowed(route) ? route : 'home'
  filter = { status:'all', query:'', scope:'all', index:1, ...values }
  history.replaceState(null,'','#' + page)
  render()
  window.scrollTo(0,0)
}
function navRow(route, count=0) {
  if (!allowed(route)) return ''
  return html`<button type="button" class="nav-item ${page === route ? 'current' : ''}" data-act="navigate" data-id="${route}">
    ${icon(pages[route][1],19)}${pages[route][0]}${count ? html`<span class="bubble">${count}</span>` : ''}</button>`
}
function render() {
  if (!allowed(page)) return navigate('home')
  const role = data.me.status !== 'approved' && !admin ? '未认证访客' : roleNames[data.me.role]
  const name = data.me.name || role
  const now = localDay().split('-')
  document.title = pages[page][0] + ' · 齐场校园'
  app.innerHTML = html`<div class="layout">
    <aside>${brand()}<nav>
      ${navRow('home')}
      ${navRow('identity', identities.filter(u => u.status === 'pending').length)}
      ${admin ? html`<div class="nav-label">教务管理</div>` : ''}
      ${navRow('classes',admin ? classMembers().filter(u=>!u.className).length : 0)}${navRow('schedules')}
      ${organizer ? html`<div class="nav-label">校园活动</div>` : ''}
      ${navRow('events')}${navRow('signups', pendingReviews())}${navRow('growth')}
      ${allowed('books') ? html`<div class="nav-label">图书流通</div>` : ''}
      ${navRow('books')}${navRow('loans', loans.filter(l => loanState(l) === 'overdue').length)}
    </nav>
    <div class="account">
      <div class="flex"><div class="avatar">${Array.from(name)[0]}</div><div class="grow">${nameCell(name,role)}</div></div>
      ${!cloudMode && data.demo ? html`<label class="small muted">演示身份<select id="actor" aria-label="切换演示身份">
        ${Object.entries(roleNames).map(([id,label]) => html`<option value="${id}" ${id === data.actor ? 'selected' : ''}>${label}</option>`)}
      </select></label>` : btn('logout','退出登录','','quiet','logout')}
    </div></aside>
    <button class="scrim" aria-label="收起导航" data-act="menu"></button>
    <div class="workspace">
      <header><div class="flex"><button class="square mobile" data-act="menu" aria-label="导航">${icon('menu',22)}</button>
        <span class="muted school">${data.me.school || '校园服务'}</span>${icon('next',14)}<strong>${pages[page][0]}</strong></div>
        <div class="flex">${cloudMode ? cloudBadge() : data.demo ? badge('library','演示环境') : ''}
          ${cloudMode ? html`<span class="muted date" id="last-sync">${syncLabel()}</span>` :
            html`<span class="muted date">${now[0]}年${Number(now[1])}月${Number(now[2])}日</span>`}
          <button class="square" data-act="refresh" title="刷新数据" aria-label="刷新数据">${icon('refresh')}</button>
        </div>
      </header>
      <div id="connection">${connectionWarning()}</div>
      <main class="content">${page === 'home' ? dashboard() : page === 'growth' ? growthReport() : listing()}</main>
    </div>
  </div>`.value
  if (page !== 'home' && page !== 'growth') drawTable()
}

function growthReport() {
  const stats = data.ops && data.ops.stats
  if (!stats) return empty('当前服务尚未提供运营数据，请更新校园服务后刷新。')
  const names = {direct:'直接进入', share:'活动分享', team:'组队邀请', assistant:'智能助手', feed:'关注动态'}
  const totals = ['viewed','submitted','approved','checked'].map(field => sum(stats.channels,field))
  const stages = ['首次查看','提交报名','有效报名','现场签到']
  const funnel = totals.map((value,i) => html`<div class="op-stage">
    <span>${stages[i]}</span><span class="grow">${progress(value,totals[0])}</span>
    <strong>${value}</strong><span>${totals[0] ? percent(value,totals[0]) + '%' : '—'}</span>
  </div>`)
  const retained = (title, row) => html`<div class="op-retention">
    <span>${title}</span>
    <strong>${row.eligible ? row.rate + '%' : '待观察'}</strong>
    <span class="small muted">${row.eligible ? row.returned + ' / ' + row.eligible + ' 人回访' : '暂无完整观察期'}</span>
  </div>`
  const breakdown = (title, note, first, rows, key) => html`<section class="panel op-breakdown">
    <div class="section"><h2>${title}</h2><p class="muted small">${note}</p></div>
    ${rows.length ? html`<div class="table-wrap"><table aria-label="${title}">
      <thead><tr><th>${first}</th><th>查看</th><th>提交报名</th><th>有效报名</th><th>签到</th><th>签到 / 有效</th></tr></thead>
      <tbody>${rows.map(row => html`<tr><td>${key(row)}</td><td>${row.viewed}</td><td>${row.submitted}</td>
        <td>${row.approved}</td><td>${row.checked}</td><td>${row.approved ? percent(row.checked,row.approved) + '%' : '—'}</td></tr>`)}</tbody>
    </table></div>` : empty('暂无可展示的数据')}
  </section>`
  return html`<div class="heading"><div><h1>增长与留存</h1><p class="muted">${admin ? '全校活动和文旅路线' : '仅本社团活动'} · 按北京时间统计</p></div>
    ${btn('eventForm','发布活动','','primary','plus')}</div>
    ${stats.saturated ? html`<p class="connection" role="status">本学期访问统计已达容量上限。新访客不再计入，报名和签到仍按实际记录汇总。</p>` : ''}
    ${stats.followsFull ? html`<p class="connection" role="status">本学期关注记录已达上限，已关注内容仍可查看和取关。请安排扩容或归档。</p>` : ''}
    <div class="op-report">
      <div class="overview">
        <section class="panel section">
          <h2>从查看到签到</h2>
          <p class="small muted">每人每场活动只计一次。仅统计先看详情再报名的人次，比例以首次查看为基数。</p>
          ${totals[0] ? html`<div class="op-flow">${funnel}</div>` : empty('还没有报名前的详情访问')}
          <div class="op-summary">
            <div>关注主办方<strong>${stats.followers} 人</strong></div>
            <div>参与过活动<strong>${stats.attendees} 人</strong></div>
            <div>至少签到两场<strong>${stats.repeat} 人</strong></div>
          </div>
        </section>
        <section class="panel section">
          <h2>首次访问后的留存</h2>
          <p class="small muted">${admin ? '已记录的首页、活动及路线访客' : '本社团活动详情访客'}共 ${stats.retention.people} 人。仅纳入观察日已结束的访客。</p>
          ${retained('次日',stats.retention.d1)}
          ${retained('第 7 天',stats.retention.d7)}
        </section>
      </div>
      ${breakdown('首次访问渠道','仅统计报名前首次打开详情的来源。点击分享按钮本身不计入访问。','渠道',
        stats.channels.filter(c => c.viewed), c => names[c.channel] || '其他')}
      ${breakdown('各场活动的实际进展','包含启用统计前的报名。已取消和未通过只算提交，待审核尚未计入有效报名。点击活动查看名单。','活动',
        stats.events, row => btn('roster',find(events,row.id)?.title || '查看报名',row.id,'link detail-link'))}
      ${admin && stats.routes.length ? html`<section class="panel op-breakdown">
        <div class="section"><h2>延边路线</h2><p class="muted small">按路线和账号去重。关注为当前人数，可直接从会员中心关注。</p></div>
        <div class="table-wrap"><table aria-label="延边路线"><thead><tr><th>路线</th><th>查看人数</th><th>关注人数</th></tr></thead>
          <tbody>${stats.routes.map(r => html`<tr><td>${r.name}</td><td>${r.viewed}</td><td>${r.followed}</td></tr>`)}</tbody>
        </table></div></section>` : ''}
    </div>`
}

function metric(iconName, label, value, detail, route, tone) {
  return html`<button class="metric panel" data-act="navigate" data-id="${route}">
    <div class="space"><span>${label}</span><span class="glyph ${tone}">${icon(iconName,20)}</span></div>
    <strong>${value}</strong><div class="small muted">${detail}</div></button>`
}
function taskLink(label, count, route, status) {
  return html`<button class="todo space" data-act="navigate" data-id="${route}" data-status="${status}">
    <span>${label}</span><span class="flex"><b>${count}</b>${icon('next',15)}</span></button>`
}
function dashboard() {
  const pending = identities.filter(u => u.status === 'pending').length
  const waiting = pendingReviews()
  const checked = signups.filter(s => s.status === 'checked').length
  const active = events.filter(e => e.end > Date.now()).sort((a,b) => a.start - b.start)
  const out = loans.filter(l => l.status === 'borrowed').length
  const due = loans.filter(l => loanState(l) === 'overdue').length
  const reserved = loans.filter(l => l.status === 'reserved').length
  const approved = sum(events, 'joined')
  return html`<section class="banner">
    ${new Markup(campusArt.innerHTML)}
    <div><h1>${data.me.club || data.me.name || '同学'}，你好</h1>
      <p>${organizer ? '这里汇总了你负责的校园活动和图书流通情况。' :
        allowed('books') ? '你可以管理自己的共享图书。活动报名、借书和续借请使用小程序。' :
        '请在齐场小程序的身份页申请校园认证，再使用管理功能。'}</p>
    </div></section>
    ${!allowed('books') ? '' : html`<section class="metrics">
      ${organizer ? [
        metric('calendar','负责的活动',events.length,'未结束 ' + active.length + ' 场','events','blue'),
        metric('signups','有效报名',approved,'已签到 ' + checked + ' 人次','signups','teal')
      ] : ''}
      ${metric('books','管理图书',sum(books,'total'),books.length + ' 种 · 在架可借 ' + sum(books.filter(b => b.active),'available') + ' 册','books','purple')}
      ${metric('loans','在借册数',out,'待取 ' + reserved + ' 册 · 逾期 ' + due + ' 册','loans','gold')}
    </section>
    <div class="overview">
      <section class="panel section">
       ${organizer ? html`<div class="space"><h2>近期活动</h2>${btn('navigate','全部活动','events','link','arrow')}</div>
       ${active.length ? active.slice(0,4).map(e => html`<button class="event-line" data-act="roster" data-id="${e.id}">
          <div class="day">${localTime(e.start).slice(8,10)}<small>${Number(localTime(e.start).slice(5,7))} 月</small></div>
          <div class="grow">${nameCell(e.title,localTime(e.start).slice(-5) + ' · ' + e.place)}</div>
          <div class="occupancy">${e.joined} / ${e.capacity} 人${progress(e.joined,e.capacity)}</div>
          ${badge(eventState(e))}${icon('next',16)}
        </button>`) : empty('暂无待开展的活动',btn('eventForm','发布活动','','outline','plus'))}` :
        html`<div class="space"><h2>我的共享图书</h2>${btn('navigate','图书管理','books','link','arrow')}</div>
        ${books.length ? books.slice(0,4).map(b=>html`<button class="event-line" data-act="circulation" data-id="${b.id}">
          ${bookTitle(b)}${badge(b.active ? 'active' : 'inactive')}${icon('next',16)}</button>`)
          : empty('还没有发布共享图书',btn('bookForm','新增共享书','','outline','plus'))}`}
      </section>
      <section class="panel section"><h2>待办事项</h2>
        ${admin ? taskLink('身份与社团审核',pending,'identity','pending') : ''}
        ${admin ? taskLink('学生待分班',classMembers().filter(u=>!u.className).length,'classes','unassigned') : ''}
        ${organizer ? taskLink('报名审核',waiting,'signups','pending') : ''}
        ${taskLink('预约待取书',reserved,'loans','reserved')}
        ${taskLink('逾期未归还',due,'loans','overdue')}
        <div class="quick">${organizer ? btn('eventForm','发布活动','','primary','plus') : ''}
        ${btn('bookForm','新增图书','','outline','books')}</div>
      </section>
    </div>`}`
}
function empty(text, extra='') {
  return html`<div class="empty">${icon('signups',32)}<p>${text}</p>${extra}</div>`
}
function bookTitle(b) {
  return html`<div class="flex"><span class="book ${b.source}">${icon('books',16)}</span>
    <div class="grow">${nameCell(b.title,b.author)}</div></div>`
}
function operations(...buttons) { return html`<div class="actions">${buttons}</div>` }
function classMembers() {
  return data.users.filter(u=>u.role !== 'admin' && u.status === 'approved')
}
function classNames() {
  const all = [...classMembers().map(u=>u.className),...(data.schoolSchedules || []).map(a=>a.audience)]
  return [...new Set(all.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-CN'))
}
function classOptions() {
  return html`<datalist id="class-names">${classNames().map(n=>html`<option value="${n}"></option>`)}</datalist>`
}
const dayMs = 86400000
const dateText = ms => localTime(ms).slice(0,10)
const timeText = ms => localTime(ms).slice(11)
const weekday = ms => '周' + '日一二三四五六'[new Date(ms + 8 * 3600000).getUTCDay()]
function recurrence(r) {
  return r.repeat ? (r.repeat === 1 ? '每' : '隔周 · ') + weekday(r.start) + ' · 至 ' + dateText(r.until) : '单次'
}
function nextClass(r, now) {
  if (r.end > now) return r.start
  if (!r.repeat) return null
  const period = r.repeat * 7 * dayMs
  const next = r.start + (Math.floor((now - r.end) / period) + 1) * period
  return next < r.until + dayMs ? next : null
}
function lastClass(r) {
  if (!r.repeat) return r.start
  const period = r.repeat * 7 * dayMs
  return r.start + Math.floor((r.until-asTime(dateText(r.start)+'T00:00'))/period)*period
}
function scheduleList() {
  const now = Date.now()
  const rows = (data.schoolSchedules || []).map(r=>({...r,group:'class:'+r.audience,next:nextClass(r,now)}))
  rows.sort((a,b)=>a.next && b.next ? a.next-b.next : a.next ? -1 : b.next ? 1 : b.end-a.end)
  const scope = classNames().map(n=>['class:'+n,n])
  return {
    note:'按北京时间发布。本班学生会自动看到安排，个人课表仅本人可见。',
    search:'课程、考试、班级、教师、地点', rows,
    statuses:['course','exam'], status:r=>r.kind,
    scope, scopeKey:'group', all:'全部班级',
    primary:operations(btn('navigate','学生分班','classes','outline','people'),
      btn('scheduleForm','发布安排','','primary','plus')),
    columns:['课程或考试','班级 / 教师','最近一次与地点','重复安排','管理'],
    cells:r=>[
      html`<button class="detail-link schedule-name" data-act="scheduleInfo" data-id="${r.id}">
        <span class="badge ${r.kind === 'exam' ? 'orange' : 'blue'}">${labels[r.kind]}</span>
        <span class="name">${r.title}</span></button>`,
      nameCell(r.audience,r.teacher),
      html`<div class="schedule-time">${dateText(r.next || lastClass(r))} ${weekday(r.start)}<br>
        <strong>${timeText(r.start)} – ${timeText(r.end)}</strong></div>
        <div class="muted small">${r.place}</div>`,
      html`<div class="muted">${r.repeat ? recurrence(r) : '单次'}</div>
        ${!r.next ? badge('ended') : r.next <= now ? badge('open','进行中') : ''}`,
      operations(btn('scheduleEdit','编辑',r.id),btn('withdrawSchedule','撤回',r.id,'link red'))
    ]
  }
}
function classesList() {
  const rows = classMembers().map(u=>({...u,group:'class:'+(u.className || '')}))
  rows.sort((a,b)=>Number(!!a.className)-Number(!!b.className) || (a.className || '').localeCompare(b.className || '','zh-CN'))
  return {
    note:'仅已认证的学生与社团负责人可以分班。班名须与课程和考试中的班级完全一致。',
    search:'姓名、学号、班级、学校', rows,
    statuses:['unassigned','assigned'], status:r=>r.className ? 'assigned' : 'unassigned',
    scope:classNames().map(n=>['class:'+n,n]),scopeKey:'group',all:'全部班级',
    primary:btn('navigate','课程与考试','schedules','primary','timetable'),
    columns:['学生 / 学号','学校','身份','当前班级','管理'],
    cells:r=>[nameCell(r.name,r.number),r.school,roleNames[r.role],
      r.className ? nameCell(r.className) : badge('pending','待分班'),
      operations(btn('assignClass',r.className?'调整班级':'分配班级',r.id),
        r.className ? btn('clearClass','解除分班',r.id,'link red') : '')]
  }
}
function setupList() {
  switch (page) {
    case 'classes': return classesList()
    case 'schedules': return scheduleList()
    case 'identity': return {
      note:'请对照校内记录核实学校、姓名、学号及负责人资格。', search:'姓名、学号、社团',
      rows:identities, statuses:['pending','approved','rejected'],
      scope:[['verify','学生身份'],['verifyClub','社团负责人']], scopeKey:'kind', all:'全部申请类型',
      columns:['申请人','学校','申请类型','社团','状态','审核操作'],
      cells:r => [nameCell(r.name,r.number),r.school,r.type,r.kind === 'verifyClub' ? r.club : '—', badge(r.status),
        r.status === 'pending' ? operations(btn(r.kind,'通过',r.id), btn(r.kind+'No','驳回',r.id,'link red')) : '—']
    }
    case 'events': return {
      note:'按北京时间发布活动。物资管理请进入小程序内对应的活动。', search:'活动、主办方、场地',
      rows:events, statuses:['open','full','closed','ended'], status:eventState,
      primary:btn('eventForm','发布活动','','primary','plus'),
      columns:['活动 / 主办方','开始时间与地点','报名 / 名额','待审','状态','管理'],
      cells:r => [html`<button class="detail-link" data-act="eventInfo" data-id="${r.id}">${nameCell(r.title,r.organizer + ' · ' + r.category)}</button>`,
        nameCell(stamp(r.start),r.place),html`<div class="occupancy">${r.joined} / ${r.capacity}${progress(r.joined,r.capacity)}</div>`,
        r.pending,badge(eventState(r)),operations(btn('roster','名单',r.id),r.end > Date.now() ? btn('checkin','签到',r.id) : '',
        !r.closed && r.deadline > Date.now() ? btn('closeEvent','停止报名',r.id,'link red') : '')]
    }
    case 'signups': return {
      note:'选择活动查看名单，审核报名，或输入同学出示的签到码。', search:'姓名、学号、活动',
      rows:signups, statuses:['pending','approved','checked','rejected','cancelled'],
      scope:events.map(e=>[e.id,e.title]), scopeKey:'eventId', all:'全部活动',
      primary:operations(btn('export','导出名单','','outline','download'), btn('checkin','签到核销',filter.scope,'primary','scan')),
      columns:['报名人','活动','状态','活动评价','操作'],
      cells:r => [nameCell(r.name,r.number),r.title,badge(r.status),r.rating ? nameCell(r.rating+' / 5 分',r.feedback) : '—',
        find(events,r.eventId).end <= Date.now() ? '—' : r.status === 'pending'
          ? operations(btn('reviewSignup','通过',r.id),btn('reviewSignupNo','驳回',r.id,'link red'))
          : r.status === 'approved' ? btn('checkin','核销签到码',r.eventId) : '—']
    }
    case 'books': return {
      note:admin ? '统一管理学校馆藏与同学共享书，暂停预约后仍可办理已有借还。' : '管理你发布的共享图书，借阅和续借请使用小程序。',
      search:'书名、作者、ISBN、位置', rows:books, statuses:['active','inactive'],
      status:b=>b.active ? 'active':'inactive', scope:admin ? [['library','学校馆藏'],['peer','同学共享']] : null,
      scopeKey:'source',all:'全部来源',primary:btn('bookForm','新增图书','','primary','plus'),
      columns:['图书 / 作者','来源 / 提供者','取书地点','可借 / 总数','借期','状态','管理'],
      cells:r=>[html`<button class="detail-link" data-act="bookInfo" data-id="${r.id}">${bookTitle(r)}</button>`,
        html`${badge(r.source)}<div class="small muted">${r.ownerName}</div>`,r.location,
        (r.active ? r.available : 0)+' / '+r.total,r.days+' 天',badge(r.active ? 'active':'inactive'),
        operations(btn('circulation','借还',r.id),btn('toggleBook',r.active?'下架':'上架',r.id,r.active?'link red':'link'))]
    }
    case 'loans': return {
      note:'预约保留 24 小时。取书时核销票码，收到实物后再确认归还。', search:'书名、姓名、学号',
      rows:loans, statuses:['reserved','borrowed','overdue','returned','cancelled','expired'], status:loanState,
      scope:books.map(b=>[b.id,b.title + ' · ' + b.ownerName]), scopeKey:'bookId', all:'全部图书',
      primary:btn('checkout','取书核销',filter.scope,'primary','scan'),
      columns:['借阅人','书名','来源','状态','取书截止 / 应还时间','操作'],
      cells:r=>[nameCell(r.name,r.number),r.title,badge(find(books,r.bookId).source),badge(loanState(r)),
        nameCell(stamp(r.dueAt || r.expiresAt),r.renewed?'已续借':''),
        r.status === 'reserved' ? btn('checkout','核销取书码',r.bookId) :
        r.status === 'borrowed' ? btn('returnBook','确认归还',r.id) : '—']
    }
  }
}
function options(rows, selected) {
  return rows.map(([key,text]) => html`<option value="${key}" ${selected === key ? 'selected' : ''}>${text}</option>`)
}
function listing() {
  const list = setupList()
  if (list.scope && !list.scope.some(([key])=>key === filter.scope)) filter.scope = 'all'
  return html`<div class="space heading"><div><h1>${pages[page][0]}</h1><p class="muted">${list.note}</p></div>${list.primary}</div>
    <section class="panel ${page==='schedules' || page==='classes' ? 'academic-list' : ''}">
      <div class="tools">
        <div class="search">${icon('search',18)}<input id="query" type="search" value="${filter.query}" placeholder="${list.search}" aria-label="搜索${list.search}"></div>
        ${list.scope ? html`<select id="scope" aria-label="${list.all}">${options([['all',list.all],...list.scope],filter.scope)}</select>` : ''}
        ${btn('reset','重置','','link')}
      </div>
      <div id="results"></div>
    </section>`
}
function resolveList(list, useStatus=true) {
  const q = filter.query.trim().toLowerCase()
  return list.rows.filter(r => (filter.scope === 'all' || filter.scope === r[list.scopeKey]) &&
    (!useStatus || filter.status === 'all' || filter.status === (list.status ? list.status(r) : r.status)) &&
    (!q || [r.name,r.number,r.club,r.school,r.title,r.category,r.organizer,r.place,r.author,r.isbn,r.ownerName,r.location,
      r.className,r.teacher,r.audience]
      .some(v => v && v.toLowerCase().includes(q))))
}
function drawTable() {
  const list = setupList()
  const base = resolveList(list,false)
  const rows = resolveList(list)
  const totalPages = Math.max(1,Math.ceil(rows.length/10))
  filter.index = Math.max(1,Math.min(filter.index,totalPages))
  const slice = rows.slice((filter.index-1)*10,filter.index*10)
  const tab = (status,count) => html`<button data-act="tab" data-id="${status}" class="${filter.status === status ? 'selected' : ''}">${labels[status] || '全部'} <span>${count}</span></button>`
  const event = page === 'signups' && find(events,filter.scope)
  const selectedBook = page === 'loans' && find(books,filter.scope)
  const roster = event ? signups.filter(s=>s.eventId===event.id) : []
  const ratings = roster.filter(s=>s.rating)
  const checked = roster.filter(s=>s.status==='checked').length
  const bookIds = page === 'books' ? new Set(base.map(b=>b.id)) : null
  document.querySelector('#results').innerHTML = html`
    ${event ? html`<div class="context">${event.title}　已报名 ${event.joined} / ${event.capacity}　签到 ${checked} 人${event.joined ? ' · 签到率 ' + percent(checked,event.joined) + '%' : ''}　
    ${ratings.length ? '平均评分 ' + (sum(ratings,'rating') / ratings.length).toFixed(1) + ' / 5' : ''}</div>` : ''}
    ${selectedBook ? html`<div class="context">${selectedBook.title}　${selectedBook.location}　现存 ${selectedBook.available} / ${selectedBook.total} 册</div>` : ''}
    ${page === 'books' ? html`<div class="context">共 ${base.length} 种 · ${sum(base,'total')} 册　
      ${admin ? '馆藏 ' + sum(base.filter(b=>b.source==='library'),'total') + ' 册 · 同学共享 ' + sum(base.filter(b=>b.source==='peer'),'total') + ' 册　' : ''}
      在架可借 ${sum(base.filter(b=>b.active),'available')} 册　借出 ${loans.filter(l=>l.status==='borrowed' && bookIds.has(l.bookId)).length} 册</div>` : ''}
    <div class="tabs">${tab('all',base.length)}${list.statuses.map(s => tab(s,base.filter(r => (list.status ? list.status(r):r.status)===s).length))}</div>
    ${slice.length ? html`<div class="table-wrap"><table><thead><tr>${list.columns.map(c=>html`<th>${c}</th>`)}</tr></thead>
      <tbody>${slice.map(r=>html`<tr>${list.cells(r).map((c,i)=>html`<td data-label="${list.columns[i]}">${c}</td>`)}</tr>`)}</tbody>
      </table></div>` : empty('暂无符合条件的记录',filter.query || filter.scope !== 'all' || filter.status !== 'all' ? btn('reset','清空筛选') : '')}
    <footer>共 ${rows.length} 条<div class="flex">
      <button class="square" aria-label="上一页" data-act="prev" ${filter.index <= 1 ? 'disabled' : ''}>${icon('left',16)}</button>
      ${filter.index} / ${totalPages}
      <button class="square" aria-label="下一页" data-act="next" ${filter.index >= totalPages ? 'disabled' : ''}>${icon('next',16)}</button></div></footer>`.value
}

function dialog(title, body, action='', submit='确认', id='', danger=false) {
  modal.innerHTML = html`<form data-action="${action}" data-id="${id}">
    <div class="space dialog-title"><h2 id="dialog-title">${title}</h2>
      <button type="button" aria-label="关闭" data-act="cancel" class="square">${icon('close')}</button></div>
    <div class="dialog-body">${body}<div role="alert" class="error"></div></div>
    <div class="dialog-foot">${btn('cancel',action ? '取消':'关闭','','outline')}
      ${action ? html`<button class="primary ${danger ? 'warn' : ''}" type="submit">${submit}</button>` : ''}</div>
  </form>`.value
  modal.showModal()
  const input = modal.querySelector('input[name=code], input[name=title]')
  if (input) input.focus()
}
function codeField(label) {
  return html`<label>${label}<input name="code" class="code" pattern="[A-Za-z0-9]{10}" minlength="10" maxlength="10"
      required autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="10 位大写字母或数字"></label>`
}
function eventForm() {
  const tomorrow = localTime(Date.now()+86400000).slice(0,10)
  dialog('发布校园活动',html`<div class="form-grid">
    <label class="span">活动名称<input name="title" maxlength="80" required placeholder="输入活动名称"></label>
    <label>活动类别<input name="category" list="categories" maxlength="24" required placeholder="选择或输入">
      <datalist id="categories">${['社团','艺术','运动','公益','讲座','竞赛'].map(c=>html`<option value="${c}"></option>`)}</datalist></label>
    <label>活动地点<input name="place" maxlength="100" required></label>
    <label>开始时间（北京时间）<input name="start" type="datetime-local" required value="${tomorrow}T14:00"></label>
    <label>结束时间<input name="end" type="datetime-local" required value="${tomorrow}T16:00"></label>
    <label>报名截止<input name="deadline" type="datetime-local" required value="${tomorrow}T12:00"></label>
    <label>活动名额<input name="capacity" type="number" required min="1" max="9999" value="30"></label>
    <label class="span checkbox"><input type="checkbox" name="review">报名需审核通过后领取签到码</label>
    <label class="span">活动说明（选填）<textarea name="description" rows="3" maxlength="1500"></textarea></label>
    <label class="span">活动海报（选填，JPEG 或 PNG，最多 100 KiB）<input type="file" name="poster" accept="image/jpeg,image/png"></label>
  </div>`,'createEvent','确认发布')
}
function assignClass(id, remove=false) {
  const member = find(classMembers(),id)
  if (!member) return toast('成员状态已变化，请刷新后重试',true)
  const title = remove ? '解除分班' : member.className ? '调整班级' : '分配班级'
  dialog(title,html`
    <input type="hidden" name="classVersion" value="${member.classVersion || 0}">
    <dl><dt>学生</dt><dd>${member.name} · ${member.number}</dd><dt>原班级</dt><dd>${member.className || '待分班'}</dd></dl>
    ${remove ? html`<input type="hidden" name="className" value="">
      <p class="confirmation">解除后，这位同学将不再看到原班级课程和考试。个人安排会保留。</p>` :
    html`<label>班级名称<input name="className" list="class-names" maxlength="48" required autocomplete="off"
      value="${member.className || ''}" placeholder="选择已有班级或输入完整班名"></label>${classOptions()}
      <p class="muted">确认后自动同步新班级的全部课程和考试，原班级安排将移除。个人安排会保留。</p>`}`,
    'assignClass',remove?'确认解除':'确认分班',id,remove)
}
function scheduleForm(id) {
  const row = id && find(data.schoolSchedules,id)
  if (id && !row) return toast('该安排已撤回，请刷新后重试',true)
  const tomorrow = dateText(Date.now()+dayMs)
  const r = row || {
    kind:filter.status === 'exam'?'exam':'course',title:'',place:'',teacher:'',note:'',
    audience:filter.scope.startsWith('class:') ? filter.scope.slice(6) : '',
    start:asTime(tomorrow+'T08:00'),end:asTime(tomorrow+'T09:40'),repeat:0,until:0
  }
  dialog(id?'编辑安排':'发布安排',html`
    ${id ? html`<input type="hidden" name="version" value="${r.version}">` : ''}
    <div class="form-grid schedule-grid">
      <label>类型<select name="kind">${options([['course','课程'],['exam','考试']],r.kind)}</select></label>
      <label>课程或考试名称<input name="title" required value="${r.title}" placeholder="如 高等数学" maxlength="60"></label>
      <label>班级<input name="audience" list="class-names" required maxlength="48" value="${r.audience}"
        placeholder="选择班级或输入完整班名" autocomplete="off">${classOptions()}</label>
      <label>教师（选填）<input name="teacher" value="${r.teacher}" maxlength="32"></label>
      <label>日期（北京时间）<input name="date" type="date" value="${dateText(r.start)}" required></label>
      <label>地点<input name="place" value="${r.place}" required maxlength="60" placeholder="教学楼与教室"></label>
      <label>开始时间<input name="startTime" type="time" value="${timeText(r.start)}" required></label>
      <label>结束时间<input name="endTime" type="time" value="${timeText(r.end)}" required></label>
      <label>重复安排<select name="repeat">${options([['0','单次'],['1','每周'],['2','隔周']],String(r.repeat))}</select></label>
      <label data-end-date>截止日期（含当天）<input name="untilDate" type="date" value="${r.until ? dateText(r.until) : ''}"></label>
      <label class="span">备注（选填）<textarea name="note" maxlength="180" rows="2"
        placeholder="如 考试请携带学生证">${r.note}</textarea></label>
      <div class="span schedule-visibility" role="status">${icon('info',16)}<span id="audience-preview"></span></div>
    </div>`,'publishSchedule',id?'保存并同步':'确认发布',id)
  updateScheduleFields(modal.querySelector('form'))
}
function updateScheduleFields(form) {
  const {kind,repeat,untilDate,date,audience} = form.elements
  repeat.disabled = kind.value === 'exam'
  if (repeat.disabled) repeat.value='0'
  const repeating = !!Number(repeat.value)
  untilDate.closest('label').hidden = !repeating
  untilDate.required = repeating
  untilDate.disabled = !repeating
  const day = asTime(date.value+'T00:00')
  if (Number.isFinite(day) && repeating) {
    untilDate.min = dateText(day + Number(repeat.value)*7*dayMs)
    untilDate.max = dateText(day + 366*dayMs)
  }
  const name = audience.value.trim()
  const count = name ? classMembers().filter(u=>u.className === name).length : 0
  const original = form.dataset.id && find(data.schoolSchedules,form.dataset.id)
  const move = original && original.audience !== name && name
  form.querySelector('#audience-preview').textContent =
    (move ? '原班级「'+original.audience+'」中将移除这项安排。' : '') +
    (!name ? '填写班级后，仅该班成员会收到安排。' : count ? '将同步至「'+name+'」的 '+count+' 名成员。' :
      '「'+name+'」暂时没有成员。请核对班名，或在发布后为学生分班。')
}
function scheduleDetails(id, withdraw=false) {
  const r = find(data.schoolSchedules,id)
  if (!r) return toast('该安排已变化，请刷新后重试',true)
  const details = [['班级',r.audience],['教师',r.teacher || '未填写'],['地点',r.place],
    [r.repeat?'首次上课':'日期',dateText(r.start)+' '+weekday(r.start)],
    ['北京时间',timeText(r.start)+' – '+timeText(r.end)],['重复安排',recurrence(r)]]
  dialog((withdraw?'撤回':'') + labels[r.kind]+' · '+r.title,html`
    <dl>${details.map(([k,v])=>html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>
    ${withdraw ? html`<input type="hidden" name="version" value="${r.version}">
      <p class="confirmation">确认撤回后，班级所有同学课表中的这项安排${r.repeat?'（含所有重复课次）':''}都会移除。</p>` :
      html`<p class="confirmation">${r.note || '暂无备注'}</p>`}`,
    withdraw ? 'withdrawSchedule' : '','确认撤回',id,withdraw)
}
function bookForm() {
  dialog('新增图书',html`<div class="form-grid">
    <label>书名<input name="title" maxlength="100" required></label>
    <label>作者<input name="author" maxlength="80" required></label>
    <label>来源<select name="source">${admin ? html`<option value="library">学校馆藏</option>` : ''}<option value="peer">我的共享书</option></select></label>
    <label>ISBN（选填）<input name="isbn" maxlength="32"></label>
    <label class="span">取书地点<input name="location" maxlength="100" required></label>
    <label>可借天数<input name="days" type="number" min="1" max="365" value="${admin ? 30:14}" required></label>
    <label>入库册数<input name="total" type="number" min="1" max="9999" value="1" required></label>
    <label class="span">图书说明（选填）<textarea name="description" rows="3" maxlength="1000"></textarea></label>
  </div>`,'createBook','发布上架')
}
function redeem(action, id) {
  const event = action === 'checkin'
  const rows = event ? events.filter(e=>e.end > Date.now()) : books
  if (!rows.length) return toast(event ? '没有可签到的活动' : '暂无可核销的图书',true)
  if (id !== 'all' && !find(rows,id)) return toast('该记录不可核销，请刷新数据',true)
  dialog(event ? '签到核销':'取书核销',html`
    <label>${event ? '活动':'图书'}<select required name="${event?'eventId':'bookId'}">
      ${options([['','请选择'+(event?'活动':'图书')],...rows.map(r=>[r.id,r.title+' · '+(event ? stamp(r.start) : r.location)])],id)}
    </select></label>
    <p class="muted">请核对现场信息，使用扫码枪或输入同学小程序中的票码。确认后票码立即失效。</p>
    ${codeField(event?'签到码':'取书码')}`,action,'确认核销')
}
function confirmOperation(action, id) {
  const approve = !action.endsWith('No')
  const type = action.replace(/No$/,'')
  let title, text, warning = !approve, revisionField = ''
  if (type === 'verify' || type === 'verifyClub') {
    const u = find(data.users,id)
    const revision = (type === 'verifyClub' ? u.clubRevision : u.profileRevision) || 0
    revisionField = html`<input type="hidden" name="applicationRevision" value="${revision}">`
    title = (approve ? '通过':'驳回') + (type === 'verifyClub' ? '社团负责人申请':'学生认证')
    text = [u.school,u.name,u.number,type==='verifyClub' ? u.club:''].filter(Boolean).join(' · ')
  } else if (type === 'reviewSignup') {
    const s = find(signups,id)
    title = approve ? '通过活动报名':'驳回活动报名'
    text = [s.title,s.name,s.number].join(' · ')
  } else if (type === 'toggleBook') {
    const b = find(books,id)
    title = b.active ? '下架图书':'重新上架'
    warning = b.active
    text = '《'+b.title+'》'+(b.active ? '将停止新预约，已有预约和借阅仍可办理。' : '将重新接受预约。')
  } else if (type === 'closeEvent') {
    title = '停止报名'
    text = '《'+find(events,id).title+'》停止后无法重新开放报名。已有报名仍可审核及签到。'
    warning = true
  } else {
    const l = find(loans,id)
    title = '确认归还'
    text = '请确认已收到 '+l.name+'（'+l.number+'）归还的《'+l.title+'》，确认后库存将恢复。'
  }
  dialog(title,html`<p class="confirmation">${text}</p>${revisionField}`,action,'确认',id,warning)
}
function info(action,id) {
  const activity = action === 'eventInfo'
  const row = find(activity ? events : books,id)
  const details = activity ? [
    ['主办方',row.organizer],['地点',row.place],['开始',stamp(row.start)],['结束',stamp(row.end)],
    ['报名截止',stamp(row.deadline)],['报名方式',row.review?'审核通过后参加':'免审核']
  ] : [['作者',row.author],['ISBN',row.isbn || '未填写'],['取书地点',row.location],['借期',row.days+' 天'],['提供者',row.ownerName]]
  const poster = activity && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(row.poster || '')
  dialog(row.title,html`${poster ? html`<img class="poster" alt="活动海报" src="${row.poster}">` : ''}
    <dl>${details.map(([k,v])=>html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>
    <p class="confirmation">${row.description || '暂无说明'}</p>`)
}
function exportList() {
  const rows = resolveList(setupList())
  if (!rows.length) return toast('当前筛选下没有可导出的记录',true)
  const cells = [['活动','姓名','学号','报名状态','评分','反馈'],
    ...rows.map(r=>[r.title,r.name,r.number,labels[r.status],r.rating || '',r.feedback])]
  function csv(value) {
    const s = String(value || '')
    return '"' + (/^\s*[=+\-@＝＋－＠]|^[\t\r\n]/.test(s) ? "'" : '') + s.replaceAll('"','""') + '"'
  }
  const contents = cells.map(line=>line.map(csv).join(',')).join('\r\n')
  const link = document.createElement('a')
  link.download = '齐场校园-报名名单-'+localDay()+'.csv'
  link.href = URL.createObjectURL(new Blob(['\ufeff',contents], {type:'text/csv;charset=utf-8'}))
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
function readPoster(file) {
  if (!file || !file.name) return ''
  if (!/^(image\/jpeg|image\/png)$/.test(file.type) || file.size > 100*1024)
    throw new Error('请选择 100 KiB 以内的 JPEG 或 PNG 海报')
  return new Promise((resolve,reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('海报读取失败，请重新选择'))
    reader.readAsDataURL(file)
  })
}
async function submitForm(form) {
  const values = Object.fromEntries(new FormData(form))
  const { action, id } = form.dataset
  const approve = !action.endsWith('No')
  const type = action.replace(/No$/,'')
  let payload
  switch (type) {
    case 'pairLogin': {
      const code = String(values.code || '').trim().toUpperCase()
      if (!/^[A-Z0-9]{10}$/.test(code)) throw new Error('请输入 10 位大写字母或数字')
      payload = { code }
      break
    }
    case 'createEvent':
      payload = { ...values, start:asTime(values.start), end:asTime(values.end), deadline:asTime(values.deadline),
        capacity:Number(values.capacity), review:!!values.review, poster:await readPoster(values.poster) }
      if (!(Date.now() < payload.deadline && payload.deadline <= payload.start && payload.start < payload.end))
        throw new Error('截止时间需在未来且不晚于开始时间，结束时间须晚于开始时间。')
      break
    case 'assignClass': {
      const className = values.className.trim()
      if (!className && form.elements.className.type !== 'hidden') throw new Error('请填写完整班名，解除分班请使用列表中的对应操作。')
      payload = {userId:id,className,classVersion:Number(values.classVersion)}
      break
    }
    case 'publishSchedule': {
      const {kind,title,place,teacher,audience,note,date,startTime,endTime,untilDate} = values
      const start = asTime(date+'T'+startTime), end = asTime(date+'T'+endTime)
      const repeat = kind === 'course' ? Number(values.repeat) : 0
      const until = repeat ? asTime(untilDate+'T00:00') : 0
      if (!title.trim() || !place.trim() || !audience.trim()) throw new Error('请填写名称、地点和班级。')
      if (!(end>start)) throw new Error('结束时间必须晚于开始时间，且在同一天。')
      const span = (until-asTime(date+'T00:00'))/dayMs
      if (repeat && !(span >= 7*repeat && span <= 366)) throw new Error('重复课程至少要有两次上课时间，跨度最多为 366 天。')
      payload = {kind,title,place,teacher,audience,note,start,end,repeat,until}
      if (id) Object.assign(payload,{id,version:Number(values.version)})
      break
    }
    case 'withdrawSchedule': payload = {id,version:Number(values.version)}; break
    case 'createBook': payload = { ...values, days:Number(values.days), total:Number(values.total) }; break
    case 'verify': case 'verifyClub': payload = { userId:id, approve, applicationRevision:Number(values.applicationRevision) }; break
    case 'reviewSignup': payload = {signupId:id,approve}; break
    case 'closeEvent': payload = {eventId:id}; break
    case 'toggleBook': payload = {bookId:id}; break
    case 'returnBook': payload = {loanId:id}; break
    default: payload = values
  }
  await update(type,payload)
}
async function update(action,payload) {
  let v
  try {
    v = await request(action,payload)
  } catch (err) {
    if (err instanceof LoginRequired) return showLogin()
    if (action === 'logout' && cloudMode) return showLogin(true)
    if (err instanceof ConnectionError || action === 'view') disconnect()
    throw err
  }
  if (action === 'logout') return showLogin()
  receive(v)
  if (modal.open && action !== 'view') modal.close()
  if (!page || ['switchActor','adminLogin','pairLogin'].includes(action))
    navigate(page ? 'home' : location.hash.slice(1))
  else if (action === 'createBook') navigate('books')
  else if (action === 'createEvent') navigate('events')
  else if (action === 'publishSchedule') navigate('schedules',{scope:'class:'+payload.audience.trim(),status:payload.kind})
  else render()
  toast(({view:'数据已刷新',checkin:'签到成功',checkout:'取书成功',returnBook:'已确认归还',
    publishSchedule:payload?.id ? '安排已更新' : '安排已发布',withdrawSchedule:'安排已撤回',
    assignClass:payload?.className ? '分班已更新' : '已解除分班',
    createEvent:'活动已发布',createBook:'图书已上架',switchActor:'演示身份已切换'})[action] || '操作成功')
}
async function run(job, form) {
  if (busy) return
  lastActivity = Date.now()
  stopSync()
  busy = true
  const error = form && form.querySelector('.error')
  if (error) error.textContent = ''
  document.body.classList.add('busy')
  try { await job() }
  catch (err) {
    if (error && error.isConnected) {
      error.textContent = err.message
      if (form.dataset.action === 'publishSchedule') error.scrollIntoView({block:'center'})
      if (offline) {
        error.insertAdjacentHTML('beforeend',html`<div class="actions">${btn('refresh','重试连接')}${btn('logout','退出登录','','link red')}</div>`.value)
      }
    }
    else {
      toast(err.message,true)
      if (data && document.querySelector('#actor')) document.querySelector('#actor').value = data.actor
    }
  } finally { busy = false; document.body.classList.remove('busy'); scheduleSync() }
}
function click(button) {
  const {act,id,status} = button.dataset
  switch (act) {
    case 'navigate': return navigate(id,{status:status || 'all'})
    case 'roster': return navigate('signups',{scope:id})
    case 'circulation': return navigate('loans',{scope:id})
    case 'menu': return document.querySelector('.layout').classList.toggle('expanded')
    case 'refresh': return update('view').then(() => {
      const error = modal.querySelector('.error')
      if (modal.open && error) error.textContent = '连接已恢复。请核实上次操作结果，避免重复提交。'
    })
    case 'logout': return update('logout')
    case 'retry': return boot()
    case 'reset': return navigate(page)
    case 'pairLogin': case 'adminLogin': loginMode = act; return showLogin()
    case 'tab': filter.status = id; filter.index = 1; return drawTable()
    case 'prev': case 'next': filter.index += act === 'next' ? 1:-1; return drawTable()
    case 'export': return exportList()
    case 'cancel': return modal.close()
    case 'eventForm': return eventForm()
    case 'assignClass': case 'clearClass': return assignClass(id,act === 'clearClass')
    case 'scheduleForm': case 'scheduleEdit': return scheduleForm(id)
    case 'scheduleInfo': case 'withdrawSchedule': return scheduleDetails(id,act === 'withdrawSchedule')
    case 'bookForm': return bookForm()
    case 'checkin': case 'checkout': return redeem(act,id)
    case 'eventInfo': case 'bookInfo': return info(act,id)
    default: return confirmOperation(act,id)
  }
}
document.addEventListener('click',event => {
  const button = event.target.closest('button[data-act]')
  if (button) run(()=>click(button))
})
document.addEventListener('submit',event => {
  event.preventDefault()
  run(()=>submitForm(event.target),event.target)
})
document.addEventListener('input',event => {
  lastActivity = Date.now()
  if (background) stopSync()
  scheduleSync()
  if (event.target.id === 'query') { filter.query = event.target.value; filter.index = 1; drawTable() }
  if (event.target.form?.dataset.action === 'publishSchedule' && ['kind','repeat','date','audience'].includes(event.target.name))
    updateScheduleFields(event.target.form)
})
document.addEventListener('change',event => {
  if (!cloudMode && event.target.id === 'actor') run(()=>update('switchActor',{actor:event.target.value}))
  if (event.target.id === 'scope') { filter.scope = event.target.value; filter.index = 1; render() }
})
function onFocus() {
  if (!cloudMode || !data || offline) return
  if (!foreground()) return stopSync()
  lastActivity = Date.now()
  sync()
}
window.addEventListener('focus', onFocus)
window.addEventListener('blur', stopSync)
document.addEventListener('visibilitychange', onFocus)
modal.addEventListener('cancel',event => { if (busy) event.preventDefault() })
modal.addEventListener('close',() => { if (!modal.open) modal.replaceChildren() })
async function boot() {
  try {
    const health = await request('health')
    cloudMode = health.cloud === true
    cliMode = cloudMode && health.transport === 'cli'
    const v = await request()
    if (v) { receive(v); navigate(location.hash.slice(1)) }
  } catch (err) {
    if (err instanceof LoginRequired) return showLogin()
    app.innerHTML = html`<div class="center-screen"><div class="panel section">
      <div class="space">${brand()}${cloudMode ? cloudBadge() : ''}</div><p>${err.message}</p>
      <div class="actions">${btn('retry','重新连接','','primary','refresh')}${btn('logout','退出登录','','outline','logout')}</div>
    </div></div>`.value
  }
}
run(boot)
