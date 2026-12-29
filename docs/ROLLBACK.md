# 回滚手册

> 原则：**插件可以退回，账本数据与旧配置不要删**。

## 一、按版本回滚

```sh
cd ~/工作/code/dsh-task-capsule
git fetch --tags
git checkout v1.6.0      # 或任意目标版本 tag；2.0.0 可回到 1.6.0
# profile 用的是 link: 安装，无需重新 add；重启 DSH Desktop 生效
```

回滚后确认三件事：

1. 会话 header 出现胶囊（说明 Host 半部加载成功）
2. 设置页「任务胶囊」分区可打开
3. 终端/应用日志没有 `[dsh-task-capsule]` 开头的 error

## 二、账本数据

- 账本目录 `~/.dsh/dsh-task-capsule/` 的格式在 v0.4.0 之后是 `schemaVersion: 1`，**2.0 仍不会变化**，回滚不需要处理。
- 从更新版本回滚到旧版本时，旧版本若读到 `schemaVersion > 1` 会进入**只读降级**：保留数据、不写坏、只提示。此时升级回新版本即可恢复写入。
- 2.0 不再写入 `notifications.jsonl`，但不会删除旧文件；回退 1.6 仍可读取旧通知数据。
- 2.0 的 `meta.json` 新增 `readSessions` 逐会话已读，1.6 会忽略该字段，不影响读取。
- 想让账本回到空白：删掉整个 `~/.dsh/dsh-task-capsule/` 目录，重启。**这一步不可恢复**，先备份。

## 三、配置

- 通知配置在 `~/.dsh/dsh-task-capsule.notify.json`；删掉即回默认值。
- 2.0 保存配置时会**原样保留** webhook / inbox / 远程访问 / 预设等旧字段，只覆盖 6 个新开关并同步旧 `notifyOnConfirm`/`notifyOnAsk` 为统一等待开关；回退 1.6 后旧配置仍可用。
- 2.0 不再读取 `allowRemoteAccess` / `allowedRemoteHosts`，所有路由只认本机回环；旧字段留着也不会生效，回退 1.6 才恢复。

## 四、出问题时的取证顺序

```sh
# 1. 模块能否装配（最常见的事故：共享模块误删导出 → 插件整个消失）
node scripts/smoke.mjs

# 2. 纯函数与降级路径是否正常
node --test test/unit.test.mjs

# 3. 路由信任门是否还在守
DSH_WEB_BASE=http://127.0.0.1:<端口> bash test/security-regression.sh
```

三条全绿说明插件自身没问题，再查宿主版本（`~/Library/Logs/DSH Desktop/harness.log`）或 `docs/COMPATIBILITY.md` 里的兼容表。

## 五、紧急停用

在 profile 的 `package.json` 里把 `dsh.profile.bundles` 中的 `dsh-task-capsule` 移出，重启 DSH。插件不加载即完全静默，账本文件保留在原地。
