// dsh-task-capsule · 持久通知收件箱（结构化通知对象 + 已读/确认 + 投递状态）
//
// 与任务账本分开存储：${DSH_HOME:-~/.dsh}/dsh-task-capsule/notifications.jsonl
// 一行一条当前快照记录，每次变更原子重写；上限 1000 条 / 2MB，超限丢最旧。
// 通知只属于本机界面状态：不进入提示词、不进入会话日志、不影响模型上下文。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'

export const INBOX_SCHEMA_VERSION = 1
export const MAX_NOTIFICATIONS = 1000
export const MAX_INBOX_BYTES = 2 * 1024 * 1024
export const NOTIFICATION_LEVELS = ['info', 'success', 'warning', 'error', 'critical']
export const NOTIFICATION_KINDS = ['task', 'wait', 'digest', 'plugin', 'system']
const ACTION_TYPES = ['open-session', 'open-ledger', 'open-inbox', 'open-url']
const SOURCE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,31})?$/

export function inboxPaths() {
  const dir = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'dsh-task-capsule')
  return { dir, file: path.join(dir, 'notifications.jsonl') }
}

function cleanText(v, max) {
  if (v === undefined || v === null) return ''
  return String(v).replace(/\u0000/g, '').trim().slice(0, max)
}

function normalizeAction(a) {
  if (!a || typeof a !== 'object') return null
  const type = String(a.type || '')
  if (!ACTION_TYPES.includes(type)) return null
  let value = ''
  if (type === 'open-url') {
    value = cleanText(a.value ?? a.url, 500)
    if (!/^https?:\/\//i.test(value)) return null
  } else if (type === 'open-session') {
    value = cleanText(a.value ?? a.sessionId, 200)
    if (!value) return null
  }
  const id = cleanText(a.id, 40) || type
  const label = cleanText(a.label, 60) || id
  return { id, label, type, value }
}

/** 校验并清洗外部/内部通知载荷；返回 { ok, value } 或 { ok:false, error }。 */
export function normalizeNotification(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'payload must be a JSON object' }
  const source = cleanText(input.source, 64)
  if (!SOURCE_RE.test(source)) return { ok: false, error: 'invalid source' }
  const dedupeKey = cleanText(input.dedupeKey ?? input.dedupe ?? '', 120)
  const title = cleanText(input.title, 160)
  if (!title) return { ok: false, error: 'title is required' }
  const body = cleanText(input.body ?? input.text ?? input.message, 1000)
  const kind = NOTIFICATION_KINDS.includes(input.kind) ? input.kind : 'plugin'
  const level = NOTIFICATION_LEVELS.includes(input.level)
    ? input.level
    : (kind === 'task' && input.endReason && input.endReason !== 'completed' ? 'error' : (kind === 'task' ? 'success' : 'info'))
  const actions = Array.isArray(input.actions)
    ? input.actions.slice(0, 4).map(normalizeAction).filter(Boolean)
    : []
  let expiresAt = null
  if (typeof input.expiresAt === 'number' && Number.isFinite(input.expiresAt) && input.expiresAt > 0) expiresAt = Math.round(input.expiresAt)
  const sessionId = cleanText(input.sessionId, 200) || null
  const workspace = cleanText(input.workspace, 300) || null
  const group = cleanText(input.group, 64) || source
  return {
    ok: true,
    value: { source, dedupeKey, kind, level, title, body, group, sessionId, workspace, actions, expiresAt },
  }
}

function atomicWrite(file, text) {
  const tmp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, text, { mode: 0o600 })
  fs.renameSync(tmp, file)
}

