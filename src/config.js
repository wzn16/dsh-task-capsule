// dsh-task-capsule · 共享配置（只保留会话提醒核心开关）。
// 配置落在插件自有 JSON：${DSH_HOME:-~/.dsh}/dsh-task-capsule.notify.json
// 旧版本遗留字段（webhook / inbox / 远程访问 / 预设等）不删除，保存时原样保留，方便回退 1.6。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { CAPSULE_NS } from './host-core.js'

export const DEFAULT_CONFIG = Object.freeze({
  notifyOnComplete: true,
  notifyOnError: true,
  notifyOnWait: true,
  notifySubagents: false,
  soundNotify: true,
  systemNotify: false,
})

const BOOLEAN_KEYS = Object.keys(DEFAULT_CONFIG)

export function configFile() {
  return path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'dsh-task-capsule.notify.json')
}

export function defaultConfig() {
  return Object.assign({}, DEFAULT_CONFIG)
}

/** 把原始配置归一成当前版本对外暴露的字段；旧 notifyOnConfirm/notifyOnAsk 合并为 notifyOnWait。 */
export function normalizeConfig(raw) {
  const cfg = defaultConfig()
  if (!raw || typeof raw !== 'object') return cfg
  for (const key of BOOLEAN_KEYS) {
    if (typeof raw[key] === 'boolean') cfg[key] = raw[key]
  }
  if (typeof raw.notifyOnWait !== 'boolean'
    && (typeof raw.notifyOnConfirm === 'boolean' || typeof raw.notifyOnAsk === 'boolean')) {
    // 旧版两个等待开关合并：任一项曾被关闭都视为关闭，避免升级后多出原本不想要的提醒
    cfg.notifyOnWait = raw.notifyOnConfirm !== false && raw.notifyOnAsk !== false
  }
  return cfg
}

function loadRawFile() {
  try {
    const v = JSON.parse(fs.readFileSync(configFile(), 'utf8'))
    return v && typeof v === 'object' ? v : null
  } catch { return null }
}

function loadRawNotify() {
  const file = loadRawFile()
  return file && file.notify && typeof file.notify === 'object' ? file.notify : null
}

function loadLegacySettings(ctx) {
  try {
    const settings = ctx && typeof ctx.get === 'function' ? ctx.get('settings') : null
    const v = settings && typeof settings.get === 'function' ? settings.get(CAPSULE_NS) : null
    return v && typeof v === 'object' && v.notify && typeof v.notify === 'object' ? v.notify : null
  } catch { return null }
}

function atomicSave(top) {
  const file = configFile()
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(top, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file)
}

/** 读配置：只返回当前版本的字段；文件里未识别的旧字段不会被读进界面或响应。 */
export function readConfig(ctx) {
  let raw = loadRawNotify()
  if (!raw) {
    const legacy = loadLegacySettings(ctx)
    if (legacy) {
      raw = Object.assign({}, legacy)
      // 把旧 settings 值固化到自有文件，避免每次依赖 settings；保留其余旧字段方便回退
      try { atomicSave({ notify: raw }) } catch { /* 写不进去就只读一次 */ }
    }
  }
  return normalizeConfig(raw)
}

/** 增量更新：只接受当前布尔开关；未知载荷忽略，旧配置字段原样保留。 */
export function updateConfig(ctx, payload) {
  const file = loadRawFile()
  const raw = file && file.notify && typeof file.notify === 'object'
    ? Object.assign({}, file.notify)
    : Object.assign({}, loadRawNotify() || loadLegacySettings(ctx) || {})
  const p = payload || {}

  for (const key of BOOLEAN_KEYS) {
    if (key === 'notifyOnWait') continue
    if (typeof p[key] === 'boolean') raw[key] = p[key]
  }

  if (typeof p.notifyOnWait === 'boolean') {
    raw.notifyOnWait = p.notifyOnWait
    raw.notifyOnConfirm = p.notifyOnWait
    raw.notifyOnAsk = p.notifyOnWait
  } else if (typeof p.notifyOnConfirm === 'boolean' || typeof p.notifyOnAsk === 'boolean') {
    // 兼容旧调用方：把两个旧开关合并成一个等待开关，并同步写回旧键
    const current = normalizeConfig(raw).notifyOnWait
    const confirm = typeof p.notifyOnConfirm === 'boolean' ? p.notifyOnConfirm : current
    const ask = typeof p.notifyOnAsk === 'boolean' ? p.notifyOnAsk : current
    const unified = confirm && ask
    raw.notifyOnWait = unified
    raw.notifyOnConfirm = unified
    raw.notifyOnAsk = unified
  }

  const top = file && typeof file === 'object' ? Object.assign({}, file) : {}
  top.notify = raw
  atomicSave(top)
  return normalizeConfig(raw)
}
