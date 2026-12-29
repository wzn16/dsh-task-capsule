# 账本字段字典（schemaVersion 1）

> 本文件起点是 v1.0.0 基线。改动规则：**只允许追加字段**；删除或改语义必须升 `schemaVersion`。
> 1.3.0 只追加字段，并把旧 `turns` 的语义纠正为“会话全局轮次序号”，本次轮次改用新字段 `runTurns`。

## 存储位置

```
${DSH_HOME:-~/.dsh}/dsh-task-capsule/
  ledger.jsonl        已收尾记录，一行一条，追加写
  ledger.1.jsonl      轮转后的上一代（当前代达到条数/字节上限时整代搬迁）
  ledger.2.jsonl      轮转后的前两代；加载/查询/导出读取代 0 + 1 + 2 并去重
  ledger.jsonl.bak-tokens   一次性清洗 token 字段前的备份
  open.json           运行中任务快照（5 秒节流），崩溃后据此补 interrupted
  meta.json           已读位（含逐会话 readSessions）与计数
  ~/.dsh/dsh-task-capsule.notify.json   提醒开关配置（与账本目录同级，不在目录内；旧 webhook/inbox 等字段保留但不读取）
```

## 记录字段

| 字段 | 类型 | 含义 | 约束 |
| --- | --- | --- | --- |
| `schemaVersion` | int | 记录格式版本 | 当前固定 `1` |
| `seq` | int | 写入序号，单调递增 | 排序、去重用 |
| `recordId` | string | 主键 `${sessionId}:${endTime}` | 全流程唯一 |
| `sessionId` | string | 会话 id | 跳转会话用 |
| `title` | string | 会话标题（原生标题，取不到回退首条用户输入） | ≤60 字符 |
| `startTime` | epoch ms | 开始时刻 | — |
| `endTime` | epoch ms | 结束时刻 | 崩溃恢复时取最后活动时间，不伪造 |
| `duration` | int | 毫秒 | 结束 − 开始，钳 0 |
| `endReason` | enum | `completed` / `error` / `aborted` / `blocked` / `max-tokens` / `interrupted` / `disposed` / `unknown` | **只有 `completed` 算成功** |
| `errorMessage` | string | 出错信息 | ≤200 字符 |
| `steps` | int | 步数 | — |
| `turns` | int | **旧口径**：会话全局轮次序号，仅兼容保留，不要当本次运行的回合数 | — |
| `runTurns` | int | 本次运行跨过的轮次数 | 新记录写入 |
| `toolCalls` | int | 工具调用次数 | — |
| `models` | string[] | 用到的模型 | 去重，≤5 |
| `provider` | string | 供应商 | ≤40 字符 |
| `approvals` | object[] | 已决审批：`{id, toolName, askedAt, decidedAt, waitMs}` | ≤20 条 |
| `approvalCount` | int | 审批次数 | — |
| `approvalWaitMs` | int | 已决审批等待总毫秒 | 只计已决 |
| `pendingApprovalWaitMs` | int | 运行收尾时仍未决的审批等待 | 新记录写入 |
| `questions` | object[] | 已决提问：`{id, askedAt, resolvedAt, waitMs}` | ≤20 条 |
| `questionCount` | int | 提问次数 | — |
| `questionWaitMs` | int | 已决选项等待总毫秒 | 只计已决 |
| `questionPendingWaitMs` | int | 回合结束或运行收尾时仍挂着的选项等待 | 新记录写入 |
| `errorCategory` | string | `quota` / `timeout` / `network` / `model` / `other` | 仅 `error` 有值 |
| `workspace` | string | 会话所属工作区路径（来自 `sessionQuery.listSessions()` 的 `header.cwd`） | 旧记录查询时按会话映射回填，不重写磁盘 |
| `replyPreview` | string | 助手回复首行（≤120 字） | 1.x 遗留字段；2.0 起不再采集新内容，旧记录保留可读 |
| `isSubagent` | bool | 是否为 DSH 子代理会话 | 2.0 新增；`header.origin === 'subagent'` 时写入，默认关闭子代理提醒时不跟踪、不落账 |
| `recovered` | bool | 崩溃恢复补出来的记录 | 仅恢复时出现 |
| `createdAt` | epoch ms | 落盘时刻 | — |

**不存的字段**：`token`/`费用`、助手回复正文、`firstPrompt` 原文（只在标题里保留 ≤60 字）。

## 汇总字段（`summary`）

`count`、`sessions`（去重会话数）、`durationMs`、`activeMs`（总历时减等人）、`waitMs`（审批+选项+未决等待）、`steps`、`toolCalls`、`approvalWaitMs`、`failures`（仅真报错）、`errorsByCategory`、`interrupted`（含重启恢复与主动关闭）、`recovered`、`slowest`。

`stats` 额外包含 `currentCount`、`retention`、`corruption: [{file, reason, records, whole}]` 与 `readOnlyReason`（整卷损坏时为 `corrupt`）。

## 兼容与降级

| 读到的情况 | 行为 |
| --- | --- |
| `schemaVersion` = 1 | 正常读写 |
| 缺 `schemaVersion` | 按 1 处理 |
| `schemaVersion` > 1 | **只读降级**：记录保留、不重写、不追加落盘（新记录只留内存），`stats.readOnly=true` |
| 单行坏 JSON | 跳过并计入 `parseErrors`，不影响其余行 |
| 整个文件不可读 | 不静默清空，按空账本起步 |

## 只读查询接口

```
POST /dsh-task-capsule/ledger/query   {since, until, limit, offset, query?, onlyFail?, model?, workspace?} → {total, records, summary, workspaces}
POST /dsh-task-capsule/ledger/export  {since, until, query?, onlyFail?, model?, workspace?}               → {count, records, summary}
```

只接受本机回环 + 同源请求；只读，无副作用。2.0 已移除远程访问，任何额外参数都不放行非回环 Host。第三方插件可依赖这两个接口与上面的字段字典。