export function createInbox({ log = console, getConfig } = {}) {
  const files = inboxPaths()
  let records = []
  let loaded = false
  let lastUpdatedAt = 0
  let readOnly = false
  let loadError = ''

  function cfgEnabled() {
    try {
      const cfg = typeof getConfig === 'function' ? getConfig() : null
      return !cfg || cfg.inboxEnabled !== false
    } catch { return true }
  }

  function load() {
    if (loaded) return records
    loaded = true
    let text = ''
    try { text = fs.readFileSync(files.file, 'utf8') } catch (e) {
      if (e && e.code !== 'ENOENT') { readOnly = true; loadError = (e && e.message) || String(e) }
      records = []; return records
    }
    const now = Date.now()
    const seen = new Set()
    for (const line of text.split('\n')) {
      const s = line.trim()
      if (!s) continue
      try {
        const r = JSON.parse(s)
        if (!r || typeof r !== 'object' || !r.id || !r.source || !r.title) continue
        if (r.expiresAt && r.expiresAt <= now) continue
        if (seen.has(r.id)) continue
        // 加载时按当前 schema 复验：被篡改的 javascript: 等非法动作直接丢弃
        const norm = normalizeNotification(r)
        if (!norm.ok) continue
        const v = norm.value
        r.source = v.source; r.dedupeKey = v.dedupeKey; r.kind = v.kind; r.level = v.level
        r.title = v.title; r.body = v.body; r.group = v.group; r.sessionId = v.sessionId
        r.workspace = v.workspace; r.actions = v.actions; r.expiresAt = v.expiresAt
        if (!r.delivery || typeof r.delivery !== 'object') r.delivery = {}
        seen.add(r.id)
        records.push(r)
        lastUpdatedAt = Math.max(lastUpdatedAt, Number(r.updatedAt) || 0)
      } catch { /* 跳过坏行，不因单行损坏清空收件箱 */ }
    }
    records.sort((a, b) => (Number(b.sortAt) || Number(b.createdAt) || 0) - (Number(a.sortAt) || Number(a.createdAt) || 0))
    if (records.length > MAX_NOTIFICATIONS) records.length = MAX_NOTIFICATIONS
    return records
  }

  function save() {
    if (readOnly) return false
    try {
      fs.mkdirSync(files.dir, { recursive: true, mode: 0o700 })
      let text = records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : '')
      while (records.length > 1 && Buffer.byteLength(text) > MAX_INBOX_BYTES) {
        records.pop()
        text = records.map((r) => JSON.stringify(r)).join('\n') + '\n'
      }
      atomicWrite(files.file, text)
      return true
    } catch (e) {
      log.warn('[dsh-task-capsule] inbox save failed:', (e && e.message) || String(e))
      return false
    }
  }

  function get(id) { return records.find((r) => r.id === id) || null }

  function findByDedupe(source, dedupeKey) {
    if (!dedupeKey) return null
    return records.find((r) => r.source === source && r.dedupeKey === dedupeKey) || null
  }

  /**
   * 投递一条结构化通知。相同 source + dedupeKey 视为同一条：替换内容并置顶，保留已读/确认状态。
   * 返回 {ok, record, replaced} / {ok:false, skipped?, error?}。
   */
  function publish(input, opts = {}) {
    if (!loaded) load()
    if (readOnly) return { ok: false, error: 'inbox read-only: ' + loadError }
    if (opts.respectEnabled !== false && !cfgEnabled()) return { ok: false, skipped: true, reason: 'disabled' }
    const before = records.slice()
    const norm = normalizeNotification(input)
    if (!norm.ok) return { ok: false, error: norm.error }
    const v = norm.value
    const now = Date.now()
    const existing = v.dedupeKey ? findByDedupe(v.source, v.dedupeKey) : null
    if (existing) {
      if (existing.ackedAt) {
        // 已确认的同一事件不反复打扰：内容有更新时只刷新文本，不重新变未读
        existing.title = v.title; existing.body = v.body; existing.level = v.level; existing.actions = v.actions
        existing.updatedAt = now; existing.sortAt = now
        lastUpdatedAt = now
        if (!save()) { records = before; return { ok: false, error: 'inbox save failed' } }
        return { ok: true, record: existing, replaced: true }
      }
      existing.title = v.title; existing.body = v.body; existing.level = v.level; existing.kind = v.kind
      existing.group = v.group; existing.sessionId = v.sessionId; existing.workspace = v.workspace
      existing.actions = v.actions; existing.expiresAt = v.expiresAt; existing.updatedAt = now; existing.sortAt = now
      records = [existing, ...records.filter((r) => r.id !== existing.id)]
      lastUpdatedAt = now
      if (!save()) { records = before; return { ok: false, error: 'inbox save failed' } }
      return { ok: true, record: existing, replaced: true }
    }
    const id = `${v.source}#${v.dedupeKey || 'auto:' + now + ':' + crypto.randomBytes(4).toString('hex')}`
    const record = {
      schemaVersion: INBOX_SCHEMA_VERSION,
      id,
      source: v.source,
      dedupeKey: v.dedupeKey,
      kind: v.kind,
      level: v.level,
      title: v.title,
      body: v.body,
      group: v.group,
      sessionId: v.sessionId,
      workspace: v.workspace,
      actions: v.actions,
      createdAt: now,
      updatedAt: now,
      sortAt: now,
      expiresAt: v.expiresAt,
      readAt: null,
      ackedAt: null,
      delivery: {},
    }
    records.unshift(record)
    if (records.length > MAX_NOTIFICATIONS) records.length = MAX_NOTIFICATIONS
    lastUpdatedAt = now
    if (!save()) { records = before; return { ok: false, error: 'inbox save failed' } }
    return { ok: true, record, replaced: false }
  }

  function markRead(opts = {}) {
    if (!loaded) load()
    if (opts.ids !== undefined && !Array.isArray(opts.ids)) return { changed: 0, unread: unreadCount(), error: 'ids must be an array' }
    const now = Date.now()
    const ids = Array.isArray(opts.ids) ? new Set(opts.ids) : null
    let changed = 0
    for (const r of records) {
      if (ids && !ids.has(r.id)) continue
      if (r.readAt) continue
      r.readAt = now
      r.updatedAt = now
      changed++
    }
    if (changed > 0) { lastUpdatedAt = now; save() }
    return { changed, unread: unreadCount() }
  }

  function ack(id, at) {
    if (!loaded) load()
    const r = get(id)
    if (!r) return null
    const now = typeof at === 'number' ? at : Date.now()
    if (!r.readAt) r.readAt = now
    if (!r.ackedAt) r.ackedAt = now
    r.updatedAt = now
    lastUpdatedAt = now
    save()
    return r
  }

  /** 事件已处理（如审批/选项已被回答）：按去重键自动确认，避免收件箱里挂着已失效的等待。 */
  function ackByDedupe(source, dedupeKey) {
    if (!loaded) load()
    const r = findByDedupe(source, dedupeKey)
    if (!r || r.ackedAt) return r
    return ack(r.id)
  }

  function updateDelivery(id, channel, state) {
    if (!loaded) load()
    const r = get(id)
    if (!r) return null
    const now = Date.now()
    if (!r.delivery || typeof r.delivery !== 'object') r.delivery = {}
    r.delivery[channel] = {
      status: String((state && state.status) || 'pending'),
      at: Number(state && state.at) || now,
      httpStatus: state && state.httpStatus !== undefined ? state.httpStatus : null,
      error: cleanText(state && state.error, 240) || '',
    }
    r.updatedAt = now
    lastUpdatedAt = now
    save()
    return r
  }

  function list(opts = {}) {
    if (!loaded) load()
    const now = Date.now()
    let items = records.filter((r) => !r.expiresAt || r.expiresAt > now)
    if (opts.unreadOnly === true) items = items.filter((r) => !r.readAt)
    if (opts.source) items = items.filter((r) => r.source === opts.source)
    if (opts.level) items = items.filter((r) => r.level === opts.level)
    const since = Number(opts.since) || 0
    if (since > 0) items = items.filter((r) => (Number(r.createdAt) || 0) >= since)
    const total = items.length
    const offset = Math.max(0, Number(opts.offset) || 0)
    const limit = Math.max(1, Math.min(100, Number(opts.limit) || 30))
    return {
      records: items.slice(offset, offset + limit),
      total,
      offset,
      limit,
      unread: unreadCount(),
      updatedAt: Math.max(lastUpdatedAt, Number(opts.now) || 0),
      sources: [...new Set(records.map((r) => r.source))].sort(),
    }
  }

  function unreadCount() {
    if (!loaded) load()
    const now = Date.now()
    let n = 0
    for (const r of records) if (!r.readAt && (!r.expiresAt || r.expiresAt > now)) n++
    return n
  }

  /** 定时摘要用：判断当日摘要是否已生成。 */
  function exists(source, dedupeKey) { return !!findByDedupe(source, dedupeKey) }

  return {
    load,
    publish,
    markRead,
    ack,
    ackByDedupe,
    updateDelivery,
    list,
    unreadCount,
    exists,
    get,
    records: () => records.slice(),
    readOnly: () => readOnly,
    updatedAt: () => lastUpdatedAt,
    paths: files,
    clearForTests() { records = []; lastUpdatedAt = 0; loaded = true },
  }
}
