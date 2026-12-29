# Changelog

版本以 `package.json` 为准；破坏性变更留到 2.0（见 [ROADMAP](ROADMAP.md)）。

## 2.0.0

精简回「会话注意力提醒」：提醒是产品，账本是后台基础设施。

- **配置收敛为 6 个开关**：完成/异常/等待处理/**子代理提醒（默认关闭）**/提示音/系统通知；移除预设档位、提醒强度与高级折叠菜单。设置页顶部摘要随开关实时更新。
- **子代理提醒**：通过 DSH `header.origin === 'subagent'` 识别；默认不跟踪、不提醒、不写账本。打开开关后，子代理会话单独进入快照与账本。
- **等待处理合并**：`notifyOnConfirm` / `notifyOnAsk` 合并为 `notifyOnWait`；旧配置读取时兼容，保存时同步写回旧键方便回退。
- **提醒行为修复**：等待卡保持到已处理或手动关闭；离开期间的完成/出错卡回来后看过才开始 8 秒计时；主动中止使用中性样式；提示音固定 chime，移除音效选择/前台系统通知/只弹主窗口开关。
- **胶囊与未读**：下拉同时显示「进行中」与「最近结束」；展开不自动清未读，点具体任务只清该会话，新增「全部已读」；空闲显示最近结束数量；`/notify/read` 支持 `sessionId`，`meta.json` 持久化逐会话已读。
- **移除扩展模块**：删除通知收件箱（`src/inbox.js`、`features/inbox/`、`notifications.jsonl` 写入、`/inbox/*`）、每日摘要、插件投递、webhook、远程访问/Host 白名单、回复首行预览、自动消息/保留档位等细碎配置；旧数据文件与旧配置字段原样保留，便于回滚 1.6。
- **账本界面极简化**：只保留今日摘要 + 最近记录 + 简单详情；移除 7/30 天筛选、搜索、项目/模型筛选、等待统计、复制摘要与 CSV/JSONL 导出按钮。后台账本、只读 `/ledger/query` `/ledger/export` 与 `repair-ledger.mjs` 保留。
- **安全面收缩**：所有插件路由固定只认本机回环 + 同源；删除 webhook URL 回显/投递代码；不再读取旧配置里的远程/令牌字段。
- **测试与文档**：单测更新为 27 条（新增配置迁移/旧字段保留、逐会话已读、子代理识别与默认关闭/开启后跟踪）；新增 `docs/MIGRATION-2.0.md`；README/ROADMAP/DETAIL/COMPATIBILITY/ROLLBACK/FIELDS 同步精简。

## 1.6.0

界面视觉重做（第一个界面改版版本）。

- **设置页信息架构**：设置页顶部增加 hero 摘要区；任务账本与通知收件箱通过视觉排序提到配置卡之前，数据查看优先、低频配置在后。
- **视觉系统重做**：卡片圆角/边框/阴影收敛为更轻的 DSH 原生层；分段控件改胶囊分段、开关与输入控件统一高度与圆角；面板标题层级加强。
- **胶囊/下拉**：胶囊改为轻阴影与更清晰的运行/等待/空闲区分；下拉宽度 360px、圆角 16、更强的阴影与分组标题，长标题分行展示。
- **通知卡**：去掉整卡可点的指针误导，圆角 14、行数截断两行、层次更清晰。
- **收件箱/账本面板**：使用更清晰圆角、卡片底色与控件密度；展开项与操作按钮更易扫读。
- 无功能删减；v1.5.2 的 0.4.0-rc.1 双键兼容与默认实验功能关闭策略保持不变。
- **测试目录规范化**：`unit.test.mjs`、`security-regression.sh` 迁到 `test/`，`npm run check` 与文档引用同步更新；dsh.so 静态扫描按约定跳过测试目录，9 条 Warning 中 5 条测试/回归脚本命中不再出现（剩余 4 条为 config/inbox/ledger 的本地持久化写入）。

## 1.5.2

适配 DSH 0.4.0-rc.1。

