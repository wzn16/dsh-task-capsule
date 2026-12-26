// dsh-task-capsule · 功能【运行状态胶囊】· 宿主半部
// 只读：把会话级任务追踪快照下发给客户端胶囊（/dsh-task-capsule/runstate/status）。
import { sendJson, readBody, assertTrustedRequest } from '../../src/host-core.js'
import { readConfig } from '../../src/config.js'

export function setupRunstate(ctx, tracker) {
  return ctx.inject(['webServer'], (wsCtx) => {
    wsCtx.effect(() => wsCtx.webServer.register({
      kind: 'prefix',
      path: '/dsh-task-capsule/runstate',
      async handler(req, res) {
        try {
          const _rc = readConfig(ctx); assertTrustedRequest(req, _rc.allowRemoteAccess === true, _rc.allowedRemoteHosts || '') // 先过信任门，再读任何内容
          if (req.method && String(req.method).toUpperCase() !== 'POST') return sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: 'POST only' } })
          const url = new URL(req.url || '/', 'http://dsh.internal')
          const method = url.pathname.replace(/^\/dsh-task-capsule\/runstate\/?/, '').split('/')[0] || ''
          await readBody(req) // 读空请求体，避免连接上残留未消费数据
          if (method === 'status') {
            return sendJson(res, 200, { ok: true, data: tracker.snapshot(Date.now()) })
          }
          return sendJson(res, 404, { ok: false, error: { code: 'method-not-found', message: 'unknown method: ' + method } })
        } catch (e) {
          const status = e && e.statusCode ? e.statusCode : 500
          console.error('[dsh-task-capsule] runstate HTTP error:', status, e && e.message)
          return sendJson(res, status, {
            ok: false,
            error: { code: status >= 500 ? 'internal' : 'bad-request', message: status >= 500 ? 'internal error' : ((e && e.message) || String(e)) },
          })
        }
      },
    }), 'dsh-task-capsule runstate: /dsh-task-capsule/runstate HTTP route')
  })
}
