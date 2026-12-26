// dsh-task-capsule · 共享配置（通知 / 提醒 / 账本保留 / 远程访问）。
// 配置落在插件自有 JSON：${DSH_HOME:-~/.dsh}/dsh-task-capsule.notify.json
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { CAPSULE_NS, PRESETS, PRESET_IDS, SOUND_EFFECTS } from './host-core.js'

export function configFile() {
  return path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'dsh-task-capsule.notify.json')
}

export function defaultConfig() {
  return {
    notifyOnComplete: true,
    notifyOnError: true,
    notifyOnConfirm: true,
    notifyOnAsk: true,
    leaderOnlyCards: false,
    notifyStayMs: 8000,
    preset: 'standard',
    systemNotify: false,
    systemNotifyAlways: false,
    soundNotify: true,
    soundEffect: 'chime',
    migratedFromDock: false,
    // P1：远程同源 Web 访问（局域网 / Tailscale / 手机）默认关闭，保持只认回环
    allowRemoteAccess: false,
    allowedRemoteHosts: '', // 开启远程访问时允许的 Host 白名单（逗号分隔，不含端口）
    // P1：下拉里折叠“Agent lead sent a message”这类自动消息会话
    hideAutomatedSessions: true,
    // P0/P1：账本保留策略（当前 + 2 代轮转，各自受这两个上限约束）
    ledgerMaxRecords: 5000,
    ledgerMaxBytes: 8 * 1024 * 1024,
    // 1.4：完成卡可显示助手回复首行（默认关闭，开启才落盘 replyPreview）
    showReplyPreview: false,
    // 1.4：宿主侧 webhook（页面关闭但宿主仍运行时可用）
    webhookEnabled: false,
    webhookType: 'auto',
    webhookUrl: '',
    // 1.5：结构化通知收件箱 / 每日任务摘要 / 其它插件投递接口
    inboxEnabled: false, // 1.5.1：实验性功能默认关闭，避免未读膨胀
    inboxIncludeCompleted: false, // 收件箱默认不写正常完成，只写失败/等待/外部通知
    digestEnabled: false,
    digestHour: 8,
    publishEnabled: false,
    publishAllowlist: '', // 逗号分隔的来源白名单；空 = 允许任意合法本地来源（保留 task-capsule/ 命名空间）
  }
}

const CONFIG_TYPES = {
  notifyOnComplete: 'boolean', notifyOnError: 'boolean', notifyOnConfirm: 'boolean', notifyOnAsk: 'boolean',
  leaderOnlyCards: 'boolean', systemNotify: 'boolean', systemNotifyAlways: 'boolean', soundNotify: 'boolean',
  allowRemoteAccess: 'boolean', hideAutomatedSessions: 'boolean', showReplyPreview: 'boolean', webhookEnabled: 'boolean',
  webhookType: 'string', webhookUrl: 'string', publishAllowlist: 'string', allowedRemoteHosts: 'string',
  inboxEnabled: 'boolean', inboxIncludeCompleted: 'boolean', digestEnabled: 'boolean', publishEnabled: 'boolean',
  notifyStayMs: 'number', ledgerMaxRecords: 'number', ledgerMaxBytes: 'number', digestHour: 'number',
  soundEffect: 'string', preset: 'string', migratedFromDock: 'boolean',
}

function clamp(key, n) {
  if (key === 'ledgerMaxRecords') return Math.max(100, Math.min(100000, Math.round(n)))
  if (key === 'ledgerMaxBytes') return Math.max(256 * 1024, Math.min(128 * 1024 * 1024, Math.round(n)))
  if (key === 'digestHour') return Math.max(0, Math.min(23, Math.round(n)))
  return Math.max(0, Math.min(600000, Math.round(n)))
}