- **sessionStatus 服务键变更**：0.4.0 起官方把 `uiSession.sessionStatus` 改为 `uiSession:sessionStatus`（点号→冒号）。客户端现在双键尝试：优先/同时尝试 `["uiSession","uiSession:sessionStatus"]` 与旧 `["uiSession","uiSession.sessionStatus"]`，以实际可用的服务为准；0.3 旧宿主仍兼容，0.4.0-rc.1 恢复官方共享未读与 `mark(id,false)` 清未读链路。
- **兼容性验证**：当前桌面宿主 0.4.0-rc.1 上 `check-host-symbols` 7/7 命中（asar 10420 文件）、`smoke`、`unit 33/33`、`locale` 通过；账本/工作区/活跃快照持续写入。
- 冒烟脚本新增断言：client.js 必须同时保留新旧两个 sessionStatus 服务键字符串，防止后续删掉旧兼容或漏掉新键。

## 1.5.1

修复点：未读清空与专家评审发现的 P0/P1 问题。

- **未读不清**：空闲胶囊展开时同时清除官方 `uiSession.sessionStatus` 全部 `completionUnread`（逐个 `mark(id,false)`，并乐观更新本地显示）与插件账本未读水位；原生 `readingReady` 未就绪时回落到插件自有未读。
- **收件箱折叠徽标**：折叠状态始终取宿主轮询的 `inbox.unread`，不再冻结在展开时的旧值。
- **发布安全**：`/inbox/publish` 先归一化再校验，封堵前导空白绕过 `task-capsule/` 保留命名空间与限流桶；外部来源强制 `kind:"plugin"`；非法 `ids` 的 `read` 请求返回 400；所有路由只接受 POST。
- **webhook 业务错误**：钉钉 `errcode` / 飞书 `code`/`StatusCode` 非 0 时按失败记录，不再被 HTTP 200 误判为已发送；webhook 请求禁用自动重定向。
- **账本恢复去重**：完成/开始时强制刷新 `open.json`；`recoverOpen` 跳过已有完成记录的会话，避免重启后伪造 `interrupted`。
- **多标签租约**：leader TTL 由 4s 提升到 30s，覆盖空闲 8s / 错误 15s 轮询与后台节流。
- **默认收敛**：`inboxEnabled` / `digestEnabled` / `publishEnabled` 默认改为关；新增 `inboxIncludeCompleted` 默认关（收件箱只记录失败/等待/外部通知，不再为每次正常完成建未读）。设置页标为实验性；需要时再开启。
- **安全加固**：远程访问必须同时配置 `allowedRemoteHosts` 白名单；webhook 阻止私网/回环/localhost 目标并禁用自动重定向；`/notify/status` 不再回显 webhook URL（含 token），只回 `hasWebhookUrl`；`/notify/read` 忽略客户端传入时间；CSV 导出防公式注入。
- **状态同步**：展开空闲胶囊/收件箱“全部已读”同时清官方共享未读、账本水位与收件箱未读；外部通知 toast 点击会回写收件箱已确认；`makeStore.refresh` 支持在途请求后的尾随刷新。
- **收件箱稳健性**：加载时复验结构与动作（丢弃非法 `open-url` 等）；读失败进入只读并拒绝覆盖；写失败回滚内存并报错；同 dedupeKey 替换后重载保持置顶；折叠徽标取权威未读数。
- **UI 细节**：收件箱请求序号防竞态、展开不再双请求；摘要“打开账本”事件直达昨日并展开；补 `aria-pressed`/`aria-controls`/`role=region` 等可访问性；`open-url` 客户端再次校验协议。
- **测试**：新增 3 条（发布安全与非法 ids、webhook 业务错误、open.json 假恢复），共 33 条。

## 1.5.0

通知收件箱与插件生态衔接（承接 DeepSeek Harness Discussion #16528）。

