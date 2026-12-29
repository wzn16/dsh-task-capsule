// dsh-task-capsule · Host 半部（Node 侧入口）
//
// 精简后的会话提醒插件，只保留三块宿主能力：
//   - runstate  会话 header 任务胶囊的数据源（只读快照路由）
//   - notify    提醒配置持久化 + 快照/已读路由（页内卡片/提示音/系统通知在浏览器半部）
//   - ledger    任务账本只读查询/导出（后台记录与恢复，不提供高级分析界面）
// 共享一份会话追踪实例（src/task-track.js）。
import { createTracker } from './src/task-track.js'
import { setupRunstate } from './features/runstate/host.js'
import { setupNotify } from './features/notify/host.js'
import { setupLedger } from './features/ledger/host.js'
import { SERVICES, checkServices } from './src/platform.js'

export const name = 'dsh-task-capsule'

// 只硬依赖 webServer：配置早已落自有 JSON，settings 从 v0.5 起不再注册、不再注入
export const inject = [SERVICES.webServer]

export function apply(ctx) {
  // 启动自检：缺服务就把话说清楚，而不是让功能静默失灵
  const health = checkServices(ctx, Object.values(SERVICES))
  if (!health.ok) {
    console.error('[dsh-task-capsule] 宿主缺少服务:', health.missing.join(', '), '——请检查 DSH 版本兼容性（README「兼容性」节）')
  }
  const disposers = []

  // 会话级任务追踪：本插件内唯一实例，胶囊与通知共用；卸载时退订。
  const tracker = createTracker(ctx)
  disposers.push(() => tracker.dispose())

  // 各功能宿主半部（各自注册 HTTP 路由，返回 disposer）
  disposers.push(setupRunstate(ctx, tracker))
  disposers.push(setupNotify(ctx, tracker))
  disposers.push(setupLedger(ctx, tracker))

  console.log('[dsh-task-capsule] host half loaded; features: runstate, notify, ledger')

  // 插件卸载/更新时兜底清理
  ctx.effect(() => () => {
    while (disposers.length > 0) {
      const fn = disposers.pop()
      try { if (typeof fn === 'function') fn() } catch { /* ignore */ }
    }
  })
}
