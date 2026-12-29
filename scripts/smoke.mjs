#!/usr/bin/env node
// 冒烟：模块能否加载、导出是否齐全、三处标识是否一致。
// 触发场景：删改共享模块时误删导出，浏览器半部 import 失败 → 整个插件静默消失。
// 用法：node scripts/smoke.mjs
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const need = {
  './src/host-core.js': ['CAPSULE_NS', 'denied', 'assertTrustedRequest', 'sendJson', 'readBody'],
  './src/ledger.js': ['SCHEMA_VERSION', 'createLedger', 'ledgerPaths', 'parseLedgerLines', 'countUnread', 'makeRecordId', 'summarizeRecords'],
  './src/task-track.js': ['createTracker', 'isSubagentSession'],
  './src/config.js': ['defaultConfig', 'normalizeConfig', 'readConfig', 'updateConfig'],
  './features/runstate/host.js': ['setupRunstate'],
  './features/notify/host.js': ['setupNotify'],
  './features/ledger/host.js': ['setupLedger'],
  './index.js': ['name', 'inject', 'apply'],
}

let bad = 0
for (const [rel, keys] of Object.entries(need)) {
  try {
    const mod = await import('file://' + path.join(root, rel))
    const miss = keys.filter((k) => !(k in mod))
    if (miss.length) { console.error('FAIL', rel, '缺导出:', miss.join(', ')); bad++ }
    else console.log('PASS 加载', rel, '(' + keys.length + ' 个导出)')
  } catch (e) {
    console.error('FAIL 加载失败', rel, '→', e.message)
    bad++
  }
}

// 三处标识必须一致：否则 client 半部注册不上
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const clientText = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
const patch = fs.readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8')
const clientId = (clientText.match(/id:\s*"([^"]+)"/) || [])[1]
const patchId = (patch.match(/id:\s*([\w-]+)/) || [])[1]
for (const [label, got] of [['client.js id', clientId], ['cordis.patch.yml id', patchId], ['package.json name', pkg.name]]) {
  if (got !== pkg.name) { console.error('FAIL 标识不一致', label, '=', got, '≠', pkg.name); bad++ }
  else console.log('PASS 标识一致', label)
}

// 平台符号一致性：client.js 是独立 bundle，读不到 src/platform.js，靠这条断言防两边漂移
{
  const { CLIENT_SLOTS } = await import('file://' + path.join(root, 'src/platform.js'))
  const pairs = [
    ['capsule', CLIENT_SLOTS.capsule],
    ['overlay', CLIENT_SLOTS.overlay],
    ['settings', CLIENT_SLOTS.settings],
  ]
  for (const [label, symbol] of pairs) {
    if (!clientText.includes(symbol)) { console.error('FAIL client.js 缺符号', label, '=', symbol); bad++ }
    else console.log('PASS 符号一致', label)
  }
}

// sessionStatus 双键兼容：0.4.0-rc.1 服务键为冒号，0.3 为点号；二者都必须在 client.js 中保留
for (const key of ['uiSession:sessionStatus', 'uiSession.sessionStatus']) {
  if (!clientText.includes(key)) { console.error('FAIL client.js 缺少 sessionStatus 兼容键:', key); bad++ }
  else console.log('PASS sessionStatus 兼容键', key)
}

// 2.0 精简守卫：主插件不再包含通知收件箱 / webhook / 远程访问设置
const removedMarkers = ['dsh-task-capsule/inbox', 'webhook-test', 'allowRemoteAccess', 'allowedRemoteHosts']
for (const marker of removedMarkers) {
  if (clientText.includes(marker)) { console.error('FAIL client.js 仍包含已移除功能标记:', marker); bad++ }
}
if (!clientText.includes('notifySubagents')) { console.error('FAIL client.js 缺少子代理提醒开关'); bad++ }
if (!clientText.includes('settings.notifySubagents')) { console.error('FAIL client.js 缺少子代理提醒文案'); bad++ }

if (bad) { console.error('\n冒烟失败：' + bad + ' 项'); process.exit(1) }
console.log('\n冒烟通过')
