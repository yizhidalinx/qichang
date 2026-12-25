'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { places, cities, goods, routes, byId, filter } = require('../miniprogram/travel/lib')
const geo = require('../miniprogram/travel/data/geo')
const voice = require('../miniprogram/travel/data/voice')
const root = path.resolve(__dirname, '../miniprogram/travel')
const ids = places.map(p => p.id)

function textFields(row, keys, label = row.id) {
  for (const key of keys) {
    assert.ok(typeof row[key] === 'string' && row[key].trim(), label + ' 缺少 ' + key)
  }
}

test('景点、线路和文创的标识分别唯一，景点索引、筛选和配图有效', () => {
  for (const list of [places, routes, goods]) {
    const seen = new Set()
    for (const row of list) {
      assert.match(row.id, /^[a-z][a-zA-Z0-9_-]*$/)
      assert.ok(!seen.has(row.id.toLowerCase()), '重复标识 ' + row.id)
      seen.add(row.id.toLowerCase())
      textFields(row, ['name'])
    }
  }
  assert.ok(places.length >= 20)
  assert.equal(cities[0], '全部')
  assert.equal(new Set(cities).size, cities.length)
  assert.deepEqual(new Set(cities.slice(1)), new Set(['延吉市', '珲春市', '图们市', '龙井市', '和龙市', '汪清县', '敦化市', '安图县']))
  assert.deepEqual(new Set(places.map(p => p.city)), new Set(cities.slice(1)))
  assert.deepEqual(filter('', '全部'), places)
  for (const city of cities.slice(1)) {
    assert.deepEqual(filter('', city), places.filter(p => p.city === city))
  }
  for (const p of places) {
    textFields(p, ['spot', 'talk', 'address', 'tag', 'art'])
    assert.equal(byId(p.id), p)
    assert.ok(filter(p.name, p.city, p.tag).includes(p), p.id)
    assert.match(p.art, /^\/assets\/yb\/[\w-]+\.(jpg|png|webp)$/)
    assert.ok(fs.statSync(path.join(root, '..', p.art)).isFile(), p.art)
  }
})

test('景点、文创、线路均有独立于地图的出处，链接及可选日期格式合法', () => {
  for (const row of [...places, ...goods, ...routes]) {
    assert.ok(row.sources.some(s => s.url !== row.geo?.url), row.id + ' 缺少内容来源')
    for (const s of row.sources) {
      textFields(s, ['org', 'title', 'url', 'for'], row.id)
      assert.match(s.url, /^https?:\/\/[^\s]+$/, row.id)
      const url = new URL(s.url)
      assert.ok(url.hostname.includes('.') && !url.username && !url.password, row.id)
      if (s.date === '') continue
      assert.match(s.date, /^\d{4}-\d{2}-\d{2}$/, row.id)
      const date = new Date(s.date)
      assert.ok(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === s.date, row.id + ' 日期 ' + s.date)
    }
  }
})

test('咨询号码可为空，票务关键词取自渠道，文创展品与门店分开标注', () => {
  const phone = /^(?:1[3-9]\d{9}|0\d{2,3}-?\d{7,8}|(?:400|800)-?\d{3}-?\d{4})?$/
  for (const { id, ticket, keyword } of places) {
    textFields(ticket, ['info'], id)
    assert.match(ticket.phone, phone, id)
    assert.equal(typeof ticket.channel, 'string', id)
    assert.equal(Boolean(keyword), Boolean(ticket.channel.trim()), id)
    assert.ok(ticket.channel.includes(keyword), id)
  }
  assert.ok(goods.length >= 9)
  for (const g of goods) {
    textFields(g, ['category', 'shop', 'story', 'tip', 'channel'])
    assert.ok(cities.slice(1).includes(g.city), g.id)
    assert.match(g.phone, phone, g.id)
    assert.equal(g.exhibit, g.address.trim() === '', g.id)
  }
})

