<img src="assets/readme/hero.svg" width="100%" alt="dsh-task-capsule：DSH 会话提醒，任务完成、出错或等你处理时叫你回来">

**dsh-task-capsule** — 会话注意力提醒：同时跑多个 DeepSeek Harness 会话时，帮你盯住谁在跑、谁在等你；离开窗口时提醒完成/出错，等待批准或选择时提醒你处理，点一下回到会话。只保留轻量任务记录，不再内置通知中心。

[![npm version](https://img.shields.io/npm/v/dsh-task-capsule.svg)](https://www.npmjs.com/package/dsh-task-capsule) · Zero runtime dependencies · MIT · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Compatibility](docs/COMPATIBILITY.md) · [2.0 变更与迁移](docs/MIGRATION-2.0.md)

---

## 它解决什么

你同时开着几个会话跑长任务，切去写代码或者开会。回来第一个问题永远是：**刚才那个跑完没有？有没有什么卡住等我？**

插件只做三件事：**看到状态 → 该提醒时提醒一次 → 点一下回到会话**。

| 场景 | 之前 | 现在 |
| --- | --- | --- |
| 切走 20 分钟回来 | 不知道跑完没，可能白等或重复发起 | 胶囊显示进行中/未读；下拉同时看进行中与最近结束 |
| 离开时任务结束 | 完全静默，回来零痕迹 | 回来看到离开期间的完成/出错聚合卡；看过后才计时消失 |
| 工具等你批准 / 选项等你拍板 | 会话就那么停着 | 页内卡 + 提示音 +（可选）系统通知；等待卡保持到你处理 |
| 想知道今天跑了什么 | 只能翻聊天记录 | 设置页「任务账本」折叠区：今日摘要 + 最近记录，默认不打扰 |

## 核心特性

- **任务胶囊 + 下拉**：会话 header 常驻胶囊（运行 / 等待 / 空闲 / 未读）。多任务下拉同时显示「进行中」和「最近结束」两组，点条目跳转并只清该会话未读。
- **三类提醒**：完成、异常、等待处理（工具批准与选项选择合并为一个开关）；默认只在离开窗口或有事等你时打扰。
- **子代理提醒默认关闭**：子代理会话（`header.origin === 'subagent'`）默认完全不跟踪、不提醒、不写账本；设置页可打开「子代理提醒」后单独提醒并记录。
- **等待卡不自动消失**：等待批准/选择的卡片保持到已处理或手动关闭；离开窗口期间产生的完成/出错卡在用户回来后才开始 8 秒计时；正在窗口前看到的非阻塞卡 8 秒消失。
- **未读语义清楚**：展开胶囊只浏览、不自动清未读；点具体任务只清该会话；需全部清除时点「全部已读」。0.4.0-rc.1 使用 `uiSession:sessionStatus`，0.3 使用 `uiSession.sessionStatus`（双键兼容），缺失时回落插件自有的逐会话/全部已读水位。
- **提示音与系统通知**：提示音用 WebAudio 合成（无音频文件），等待批准与等待选择音色不同；系统通知默认关闭，只在离开窗口时推送，需系统授权。
- **轻量账本**：后台可靠记录、崩溃恢复、今日摘要和最近记录。高级筛选、等待统计、搜索与导出按钮已从主界面移除，只读 API 仍保留。
- **只认本机回环**：所有路由默认校验本机 Host + 同源；2.0 已移除远程访问开关与 Host 白名单。
- **主动中止不再当错误**：`aborted` 使用中性样式提示，不计入异常数量；出错/受阻/超时等仍显示错误样式。

## 界面

![设置页：六个提醒开关与今日账本摘要](docs/screenshots/settings.png)

<sub>设置页：提醒什么 / 怎么提醒 六个开关 + 折叠的任务账本（截图为主题深色模式）。</sub>

## 安装

### 方式一：npm（推荐）

在 **插件 → 添加插件** 输入 `dsh-task-capsule`；或者用 CLI：

```sh
dsh plugin --profile desktop add dsh-task-capsule
```

> 刚发布的版本 24 小时内，pnpm 可能仍解析到上一版；要立刻试新版本请写明确版本号，例如 `dsh-task-capsule@2.0.0`。

### 方式二：从源码安装

```sh
git clone https://github.com/wzn16/dsh-task-capsule.git
```

然后在 **插件 → 添加插件** 里选这个目录，**完全退出并重启 DSH Desktop**（刷新浏览器不够）。

<details>
<summary>源码 CLI 兜底</summary>

```sh
cd ~/工作/code/dsh-task-capsule && PLUGIN_DIR="$(pwd)"   # 换成你的克隆路径
cd ~/.dsh/profiles/desktop                              # 你的 profile 名见 ls ~/.dsh/profiles/
pnpm add "link:$PLUGIN_DIR"                             # 等价：dsh plugin --profile desktop add "link:$PLUGIN_DIR"
grep -n '"dsh-task-capsule"' package.json               # 依赖与 dsh.profile.bundles 两处都要有
```

**`pnpm add` 不会替你写 `dsh.profile.bundles`**，缺的那行得手补；面板安装才会自动登记。
</details>

**装完确认**（三条都要满足）：① 设置页出现「任务胶囊」分区；② 会话 header 右侧出现任务胶囊；③ 应用日志出现 `[dsh-task-capsule] host half loaded; features: runstate, notify, ledger`。

**兼容性**：实测版本与自查命令见 [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)。

## 配置

设置页只保留 6 个开关和 1 个折叠账本区，不再有预设档位和高级折叠菜单。

| 配置 | 默认 | 说明 |
| --- | --- | --- |
| 完成提醒 | 开 | 离开窗口时提醒正常完成的任务；在窗口前完成只记入账本与未读 |
| 异常提醒 | 开 | 出错或未正常结束时提醒；主动中止会以中性样式提示 |
| 等待处理提醒 | 开 | 工具等你批准，或问题等你选择时提醒；等待卡保持到已处理或手动关闭 |
| 子代理提醒 | **关** | 为子代理会话单独显示提醒与记录；默认关闭，减少并发任务时的打扰 |
| 提示音 | 开 | 等待批准和等待选择使用不同音色；关闭后只保留卡片和系统通知 |
| 系统通知 | 关 | 在 macOS / Windows 通知中心显示；只在离开窗口时提醒，需系统授权 |

设置页顶部会显示当前生效的提醒摘要，随开关实时更新。

### 提醒时机

- 页面可见且有焦点时：完成/出错 10 秒内只记未读，不弹卡不响铃；等待批准/选择始终立即提醒。
- 页面隐藏或失焦时：完成/出错合并为一张卡（多条积压时），系统通知（若开启）同步推送；回到窗口后卡片 8 秒后消失。
- 等待处理被回答、回合结束或任务收尾时：对应等待卡自动撤回。
- 多窗口：提示音与系统通知只由一个窗口发出（本地租约选主），页内卡片各窗口各一份。

## 数据落盘与兼容

账本目录 `~/.dsh/dsh-task-capsule/`（`DSH_HOME` 覆盖时跟着走），文件权限 `0600`：

| 文件 | 内容 |
| --- | --- |
| `ledger.jsonl` | 当前代已结束运行；默认每代 5,000 条 / 8 MB 上限，整代轮转 |
| `ledger.1.jsonl` / `ledger.2.jsonl` | 前两代轮转记录；查询/导出一起读取并去重 |
| `open.json` | 运行中任务快照（5 秒节流），崩溃后补「中断」记录 |
| `meta.json` | 已读位、逐会话已读、计数 |

- 旧版 `notifications.jsonl`、旧配置里的 webhook/inbox/远程/预设字段**不会被删除或覆盖**；2.0 只是不再读取和使用它们。升级到 2.0 后回退 1.6 仍能读到旧配置与旧文件。
- 记录字段见 [docs/FIELDS.md](docs/FIELDS.md)；2.0 的移除清单与迁移方式见 [docs/MIGRATION-2.0.md](docs/MIGRATION-2.0.md)。
- 崩溃或强杀后重启，`open.json` 里挂着的任务会补成「中断」记录，结束时间取最后活动时刻，不伪造。

## 只读 API

```sh
# 快照与配置（胶囊/通知/设置共用）
curl -s -X POST http://127.0.0.1:<port>/dsh-task-capsule/notify/status -H 'content-type: application/json' -d '{}'
# 标记单会话已读 / 全部已读
curl -s -X POST http://127.0.0.1:<port>/dsh-task-capsule/notify/read -H 'content-type: application/json' -d '{"sessionId":"..."}'
curl -s -X POST http://127.0.0.1:<port>/dsh-task-capsule/notify/read -H 'content-type: application/json' -d '{}'
# 区间查询/导出（高级筛选不在界面展示，但 API 保留）
curl -s -X POST http://127.0.0.1:<port>/dsh-task-capsule/ledger/query \
  -H 'content-type: application/json' -d '{"since":0,"limit":50,"offset":0}'
curl -s -X POST http://127.0.0.1:<port>/dsh-task-capsule/ledger/export \
  -H 'content-type: application/json' -d '{"since":0}'
```

全部只接受 POST、本机回环 + 同源请求。2.0 已移除 `/inbox/*` 与 `/notify/webhook-test`。

## 账本自愈

账本整卷损坏时插件进入只读降级（不覆盖坏文件），设置页账本区会提示。到插件目录执行：

```sh
node scripts/repair-ledger.mjs --dry-run   # 先只体检：每代可保留多少条、坏多少行
node scripts/repair-ledger.mjs             # 备份原文件为 .corrupt-<时间戳>，只保留可解析记录重写
```

## 已知限制

- **只在 DSH 页面打开时有效**：插件跑在渲染进程里，不是后台守护进程；页面关闭后没有提醒。
- **后台可能迟到**：页面隐藏时浏览器节流定时器，提醒最长延迟到分钟级；记录不丢。
- **不提供 webhook / 远程访问 / 通用通知收件箱**：这些能力在 2.0 从主插件移除；需要外推或跨插件通知请使用专门的生态插件。
- **账本界面只展示今日摘要与最近记录**：更早历史、项目/模型筛选与导出走只读 API 或 `ledger*.jsonl`。
- **配置不在 DSH 设置里**：落盘在 `~/.dsh/dsh-task-capsule.notify.json`，删掉即回默认。

## 版本与更新

- 版本以 `package.json` 为准，逐版改动见 [CHANGELOG](CHANGELOG.md)，发布说明见 [Releases](https://github.com/wzn16/dsh-task-capsule/releases)。
- 更新：`cd 你的克隆目录 && git pull` → 完全退出并重启 DSH Desktop。`link:` 安装不会自动跟版本。
- 出问题按 [docs/ROLLBACK.md](docs/ROLLBACK.md) 取证与回滚。
- **2.0 起核心冻结**：新功能必须直接服务「会话提醒」主路径，不再把通知中心、账本分析或外部集成塞进主插件。

## 界面语言

默认中文，跟随 DSH 客户端语言自动切换：`zh` / `en`。词条源码是 `locale/<lang>.json`，`client.js` 里 `/* locale-messages:start */` 与 `end` 之间那段由脚本生成，别手改：

```sh
node scripts/gen-locale.mjs            # locale/*.json → client.js
node scripts/gen-locale.mjs --check    # 只校验是否同步（提交前跑）
```

## 开发

```sh
npm run check                                                              # 前四条串起来跑一遍
node scripts/check-host-symbols.mjs                                        # 升级 DSH 后先跑：宿主里 7 个平台符号还在不在
node scripts/smoke.mjs                                                     # 模块装配 + 标识/平台符号一致 + 2.0 精简守卫
node --test test/unit.test.mjs                                             # 27 条纯函数、配置迁移、子代理与账本测试
node scripts/gen-locale.mjs --check                                        # locale/*.json 与 client.js 是否同步
DSH_WEB_BASE=http://127.0.0.1:<port> bash test/security-regression.sh      # 路由信任门
```

结构：`index.js`（Host 入口）、`src/task-track.js`（追踪器与子代理过滤）、`src/ledger.js`（账本）、`src/config.js`（六开关配置与旧字段保留）、`src/platform.js`（平台符号）、`features/{runstate,notify,ledger}/host.js`（本机只读/配置路由）、`scripts/repair-ledger.mjs`（账本自愈）、`client.js`（浏览器半部，手写 bundle 无构建链；可选消费官方 sessionStatus）。

## License

MIT
