#!/usr/bin/env node
// dsh-task-capsule 账本自愈：扫描当前代 + 两代轮转，保留可解析的 sessionId 记录，坏文件先备份为 .corrupt-<时间戳>。
// 用法：node scripts/repair-ledger.mjs [--dry-run] [--dir <账本目录>]
// 默认执行修复；--dry-run 只报告不改动。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const di = args.indexOf('--dir')
const dir = di >= 0 && args[di + 1] ? args[di + 1] : path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'dsh-task-capsule')
const files = ['ledger.jsonl', 'ledger.1.jsonl', 'ledger.2.jsonl']
console.log('账本目录：' + dir + (dryRun ? '（dry-run，不写入）' : ''))
let totalBad = 0, totalGood = 0, acted = 0
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
for (const name of files) {
  const file = path.join(dir, name)
  if (!fs.existsSync(file)) continue
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (e) { console.log(`FAIL ${name}: 无法读取（${e.message}）；请先检查文件权限/磁盘`); continue }
  const good = []
  let bad = 0
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const v = JSON.parse(line)
      if (v && typeof v === 'object' && v.sessionId) good.push(line.trim())
      else bad++
    } catch { bad++ }
  }
  totalGood += good.length; totalBad += bad
  console.log(`${bad ? 'WARN' : 'OK'} ${name}: 可保留 ${good.length} 条，损坏 ${bad} 行`)
  if (bad > 0 && !dryRun) {
    const backup = file + '.corrupt-' + stamp
    try {
      fs.copyFileSync(file, backup)
      const tmp = file + '.' + process.pid + '.tmp'
      fs.writeFileSync(tmp, good.join('\n') + (good.length ? '\n' : ''), { mode: 0o600 })
      fs.renameSync(tmp, file)
      acted++
      console.log(`  已备份到 ${path.basename(backup)}，并写入修复后的 ${name}`)
    } catch (e) { console.log(`  FAIL 修复 ${name}: ${e.message}`) }
  }
}
if (totalBad === 0) console.log(`全部健康：${totalGood} 条记录无需修复。`)
else if (dryRun) console.log(`发现 ${totalBad} 行损坏（可保留 ${totalGood} 条）。去掉 --dry-run 即可备份并修复。`)
else console.log(`完成：处理 ${acted} 个文件，保留 ${totalGood} 条，丢弃/隔离 ${totalBad} 行坏数据；原文件已备份。`)
process.exit(0)