- **持久通知收件箱**：新增 `src/inbox.js` + `features/inbox/host.js`，任务完成/出错、等待批准/选择、每日摘要与外部插件通知写入结构化通知对象（`notifications.jsonl`，1000 条 / 2 MB 上限）；支持去重替换、级别、动作、已读/确认、过期与查询筛选。
- **收件箱 UI**：设置页新增「通知收件箱」面板：未读数、全部/只看未读、刷新、全部已读、单条确认、动作按钮（打开会话 / 打开账本 / 打开只读 URL）；显示 webhook 投递状态与失败重试。
- **每日任务摘要**：宿主启动后（默认 8:00 之后）从账本补算昨日摘要（运行数、会话数、累计历时、等人耗时、失败与错误构成、最久任务），生成非会话通知；每 30 分钟检查跨天。设置项：开关与生成小时。
- **其它插件投递接口**：`POST /dsh-task-capsule/inbox/publish`；来源白名单、`task-capsule/` 命名空间保留、20 条/分钟/来源限流、标题/正文截断、动作与 URL 白名单校验；同 `source + dedupeKey` 替换并置顶。
- **收件箱共享读状态**：已读/确认由宿主内存 + 文件保存，多窗口共用；`/notify/status` 附带收件箱未读数与最近通知，外部通知/摘要也会转成页内提示（不重复弹任务/等待提示）。
- **等待闭环**：tracker 新增 `onWait` 携带 id 与 `onWaitResolved`；审批决定、问题回答、回合/任务收尾时自动确认对应等待通知。
- **webhook 投递可回看**：外发记录 `pending/sent/failed`、HTTP 状态与错误；失败可在收件箱重试。
- **配置**：新增 `inboxEnabled`、`digestEnabled`、`digestHour`、`publishEnabled`、`publishAllowlist`；设置页「通知收件箱与投递」卡片。
- **文档/测试**：新增 `docs/NOTIFICATIONS.md`；单测新增 6 条（通知校验、收件箱持久化/去重/确认、投递状态、摘要生成、投递闸门、任务/等待对象），共 30 条。

## 1.4.1

文档与发布元数据更新（无代码行为变更）。

- npm 安装成为 README 首选方式（插件面板输入 `dsh-task-capsule` 或 `dsh plugin --profile desktop add dsh-task-capsule`，刚发布 24h 内建议带明确版本号）；源码安装保留为折叠兜底。
- `package.json` 描述更新为「任务胶囊 + 任务账本 + 等待统计 + 通知/webhook」，npm 与市场条目展示同步。
- README 补 npm 版本徽章，修正提示音音色说明；ROADMAP 勾选 npm 发布、项目筛选与账本自愈。

## 1.4.0

1.4 生态衔接：按 DSH 0.3+ 新客户端方法补齐可选项，旧宿主保持回落。

- **消费官方 sessionStatus**：客户端通过可选 `ctx.inject(['uiSession','uiSession.sessionStatus'])` 读取共享状态；空闲胶囊未读数与下拉的“未读”标记优先用宿主 `completionUnread`，此时不再“展开下拉全部已读”（未读由打开对应会话后宿主确认）。旧宿主或服务缺失时自动回落到插件自有 `lastReadAt`，不增加硬依赖。
- **完成卡回复首行**：新增设置项「完成卡显示回复首行」（默认关闭）。仅开启时在 `assistant/message` 捕获首行（≤120 字）写入 `replyPreview`，用于页内完成卡/系统通知/webhook；关闭时账本不存任何助手正文。
- **宿主侧 webhook**：新增 `features/webhook/host.js`，宿主进程内监听完成/出错（`onFinish`）与等待批准/等待选择（`onWait`），支持钉钉机器人、飞书机器人、ntfy、通用 JSON，自动按 URL 识别类型；设置页可开关、选类型、填 URL、一键发送测试。URL 含密钥只存本机、不写日志。
- **项目维度筛选**：tracker 通过 `sessionQuery.listSessions()` 的 `header.cwd` 建立 session→工作区映射并回填旧记录；账本查询新增 `workspace` 参数（支持 `__none__` = 未记录项目）与 `workspaces` 分面；面板新增项目下拉，详情显示项目路径。
- **账本损坏自愈**：加载时检测整卷不可读/整卷无有效记录 → 只读降级并在 `stats.corruption` 暴露文件与原因，设置页账本区显示可执行提示；新增 `scripts/repair-ledger.mjs`（默认备份 `.corrupt-<ts>` 后保留有效行重写，`--dry-run` 只体检）。
- **测试**：新增 3 条（配置校验、webhook 四类载荷、整卷损坏只读），共 24 条。

## 1.3.0

P0 修复 + P1 补齐：账本口径可信、下拉去噪、提醒更细、远程可配。

