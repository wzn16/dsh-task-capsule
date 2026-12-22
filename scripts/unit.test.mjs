// dsh-task-capsule · 纯函数与降级路径测试（node --test）
// 运行：node --test scripts/unit.test.mjs
// 覆盖：账本解析/未读/汇总/清洗、schema 越界只读降级、信任门、预设表。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// 每个测试用独立 DSH_HOME，互不污染
function isolate() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capsule-'))
  process.env.DSH_HOME = dir
  return dir
}

const ledgerMod = await import('../src/ledger.js')
const core = await import('../src/host-core.js')
const platform = await import('../src/platform.js')

test('parseLedgerLines：坏行跳过并计数，好行保留', () => {
  const { records, errors } = ledgerMod.parseLedgerLines(
    '{"sessionId":"a","endTime":1}\nnot-json\n\n{"sessionId":"b","endTime":2}\n{"noSession":1}'
  )
  assert.equal(records.length, 2)
  assert.equal(errors, 2) // not-json + 缺 sessionId
})

test('parseLedgerLines：空输入不报错', () => {
  assert.deepEqual(ledgerMod.parseLedgerLines(''), { records: [], errors: 0 })
})

test('countUnread：严格大于已读位', () => {
  const recs = [{ endTime: 100 }, { endTime: 300 }, { endTime: 500 }]
  assert.equal(ledgerMod.countUnread(recs, 200), 2)
  assert.equal(ledgerMod.countUnread(recs, 500), 0)
  assert.equal(ledgerMod.countUnread(recs, 0), 3)
})

test('makeRecordId：同会话同结束时刻同主键', () => {
  const a = ledgerMod.makeRecordId({ sessionId: 's1', endTime: 42 })
  const b = ledgerMod.makeRecordId({ sessionId: 's1', endTime: 42 })
  const c = ledgerMod.makeRecordId({ sessionId: 's1', endTime: 43 })
  assert.equal(a, b)
  assert.notEqual(a, c)
})

test('summarizeRecords：失败与中断分列', () => {
  const s = ledgerMod.summarizeRecords([
    { duration: 1000, steps: 2, toolCalls: 3, approvalWaitMs: 500, endReason: 'completed' },
    { duration: 3000, endReason: 'error' },
    { duration: 2000, endReason: 'interrupted' },
    { duration: 500, endReason: 'disposed' },
    { duration: 800, endReason: 'completed', recovered: true },
  ])
  assert.equal(s.count, 5)
  assert.equal(s.durationMs, 7300)
  assert.equal(s.steps, 2)
  assert.equal(s.toolCalls, 3)
  assert.equal(s.approvalWaitMs, 500)
  assert.equal(s.failures, 1) // 只有 error
  assert.equal(s.interrupted, 3) // interrupted + disposed + recovered
  assert.equal(s.recovered, 1)
  assert.equal(s.slowest.duration, 3000)
})

test('summarizeRecords：空集不炸', () => {
  const s = ledgerMod.summarizeRecords([])
  assert.equal(s.count, 0)
  assert.equal(s.slowest, null)
})

test('stripTokenFields：清掉遗留 token 字段', () => {
  const recs = [{ sessionId: 'a', inputTokens: 1, totalTokens: 2, title: 'x' }]
  assert.equal(ledgerMod.stripTokenFields(recs), 2)
  assert.deepEqual(Object.keys(recs[0]).sort(), ['sessionId', 'title'])
})

