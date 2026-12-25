'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { parseSchedule } = require('../miniprogram/core/campus-schedule-text')

// 2026-12-19 Saturday, 00:30 in Beijing, still Friday in UTC.
const now = Date.UTC(2026, 11, 18, 16, 30)
const parse = text => parseSchedule(text, now)

test('粘贴每周课程，提取教师、教室和跨年截止日期', () => {
  const course = '高等数学 2026年12月21日 08:00-09:40 教三楼201 张老师 每周 至2027年1月18日'
  const expected = {
    kind: 'course', title: '高等数学', place: '教三楼201', teacher: '张老师', note: '',
    date: '2026-12-21', startTime: '08:00', endTime: '09:40', repeat: 1, untilDate: '2027-01-18'
  }
  assert.deepEqual(parse(course), expected)
  assert.deepEqual(parse('课程：' + course), expected)
})

test('粘贴考试通知，座位进备注，考试不重复', () => {
  const exam = parse('大学英语考试 12月25日 14:00-16:00 考场：一教302 座位：18')
  assert.deepEqual(exam, {
    kind: 'exam', title: '大学英语考试', place: '一教302', teacher: '', note: '座位：18',
    date: '2026-12-25', startTime: '14:00', endTime: '16:00', repeat: 0, untilDate: ''
  })
  assert.equal(parse('补考 12月25日 14:00-16:00 每周').repeat, 0)
})

test('多行标签和全角字符，忽略备注中的其他时间和地点', () => {
  const item = parse('考试科目：大学英语\r\n考场：第一教学楼 Ｂ－２０２\r\n考试日期：２０２７／０１／０２\r\n考试时间：下午２：３０～４：００\r\n座位号：０８\r\n备注：１３：５０前到东门集合')
  assert.deepEqual(item, {
    kind: 'exam', title: '大学英语', place: '第一教学楼 B-202', teacher: '',
    note: '座位号：08\n13:50前到东门集合', date: '2027-01-02',
    startTime: '14:30', endTime: '16:00', repeat: 0, untilDate: ''
  })
})

test('课程标签顺序可变，支持隔周和单独的下课时间', () => {
  const item = parse('上课地点：理科楼 B210\n重复：隔周\n课程名称：编译原理\n上课时间：周二 上午8点半\n下课时间：9时40分\n结束日期：1月19日\n任课教师：赵平')
  assert.deepEqual(item, {
    kind: 'course', title: '编译原理', place: '理科楼 B210', teacher: '赵平', note: '',
    date: '2026-12-22', startTime: '08:30', endTime: '09:40', repeat: 2, untilDate: '2027-01-19'
  })
})

test('北京时间相对日、自然周和未指定年份的下一次月日', () => {
  for (const [text, date] of Object.entries({
    今天: '2026-12-19', 明天: '2026-12-20', 后天: '2026-12-21',
    本周一: '2026-12-14', 周一: '2026-12-21', 周六: '2026-12-19',
    下周日: '2026-12-27', 星期天: '2026-12-20', '1月5号': '2027-01-05',
    '2026.12.21（周一）': '2026-12-21', '2028-02-29': '2028-02-29'
  })) assert.equal(parse('数据结构 ' + text).date, date, text)
})

test('无法从节次推断校铃时刻，保留原文，不把节次和教室号误认为日期', () => {
  const item = parse('周二 第1-2节 大学物理 教3-408')
  assert.equal(item.title, '大学物理')
  assert.equal(item.place, '教3-408')
  assert.equal(item.note, '第1-2节')
  assert.equal(item.date, '2026-12-22')
  assert.equal(item.startTime, '')
  assert.equal(item.endTime, '')
})

test('不自动修正不存在的日期、无效时间或早于开课的截止日期', () => {
  for (const invalid of ['2026年2月29日 周五', '2025-13-10', '2025/04/31', '12月0日']) {
    assert.equal(parse('体育 ' + invalid).date, '', invalid)
  }
  const item = parse('英语 25:01至26:02')
  assert.equal(item.startTime, '')
  assert.equal(item.endTime, '')
  assert.equal(parse('英语 10:00-09:40').endTime, '')
  assert.equal(parse('英语 9:60-10:30').startTime, '')
  assert.equal(parse('英语 2026-12-20 每周 至2026-12-01').untilDate, '')
})

test('多段时间、重复标题和非文本输入不合并成一条安排', () => {
  const blank = parse('')
  for (const input of [null, {}, '1'.repeat(4097), '课程：数学\n课程：语文',
    '高数 每周一 08:00-09:40；大学英语 每周二 10:00-11:40']) {
    assert.deepEqual(parse(input), blank)
  }
})
