// dsh-task-capsule · 功能【任务通知】· 宿主半部
// 职责：通知/账本/远程访问配置持久化 + 下发快照（页内卡片/提示音/系统通知在浏览器半部）。
// 配置读写集中在 src/config.js，runstate / ledger 路由也复用它做信任门与保留策略。
import { readConfig, updateConfig } from '../../src/config.js'
import { sendJson, readBody, assertTrustedRequest } from '../../src/host-core.js'
import { sendWebhookMessage } from '../webhook/host.js'

export function setupNotify(ctx, tracker, inbox = null) {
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
          const cfgNow = readConfig(ctx)
          assertTrustedRequest(req, cfgNow.allowRemoteAccess === true)
          const url = new URL(req.url || '/', 'http://dsh.internal')
          const method = url.pathname.replace(/^\/dsh-task-capsule\/notify\/?/, '').split('/')[0] || ''
          const payload = await readBody(req)

          if (method === 'status') {
            return sendJson(res, 200, {
              ok: true,
              data: Object.assign({}, tracker.snapshot(Date.now()), {
                config: readConfig(ctx),
                inbox: inbox ? {
                  unread: inbox.unreadCount(),
                  updatedAt: inbox.updatedAt(),
                  recent: inbox.list({ limit: 10 }).records.map((r) => ({
                    id: r.id, source: r.source, level: r.level, title: r.title,
                    body: String(r.body || '').slice(0, 300), sessionId: r.sessionId || null,
                    createdAt: r.createdAt, readAt: r.readAt || null,
                  })),
                } : null,
              }),
            })
          }

          if (method === 'read') {
            const at = typeof payload.at === 'number' && Number.isFinite(payload.at) ? payload.at : Date.now()
            const lastReadAt = tracker.markRead(at)
            return sendJson(res, 200, { ok: true, data: { lastReadAt, stats: tracker.ledgerInfo().stats } })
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

          if (method === 'webhook-test') {
            const cfg = readConfig(ctx)
            const result = await sendWebhookMessage(cfg, '✅ dsh-task-capsule 测试消息', '这是一条来自任务胶囊的 webhook 测试消息。', { force: true })
            return sendJson(res, 200, { ok: true, data: result })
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
