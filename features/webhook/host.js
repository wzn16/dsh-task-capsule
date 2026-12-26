// dsh-task-capsule · 功能【宿主侧 webhook】
// 页面关闭但 DSH 宿主仍在运行时，把完成/出错/等待事件推给钉钉、飞书、ntfy 或通用 JSON。
import { readConfig } from '../../src/config.js'

function resolveType(url, type) {
  if (type && type !== 'auto') return type
  const u = String(url || '').toLowerCase()
  if (u.includes('dingtalk')) return 'dingtalk'
  if (u.includes('feishu') || u.includes('larksuite')) return 'feishu'
  if (u.includes('ntfy')) return 'ntfy'
  return 'generic'
}

function fmtDur(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000))
  const m = Math.floor(s / 60), sec = s % 60
  return m > 0 ? `${m}分${sec}秒` : `${sec}秒`
}

/** 发送一条消息；返回 {ok,status,skipped?,error?}，绝不抛出到调用方。 */
function isBlockedTarget(u) {
  const h = String(u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true
  if (/^127\./.test(h) || h === '0.0.0.0' || h === '::1') return true
  if (/^(10|192\.168)\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true
  if (/^169\.254\./.test(h) || /^(fc|fd|fe80)/i.test(h)) return true
  return false
}

export async function sendWebhookMessage(cfg, title, body, opts = {}) {
  if (!opts.force && cfg.webhookEnabled !== true) return { ok: false, skipped: true, reason: 'disabled' }
  const url = String(cfg.webhookUrl || '').trim()
  if (!/^https?:\/\//i.test(url)) return { ok: false, skipped: true, reason: 'invalid-url' }
  try {
    const parsed = new URL(url)
    if (isBlockedTarget(parsed)) return { ok: false, status: 400, error: 'blocked private/loopback webhook target' }
  } catch { return { ok: false, skipped: true, reason: 'invalid-url' } }
  const kind = resolveType(url, cfg.webhookType)
  const text = title + (body ? '\n' + body : '')
  let request
  if (kind === 'dingtalk') {
    request = { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msgtype: 'text', text: { content: text } }) }
  } else if (kind === 'feishu') {
    request = { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg_type: 'text', content: { text } }) }
  } else if (kind === 'ntfy') {
    request = { headers: { 'content-type': 'text/plain; charset=utf-8', Title: 'dsh-task-capsule', Priority: 'default' }, body: text }
  } else {
    request = { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, text: body || '', message: text }) }
  }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null
  try {
    const res = await fetch(url, { method: 'POST', ...request, redirect: 'manual', signal: ctrl ? ctrl.signal : undefined })
    let raw = ''
    try { raw = await res.text() } catch { /* ignore */ }
    if (!res.ok) return { ok: false, status: res.status, error: 'HTTP ' + res.status }
    // 钉钉/飞书常见 HTTP 200 + 业务错误码：不能只看 HTTP 状态
    try {
      const j = JSON.parse(raw)
      if (kind === 'dingtalk' && typeof j.errcode === 'number' && j.errcode !== 0) return { ok: false, status: res.status, error: String(j.errmsg || ('dingtalk errcode ' + j.errcode)).slice(0, 300) }
      if (kind === 'feishu') {
        const bad = (typeof j.code === 'number' && j.code !== 0) || (typeof j.StatusCode === 'number' && j.StatusCode !== 0)
        if (bad) return { ok: false, status: res.status, error: String(j.msg || j.StatusMessage || ('feishu code ' + (j.code ?? j.StatusCode))).slice(0, 300) }
      }
    } catch { /* 非 JSON 响应按成功处理 */ }
    return { ok: true, status: res.status }
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export function setupWebhook(ctx, tracker, inbox = null) {
  const logFail = (r) => { if (!r.ok && !r.skipped) console.warn('[dsh-task-capsule] webhook failed:', r.status || '', r.error || '') }
  function deliver(cfg, title, body, notificationId) {
    if (inbox && notificationId) inbox.updateDelivery(notificationId, 'webhook', { status: 'pending', at: Date.now() })
    return sendWebhookMessage(cfg, title, body).then((result) => {
      if (inbox && notificationId) {
        const state = result.ok
          ? { status: 'sent', httpStatus: result.status || null, error: '' }
          : { status: 'failed', httpStatus: result.status || null, error: result.skipped ? (result.reason || 'skipped') : (result.error || 'send failed') }
        inbox.updateDelivery(notificationId, 'webhook', state)
      }
      logFail(result)
      return result
    })
  }
  const offFinish = tracker.onFinish((rec) => {
    try {
      const cfg = readConfig(ctx)
      if (!cfg.webhookEnabled || !cfg.webhookUrl) return
      const ok = rec.endReason === 'completed'
      const title = (ok ? '✅ dsh 任务完成：' : '❌ dsh 任务' + (rec.endReason || '异常') + '：') + (rec.title || '(无标题)')
      const lines = [
        '结束：' + (rec.endReason || 'unknown') + ' · 历时 ' + fmtDur(rec.duration) + (rec.runTurns ? ' · 本次 ' + rec.runTurns + ' 轮' : '') + ' · ' + (rec.toolCalls || 0) + ' 次工具',
        rec.workspace ? '项目：' + rec.workspace : '',
        rec.errorCategory ? '错误类型：' + rec.errorCategory : '',
        rec.errorMessage ? '错误：' + String(rec.errorMessage).slice(0, 200) : '',
        rec.replyPreview ? '回复：' + rec.replyPreview : '',
        '会话：' + rec.sessionId,
      ].filter(Boolean)
      deliver(cfg, title, lines.join('\n'), `task-capsule/run#run:${rec.sessionId}:${rec.endTime}`)
    } catch (e) { console.warn('[dsh-task-capsule] webhook finish handler error:', (e && e.message) || String(e)) }
  })
  const offWait = tracker.onWait((w) => {
    try {
      const cfg = readConfig(ctx)
      if (!cfg.webhookEnabled || !cfg.webhookUrl) return
      const isAsk = w.kind === 'ask'
      const title = isAsk ? '❓ dsh 等你选择：' + (w.title || '(无标题)') : '✋ dsh 等你批准：' + (w.toolName || '工具') + ' · ' + (w.title || '(无标题)')
      const body = [isAsk ? w.text : w.reason, '会话：' + w.sessionId].filter(Boolean).join('\n')
      deliver(cfg, title, body, `task-capsule/wait#wait:${w.kind}:${w.sessionId}:${w.id || ''}`)
    } catch (e) { console.warn('[dsh-task-capsule] webhook wait handler error:', (e && e.message) || String(e)) }
  })
  return () => { offFinish(); offWait() }
}
