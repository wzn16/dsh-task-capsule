# 2.0 变更与迁移说明

2.0 的主题是**精简回会话提醒**。主插件只保留：任务胶囊、完成/异常/等待提醒、提示音/系统通知、子代理提醒开关（默认关闭）、轻量任务账本与只读 API。

## 从主插件移除

| 功能 | 2.0 处理 |
| --- | --- |
| 持久通知收件箱（`src/inbox.js`、`features/inbox/`、`notifications.jsonl` 写入、收件箱面板与 `/inbox/*` 路由） | 删除代码与界面；旧的 `notifications.jsonl` 文件保留在原处，不删除、不改写 |
| 每日任务摘要、摘要定时器、回复首行预览 | 删除 |
| 其它插件投递 `/inbox/publish`、来源白名单与限流 | 删除 |
| 宿主侧 webhook（钉钉/飞书/ntfy/通用 JSON）与 `/notify/webhook-test` | 删除 |
| 远程 Web 访问开关、Host 白名单（`allowRemoteAccess` / `allowedRemoteHosts`） | 删除；所有插件路由固定只接受本机回环 + 同源请求 |
| 预设档位（安静/标准/看护）、提醒强度、卡片停留时长、音效选择、主窗口只弹卡、隐藏自动会话、账本保留档位、账本回复首行 | 删除界面与配置项；卡片生命周期与保留规模改为固定合理默认 |
| 账本高级界面：7 天/30 天筛选、搜索、项目/模型筛选、等待统计明细、复制摘要、CSV/JSONL 导出按钮 | 从设置页移除；后台账本、字段、`/ledger/query` 与 `/ledger/export` 保留 |

## 新的设置项

只保留 6 个开关（默认值）：

- 完成提醒：开
- 异常提醒：开
- 等待处理提醒：开（合并原「需确认通知」与「选项提醒」）
- **子代理提醒：关**（新增；默认不跟踪 `header.origin === 'subagent'` 的子代理会话）
- 提示音：开
- 系统通知：关

## 配置兼容

- 配置文件位置不变：`~/.dsh/dsh-task-capsule.notify.json`。
- 读取旧配置时：
  - `notifyOnConfirm` / `notifyOnAsk` 合并为 `notifyOnWait`；任一项为 `false` 时新开关为 `false`，避免升级后多出原本不想要的提醒。
  - `notifySubagents` 缺省为 `false`。
- **旧字段不删除**：webhook URL、inbox/digest/publish、远程访问、预设等旧键在保存新配置时原样保留，方便回退 1.x；新版本读取和 `/notify/status` 响应只暴露上述 6 个新字段，不再回显可能含 token 的旧 URL。
- `/notify/read` 新增可选 `sessionId`：只标记该会话已读；不传则全部已读。`meta.json` 新增 `readSessions` 持久化逐会话已读。

## 数据兼容

- 账本 `schemaVersion: 1`、文件路径、三代轮转与只读 API 不变；旧 `ledger*.jsonl` 继续可读可追加。
- 旧 `notifications.jsonl` 保留但不读取、不写入；升级后回退 1.6 仍可看到旧数据。
- 旧记录字段不改写；新记录追加 `isSubagent` 标记。旧 `replyPreview` 字段不再新写入。
- 页面截图/市场描述中的旧实验功能将在下一次发布与市场同步时一并更新。

## 建议的升级步骤

1. 备份 `~/.dsh/dsh-task-capsule.notify.json` 与 `~/.dsh/dsh-task-capsule/`（可选但推荐）。
2. 升级插件到 2.0.0，完全退出并重启 DSH Desktop。
3. 打开设置页确认只有 6 个开关与任务账本；子代理提醒默认关闭。
4. 如之前依赖 webhook/收件箱/远程访问，请改用独立的通知/集成插件；回退方法见 [ROLLBACK](ROLLBACK.md)。