export function applyConfig(cfg, src) {
  if (!src || typeof src !== 'object') return cfg
  for (const key of Object.keys(CONFIG_TYPES)) {
    const v = src[key]
    if (v === undefined) continue
    const want = CONFIG_TYPES[key]
    if (want === 'boolean' && typeof v === 'boolean') cfg[key] = v
    else if (want === 'number' && typeof v === 'number' && Number.isFinite(v)) cfg[key] = clamp(key, v)
    else if (want === 'string') {
      if (key === 'soundEffect' && SOUND_EFFECTS.includes(v)) cfg[key] = v
      else if (key === 'preset' && PRESET_IDS.includes(v)) cfg[key] = v
      else if (key === 'webhookType' && ['auto', 'dingtalk', 'feishu', 'ntfy', 'generic'].includes(v)) cfg[key] = v
      else if (key === 'webhookUrl') {
        const u = String(v || '').trim().slice(0, 2048)
        if (!u || /^https?:\/\//i.test(u)) cfg[key] = u
      }
      else if (key === 'publishAllowlist') {
        cfg[key] = String(v || '').split(',').map((x) => x.trim()).filter((x) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(x)).slice(0, 50).join(',')
      }
      else if (key === 'allowedRemoteHosts') {
        cfg[key] = String(v || '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z0-9][a-z0-9.:-]{0,120}$/.test(x)).slice(0, 20).join(',')
      }
    }
  }
  return cfg
}

function loadOwnConfig() {
  try {
    const v = JSON.parse(fs.readFileSync(configFile(), 'utf8'))
    return v && typeof v === 'object' && v.notify && typeof v.notify === 'object' ? v.notify : null
  } catch { return null }
}

export function saveConfig(notify) {
  const file = configFile()
  const tmp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify({ notify }, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file)
}

/** 读配置：自有文件优先；文件不存在时回退一次旧 settings 值并固化。 */
export function readConfig(ctx) {
  const cfg = defaultConfig()
  try {
    let n = loadOwnConfig()
    if (!n) {
      const settings = ctx && typeof ctx.get === 'function' ? ctx.get('settings') : null
      const v = settings && typeof settings.get === 'function' ? settings.get(CAPSULE_NS) : null
      n = v && typeof v === 'object' && v.notify && typeof v.notify === 'object' ? v.notify : null
      if (n) {
        applyConfig(cfg, n)
        try { saveConfig(cfg) } catch { /* 写不进去就只读一次 */ }
        return cfg
      }
    }
    applyConfig(cfg, n)
  } catch { /* 读取失败用默认 */ }
  return cfg
}

/** 增量更新配置：只接受已知字段；preset 会覆盖单项。 */
export function updateConfig(ctx, payload) {
  const cfg = readConfig(ctx)
  const p = payload || {}
  for (const key of Object.keys(CONFIG_TYPES)) {
    if (key === 'preset' || key === 'migratedFromDock') continue
    const v = p[key]
    const want = CONFIG_TYPES[key]
    if (v === undefined) continue
    if (want === 'boolean' && typeof v === 'boolean') cfg[key] = v
    else if (want === 'number' && typeof v === 'number' && Number.isFinite(v)) cfg[key] = clamp(key, v)
    else if (want === 'string') {
      if (key === 'soundEffect' && SOUND_EFFECTS.includes(v)) cfg[key] = v
      else if (key === 'webhookType' && ['auto', 'dingtalk', 'feishu', 'ntfy', 'generic'].includes(v)) cfg[key] = v
      else if (key === 'webhookUrl') {
        const u = String(v || '').trim().slice(0, 2048)
        if (!u || /^https?:\/\//i.test(u)) cfg[key] = u
      }
      else if (key === 'publishAllowlist') {
        cfg[key] = String(v || '').split(',').map((x) => x.trim()).filter((x) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(x)).slice(0, 50).join(',')
      }
      else if (key === 'allowedRemoteHosts') {
        cfg[key] = String(v || '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z0-9][a-z0-9.:-]{0,120}$/.test(x)).slice(0, 20).join(',')
      }
    }
  }
  if (typeof p.preset === 'string' && PRESET_IDS.includes(p.preset)) {
    Object.assign(cfg, PRESETS[p.preset], { preset: p.preset })
  }
  saveConfig(cfg)
  return cfg
}
