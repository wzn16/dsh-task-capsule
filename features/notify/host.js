// dsh-task-capsule · 功能【任务通知】· 宿主半部
// 职责：提醒配置持久化 + 下发快照 + 已读（页内卡片/提示音/系统通知在浏览器半部）。
// 配置读写集中在 src/config.js；runstate / ledger 路由也复用它做信任门。
import { readConfig, updateConfig } from '../../src/config.js'
import { sendJson, readBody, assertTrustedRequest } from '../../src/host-core.js'

export function setupNotify(ctx, tracker) {
  const disposers = []
  const dispose = () => {
    while (disposers.length > 0) {
      const fn = disposers.pop()
      try { if (typeof fn === 'function') fn() } catch { /* 停用清理失败不阻断 */ }
    }
  }

  void tracker

  disposers.push(ctx.inject(['webServer'], (wsCtx) => {
    wsCtx.effect(() => wsCtx.webServer.register({
      kind: 'prefix',
      path: '/dsh-task-capsule/notify',
      async handler(req, res) {
        try {
          assertTrustedRequest(req) // 先过信任门，再读任何内容
          if (req.method && String(req.method).toUpperCase() !== 'POST') return sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: 'POST only' } })
          const url = new URL(req.url || '/', 'http://dsh.internal')
          const method = url.pathname.replace(/^\/dsh-task-capsule\/notify\/?/, '').split('/')[0] || ''
          const payload = await readBody(req)

          if (method === 'status') {
            const cfg = readConfig(ctx)
            return sendJson(res, 200, {
              ok: true,
              data: Object.assign({}, tracker.snapshot(Date.now()), { config: cfg }),
            })
          }

          if (method === 'read') {
            const sessionId = payload && typeof payload.sessionId === 'string' ? payload.sessionId.trim() : ''
            // 忽略客户端时间，防止 future timestamp 永久压制未读
            const at = Date.now()
            const read = sessionId ? tracker.markSessionRead(sessionId, at) : { lastReadAt: tracker.markRead(at), readSessions: {} }
            return sendJson(res, 200, { ok: true, data: { lastReadAt: read.lastReadAt, stats: tracker.ledgerInfo().stats } })
          }

          if (method === 'config') {
            try {
              const cfg = updateConfig(ctx, payload)
              console.log('[dsh-task-capsule] notify config saved (own file)')
              return sendJson(res, 200, { ok: true, data: { config: cfg, savedAt: Date.now() } })
            } catch (e) {
              const err = new Error('保存配置失败：' + ((e && e.message) || String(e)))
              err.statusCode = 500
              throw err
            }
          }

          return sendJson(res, 404, { ok: false, error: { code: 'method-not-found', message: 'unknown method: ' + method } })
        } catch (e) {
          const status = e && e.statusCode ? e.statusCode : 500
          console.error('[dsh-task-capsule] notify HTTP error:', status, e && e.message)
          return sendJson(res, status, {
            ok: false,
            error: { code: status >= 500 ? 'internal' : 'bad-request', message: status >= 500 ? 'internal error' : ((e && e.message) || String(e)) },
          })
        }
      },
    }), 'dsh-task-capsule notify: /dsh-task-capsule/notify HTTP route')
  }))

  return dispose
}
