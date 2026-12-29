// dsh-task-capsule · 账本：会话收尾记录的持久层。
//
// 单写者模型：只有 host 进程写账本，浏览器侧只读路由。
//  - ledger.jsonl    当前代，追加写
//  - ledger.1.jsonl / ledger.2.jsonl  轮转后的前两代（旧→新整体搬迁，不丢历史）
//  - open.json      运行中的任务快照，原子重写 + 5s 节流
//  - meta.json      已读位、计数、错误计数
// 目录：${DSH_HOME:-~/.dsh}/dsh-task-capsule/
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export const SCHEMA_VERSION = 1
const DEFAULT_MAX_RECORDS = 5000
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024
const MAX_GENERATIONS = 3 // 当前代 + 两代轮转
const OPEN_THROTTLE_MS = 5000

export function ledgerDir() {
  return path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'dsh-task-capsule')
}

export function ledgerPaths() {
  const dir = ledgerDir()
  return {
    dir,
    open: path.join(dir, 'open.json'),
    ledger: path.join(dir, 'ledger.jsonl'),
    rotated: path.join(dir, 'ledger.1.jsonl'),
    rotated2: path.join(dir, 'ledger.2.jsonl'),
    meta: path.join(dir, 'meta.json'),
  }
}

const TOKEN_KEYS = ['inputTokens', 'outputTokens', 'totalTokens', 'reasoningTokens', 'cacheReadTokens']

/** 错误归类：只根据结束原因与错误文案做保守分桶，供通知和账本展示。 */
export function classifyError(endReason, message) {
  if (endReason !== 'error') return ''
  const m = String(message || '').toLowerCase()
  if (/quota|rate.?limit|insufficient_balance|usage limit|no_healthy|余额|429\b/.test(m)) return 'quota'
  if (/timed out|timeout|超时/.test(m)) return 'timeout'
  if (/connection|econn|connect-refused|network|fetch failed|socket|503\b|502\b|504\b/.test(m)) return 'network'
  if (/tool call|invalid_request|bad request|400\b|expected\b|schema/.test(m)) return 'model'
  return 'other'
}

/** 一段记录区间的汇总（今日/对账都用它，纯函数，可测）。 */
export function summarizeRecords(records) {
  let durationMs = 0, steps = 0, toolCalls = 0, approvalWaitMs = 0, waitMs = 0, failures = 0, interrupted = 0, recovered = 0
  let slowest = null
  const sessions = new Set()
  const errorsByCategory = { quota: 0, timeout: 0, network: 0, model: 0, other: 0 }
  for (const r of records) {
    const dur = Number(r.duration) || 0
    durationMs += dur
    steps += Number(r.steps) || 0
    toolCalls += Number(r.toolCalls) || 0
    const aw = Number(r.approvalWaitMs) || 0
    approvalWaitMs += aw
    const w = aw + (Number(r.pendingApprovalWaitMs) || 0) + (Number(r.questionWaitMs) || 0) + (Number(r.questionPendingWaitMs) || 0)
    waitMs += w
    if (r.sessionId) sessions.add(r.sessionId)
    const cut = r.endReason === 'interrupted' || r.endReason === 'disposed' || r.recovered === true
    if (cut) interrupted++
    else if (r.endReason !== 'completed') {
      failures++
      if (r.endReason === 'error') {
        const cat = r.errorCategory || classifyError(r.endReason, r.errorMessage) || 'other'
        errorsByCategory[cat] = (errorsByCategory[cat] || 0) + 1
      }
    }
    if (r.recovered) recovered++
    if (!slowest || dur > (Number(slowest.duration) || 0)) slowest = r
  }
  return {
    count: records.length,
    sessions: sessions.size,
    durationMs,
    activeMs: Math.max(0, durationMs - waitMs),
    waitMs,
    steps,
    toolCalls,
    approvalWaitMs,
    failures,
    interrupted,
    recovered,
    errorsByCategory,
    slowest: slowest ? { recordId: slowest.recordId, title: slowest.title || '', duration: Number(slowest.duration) || 0 } : null,
  }
}

