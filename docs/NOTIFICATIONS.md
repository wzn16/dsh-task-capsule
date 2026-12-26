# 通知收件箱与插件投递（v1.5.0+）

任务胶囊在“任务账本”之外提供**实验性结构化通知收件箱**（1.5.1 起默认关闭，可在设置页开启）：通知不是瞬时 toast，而是带来源、级别、动作、已读/确认状态、webhook 投递状态的对象，持久化在本地，晚点回来仍可回看。

## 数据文件

`${DSH_HOME:-~/.dsh}/dsh-task-capsule/notifications.jsonl`（一行一条，原子重写，上限 1000 条 / 2 MB，超限丢最旧）。

通知对象字段：

| 字段 | 说明 |
| --- | --- |
| `id` | `${source}#${dedupeKey}`；没有 dedupeKey 时自动生成 |
| `source` | 来源，如 `task-capsule/run`、`task-capsule/wait`、`task-capsule/digest` 或第三方插件来源名 |
| `dedupeKey` | 同来源下同 key 视为同一条：替换内容并置顶，不堆叠 |
| `kind` | `task` / `wait` / `digest` / `plugin` / `system` |
| `level` | `info` / `success` / `warning` / `error` / `critical` |
| `title` / `body` | 标题 ≤160 字、正文 ≤1000 字，纯文本 |
| `group` | 分组，默认同 `source` |
| `sessionId?` / `workspace?` | 可选关联会话与工作区 |
| `actions[]` | 最多 4 个：`open-session`、`open-url`（仅 http/https）、`open-ledger`、`open-inbox` |
| `createdAt` / `updatedAt` | epoch ms |
| `expiresAt?` | 可选过期时间；过期后不再出现在列表/未读计数中 |
| `readAt` / `ackedAt` | 已读/确认时间（宿主内存 + 落盘，多窗口共用） |
| `delivery` | 通道投递状态，如 `webhook: {status:'sent'|'failed'|'pending', at, httpStatus, error}` |

## 自动写入的通知

- **出错任务**：`task-capsule/run`，dedupeKey `run:<sessionId>:<endTime>`，动作「打开会话」；正常完成默认不写入收件箱，设置 `inboxIncludeCompleted=true` 才记录。
- **等待批准/等待选择**：`task-capsule/wait`，dedupeKey `wait:<kind>:<sessionId>:<id>`；审批/选项被回答或回合/任务收尾时自动确认（ackedAt）。
- **每日任务摘要**：`task-capsule/digest`，dedupeKey `digest:<YYYY-MM-DD>`；宿主启动后（默认 8:00 之后）补算昨日账本并生成一条非会话通知，之后每 30 分钟检查跨天；不需要后台守护进程。遵循「持久通知收件箱」与「每日任务摘要」开关。
- **外部插件通知**：通过下面的投递接口发布。

收件箱与任务账本分开存储，通知不进入统计 `summary`，也不进入提示词、会话日志或模型上下文。

## 查询 / 已读 / 确认接口

和账本路由一样，默认只接受本机回环 + 同源请求；设置里开启「允许远程 Web 访问插件接口」后放行同源远程访问。

```
POST /dsh-task-capsule/inbox/query   {limit?, offset?, unreadOnly?, source?, level?, since?}
  → {records, total, unread, updatedAt, sources}
POST /dsh-task-capsule/inbox/read    {ids?: string[]}    // 省略 ids = 全部已读
  → {changed, unread}
POST /dsh-task-capsule/inbox/ack     {id}                 // 确认单条（同时置已读）
  → {record, unread}
POST /dsh-task-capsule/inbox/retry-webhook  {id}          // 重试该通知的 webhook 投递
  → {record, result}
```

## 给其它插件用的投递接口

```
POST /dsh-task-capsule/inbox/publish
content-type: application/json

{
  "source": "dsh-mnemon",
  "dedupeKey": "sync:2026-12-25",
  "kind": "plugin",
  "level": "info",
  "title": "记忆库同步完成",
  "body": "新增 12 条，冲突 0 条",
  "actions": [{ "type": "open-url", "label": "打开设置", "value": "https://example.com" }]
}
```

返回 `{ ok: true, data: { record, replaced } }`；新通知会出现在收件箱并弹页内提示（任务/等待两类内部来源由会话逻辑单独提示，不重复）。

治理规则：

- 需要设置里「持久通知收件箱」「允许其它插件投递通知」均为开（实验性，默认关）。
- `task-capsule/` 命名空间保留，外部投递返回 403。
- 可选来源白名单 `publishAllowlist`（逗号分隔）；留空允许任意合法本地来源（仅为来源声明，不是身份认证，远程访问场景请配合入口鉴权与 `allowedRemoteHosts`）。
- 每来源限流 **20 条/分钟**（429）；`dedupeKey` 相同则替换而不是新增。
- 校验标题必填、字段长度、级别枚举、动作类型与 URL 协议；未知动作被丢弃，坏载荷返回 400。

## 宿主侧 webhook 投递闭环

- webhook 与收件箱现在共用同一事件：先写入结构化通知，再发起外发并把结果写回 `delivery.webhook`（`pending → sent / failed`，含 HTTP 状态与截断错误）。
- 收件箱里失败的通知可点「重试」，走 `/inbox/retry-webhook` 重新投递并更新状态。
- webhook URL 可能自带 token，只保存在本机配置，不写入通知记录、不写入日志。