- **账本一致性**：启动时同时读回 `ledger.jsonl` 与 `ledger.1/2.jsonl` 并去重；去掉“写入一条就把内存裁到 1000”的行为；当前代达到条数或字节上限时整代轮转到两代历史；保留档位（1,000/2 MB、5,000/8 MB、20,000/32 MB）可在设置页切换。
- **turns 语义**：新增 `runTurns`（本次运行跨过的轮次数）；旧 `turns` 明确为会话全局轮次序号，仅兼容保留。
- **等待时间记全**：新增 `questionWaitMs`、未决审批/提问等待 `pendingApprovalWaitMs` / `questionPendingWaitMs`；汇总给出 `waitMs` 与 `activeMs`（总历时减等人）。
- **错误分类**：新增 `errorCategory`（配额/超时/网络/模型参数/其他），通知卡、账本摘要与详情都显示归类。
- **会话聚合下拉**：空闲时同一会话只占一行，显示最近结束时间、状态、耗时与今日次数；新增“折叠自动消息会话”开关（默认开）。
- **提醒细节**：等待批准与等待选项使用不同音色；审批/选项被回答后对应提示卡自动撤回；多条积压的聚合卡列出各会话可直接跳转；支持 Badging API 显示等待数角标（环境支持时）。
- **账本面板**：今天 / 近 7 天 / 近 30 天切换；标题/会话/模型搜索；只看没跑成；详情显示本次轮次、选项等待与未决等待；导出沿用当前范围与筛选。
- **远程访问开关**：默认仍只认本机回环；设置页可开启“允许远程 Web 访问插件接口”，仅放行 Origin 与 Host 一致的同源远程请求（局域网 / Tailscale / 手机）。
- **升级自查**：`check-host-symbols.mjs` 适配 DSH 0.3.0-rc.4 解包布局 `Resources/app/dsh/node_modules/@deepseek-ai`；实测 7 个平台符号全部命中。
- **测试**：新增 6 条单测（汇总/分类/会话聚合/轮转读取/保留轮转/远程信任门），共 21 条。

## 1.2.1

修一个只在中文界面下暴露的显示问题。

- 设置页左侧导航曾显示英文 `Task capsule`，应为「任务胶囊」。原因：插槽注册项的 `label` 由**注册方**本地化，注册那一刻取值后不再更新，而插件常比 `locale` 服务先挂载，注册时只能按英文兜底；语言服务到位后胶囊与设置正文都变中文，唯独这个 label 停在英文。
- 现在语言变化时按新语言重新注册三处插槽（胶囊 / 浮层 / 设置页），label 跟随 DSH 语言。

## 1.2.0

面向「装得上、看得见、升级不踩空」，功能行为与 1.1.0 一致。

### 插件面板展示

- `locale/zh.json`、`locale/en.json` 新增 `meta.title` / `meta.description` / `meta.detail`：插件列表不再回落到 `package.json` 的长描述。
- 新增根目录 `icon.svg`，并导出 `./icon`；`package.json` 的 `exports` 补上 `./locale/*.json`。
- 新增 `docs/DETAIL.md` 作为插件详情页正文（比 README 短），`files` 一并收录。

### 安装

- README 安装段改为「clone → 插件 → 添加插件」的面板路径，并明确：`pnpm add` 不会写 `dsh.profile.bundles`，面板安装才会自动登记。
- CLI 装法收进折叠块当兜底。

### 升级宿主时的不踩空

- 新增 `scripts/check-host-symbols.mjs`：直接读本机 `app.asar`，核对 7 个平台符号（1 个服务 / 3 个事件 / 3 个插槽）是否还在宿主里。宿主改了其中任何一个，插件表现都是「还在但胶囊静默消失」，日志不报错；这条命令 0.2 秒给出结论，缺失即 exit 1。
- 新增 `docs/COMPATIBILITY.md`：只记实测过的宿主版本、升级后自查的五条命令、依赖面。
- 自查清单从四条变五条，`check-host-symbols` 排第一。

### 仓库

- 新增 `ROADMAP.md`（1.2 / 1.3 / 2.0 与「不做」清单）、`docs/COMPATIBILITY.md`、`CHANGELOG.md`。
- 新增 `.github/ISSUE_TEMPLATE/bug.yml` 与 `PULL_REQUEST_TEMPLATE.md`。
- README 首屏补一段英文与一条 Roadmap / Compatibility 导航。
- `.gitignore` 忽略生成的 `docs/code-map/`。

## 1.1.0

- 界面支持 `zh` / `en`，跟随 DSH 客户端语言；`locale` 服务缺失或词条缺失时回落中文（社区 PR #3 @Domingos-Daniel）。

## 1.0.1

- 见 <https://github.com/wzn16/dsh-task-capsule/releases>

## 1.0.0

- 首个稳定版：任务胶囊、任务通知卡、账本面板与只读查询路由。
