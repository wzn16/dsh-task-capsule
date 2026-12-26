// dsh-task-capsule · 功能【通知收件箱】
// - 会话完成/出错、等待批准/选择写入结构化持久通知（可在收件箱回看）
// - 每日任务摘要（账本数据 -> 非会话通知，宿主启动/运行时补发）
// - 对其它插件开放本地通知投递接口（来源白名单/去重/限流/载荷校验）
// - 收件箱查询、已读、确认、webhook 投递状态与手动重试
import { readConfig } from '../../src/config.js'
import { summarizeRecords } from '../../src/ledger.js'
import { normalizeNotification } from '../../src/inbox.js'
import { sendJson, readBody, assertTrustedRequest } from '../../src/host-core.js'
import { sendWebhookMessage } from '../webhook/host.js'

const END_LABELS = {
  error: '出错', aborted: '已中止', blocked: '受阻', 'max-tokens': '达输出上限',
  interrupted: '中断', disposed: '会话已关闭', unknown: '结果未知',
}

function fmtDur(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  if (h > 0) return `${h}小时${m}分`
  if (m > 0) return `${m}分${sec}秒`
  return `${sec}秒`
}

function ymdLocal(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

export function taskNotificationInput(rec) {
  const ok = rec.endReason === 'completed'
  const title = (ok ? '✅ 任务完成：' : '❌ 任务' + (END_LABELS[rec.endReason] || rec.endReason || '异常') + '：') + (rec.title || '(无标题)')
  const lines = ['历时 ' + fmtDur(rec.duration) + ' · ' + (rec.toolCalls || 0) + ' 次工具调用']
  if (rec.workspace) lines.push('项目：' + rec.workspace)
  if (rec.errorCategory) lines.push('错误类型：' + rec.errorCategory)
  if (rec.errorMessage) lines.push('错误：' + String(rec.errorMessage).slice(0, 200))
  if (rec.replyPreview) lines.push('回复：' + rec.replyPreview)
  return {
    source: 'task-capsule/run',
    dedupeKey: `run:${rec.sessionId}:${rec.endTime}`,
    kind: 'task',
    level: ok ? 'success' : (rec.endReason === 'aborted' || rec.endReason === 'disposed' ? 'warning' : 'error'),
    title,
    body: lines.join('\n'),
    sessionId: rec.sessionId,
    workspace: rec.workspace || null,
    group: 'task-capsule/run',
    actions: rec.sessionId ? [{ id: 'open-session', label: '打开会话', type: 'open-session', value: rec.sessionId }] : [],
  }
}

export function waitNotificationInput(w) {
  const isAsk = w.kind === 'ask'
  const title = isAsk
    ? '❓ 等你选择：' + (w.title || '(无标题)')
    : '✋ 等你批准：' + (w.toolName || '工具') + ' · ' + (w.title || '(无标题)')
  const body = [isAsk ? w.text : w.reason, w.sessionId ? '会话：' + w.sessionId : ''].filter(Boolean).join('\n')
  return {
    source: 'task-capsule/wait',
    dedupeKey: `wait:${w.kind}:${w.sessionId}:${w.id || ''}`,
    kind: 'wait',
    level: 'warning',
    title,
    body,
    sessionId: w.sessionId || null,
    group: 'task-capsule/wait',
    actions: w.sessionId ? [{ id: 'open-session', label: '打开会话', type: 'open-session', value: w.sessionId }] : [],
  }
}

export function digestNotificationInput(summary, dateKey) {
  const parts = [
    `${summary.count} 次运行`,
    `${summary.sessions} 个会话`,
    '累计历时 ' + fmtDur(summary.durationMs),
  ]
  if (summary.waitMs > 0) parts.push('等人 ' + fmtDur(summary.waitMs))
  if (summary.failures > 0) parts.push('失败 ' + summary.failures)
  if (summary.interrupted > 0) parts.push('中断 ' + summary.interrupted)
  const lines = [parts.join(' · ')]
  const cats = summary.errorsByCategory || {}
  const catParts = []
  const names = { quota: '配额/限流', timeout: '超时', network: '网络/连接', model: '模型/参数', other: '其他' }
  for (const k of Object.keys(cats)) if (cats[k] > 0) catParts.push((names[k] || k) + ' ' + cats[k])
  if (catParts.length) lines.push('错误构成：' + catParts.join('、'))
  if (summary.slowest && summary.slowest.title) lines.push('最久：' + summary.slowest.title + '（' + fmtDur(summary.slowest.duration) + '）')
  return {
    source: 'task-capsule/digest',
    dedupeKey: `digest:${dateKey}`,
    kind: 'digest',
    level: summary.failures > 0 ? 'warning' : 'info',
    title: '昨日任务摘要 · ' + dateKey,
    body: lines.join('\n'),
    group: 'task-capsule/digest',
    actions: [{ id: 'open-ledger', label: '打开账本', type: 'open-ledger', value: '' }],
  }
}

/** 外部插件投递闸门：纯函数，便于单测。 */
export function evaluatePublishGate(cfg, source, rateMap, now = Date.now()) {
  if (cfg.inboxEnabled === false || cfg.publishEnabled === false) return { ok: false, status: 403, code: 'publish-disabled', message: '通知收件箱或插件投递未开启' }
  if (String(source || '').startsWith('task-capsule/')) return { ok: false, status: 403, code: 'reserved-source', message: 'task-capsule/ 为保留命名空间' }
  const allow = String(cfg.publishAllowlist || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (allow.length > 0 && !allow.includes(source)) return { ok: false, status: 403, code: 'source-not-allowed', message: '该来源不在白名单中' }
  const arr = (rateMap.get(source) || []).filter((t) => now - t < 60000)
  if (arr.length >= 20) return { ok: false, status: 429, code: 'rate-limited', message: '来源投递过于频繁（20 条/分钟）' }
  arr.push(now)
  rateMap.set(source, arr)
  return { ok: true }
}

export function setupInbox(ctx, tracker, inbox) {
  try { inbox.load() } catch (e) { console.warn('[dsh-task-capsule] inbox load failed:', (e && e.message) || String(e)) }
  const disposers = []
  const rate = new Map() // source -> [timestamps]（外部插件投递限流）

  disposers.push(tracker.onFinish((rec) => {
    try {
      const cfg = readConfig(ctx)
      if (cfg.inboxEnabled === false) return
      const ok = rec.endReason === 'completed'
      if (ok) { if (cfg.inboxIncludeCompleted !== true) return }
      else if (cfg.notifyOnError === false) return
      inbox.publish(taskNotificationInput(rec))
    } catch (e) { console.warn('[dsh-task-capsule] inbox task publish error:', (e && e.message) || String(e)) }
  }))

  disposers.push(tracker.onWait((w) => {
    try {
      const cfg = readConfig(ctx)
      if (cfg.inboxEnabled === false) return
      if (w.kind === 'ask' ? cfg.notifyOnAsk === false : cfg.notifyOnConfirm === false) return
      inbox.publish(waitNotificationInput(w))
    } catch (e) { console.warn('[dsh-task-capsule] inbox wait publish error:', (e && e.message) || String(e)) }
  }))

  disposers.push(tracker.onWaitResolved((w) => {
    try { inbox.ackByDedupe('task-capsule/wait', `wait:${w.kind}:${w.sessionId}:${w.id || ''}`) } catch { /* ignore */ }
  }))

  function checkDigest() {
    try {
      const cfg = readConfig(ctx)
      if (cfg.inboxEnabled === false || cfg.digestEnabled === false) return null
      const now = new Date()
      const hour = Number.isFinite(cfg.digestHour) ? cfg.digestHour : 8
      if (now.getHours() < hour) return null
      const y = new Date(now)
      y.setDate(y.getDate() - 1)
      y.setHours(0, 0, 0, 0)
      const dateKey = ymdLocal(y)
      if (inbox.exists('task-capsule/digest', 'digest:' + dateKey)) return null
      const since = y.getTime(), until = since + 86400000
      const exp = tracker.ledgerExport({ since, until })
      const records = (exp && exp.records) || []
      if (records.length === 0) return null
      const result = inbox.publish(digestNotificationInput(summarizeRecords(records), dateKey))
      return result && result.ok ? result.record : null
    } catch (e) { console.warn('[dsh-task-capsule] digest notify error:', (e && e.message) || String(e)); return null }
  }

  // 启动后延时补发（等宿主服务就绪）；之后每 30 分钟检查一次，跨天时自动生成昨日摘要
  const firstDigestTimer = setTimeout(checkDigest, 4000)
  if (typeof firstDigestTimer.unref === 'function') firstDigestTimer.unref()
  const digestTimer = setInterval(checkDigest, 30 * 60 * 1000)
  if (typeof digestTimer.unref === 'function') digestTimer.unref()
  disposers.push(() => { clearTimeout(firstDigestTimer); clearInterval(digestTimer) })

  function allowExternalPublish(cfg, source) {
    return evaluatePublishGate(cfg, source, rate, Date.now())
  }

  disposers.push(ctx.inject(['webServer'], (wsCtx) => {
    wsCtx.effect(() => wsCtx.webServer.register({
      kind: 'prefix',
      path: '/dsh-task-capsule/inbox',
      async handler(req, res) {
        try {
          const cfg = readConfig(ctx)
          assertTrustedRequest(req, cfg.allowRemoteAccess === true, cfg.allowedRemoteHosts || '')
          if (req.method && String(req.method).toUpperCase() !== 'POST') return sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: 'POST only' } })
          const url = new URL(req.url || '/', 'http://dsh.internal')
          const method = url.pathname.replace(/^\/dsh-task-capsule\/inbox\/?/, '').split('/')[0] || ''
          const payload = await readBody(req)

          if (method === 'query') {
            return sendJson(res, 200, { ok: true, data: inbox.list(payload) })
          }
          if (method === 'read') {
            const result = inbox.markRead(payload)
            if (result.error) return sendJson(res, 400, { ok: false, error: { code: 'bad-request', message: result.error } })
            return sendJson(res, 200, { ok: true, data: result })
          }
          if (method === 'ack') {
            const id = typeof payload.id === 'string' ? payload.id : ''
            const rec = id ? inbox.ack(id) : null
            if (!rec) return sendJson(res, 404, { ok: false, error: { code: 'not-found', message: '通知不存在' } })
            return sendJson(res, 200, { ok: true, data: { record: rec, unread: inbox.unreadCount() } })
          }
          if (method === 'publish') {
            // 先归一化再校验：避免 " task-capsule/run" 之类空白绕过保留命名空间与限流
            const norm = normalizeNotification(payload)
            if (!norm.ok) return sendJson(res, 400, { ok: false, error: { code: 'bad-request', message: norm.error } })
            const safePayload = Object.assign({}, norm.value, { kind: 'plugin' })
            const gate = allowExternalPublish(cfg, safePayload.source)
            if (!gate.ok) return sendJson(res, gate.status, { ok: false, error: { code: gate.code, message: gate.message } })
            const result = inbox.publish(safePayload)
            if (!result.ok) return sendJson(res, 400, { ok: false, error: { code: result.reason || 'bad-request', message: result.error || result.reason || 'publish failed' } })
            return sendJson(res, 200, { ok: true, data: { record: result.record, replaced: result.replaced } })
          }
          if (method === 'retry-webhook') {
            const id = typeof payload.id === 'string' ? payload.id : ''
            const rec = id ? inbox.get(id) : null
            if (!rec) return sendJson(res, 404, { ok: false, error: { code: 'not-found', message: '通知不存在' } })
            inbox.updateDelivery(rec.id, 'webhook', { status: 'pending', at: Date.now() })
            const result = await sendWebhookMessage(cfg, rec.title, rec.body, { force: false })
            const state = result.ok
              ? { status: 'sent', httpStatus: result.status || null, error: '' }
              : { status: 'failed', httpStatus: result.status || null, error: result.skipped ? (result.reason || 'skipped') : (result.error || 'send failed') }
            const updated = inbox.updateDelivery(rec.id, 'webhook', state)
            return sendJson(res, 200, { ok: true, data: { record: updated, result } })
          }

          return sendJson(res, 404, { ok: false, error: { code: 'method-not-found', message: 'unknown method: ' + method } })
        } catch (e) {
          const status = e && e.statusCode ? e.statusCode : 500
          console.error('[dsh-task-capsule] inbox HTTP error:', status, e && e.message)
          return sendJson(res, status, {
            ok: false,
            error: { code: status >= 500 ? 'internal' : 'bad-request', message: status >= 500 ? 'internal error' : ((e && e.message) || String(e)) },
          })
        }
      },
    }), 'dsh-task-capsule inbox: /dsh-task-capsule/inbox HTTP route')
  }))

  return () => {
    while (disposers.length > 0) {
      const fn = disposers.pop()
      try { if (typeof fn === 'function') fn() } catch { /* ignore */ }
    }
  }
}