/** 自动消息/子代理通知类会话：标题由系统写入，不是用户发起的任务。 */
export function isAutomatedSession(record) {
  const t = String((record && record.title) || '')
  return /^Agent lead sent a message\b/i.test(t) || /^\[.*\]\s*Agent lead sent a message\b/i.test(t)
}

/** 按会话聚合最近记录：每个会话只留最新一条结果 + 今日/累计运行次数。 */
export function summarizeSessions(records, now = Date.now(), hideAutomated = true) {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  const todayStart = d.getTime()
  const map = new Map()
  for (const r of records) {
    if (!r || !r.sessionId) continue
    if (hideAutomated && isAutomatedSession(r)) continue
    const end = Number(r.endTime) || 0
    let s = map.get(r.sessionId)
    if (!s) {
      s = { sessionId: r.sessionId, title: r.title || '', lastEndTime: 0, lastEndReason: '', lastDuration: 0, lastRecordId: '', totalRuns: 0, todayRuns: 0, lastRecovered: false }
      map.set(r.sessionId, s)
    }
    s.totalRuns++
    if (end >= todayStart) s.todayRuns++
    if (end > s.lastEndTime || !s.lastRecordId) {
      s.lastEndTime = end
      s.lastEndReason = r.endReason || ''
      s.lastDuration = Number(r.duration) || 0
      s.lastRecordId = r.recordId || ''
      s.lastRecovered = !!r.recovered
      if (r.title) s.title = r.title
    }
  }
  return [...map.values()].sort((a, b) => b.lastEndTime - a.lastEndTime)
}

/** 清掉历史记录里的 token 字段（v0.5 起不再采集），返回清掉的字段数。 */
export function stripTokenFields(records) {
  let n = 0
  for (const r of records) {
    for (const k of TOKEN_KEYS) {
      if (k in r) { delete r[k]; n++ }
    }
  }
  return n
}

export function makeRecordId(record) {
  return String(record.sessionId || '') + ':' + String(record.endTime || 0)
}

/** 解析 jsonl：坏行跳过并计数，不因一行坏掉整卷。 */
export function parseLedgerLines(text) {
  const out = []
  let errors = 0
  for (const line of String(text || '').split('\n')) {
    const s = line.trim()
    if (!s) continue
    try {
      const v = JSON.parse(s)
      if (v && typeof v === 'object' && v.sessionId) out.push(v)
      else errors++
    } catch {
      errors++
    }
  }
  return { records: out, errors }
}

/** 未读：结束时间晚于已读位，且未被逐会话已读覆盖。 */
export function countUnread(records, lastReadAt, readSessions) {
  const since = Number(lastReadAt) || 0
  const reads = readSessions && typeof readSessions === 'object' ? readSessions : {}
  let n = 0
  for (const r of records) {
    const end = Number(r.endTime) || 0
    if (end <= since) continue
    const readAt = Number(reads[r.sessionId]) || 0
    if (end <= readAt) continue
    n++
  }
  return n
}

function ensureDir(dir) {
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }) } catch { /* 后续写会报错并计数 */ }
}

function readJsonFile(file, fallback) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'))
    return v && typeof v === 'object' ? v : fallback
  } catch { return fallback }
}

function atomicWrite(file, text) {
  const tmp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, text, { mode: 0o600 })
  fs.renameSync(tmp, file)
}