test('已核实的地图标点属于景点并保留原始地点页，其余景点保留地址', () => {
  assert.ok(Object.keys(geo).length >= 10)
  for (const id of Object.keys(geo)) assert.ok(byId(id), '孤立标点 ' + id)
  for (const p of places) {
    if (!geo[p.id]) {
      assert.equal(p.geo, null, p.id)
      textFields(p, ['address'])
      continue
    }
    const { latitude, longitude, name, url } = p.geo
    assert.deepEqual(p.geo, geo[p.id])
    textFields(p.geo, ['name', 'url'], p.id)
    // 宽松的区域范围，拦截经纬度倒置、零值或异地标点。
    assert.ok(Number.isFinite(latitude) && latitude > 40 && latitude < 45, p.id)
    assert.ok(Number.isFinite(longitude) && longitude > 125 && longitude < 132, p.id)
    assert.ok(p.sources.some(s => s.url === url && s.title === name && s.for === '地图标点'), p.id)
  }
})

test('路线站点可查，分天顺序与停留时间有效，所有景点至少归属一条路线', () => {
  const covered = new Set()
  for (const r of routes) {
    textFields(r, ['tag', 'excerpt', 'note'])
    assert.ok(r.stops.length >= 2, r.id)
    let lastDay = 1
    for (const { id, day, hours } of r.stops) {
      assert.ok(byId(id), r.id + ' 引用未知景点 ' + id)
      covered.add(id)
      if (day !== '') {
        assert.ok(Number.isInteger(day) && day >= lastDay, r.id + ' 天数 ' + day)
        lastDay = day
      }
      assert.ok(hours === '' || (Number.isFinite(hours) && hours > 0 && hours <= 24), r.id + ' 时长 ' + hours)
    }
  }
  assert.deepEqual(ids.filter(id => !covered.has(id)), [], '缺少推荐线路的景点')
  assert.ok(routes.length >= 10)
})

test('讲解、时长索引、MP3 逐一匹配，音频头和生成时的文稿摘要一致', () => {
  const dir = path.join(root, 'audio')
  const extra = path.join(root,'../travelAudio')
  const files = [dir,extra].flatMap(d=>fs.readdirSync(d)).filter(file => /\.mp3$/i.test(file))
  for(const d of [dir,extra]){
    const size=fs.readdirSync(d).filter(f=>f.endsWith('.mp3')).reduce((n,f)=>n+fs.statSync(path.join(d,f)).size,0)
    assert.ok(size<=1800*1024,'语音分包超出预算')
  }
  assert.deepEqual(files.sort(), ids.map(id => id + '.mp3').sort())
  assert.deepEqual(new Set(Object.keys(voice)), new Set(ids))
  const digest = createHash('sha256')
  for (const [id, seconds] of Object.entries(voice)) {
    const p = byId(id)
    assert.equal(p.seconds, seconds, id)
    assert.ok(Number.isInteger(seconds) && seconds > 0, id)
    const mp3 = fs.readFileSync(path.join(root, '..', p.audio))
    // encode-yanbian-voice.py 生成无 ID3 前缀的 MPEG-2 Layer III 单声道。
    assert.equal(mp3.readUInt16BE(0) & 0xfffe, 0xfff2, id + ' 帧头')
    assert.equal(mp3[3] >> 6, 3, id + ' 声道')
    const bitrate = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160][mp3[2] >> 4]
    assert.ok(bitrate && Math.abs(mp3.length / (bitrate * 125) - seconds) <= 0.51, id + ' 时长')
    // 对齐构建脚本的 json.dumps([id, talk, sha256])，在纯 Node 环境也能查出字幕改动后漏重建的语音。
    const hash = createHash('sha256').update(mp3).digest('hex')
    const row = [id, p.talk, hash].map(s => JSON.stringify(s)).join(', ')
    digest.update('[' + row.replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + ']')
  }
  const manifest = fs.readFileSync(path.join(root, 'data/voice.js'), 'utf8')
  assert.ok(manifest.includes('Text and MP3 digest ' + digest.digest('hex')), '请运行 tools/build-yanbian-voice.ps1 同步讲解与音频')
})
