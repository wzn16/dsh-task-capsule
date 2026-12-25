# Roadmap

1.x 不冻结功能；破坏性变更留给 2.0（见 [README · 版本与更新](README.md#版本与更新)）。

## 1.2 — 安装零门槛与面板展示（大部分已随 1.2.0 落地）

- [x] **面板元数据**：`locale/*.json` 补 `meta.title` / `meta.description` / `meta.detail`，根目录补 `icon.svg`，`exports` 补 `./icon` 与 `./locale/*.json`。
- [x] **详情文档**：`docs/DETAIL.md` 作为插件详情页正文（功能、用法、已知限制），比 README 短。
- [x] **英文首屏**：README 开头补一段英文，官方与海外用户第一屏就能判断它是什么。
- [x] **升级不踩空**：`scripts/check-host-symbols.mjs` 扫宿主 asar 核对平台符号；配套 `docs/COMPATIBILITY.md`。
- [x] **npm 发布**：`dsh-task-capsule` 已在 npm 上线（1.4.0 首发，1.4.1 补全 README 的 npm 安装说明与包描述）；插件面板 / 市场可按包名安装。
- [ ] **`engines.dsh`（暂缓）**：实测 semver 的 prerelease 规则会把 `0.2.2-rc.2` 判成不满足 `>=0.2.0-0`（只认同元组的 `>=0.2.2-0`），而当前可用版本恰好是 rc。宁可先不写 engines，把实测区间放 `docs/COMPATIBILITY.md`，避免把能用的人挡在门外；等宿主出正式版再回来加。

## 1.3 — 账本可用性（v1.3.0 已落地大部分）

- [x] 下拉按会话聚合；账本面板支持按天 / 近 7 天 / 近 30 天与标题、会话、模型搜索。
- [x] 保留策略挪进设置页：1,000/2 MB、5,000/8 MB、20,000/32 MB；当前代 + 两代轮转。
- [x] 账本读回轮转代并去重；不再出现重启后 2,931 条、写入一条变 1,000 条的口径漂移。
- [x] 错误归类、选项/未决等待、runTurns 与汇总 sessions/activeMs 落账展示。
- [x] 项目维度筛选（sessionQuery.listSessions header.cwd 回填 + workspace 分面）。
- [ ] 导出可勾选列（现在 CSV 为固定列，已扩充新字段）。
- [x] 账本文件整卷损坏时的可执行自愈引导（只读降级 + scripts/repair-ledger.mjs）。

## 1.4 — 生态衔接（v1.4.0 已落地）

- [x] 可选消费官方 0.3+ `uiSession.sessionStatus` 的共享未读；旧宿主/服务缺失自动回落，不增加硬依赖。
- [x] 完成卡显示助手回复首行（默认关闭；仅开启时写入 `replyPreview`）。
- [x] 宿主侧 webhook（钉钉 / 飞书 / ntfy / 通用 JSON），覆盖浏览器关闭但宿主仍在运行的场景。
- [x] 账本按项目筛选（`sessionQuery.listSessions()` 的 `header.cwd`，旧记录按会话映射回填）。
- [x] 整卷损坏自愈：只读降级 + `scripts/repair-ledger.mjs`（支持 `--dry-run`）。

## 2.0 — 多窗口与数据格式（破坏性）

- 多窗口共用一份账本视图（现在各窗口各读各的，只在提示音上选主）。
- 账本 schema 升 v2：按 `FIELDS.md` 的兼容承诺，保留 v1 字段读取，只改写入格式。

## 不做

- **后台守护进程**：插件跑在渲染进程里，做成常驻进程等于换一套安装模型，不做。
- **云同步 / 跨机器汇总**：账本只在本机，导出即边界。
- **token 统计**：DSH 自带会话统计条已经覆盖，不重复做。
- **催促式提醒**：插件只在你离开窗口或有事等你拍板时打扰一次，不做「再提醒一遍」。