export function createLedger({ log = console, getRetention } = {}) {
  const files = ledgerPaths()
  const meta = { lastReadAt: 0, readSessions: {}, completedCount: 0, parseErrors: 0, writeErrors: 0, recovered: 0, unsupported: 0 }
  let records = []
  let currentCount = 0
  let seq = 0
  let lastOpenWrite = 0
  let loaded = false
  let readOnly = false
  let readOnlyReason = ''
  let corruption = []
  let warnedReadOnly = false

  function retention() {
    let r = null
    try { r = typeof getRetention === 'function' ? getRetention() : null } catch { r = null }
    const maxRecords = Math.max(100, Math.floor(Number(r && r.ledgerMaxRecords) || DEFAULT_MAX_RECORDS))
    const maxBytes = Math.max(256 * 1024, Math.floor(Number(r && r.ledgerMaxBytes) || DEFAULT_MAX_BYTES))
    return { maxRecords, maxBytes }
  }

  function readGen(file) {
    try {
      const text = fs.readFileSync(file, 'utf8')
      const parsed = parseLedgerLines(text)
      return { records: parsed.records, errors: parsed.errors, size: Buffer.byteLength(text) }
    } catch (e) {
      const missing = e && e.code === 'ENOENT'
      return { records: [], errors: 0, size: 0, missing, readError: missing ? '' : ((e && e.message) || String(e)) }
    }
  }

  /** 启动时读盘：当前代 + 两代轮转全部读回并去重；不静默丢弃历史。 */
  function load() {
    if (loaded) return records
    loaded = true
    ensureDir(files.dir)

    const savedMeta = readJsonFile(files.meta, null)
    if (savedMeta) {
      meta.lastReadAt = Number(savedMeta.lastReadAt) || 0
      meta.readSessions = savedMeta.readSessions && typeof savedMeta.readSessions === 'object' ? savedMeta.readSessions : {}
      meta.completedCount = Number(savedMeta.completedCount) || 0
      meta.parseErrors = Number(savedMeta.parseErrors) || 0
      meta.recovered = Number(savedMeta.recovered) || 0
      meta.unsupported = Number(savedMeta.unsupported) || 0
    }

    const main = readGen(files.ledger)
    currentCount = main.records.length
    const rot1 = readGen(files.rotated)
    const rot2 = readGen(files.rotated2)
    const older = [rot1, rot2].reverse() // .2 最旧，先入 map 再被新代覆盖
    for (const g of older) meta.parseErrors += g.errors

    // 损坏检测：整卷读不出/整卷无一条可解析 → 只读降级并给出可执行自愈提示；部分坏行也记录
    corruption = []
    for (const [name, g] of [['ledger.jsonl', main], ['ledger.1.jsonl', rot1], ['ledger.2.jsonl', rot2]]) {
      if (g.readError) corruption.push({ file: name, reason: '读取失败：' + g.readError, records: 0, whole: true })
      else if (!g.missing && g.errors > 0) corruption.push({ file: name, reason: g.errors + ' 行无法解析', records: g.records.length, whole: g.records.length === 0 })
    }
    if (main.readError || (!main.missing && main.errors > 0 && main.records.length === 0)) {
      readOnly = true
      readOnlyReason = 'corrupt'
      log.warn('[dsh-task-capsule] ledger 当前代整卷损坏——进入只读降级，请在插件目录运行 node scripts/repair-ledger.mjs 体检/修复')
      return records
    }

    let stripped = 0
    stripped += stripTokenFields(main.records)
    for (const g of older) stripped += stripTokenFields(g.records)

    const byId = new Map()
    for (const g of older) for (const r of g.records) byId.set(r.recordId || makeRecordId(r), r)
    for (const r of main.records) byId.set(r.recordId || makeRecordId(r), r)
    records = [...byId.values()].sort((a, b) => (b.endTime || 0) - (a.endTime || 0))
    seq = records.reduce((m, r) => Math.max(m, Number(r.seq) || 0), 0)

    let unsupported = 0
    for (const r of records) if ((Number(r.schemaVersion) || 1) > SCHEMA_VERSION) unsupported++
    meta.unsupported = unsupported
    if (unsupported > 0) {
      readOnly = true
      log.warn('[dsh-task-capsule] ledger 含', unsupported, '条更新 schema 的记录——进入只读降级，不再追加写')
      return records
    }

    if (stripped > 0) {
      try { fs.copyFileSync(files.ledger, files.ledger + '.bak-tokens') } catch { /* 备份失败不阻断 */ }
      try {
        const body = main.records.slice().reverse().map((r) => JSON.stringify(r)).join('\n') + (main.records.length ? '\n' : '')
        atomicWrite(files.ledger, body)
        log.warn('[dsh-task-capsule] stripped', stripped, 'token field(s) from existing ledger')
      } catch (e) {
        log.warn('[dsh-task-capsule] ledger sanitize rewrite failed:', (e && e.message) || String(e))
      }
    }
    if (meta.parseErrors > 0) log.warn('[dsh-task-capsule] ledger parse errors:', meta.parseErrors)
    return records
  }

  /** 崩溃恢复：open.json 里还挂着的任务，补一条 interrupted 记录。 */
  function recoverOpen() {
    const open = readJsonFile(files.open, null)
    if (!open || !Array.isArray(open.active) || open.active.length === 0) return []
    const out = []
    for (const item of open.active) {
      if (!item || !item.sessionId) continue
      // 已完成但 open.json 尚未清理的会话：已有更晚/相同结束时刻的记录，不再伪造 interrupted
      const lastSeen = Number(item.lastActivityAt) || Number(open.at) || Date.now()
      if (records.some((r) => r.sessionId === item.sessionId && (Number(r.endTime) || 0) >= lastSeen)) continue
      out.push(append({
        sessionId: item.sessionId,
        title: item.title || '',
        duration: Math.max(0, (Number(item.lastActivityAt) || Number(open.at) || Date.now()) - (Number(item.startTime) || 0)),
        turns: Number(item.turns) || 0,
        steps: Number(item.steps) || 0,
        toolCalls: Number(item.toolCalls) || 0,
        models: [],
        provider: '',
        endReason: 'interrupted',
        errorMessage: '',
        isSubagent: item.isSubagent === true,
        startTime: Number(item.startTime) || 0,
        endTime: Number(item.lastActivityAt) || Date.now(),
        recovered: true,
      }))
      meta.recovered++
    }
    saveMeta()
    saveOpen([])
    return out
  }

  function saveMeta() {
    try { atomicWrite(files.meta, JSON.stringify(meta, null, 2)) } catch (e) {
      meta.writeErrors++
      log.warn('[dsh-task-capsule] meta write failed:', (e && e.message) || String(e))
    }
  }

  /** 当前代超限（条数或字节）：整体搬迁到上一代，保留两代历史。 */
  function rotateIfNeeded(nextBytes) {
    const { maxRecords, maxBytes } = retention()
    let size = 0
    try { size = fs.statSync(files.ledger).size } catch { return }
    const overCount = currentCount >= maxRecords
    const overBytes = size > 0 && size + nextBytes > maxBytes
    if (!overCount && !overBytes) return
    try { fs.rmSync(files.rotated2, { force: true }) } catch { /* 旧代清理失败不阻断 */ }
    try { if (fs.existsSync(files.rotated)) fs.renameSync(files.rotated, files.rotated2) } catch { /* 继续 */ }
    try { fs.renameSync(files.ledger, files.rotated) } catch { /* 轮转失败不阻断追加 */ }
    currentCount = 0
  }

  /** 追加一条收尾记录（补 seq/recordId/时间，返回落盘后的记录）。 */
  function append(record) {
    const now = Date.now()
    const r = {
      schemaVersion: SCHEMA_VERSION,
      ...record,
      seq: ++seq,
      createdAt: now,
    }
    r.recordId = makeRecordId(r)
    if (readOnly) {
      if (!warnedReadOnly) {
        warnedReadOnly = true
        log.warn('[dsh-task-capsule] 账本只读降级中：新记录仅保留在内存，不落盘')
      }
    } else {
      try {
        ensureDir(files.dir)
        const line = JSON.stringify(r) + '\n'
        rotateIfNeeded(Buffer.byteLength(line))
        fs.appendFileSync(files.ledger, line, { mode: 0o600 })
        currentCount++
      } catch (e) {
        meta.writeErrors++
        log.warn('[dsh-task-capsule] ledger append failed:', (e && e.message) || String(e))
      }
    }
    records.unshift(r)
    // 内存与磁盘三代的容量上限保持一致，避免“重启后能查 2931 条、写一条变 1000 条”
    const { maxRecords } = retention()
    const memoryCap = maxRecords * MAX_GENERATIONS
    if (records.length > memoryCap) records.length = memoryCap
    meta.completedCount++
    saveMeta()
    return r
  }

  /** 运行中快照落盘（节流 5s），崩溃后靠它恢复。 */
  function saveOpen(active, at = Date.now(), force = false) {
    if (!force && at - lastOpenWrite < OPEN_THROTTLE_MS) return
    lastOpenWrite = at
    const payload = {
      schemaVersion: SCHEMA_VERSION,
      at,
      active: (active || []).map((item) => ({
        sessionId: item.sessionId,
        title: item.title,
        startTime: item.startTime,
        lastActivityAt: item.lastActivityAt,
        steps: item.steps,
        turns: item.turns,
        toolCalls: item.toolCalls,
        isSubagent: item.isSubagent === true,
      })),
    }
    try {
      ensureDir(files.dir)
      atomicWrite(files.open, JSON.stringify(payload, null, 2))
    } catch (e) {
      meta.writeErrors++
      log.warn('[dsh-task-capsule] open.json write failed:', (e && e.message) || String(e))
    }
  }

  function markRead(at = Date.now()) {
    meta.lastReadAt = Number(at) || Date.now()
    meta.readSessions = {}
    saveMeta()
    return meta.lastReadAt
  }

  /** 只把某个会话标记已读：展开“全部已读”之外，点开单个任务不应清掉其它未读。 */
  function markSessionRead(sessionId, at = Date.now()) {
    const sid = String(sessionId || '').trim()
    const when = Number(at) || Date.now()
    if (!sid) return { lastReadAt: meta.lastReadAt, readSessions: Object.assign({}, meta.readSessions) }
    const prev = Number(meta.readSessions[sid]) || 0
    meta.readSessions[sid] = Math.max(prev, when)
    const keys = Object.keys(meta.readSessions)
    if (keys.length > 500) {
      // 只保留最近写入的 300 个会话，避免 meta.json 无限膨胀
      keys.sort((a, b) => (Number(meta.readSessions[b]) || 0) - (Number(meta.readSessions[a]) || 0))
      for (const k of keys.slice(300)) delete meta.readSessions[k]
    }
    saveMeta()
    return { lastReadAt: meta.lastReadAt, readSessions: Object.assign({}, meta.readSessions) }
  }

  function unreadState(recordsList) {
    const list = Array.isArray(recordsList) ? recordsList : records
    const since = Number(meta.lastReadAt) || 0
    const out = new Set()
    let n = 0
    for (const r of list) {
      const end = Number(r.endTime) || 0
      if (end <= since) continue
      if (end <= (Number(meta.readSessions[r.sessionId]) || 0)) continue
      n++
      out.add(String(r.sessionId || ''))
    }
    return { unread: n, unreadSessionIds: [...out] }
  }

  function unread() { return countUnread(records, meta.lastReadAt, meta.readSessions) }

  function unreadSessionIds() { return new Set(unreadState().unreadSessionIds) }

  function stats() {
    const u = unreadState()
    return {
      unread: u.unread,
      lastReadAt: meta.lastReadAt,
      unreadSessionIds: u.unreadSessionIds,
      completedCount: meta.completedCount,
      parseErrors: meta.parseErrors,
      writeErrors: meta.writeErrors,
      recovered: meta.recovered,
      readOnly,
      readOnlyReason,
      corruption: corruption.slice(),
      unsupported: meta.unsupported,
      stored: records.length,
      currentCount,
      retention: retention(),
    }
  }

  return { load, recoverOpen, append, saveOpen, markRead, markSessionRead, unread, unreadSessionIds, unreadState, stats, records: () => records.slice(), paths: files }
}