test('账本：追加 → 重载读回 → 未读归零', () => {
  const dir = isolate()
  const l1 = ledgerMod.createLedger({ log: { warn() {}, error() {} } })
  l1.load()
  const r = l1.append({ sessionId: 's1', title: 'A', endTime: Date.now(), duration: 5, endReason: 'completed' })
  assert.equal(r.seq, 1)
  assert.equal(l1.stats().stored, 1)
  assert.equal(l1.unread(), 1)
  l1.markRead(Date.now() + 1)
  assert.equal(l1.unread(), 0)

  const l2 = ledgerMod.createLedger({ log: { warn() {}, error() {} } })
  l2.load()
  assert.equal(l2.stats().stored, 1)
  assert.equal(l2.records()[0].title, 'A')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('账本：崩溃恢复把 open.json 里挂着的任务补成 interrupted', () => {
  const dir = isolate()
  const paths = ledgerMod.ledgerPaths()
  fs.mkdirSync(paths.dir, { recursive: true })
  fs.writeFileSync(paths.open, JSON.stringify({
    schemaVersion: 1, at: 2000,
    active: [{ sessionId: 's9', title: '挂着的', startTime: 1000, lastActivityAt: 2000 }],
  }))

  const l = ledgerMod.createLedger({ log: { warn() {}, error() {} } })
  l.load()
  const recovered = l.recoverOpen()
  assert.equal(recovered.length, 1)
  assert.equal(recovered[0].endReason, 'interrupted')
  assert.equal(recovered[0].recovered, true)
  assert.equal(recovered[0].endTime, 2000) // 不伪造结束时刻
  fs.rmSync(dir, { recursive: true, force: true })
})

test('账本：schema 越界 → 只读降级，不丢记录、不重写文件', () => {
  const dir = isolate()
  const paths = ledgerMod.ledgerPaths()
  fs.mkdirSync(paths.dir, { recursive: true })
  const v1 = { schemaVersion: 1, sessionId: 'old', endTime: 1000, title: '旧' }
  const future = { schemaVersion: 2, sessionId: 'new', endTime: 2000, title: '未来' }
  fs.writeFileSync(paths.ledger, JSON.stringify(v1) + '\n' + JSON.stringify(future) + '\n')
  const before = fs.readFileSync(paths.ledger, 'utf8')

  const l = ledgerMod.createLedger({ log: { warn() {}, error() {} } })
  l.load()
  const s = l.stats()
  assert.equal(s.stored, 2)
  assert.equal(s.readOnly, true)
  assert.equal(s.unsupported, 1)

  l.append({ sessionId: 'x', endTime: 3000, title: '新的', duration: 1, endReason: 'completed' })
  const after = fs.readFileSync(paths.ledger, 'utf8')
  assert.equal(after, before, '只读降级期间不得改写磁盘')
  assert.equal(l.stats().stored, 3, '内存里仍然记录')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('账本：加载时清洗遗留 token 并留 .bak-tokens', () => {
  const dir = isolate()
  const paths = ledgerMod.ledgerPaths()
  fs.mkdirSync(paths.dir, { recursive: true })
  fs.writeFileSync(paths.ledger, JSON.stringify({ schemaVersion: 1, sessionId: 'a', endTime: 1000, inputTokens: 5 }) + '\n')

  const l = ledgerMod.createLedger({ log: { warn() {}, error() {} } })
  l.load()
  assert.ok(!('inputTokens' in l.records()[0]))
  assert.ok(fs.existsSync(paths.ledger + '.bak-tokens'))
  fs.rmSync(dir, { recursive: true, force: true })
})

test('信任门：回环/同源放行，越界一律 403', () => {
  const cases = [
    [{ host: '127.0.0.1:49539' }, true],
    [{ host: 'localhost:3000' }, true],
    [{ host: '[::1]:49539' }, true],
    [{ host: '127.0.0.1:49539', origin: 'http://127.0.0.1:49539' }, true],
    [{ host: '127.0.0.1.evil.com' }, false],
    [{ host: '192.168.1.9:49539' }, false],
    [{ host: '127.0.0.1:49539', 'sec-fetch-site': 'cross-site' }, false],
    [{ host: '127.0.0.1:49539', origin: 'https://evil.example.com' }, false],
    [{ host: '127.0.0.1:49539', origin: 'http://127.0.0.1:3000' }, false],
    [{}, false],
  ]
  for (const [headers, expect] of cases) {
    let allowed = true
    try { core.assertTrustedRequest({ headers }) } catch (e) { allowed = false; assert.equal(e.statusCode, 403) }
    assert.equal(allowed, expect, JSON.stringify(headers))
  }
})

test('预设：三档字段齐全，安静不发声，看护常驻', () => {
  const ids = Object.keys(core.PRESETS)
  assert.deepEqual(ids.sort(), ['quiet', 'standard', 'watch'])
  for (const id of ids) assert.equal(Object.keys(core.PRESETS[id]).length, 8, id)
  assert.equal(core.PRESETS.quiet.soundNotify, false)
  assert.equal(core.PRESETS.quiet.notifyOnAsk, true) // 阻塞类提醒，安静档也响
  assert.equal(core.PRESETS.watch.notifyStayMs, 0)
})

test('平台符号：三处槽位与服务名就位', () => {
  assert.equal(platform.SERVICES.webServer, 'webServer')
  assert.equal(platform.CLIENT_SLOTS.capsule, 'conversation.session.header.utilities')
  assert.equal(platform.CLIENT_SLOTS.overlay, 'shell.overlay')
  assert.equal(platform.CLIENT_SLOTS.settings, 'settings.section')
  assert.equal(platform.EVENTS.sessionEvent, 'session/event')
  assert.equal(platform.checkServices({ get: () => undefined }, ['webServer']).ok, false)
  assert.equal(platform.checkServices({ get: () => ({}) }, ['webServer']).ok, true)
})

test('i18n：翻译函数不叫 t，避免被 var 提升静默遮蔽', () => {
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(src, /function tr\(key\)/)
  // 这个文件里 t 是循环变量/任务对象的老名字：翻译函数一旦改回 t，var 提升
  // 会让整段函数体里的 t(...) 变成 undefined 或任务对象，且加载期不报错。
  assert.equal(/function t\(key\)/.test(src), false)
  assert.equal(/\bt\("/.test(src), false)
  assert.equal(/\bt\(key\)/.test(src), false)
})

test('summarizeRecords：会话数、等人耗时、有效耗时与错误分类', () => {
  const s = ledgerMod.summarizeRecords([
    { sessionId: 'a', duration: 1000, endReason: 'completed', approvalWaitMs: 200, questionWaitMs: 100 },
    { sessionId: 'a', duration: 500, endReason: 'error', errorMessage: '403 insufficient_quota' },
    { sessionId: 'b', duration: 400, endReason: 'error', errorMessage: 'Connection error: ECONNREFUSED' },
  ])
  assert.equal(s.count, 3)
  assert.equal(s.sessions, 2)
  assert.equal(s.waitMs, 300)
  assert.equal(s.activeMs, 1600)
  assert.equal(s.failures, 2)
  assert.equal(s.errorsByCategory.quota, 1)
  assert.equal(s.errorsByCategory.network, 1)
})

test('classifyError：配额/超时/网络/模型/其他', () => {
  assert.equal(ledgerMod.classifyError('error', '403 insufficient_quota'), 'quota')
  assert.equal(ledgerMod.classifyError('error', 'pi-ai stream idle timeout after 300000ms'), 'timeout')
  assert.equal(ledgerMod.classifyError('error', 'Connection error: ECONNREFUSED'), 'network')
  assert.equal(ledgerMod.classifyError('error', 'Tool call "x": Expected \',\' or \'}\''), 'model')
  assert.equal(ledgerMod.classifyError('error', 'something odd'), 'other')
  assert.equal(ledgerMod.classifyError('completed', 'ignored'), '')
})

test('summarizeSessions：按会话聚合、今日次数、折叠自动消息', () => {
  const now = new Date(2026, 11, 22, 12, 0, 0).getTime()
  const today = new Date(2026, 11, 22, 10, 0, 0).getTime()
  const yday = new Date(2026, 11, 21, 10, 0, 0).getTime()
  const recs = [
    { sessionId: 's1', title: '会话一', endTime: yday, duration: 10, endReason: 'completed', recordId: 'r1' },
    { sessionId: 's1', title: '会话一', endTime: today, duration: 20, endReason: 'error', recordId: 'r2' },
    { sessionId: 's2', title: 'Agent lead sent a message: x', endTime: today, duration: 5, endReason: 'completed', recordId: 'r3' },
  ]
  const grouped = ledgerMod.summarizeSessions(recs, now, true)
  assert.equal(grouped.length, 1)
  assert.equal(grouped[0].sessionId, 's1')
  assert.equal(grouped[0].totalRuns, 2)
  assert.equal(grouped[0].todayRuns, 1)
  assert.equal(grouped[0].lastEndTime, today)
  assert.equal(grouped[0].lastEndReason, 'error')
  assert.equal(ledgerMod.summarizeSessions(recs, now, false).length, 2)
})

test('账本：读回轮转代，追加后不再掉到 1000 条', () => {
  const dir = isolate()
  const paths = ledgerMod.ledgerPaths()
  fs.mkdirSync(paths.dir, { recursive: true })
  const line = (id, t) => JSON.stringify({ schemaVersion: 1, sessionId: id, endTime: t, title: id, endReason: 'completed' }) + '\n'
  fs.writeFileSync(paths.ledger, line('main1', 3000) + line('main2', 4000))
  fs.writeFileSync(paths.rotated, line('rot1', 1000) + line('rot2', 2000))
  const l = ledgerMod.createLedger({ log: { warn() {}, error() {} } })
  l.load()
  assert.equal(l.stats().stored, 4)
  l.append({ sessionId: 'new', endTime: 5000, title: 'new', duration: 1, endReason: 'completed' })
  assert.equal(l.stats().stored, 5)
  assert.deepEqual(l.records().map((r) => r.title), ['new', 'main2', 'main1', 'rot2', 'rot1'])
  fs.rmSync(dir, { recursive: true, force: true })
})

test('账本：达到条数上限整代轮转，保留两代', () => {
  const dir = isolate()
  const paths = ledgerMod.ledgerPaths()
  fs.mkdirSync(paths.dir, { recursive: true })
  let txt = ''
  for (let i = 0; i < 100; i++) txt += JSON.stringify({ schemaVersion: 1, sessionId: 's' + i, endTime: 1000 + i, title: 't' + i, endReason: 'completed' }) + '\n'
  fs.writeFileSync(paths.ledger, txt)
  const l = ledgerMod.createLedger({ log: { warn() {}, error() {} }, getRetention: () => ({ ledgerMaxRecords: 100, ledgerMaxBytes: 8 * 1024 * 1024 }) })
  l.load()
  l.append({ sessionId: 'n', endTime: 9999, title: 'new', duration: 1, endReason: 'completed' })
  assert.ok(fs.existsSync(paths.rotated), '满一代应轮转到 ledger.1')
  assert.equal(l.stats().stored, 101)
  assert.equal(l.stats().currentCount, 1)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('信任门：默认拒绝远程；显式 allowRemote 时只放行同源', () => {
  const remote = { headers: { host: '192.168.1.9:64874', origin: 'http://192.168.1.9:64874', 'sec-fetch-site': 'same-origin' } }
  assert.throws(() => core.assertTrustedRequest(remote), /非本机 Host/)
  assert.doesNotThrow(() => core.assertTrustedRequest(remote, true))
  const cross = { headers: { host: '192.168.1.9:64874', origin: 'http://evil.example', 'sec-fetch-site': 'same-site' } }
  assert.throws(() => core.assertTrustedRequest(cross, true), /跨源请求/)
})

test('配置：webhook 默认关闭，URL 只接受 http(s)，类型白名单', async () => {
  const dir = isolate()
  const cfg = await import('../src/config.js')
  const c0 = cfg.readConfig({})
  assert.equal(c0.webhookEnabled, false)
  assert.equal(c0.showReplyPreview, false)
  const c1 = cfg.updateConfig({}, { webhookEnabled: true, webhookUrl: 'javascript:alert(1)', webhookType: 'evil', ledgerMaxRecords: 1 })
  assert.equal(c1.webhookUrl, '')
  assert.equal(c1.webhookType, 'auto')
  assert.equal(c1.ledgerMaxRecords, 100)
  const c2 = cfg.updateConfig({}, { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=x', webhookType: 'dingtalk', showReplyPreview: true })
  assert.ok(c2.webhookUrl.includes('dingtalk'))
  assert.equal(c2.webhookType, 'dingtalk')
  assert.equal(c2.showReplyPreview, true)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('webhook：按类型生成钉钉/飞书/ntfy/通用载荷', async () => {
  const wh = await import('../features/webhook/host.js')
  const calls = []
  const oldFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, text: async () => 'ok' } }
  try {
    await wh.sendWebhookMessage({ webhookEnabled: true, webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=x', webhookType: 'auto' }, 'T', 'B')
    assert.equal(JSON.parse(calls[0].init.body).msgtype, 'text')
    assert.ok(JSON.parse(calls[0].init.body).text.content.includes('T\nB'))
    await wh.sendWebhookMessage({ webhookEnabled: true, webhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/x', webhookType: 'auto' }, 'T', 'B')
    assert.equal(JSON.parse(calls[1].init.body).msg_type, 'text')
    await wh.sendWebhookMessage({ webhookEnabled: true, webhookUrl: 'https://ntfy.sh/mytopic', webhookType: 'auto' }, 'T', 'B')
    assert.equal(calls[2].init.body, 'T\nB')
    await wh.sendWebhookMessage({ webhookEnabled: true, webhookUrl: 'https://example.test/hook', webhookType: 'auto' }, 'T', 'B')
    assert.equal(JSON.parse(calls[3].init.body).title, 'T')
    const skipped = await wh.sendWebhookMessage({ webhookEnabled: false, webhookUrl: 'https://example.test/hook' }, 'T', 'B')
    assert.equal(skipped.skipped, true)
  } finally { globalThis.fetch = oldFetch }
})

test('账本：整卷损坏进入只读降级并给出 corruption 记录', () => {
  const dir = isolate()
  const paths = ledgerMod.ledgerPaths()
  fs.mkdirSync(paths.dir, { recursive: true })
  const bad = 'not json at all\n{broken\n'
  fs.writeFileSync(paths.ledger, bad)
  const l = ledgerMod.createLedger({ log: { warn() {}, error() {} } })
  l.load()
  const s = l.stats()
  assert.equal(s.readOnly, true)
  assert.equal(s.readOnlyReason, 'corrupt')
  assert.equal(s.corruption.length, 1)
  assert.equal(s.corruption[0].file, 'ledger.jsonl')
  l.append({ sessionId: 'x', endTime: 1, title: 'x', duration: 1, endReason: 'completed' })
  assert.equal(fs.readFileSync(paths.ledger, 'utf8'), bad, '整卷损坏时不覆盖文件')
  fs.rmSync(dir, { recursive: true, force: true })
})
