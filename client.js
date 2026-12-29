/**
 * dsh-task-capsule — 浏览器半部（手写 __ModuleLoader__ bundle，无构建链，勿用 JSX）。
 *
 * 三个 UI：
 *  1. 会话任务胶囊（in-flow 挂会话 header 右侧 utilities 行）：运行/等待/空闲/未读；
 *     下拉同时显示进行中与最近结束，点条目跳转并只清该会话未读，「全部已读」显式清除。
 *  2. 提醒卡栈（shell.overlay 全局浮层）：完成/出错/等待处理卡 + 提示音 + 可选系统通知；
 *     等待卡保持到已处理或手动关闭，离开期间的卡片回来看过再计时。
 *  3. 设置页（settings.section）：六个提醒开关 + 今日摘要/最近记录账本，不再包含通知中心。
 *
 * Host 通信：fetch('/dsh-task-capsule/notify/status|read|config' | '/dsh-task-capsule/ledger/query')。
 * 跳转会话：uiWorkspace.openSession（含跨工作区切换），回退 sessions.open。
 */
window.__ModuleLoader__.load({
	id: "dsh-task-capsule",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		var react = require("react");
		var reactDom = require("react-dom");
		var h = react.createElement;

		//#region i18n
		// 词条源码在 locale/*.json，下面这段由 `node scripts/gen-locale.mjs` 生成，别手改。
		// zh 是作者的原文，也是默认值与兜底：locale 服务缺失、词条缺失、语言未知时都回落到它。
		/* locale-messages:start */
		var MESSAGES = {
			"zh": {
				"ask.optionCount": " 个选项）",
				"ask.options": "选项",
				"ask.questions": " 个问题",
				"ask.waitingTitle": "❓ 等待选择：",
				"capsule.activeCount": " 个任务 · ",
				"capsule.approvalsSuffix": " 待确认",
				"capsule.asksSuffix": " 待选择",
				"capsule.empty": "暂无任务记录",
				"capsule.idleNoTasks": "空闲 · 无任务",
				"capsule.idlePrefix": "空闲 · ",
				"capsule.idleRecent": "空闲 · 点击展开最近结束",
				"capsule.idleRecentPrefix": "最近 ",
				"capsule.idleRecentSuffix": " 项",
				"capsule.longestPrefix": "最长 ",
				"capsule.markAllRead": "全部已读",
				"capsule.rpcTimeout": "请求超时（",
				"capsule.rpcTimeoutSuffix": "s）",
				"capsule.tasksSuffix": " 任务",
				"capsule.titleExpand": "点击展开任务列表",
				"capsule.titleJump": "点击跳转对应会话",
				"capsule.titleSingleConfirm": "点击跳转等待确认的会话",
				"capsule.titleUnread": " 条未读，点击展开",
				"capsule.todayRunsPrefix": " · 今日 ",
				"capsule.todayRunsSuffix": " 次",
				"capsule.unreadSuffix": " 条未读",
				"capsule.unreadTag": "未读",
				"common.closeParen": "）",
				"common.colon": "：",
				"common.listSep": "、",
				"common.openParen": "（",
				"common.period": "。",
				"common.untitled": "(无标题)",
				"confirm.toolFallback": "工具",
				"confirm.waitingTitle": "✋ 等待确认：",
				"end.aborted": "已中止",
				"end.blocked": "受阻",
				"end.completed": "完成",
				"end.disposed": "会话已关闭",
				"end.error": "出错",
				"end.interrupted": "中断",
				"end.maxTokens": "达输出上限",
				"end.unknown": "结果未知",
				"error.model": "模型/参数",
				"error.network": "网络/连接",
				"error.noSlots": "[dsh-task-capsule] 宿主未提供 slots 服务（版本不兼容？）——胶囊与通知不可用，仅设置页保留",
				"error.other": "其他错误",
				"error.quota": "配额/限流",
				"error.timeout": "超时",
				"ledger.chipFail": "失败 ",
				"ledger.chipInterrupted": "中断 ",
				"ledger.collapse": "▾ 收起",
				"ledger.corruption": "账本检测到损坏：",
				"ledger.corruptionHint": "在插件目录运行 node scripts/repair-ledger.mjs 可备份并修复（先加 --dry-run 可只体检）。整卷损坏时当前已进入只读降级，不会覆盖坏文件。",
				"ledger.detailWorkspace": "项目：",
				"ledger.emptyToday": "今天还没有记录",
				"ledger.emptyTodaySummary": "今天还没有任务记录。",
				"ledger.end": "结束：",
				"ledger.expand": "▸ 展开",
				"ledger.loadMore": "加载更多（还有 ",
				"ledger.loadMoreClose": " 条）",
				"ledger.loading": "正在读取…",
				"ledger.readFailed": "读取失败：",
				"ledger.reading": "读取中…",
				"ledger.recoveredTag": "（中断恢复）",
				"ledger.retry": "重试",
				"ledger.rowStepsDot": " 步 · ",
				"ledger.rowToolsLong": " 次工具调用",
				"ledger.sessionsSuffix": " 个会话",
				"ledger.start": "开始 ",
				"ledger.startEnd": " → 结束 ",
				"ledger.summaryFailed": " 个失败",
				"ledger.summaryInterrupted": " 个中断",
				"ledger.summaryPrefix": "今天 ",
				"ledger.summaryRecoveredClose": " 个重启恢复）",
				"ledger.summaryRecoveredOpen": "（含 ",
				"ledger.summaryRunsSuffix": " 次运行",
				"ledger.summaryTotal": "共 ",
				"ledger.title": "任务账本",
				"notify.askBodySuffix": " 组选项等你选择",
				"notify.askTitle": "❓ DSH 任务等你选择",
				"notify.confirmBodySuffix": " 个工具等你批准",
				"notify.confirmTitle": "✋ DSH 任务等你批准",
				"notify.doneTitle": "✅ DSH 任务完成",
				"notify.failTitle": "❌ DSH 任务",
				"notify.stoppedTitle": "⏹ DSH 任务已停止",
				"notify.testBodyDisabled": "通知权限正常，但「系统通知」开关未开：任务结束时不会推送系统通知，请到提醒设置里打开。",
				"notify.testBodyOk": "系统通知链路已打通：离开窗口时会在系统通知中心提醒。",
				"notify.testTitle": "✅ 任务胶囊测试通知",
				"notify.testTitleWarn": "⚠️ 任务胶囊测试通知（仅权限链路）",
				"phase.busy": "工作中",
				"phase.code": "编写代码",
				"phase.search": "查资料",
				"phase.think": "思考中",
				"phase.write": "输出中",
				"pop.activeHead": "进行中 · 点击跳转",
				"pop.recentHead": "最近结束 · 点击跳转",
				"settings.intro1": "会话提醒：完成、出错或等你处理时，叫你回来。",
				"settings.loading": "正在读取提醒设置…",
				"settings.notifyDone": "完成提醒",
				"settings.notifyDoneDesc": "离开窗口时提醒正常完成；窗口内完成只记未读与账本",
				"settings.notifyError": "异常提醒",
				"settings.notifyErrorDesc": "出错或未正常结束时提醒；主动中止只做中性提示",
				"settings.notifySubagents": "子代理提醒",
				"settings.notifySubagentsDesc": "子代理会话单独提醒并记账；默认关闭，避免并行任务刷屏",
				"settings.notifyWait": "等待处理提醒",
				"settings.notifyWaitDesc": "工具等你批准或问题等你选择时提醒；卡片保持到你处理完",
				"settings.permDefault": "未请求",
				"settings.permDenied": "已被拒绝",
				"settings.permDeniedGuide": "通知权限已被系统拒绝：请在 系统设置 → 通知 → DSH Desktop 中允许通知（Windows：设置 → 系统 → 通知），修改后如未生效请重启 DSH。",
				"settings.permGranted": "已授权",
				"settings.permGuide": "点击右侧按钮申请系统权限，允许后自动发一条测试通知",
				"settings.permRequest": "请求授权并测试",
				"settings.permTest": "发测试通知",
				"settings.permTitle": "系统通知权限",
				"settings.permUnsupported": "当前环境不支持",
				"settings.sectionHow": "怎么提醒",
				"settings.sectionWhat": "提醒什么",
				"settings.sound": "提示音",
				"settings.soundDesc": "等待批准与选择使用不同提示音；关闭后保留卡片和系统通知",
				"settings.summaryDone": "完成",
				"settings.summaryError": "异常",
				"settings.summaryNone": "未开启任何提醒",
				"settings.summaryPrefix": "当前提醒：",
				"settings.summarySeparator": " · ",
				"settings.summarySoundOn": "提示音开",
				"settings.summarySubagentsOff": "子代理不提醒",
				"settings.summarySubagentsOn": "含子代理提醒",
				"settings.summarySystemOn": "系统通知开",
				"settings.summaryWait": "等待处理",
				"settings.systemNotify": "系统通知",
				"settings.systemNotifyDesc": "显示在 macOS / Windows 通知中心；仅在离开窗口时推送，需系统授权",
				"slot.capsuleLabel": "dsh-task-capsule 任务胶囊",
				"slot.overlayLabel": "dsh-task-capsule 通知卡栈",
				"slot.settingsLabel": "任务胶囊",
				"toast.action": "前往会话 →",
				"toast.actionLabel": "前往对应会话",
				"toast.allDone": "（全部完成）",
				"toast.badSuffix": " 个异常）",
				"toast.close": "关闭",
				"toast.detailsHint": "｜详情见胶囊下拉",
				"toast.donePrefix": "✅ 完成：",
				"toast.finishedCount": " 个任务已结束",
				"toast.longest": "最长 ",
				"toast.stoppedSuffix": " 个已停止",
				"unit.hour": "小时",
				"unit.minute": "分",
				"unit.second": "秒"
			},
			"en": {
				"ask.optionCount": " options)",
				"ask.options": "Options",
				"ask.questions": " questions",
				"ask.waitingTitle": "❓ Waiting for a choice: ",
				"capsule.activeCount": " tasks · ",
				"capsule.approvalsSuffix": " awaiting approval",
				"capsule.asksSuffix": " awaiting choice",
				"capsule.empty": "No tasks yet",
				"capsule.idleNoTasks": "Idle · no tasks",
				"capsule.idlePrefix": "Idle · ",
				"capsule.idleRecent": "Idle · click to see recently finished",
				"capsule.idleRecentPrefix": "recent ",
				"capsule.idleRecentSuffix": " items",
				"capsule.longestPrefix": "longest ",
				"capsule.markAllRead": "Mark all read",
				"capsule.rpcTimeout": "Request timed out (",
				"capsule.rpcTimeoutSuffix": "s)",
				"capsule.tasksSuffix": " tasks",
				"capsule.titleExpand": "Click to expand the task list",
				"capsule.titleJump": "Click to open the session",
				"capsule.titleSingleConfirm": "Click to open the session waiting for approval",
				"capsule.titleUnread": " unread, click to expand",
				"capsule.todayRunsPrefix": " · today ",
				"capsule.todayRunsSuffix": "",
				"capsule.unreadSuffix": " unread",
				"capsule.unreadTag": "unread",
				"common.closeParen": ")",
				"common.colon": ": ",
				"common.listSep": ", ",
				"common.openParen": " (",
				"common.period": ". ",
				"common.untitled": "(untitled)",
				"confirm.toolFallback": "tool",
				"confirm.waitingTitle": "✋ Waiting for approval: ",
				"end.aborted": "Cancelled",
				"end.blocked": "Blocked",
				"end.completed": "Done",
				"end.disposed": "Session closed",
				"end.error": "Error",
				"end.interrupted": "Interrupted",
				"end.maxTokens": "Hit output limit",
				"end.unknown": "Unknown result",
				"error.model": "Model/params",
				"error.network": "Network/connection",
				"error.noSlots": "[dsh-task-capsule] the host does not provide the slots service (incompatible version?) — capsule and notifications are unavailable, only the settings page stays active",
				"error.other": "Other",
				"error.quota": "Quota/rate limit",
				"error.timeout": "Timeout",
				"ledger.chipFail": "Failed: ",
				"ledger.chipInterrupted": "Interrupted: ",
				"ledger.collapse": "▾ Collapse",
				"ledger.corruption": "Ledger corruption detected: ",
				"ledger.corruptionHint": "Run node scripts/repair-ledger.mjs in the plugin directory to back up and repair (add --dry-run to inspect first). A wholly corrupt ledger is read-only and will not be overwritten.",
				"ledger.detailWorkspace": "Project: ",
				"ledger.emptyToday": "No records today yet",
				"ledger.emptyTodaySummary": "No tasks recorded today yet.",
				"ledger.end": "End: ",
				"ledger.expand": "▸ Expand",
				"ledger.loadMore": "Load more (",
				"ledger.loadMoreClose": " left)",
				"ledger.loading": "Reading…",
				"ledger.readFailed": "Failed to read: ",
				"ledger.reading": "Reading…",
				"ledger.recoveredTag": " (recovered)",
				"ledger.retry": "Retry",
				"ledger.rowStepsDot": " steps · ",
				"ledger.rowToolsLong": " tool calls",
				"ledger.sessionsSuffix": " sessions",
				"ledger.start": "Start ",
				"ledger.startEnd": " → End ",
				"ledger.summaryFailed": " failed",
				"ledger.summaryInterrupted": " interrupted",
				"ledger.summaryPrefix": "Today: ",
				"ledger.summaryRecoveredClose": " recovered after restart)",
				"ledger.summaryRecoveredOpen": " (incl. ",
				"ledger.summaryRunsSuffix": " runs",
				"ledger.summaryTotal": "Total: ",
				"ledger.title": "Task ledger",
				"notify.askBodySuffix": " choices waiting for you",
				"notify.askTitle": "❓ DSH is waiting for your choice",
				"notify.confirmBodySuffix": " tools waiting for approval",
				"notify.confirmTitle": "✋ DSH task waiting for approval",
				"notify.doneTitle": "✅ DSH task completed",
				"notify.failTitle": "❌ DSH task",
				"notify.stoppedTitle": "⏹ DSH task stopped",
				"notify.testBodyDisabled": "Notification permission is granted, but the system notification switch is off: no system notification will be sent when a task finishes. Turn it on in reminder settings.",
				"notify.testBodyOk": "System notifications are ready: you will be notified in the system notification center when away.",
				"notify.testTitle": "✅ Task Capsule test notification",
				"notify.testTitleWarn": "⚠️ Task Capsule test notification (permission only)",
				"phase.busy": "Working",
				"phase.code": "Coding",
				"phase.search": "Researching",
				"phase.think": "Thinking",
				"phase.write": "Writing",
				"pop.activeHead": "Running · click to open",
				"pop.recentHead": "Recently finished · click to open",
				"settings.intro1": "Session alerts: get called back when a task completes, fails, or needs your input.",
				"settings.loading": "Loading reminder settings…",
				"settings.notifyDone": "Completion alert",
				"settings.notifyDoneDesc": "Alert for normal completions when away; completions while watching only go to unread and the ledger",
				"settings.notifyError": "Error alert",
				"settings.notifyErrorDesc": "Alert on errors or abnormal endings; manual stops use a neutral style",
				"settings.notifySubagents": "Subagent alerts",
				"settings.notifySubagentsDesc": "Alert and record subagent sessions separately; off by default to avoid noise from parallel work",
				"settings.notifyWait": "Waiting alert",
				"settings.notifyWaitDesc": "Alert when a tool awaits approval or a question awaits your choice; cards stay until handled",
				"settings.permDefault": "Not requested",
				"settings.permDenied": "Denied",
				"settings.permDeniedGuide": "Notification permission was denied. Allow notifications for DSH Desktop in System Settings → Notifications (Windows: Settings → System → Notifications), then restart DSH if it does not take effect.",
				"settings.permGranted": "Granted",
				"settings.permGuide": "Click the button to request permission; a test notification is sent once granted",
				"settings.permRequest": "Request permission and test",
				"settings.permTest": "Send a test notification",
				"settings.permTitle": "Notification permission",
				"settings.permUnsupported": "Not supported here",
				"settings.sectionHow": "How to alert",
				"settings.sectionWhat": "What to alert",
				"settings.sound": "Sound",
				"settings.soundDesc": "Different tones for approval and choice waits; off keeps cards and system notifications",
				"settings.summaryDone": "completion",
				"settings.summaryError": "errors",
				"settings.summaryNone": "No alerts enabled",
				"settings.summaryPrefix": "Active: ",
				"settings.summarySeparator": " · ",
				"settings.summarySoundOn": "sound on",
				"settings.summarySubagentsOff": "no subagent alerts",
				"settings.summarySubagentsOn": "subagent alerts on",
				"settings.summarySystemOn": "system notifications on",
				"settings.summaryWait": "waiting",
				"settings.systemNotify": "System notifications",
				"settings.systemNotifyDesc": "Shows in the macOS / Windows notification center only while away; requires permission",
				"slot.capsuleLabel": "dsh-task-capsule · capsule",
				"slot.overlayLabel": "dsh-task-capsule · toasts",
				"slot.settingsLabel": "Task capsule",
				"toast.action": "Open session →",
				"toast.actionLabel": "Go to the session",
				"toast.allDone": " (all done)",
				"toast.badSuffix": " with errors)",
				"toast.close": "Close",
				"toast.detailsHint": " | details in the capsule menu",
				"toast.donePrefix": "✅ Done: ",
				"toast.finishedCount": " tasks finished",
				"toast.longest": "Longest: ",
				"toast.stoppedSuffix": " stopped",
				"unit.hour": "h ",
				"unit.minute": "m ",
				"unit.second": "s"
			}
		};
		/* locale-messages:end */
		var FALLBACK_LOCALE = "zh";
		var activeLocale = FALLBACK_LOCALE;

		// 只认主语言标签：pt-BR / pt-PT → pt，en-US → en，其余回退 zh
		function resolveLocaleTag(id) {
			var tag = String(id || "").toLowerCase();
			if (tag.indexOf("zh") === 0) return "zh";
			if (tag.indexOf("pt") === 0) return "pt";
			if (tag.indexOf("en") === 0) return "en";
			return FALLBACK_LOCALE;
		}

		function tr(key) {
			var dict = MESSAGES[activeLocale];
			var text = dict ? dict[key] : undefined;
			if (text === undefined) {
				var base = MESSAGES[FALLBACK_LOCALE];
				text = base ? base[key] : undefined;
			}
			return text === undefined ? key : text;
		}
		//#endregion


		//#region css
		var CSS = [
			// 主题桥接：亮/暗两套强调色（与 dsh-dock 同款取值思路）
			"body{--pl-accent:#2f6fed;--pl-warn:#b45309;--pl-ok:var(--dsw-alias-state-success-primary,#16a34a);--pl-err:var(--dsw-alias-state-error-primary,#dc2626);}",
			"body[data-ds-dark-theme]{--pl-accent:#4d9fff;--pl-warn:#fbbf24;--pl-ok:var(--dsw-alias-state-success-primary,#34d399);--pl-err:var(--dsw-alias-state-error-primary,#f87171);}",
			// ---- 任务胶囊：in-flow 挂在会话 header 右侧 utilities 行（chrome 行，不遮消息区）；
			// 视觉语言对齐 MCP 徽标（白底圆 pill + 状态圆点），运行态只给圆点细微脉冲 ----
			".plp-wrap{position:relative;display:inline-flex;}",
			".plp-pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border:1px solid var(--dsw-alias-border-l1,#d7dae0);border-radius:99px;background:var(--dsw-alias-bg-base,#fdfdfd);color:var(--dsw-alias-label-primary,#1c1e26);font-size:12px;line-height:16px;cursor:pointer;font-family:inherit;}",
			".plp-pill:hover{border-color:color-mix(in srgb,var(--pl-accent) 45%,transparent);}",
			".plp-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--pl-accent);}",
			".plp-pill.plp-run .plp-dot{animation:pl-pulse 1.6s ease-in-out infinite;}",
			"@keyframes pl-pulse{0%,100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--pl-accent) 40%,transparent);}50%{box-shadow:0 0 0 4px color-mix(in srgb,var(--pl-accent) 10%,transparent);}}",
			"@media (prefers-reduced-motion:reduce){.plp-pill.plp-run .plp-dot,.plp-pill.plp-wait .plp-dot{animation:none;}}",
			".plp-pill.plp-wait{border-color:color-mix(in srgb,var(--pl-warn) 55%,transparent);}",
			".plp-pill.plp-wait .plp-dot{background:var(--pl-warn);animation:pl-pulse-warn 1.6s ease-in-out infinite;}",
			"@keyframes pl-pulse-warn{0%,100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--pl-warn) 40%,transparent);}50%{box-shadow:0 0 0 4px color-mix(in srgb,var(--pl-warn) 10%,transparent);}}",
			".plp-pill.plp-idle{opacity:.75;}",
			".plp-pill.plp-idle .plp-dot{background:var(--dsw-alias-label-tertiary,#888);animation:none;}",
			".plp-txt{white-space:nowrap;}",
			// 胶囊展开列表（多任务/最近完成）：从胶囊正下方临时下拉
			".plp-pop{position:absolute;top:calc(100% + 8px);right:0;z-index:330;width:320px;max-width:calc(100vw - 24px);border:1px solid var(--dsw-alias-border-l1,#ddd);background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#111);border-radius:12px;box-shadow:0 12px 40px rgb(0 0 0 / .18);padding:6px;display:flex;flex-direction:column;gap:2px;}",
			".plp-pop-head{padding:6px 10px 4px;font-size:12px;color:var(--dsw-alias-label-secondary,#666);}",
			".plp-item{display:flex;align-items:center;gap:8px;border:none;background:transparent;border-radius:8px;padding:7px 10px;cursor:pointer;font-family:inherit;font-size:12px;color:var(--dsw-alias-label-primary,#111);text-align:left;}",
			".plp-item:hover{background:color-mix(in srgb,var(--pl-accent) 8%,transparent);}",
			".plp-item .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;}",
			".plp-item .m{flex:none;font-size:12px;color:var(--dsw-alias-label-secondary,#666);}",
			".plp-item .dot{flex:none;width:7px;height:7px;border-radius:50%;}",
			// ---- 通知卡栈 ----
			".pln-stack{position:absolute;top:10px;right:10px;z-index:320;display:flex;flex-direction:column;gap:8px;width:340px;max-width:calc(100vw - 28px);pointer-events:none;}",
			".pln-stack.pln-fixed{position:fixed;top:14px;right:14px;}",
			".pln-toast{pointer-events:auto;position:relative;border:1px solid var(--dsw-alias-border-l1,#ddd);border-left:3px solid var(--pl-ok);background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#111);border-radius:12px;box-shadow:0 10px 32px rgb(0 0 0 / .16);padding:10px 30px 10px 12px;cursor:pointer;animation:pl-in .18s ease-out;}",
			".pln-toast.err{border-left-color:var(--pl-err);}",
			".pln-toast.warn{border-left-color:var(--pl-warn);}",
			".pln-toast.ask{border-left-color:var(--pl-accent);}",
			"@keyframes pl-in{from{opacity:0;transform:translateX(12px);}to{opacity:1;transform:none;}}",
			".pln-title{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
			".pln-meta{margin-top:3px;font-size:12px;color:var(--dsw-alias-label-secondary,#666);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
			".pln-close{position:absolute;top:6px;right:6px;border:none;background:transparent;color:var(--dsw-alias-label-tertiary,#888);border-radius:6px;width:22px;height:22px;cursor:pointer;font-size:12px;}",
			".pln-close:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--dsw-alias-label-primary,#111);}",
			// 跳转改为显式按钮（卡片本体不可点，防误触）
			".pln-foot{margin-top:6px;display:flex;justify-content:flex-end;}",
			".pln-go{border:1px solid color-mix(in srgb,var(--pl-accent) 40%,transparent);background:color-mix(in srgb,var(--pl-accent) 8%,transparent);color:var(--pl-accent);border-radius:7px;padding:3px 10px;font-size:11px;cursor:pointer;font-family:inherit;}",
			".pln-go:hover{background:color-mix(in srgb,var(--pl-accent) 16%,transparent);}",

			// ---- 设置页 ----
			".pls-root{display:flex;flex-direction:column;gap:10px;color:var(--dsw-alias-label-primary,#111);font-size:13px;}",
			".pls-intro{color:var(--dsw-alias-label-secondary,#666);line-height:1.6;}",
			".pls-card{border:1px solid var(--dsw-alias-border-l1,#ddd);background:var(--dsw-alias-bg-layer-1,#fff);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;}",
			".pls-row{display:flex;align-items:center;gap:10px;padding:2px 0;}",
			".pls-label{flex:1;}",
			".pls-desc{color:var(--dsw-alias-label-secondary,#666);font-size:12px;margin-top:2px;}",
			".pls-preset{display:flex;flex-direction:column;gap:6px;}",
			".pls-seg{display:flex;gap:0;border:1px solid var(--dsw-alias-border-l1,#d7dae0);border-radius:8px;overflow:hidden;}",
			".pls-seg-btn{flex:1;border:none;background:transparent;padding:7px 10px;font-family:inherit;font-size:13px;color:var(--dsw-alias-label-primary,#111);cursor:pointer;}",
			".pls-seg-btn+.pls-seg-btn{border-left:1px solid var(--dsw-alias-border-l1,#d7dae0);}",
			".pls-seg-btn.on{background:color-mix(in srgb,var(--pl-accent) 12%,transparent);font-weight:600;}",
			".pls-sum{cursor:pointer;font-size:12px;color:var(--dsw-alias-label-secondary,#666);padding:2px 0;}",
			".pls-h{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#666);letter-spacing:.02em;}",
			".pls-card>div.pls-row, .pls-card>div.pls-h{padding:1px 0;}",
			".pls-ledger-card{gap:8px;}",
			".pls-ledger-bar{display:flex;align-items:center;gap:8px;width:100%;border:none;background:transparent;padding:0;font-family:inherit;font-size:13px;color:inherit;cursor:pointer;text-align:left;}",
			".plb-title{font-weight:600;}",
			".plb-sub{font-size:12px;color:var(--dsw-alias-label-secondary,#666);}",
			".plb-arrow{font-size:12px;color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;}",
			".plb-chips{display:flex;flex-wrap:wrap;gap:6px;}",
			".plb-chip{font-size:11px;line-height:18px;padding:1px 9px;border-radius:99px;background:var(--dsw-alias-bg-base,#f4f5f7);color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;}",
			".plb-chip-acc{color:var(--pl-accent);background:color-mix(in srgb,var(--pl-accent) 10%,transparent);}",
			".plb-chip-warn{color:var(--pl-warn);background:color-mix(in srgb,var(--pl-warn) 12%,transparent);}",
			".plb-chip-bad{color:var(--pl-err);background:color-mix(in srgb,var(--pl-err) 10%,transparent);}",
			".pls-daynav{display:flex;align-items:center;gap:6px;margin:2px 0 4px;}",
			".pls-ledger{gap:4px;}",
			".pls-entry{border-top:1px solid var(--dsw-alias-border-l1,#e6e8ec);padding-top:4px;}",
			".pls-entry-head{display:flex;align-items:center;gap:8px;width:100%;border:none;background:transparent;padding:6px 0;font-family:inherit;font-size:13px;color:inherit;cursor:pointer;text-align:left;}",
			".pls-entry-head .dot{width:7px;height:7px;border-radius:50%;flex:none;}",
			".pls-entry-head .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
			".pls-entry-head .m{flex:none;font-size:12px;color:var(--dsw-alias-label-secondary,#666);}",
			".pls-entry-body{display:flex;flex-direction:column;gap:3px;padding:0 0 8px 15px;font-size:12px;color:var(--dsw-alias-label-secondary,#666);}",
			".pls-btn[disabled]{opacity:.4;cursor:default;}",
			".pls-sw{flex:none;position:relative;width:34px;height:19px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,#ccc);background:var(--dsw-alias-bg-layer-2,#f4f4f4);cursor:pointer;padding:0;transition:background .18s,border-color .18s;}",
			".pls-sw::after{content:\"\";position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgb(0 0 0 / .35);transition:transform .18s;}",
			".pls-sw.on{background:var(--pl-ok);border-color:transparent;}",
			".pls-sw.on::after{transform:translateX(15px);}",
			".pls-sel{flex:none;border:1px solid var(--dsw-alias-border-l2,#ccc);background:var(--dsw-alias-bg-layer-2,#f4f4f4);color:var(--dsw-alias-label-primary,#111);border-radius:8px;padding:3px 8px;font-family:inherit;font-size:12px;}",
			// 权限徽标（三态）+ 小按钮 + denied 引导文案
			".pls-badge{flex:none;display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:2px 9px;font-size:11px;line-height:16px;border:1px solid transparent;}",
			".pls-badge::before{content:\"\";width:6px;height:6px;border-radius:50%;background:currentColor;}",
			".pls-badge.ok{color:var(--pl-ok);border-color:color-mix(in srgb,var(--pl-ok) 40%,transparent);background:color-mix(in srgb,var(--pl-ok) 8%,transparent);}",
			".pls-badge.off{color:var(--dsw-alias-label-tertiary,#888);border-color:var(--dsw-alias-border-l2,#ccc);background:transparent;}",
			".pls-badge.err{color:var(--pl-err);border-color:color-mix(in srgb,var(--pl-err) 40%,transparent);background:color-mix(in srgb,var(--pl-err) 8%,transparent);}",
			".pls-btn{flex:none;border:1px solid color-mix(in srgb,var(--pl-accent) 40%,transparent);background:color-mix(in srgb,var(--pl-accent) 8%,transparent);color:var(--pl-accent);border-radius:7px;padding:3px 10px;font-size:11px;cursor:pointer;font-family:inherit;}",
			".pls-btn:hover{background:color-mix(in srgb,var(--pl-accent) 16%,transparent);}",
			".pls-guide{font-size:11px;color:var(--pl-err);line-height:1.5;margin-top:2px;}",
			".pln-list{display:flex;flex-direction:column;gap:4px;margin-top:6px;}",
			".pln-item{display:flex;align-items:center;gap:6px;border:1px solid var(--dsw-alias-border-l1,#ddd);background:transparent;color:inherit;border-radius:8px;padding:4px 8px;font-family:inherit;font-size:12px;cursor:pointer;text-align:left;}",
			".pln-item:hover{background:var(--dsw-alias-bg-layer-2,#f5f5f5);}",
			".pln-item .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
			".pln-item .m{flex:none;color:var(--dsw-alias-label-secondary,#666);}",
			".pls-filterrow{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:2px 0 4px;}",
			".pls-input{flex:1;min-width:120px;border:1px solid var(--dsw-alias-border-l1,#ddd);border-radius:7px;padding:4px 8px;font-family:inherit;font-size:12px;background:transparent;color:inherit;}",
			".pls-chk{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;}",
			".pls-btn.on{border-color:var(--pl-accent);background:color-mix(in oklab,var(--pl-accent) 14%,transparent);}",
			".pln-reply{margin-top:5px;padding:5px 8px;border-radius:7px;background:var(--dsw-alias-bg-layer-2,#f5f5f5);color:var(--dsw-alias-label-secondary,#555);font-size:12px;line-height:1.45;overflow-wrap:anywhere;}",
			".pls-warnbox{border:1px solid color-mix(in oklab,var(--pl-warn) 45%,transparent);background:color-mix(in oklab,var(--pl-warn) 10%,transparent);border-radius:9px;padding:8px 10px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-primary,#111);}",
			".pls-webhook-row{display:flex;gap:6px;align-items:center;margin-top:6px;}",
			".pin-item{border:1px solid var(--dsw-alias-border-l1,#ddd);border-radius:10px;padding:9px 10px;margin:6px 0;display:flex;flex-direction:column;gap:4px;}",
			".pin-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary,#666);}",
			".pin-sub{font-size:11px;gap:10px;}",
			".pin-level{width:8px;height:8px;border-radius:50%;flex:none;display:inline-block;}",
			".pin-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary,#111);}",
			".pin-body{font-size:12px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary,#555);}",
			".pin-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:2px;}",
			// ---- v1.6 视觉重做：原生感、轻层次、数据优先 ----
			".plp-pill{padding:4px 11px 4px 9px;border-radius:10px;box-shadow:0 1px 2px rgb(0 0 0/.05);transition:border-color .15s,background .15s,box-shadow .15s;font-weight:500;letter-spacing:.005em;}",
			".plp-pill:hover{box-shadow:0 2px 8px rgb(0 0 0/.08);background:var(--dsw-alias-bg-layer-1,#fff);}",
			".plp-pill.plp-idle{opacity:1;color:var(--dsw-alias-label-secondary,#666);background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#f4f5f7) 60%,transparent);}",
			".plp-pill.plp-run{border-color:color-mix(in srgb,var(--pl-accent) 28%,var(--dsw-alias-border-l1,#ddd));}",
			".plp-pill.plp-wait{background:color-mix(in srgb,var(--pl-warn) 11%,var(--dsw-alias-bg-layer-1,#fff));}",
			".plp-pop{width:360px;max-height:440px;overflow:auto;padding:8px;border-radius:16px;box-shadow:0 18px 56px rgb(0 0 0/.24);gap:1px;backdrop-filter:blur(18px);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 94%,transparent);}",
			".plp-pop-head{padding:8px 10px 5px;font-size:11px;font-weight:650;letter-spacing:.04em;color:var(--dsw-alias-label-tertiary,#888);}",
			".plp-pop-tools{display:flex;justify-content:flex-end;padding:2px 6px 3px;}",
			".plp-readall{border:1px solid color-mix(in srgb,var(--pl-accent) 35%,transparent);background:color-mix(in srgb,var(--pl-accent) 7%,transparent);color:var(--pl-accent);border-radius:8px;padding:3px 9px;font-family:inherit;font-size:11px;cursor:pointer;}",
			".plp-readall:hover{background:color-mix(in srgb,var(--pl-accent) 14%,transparent);}",
			".plp-item{padding:8px 10px;border-radius:10px;gap:9px;min-height:34px;}",
			".plp-item .t{font-weight:550;font-size:12.5px;}",
			".plp-item .m{font-size:11px;opacity:.9;}",
			".pln-toast{cursor:default;border-radius:14px;border-left-width:3px;padding:12px 32px 12px 14px;box-shadow:0 14px 44px rgb(0 0 0/.2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 96%,transparent);backdrop-filter:blur(16px);}",
			".pln-title{font-size:13px;font-weight:650;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}",
			".pln-meta{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.45;}",
			".pln-go{border-radius:8px;padding:4px 11px;font-weight:550;}",
			".pls-root{gap:14px;}",
			".pls-hero{border-radius:16px;padding:16px 18px;border:1px solid color-mix(in srgb,var(--pl-accent) 18%,var(--dsw-alias-border-l1,#ddd));background:linear-gradient(135deg,color-mix(in srgb,var(--pl-accent) 9%,var(--dsw-alias-bg-layer-1,#fff)),var(--dsw-alias-bg-layer-1,#fff) 68%);display:flex;flex-direction:column;gap:6px;}",
			".pls-hero-title{font-size:14px;font-weight:650;color:var(--dsw-alias-label-primary,#111);line-height:1.5;}",
			".pls-hero-sub{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#666);}",
			".pls-root>.pls-card{order:4;}",
			".pls-root>.pls-warnbox{order:1;}",
			".pls-root>.pls-inbox-card{order:2;}",
			".pls-root>.pls-ledger-card{order:3;}",
			".pls-card{border-radius:14px;padding:14px 16px;gap:11px;border-color:var(--dsw-alias-border-l1,#ddd);box-shadow:0 1px 2px rgb(0 0 0/.03);}",
			".pls-h{font-size:12.5px;font-weight:650;color:var(--dsw-alias-label-primary,#111);letter-spacing:.01em;}",
			".pls-desc{line-height:1.5;}",
			".pls-row{gap:12px;padding:3px 0;}",
			".pls-seg{border:none;background:var(--dsw-alias-bg-layer-2,#f4f5f7);border-radius:11px;padding:3px;gap:2px;}",
			".pls-seg-btn{border-radius:8px;padding:6px 10px;font-size:12.5px;transition:background .15s,box-shadow .15s;}",
			".pls-seg-btn+.pls-seg-btn{border-left:none;}",
			".pls-seg-btn.on{background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:0 1px 3px rgb(0 0 0/.12);}",
			".pls-sw{width:36px;height:20px;}",
			".pls-sw::after{width:14px;height:14px;top:2px;left:2px;}",
			".pls-sw.on::after{transform:translateX(16px);}",
			".pls-sel{border-radius:8px;padding:5px 9px;min-height:28px;}",
			".pls-input{border-radius:8px;padding:5px 9px;font-size:12px;min-height:28px;outline:none;box-sizing:border-box;}",
			".pls-input:focus{border-color:color-mix(in srgb,var(--pl-accent) 55%,transparent);}",
			".pls-btn{border-radius:8px;padding:4px 10px;transition:background .15s;}",
			".plb-title{font-size:13.5px;}",
			".plb-chip{border-radius:8px;padding:1px 8px;}",
			".pls-daynav,.pls-filterrow{flex-wrap:wrap;}",
			".pls-entry-head{padding:7px 0;}",
			".pin-item{border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#f5f5f5) 45%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-border-l1,#ddd) 80%,transparent);}",
			".pls-ledger-card>.pls-ledger-bar,.pls-inbox-card>.pls-ledger-bar{padding:1px 0 2px;}",
			// v1.6 简化设置页：默认只展示提醒与账本；高级设置折叠
			".pls-root>.pls-card,.pls-root>.pls-ledger-card,.pls-root>.pls-inbox-card,.pls-root>.pls-warnbox{order:initial;}",
			".pls-adv-toggle{display:flex;align-items:center;justify-content:space-between;width:100%;border:1px dashed var(--dsw-alias-border-l2,#ccc);background:transparent;color:var(--dsw-alias-label-secondary,#666);border-radius:12px;padding:10px 14px;font-family:inherit;font-size:12px;cursor:pointer;text-align:left;}",
			".pls-adv-toggle:hover{border-color:var(--pl-accent);color:var(--pl-accent);background:color-mix(in srgb,var(--pl-accent) 5%,transparent);}",
			".pls-adv-body{display:flex;flex-direction:column;gap:14px;}",
			".pls-adv-body .pls-card{order:initial;}",
		].join("\n");

		var cssTag = null;
		function ensureCss() {
			if (typeof document === "undefined") return;
			try {
				if (!cssTag || !cssTag.isConnected) {
					cssTag = document.querySelector('style[data-plugin-css="dsh-task-capsule"]');
					if (!cssTag) {
						cssTag = document.createElement("style");
						cssTag.dataset.pluginCss = "dsh-task-capsule";
						document.head.appendChild(cssTag);
					}
				}
				cssTag.textContent = CSS;
			} catch (e) { /* 样式注入失败只降级 */ }
		}
		//#endregion

		// 平台符号集中地（与 src/platform.js 保持一致，smoke.mjs 会校验一致）
		var PLATFORM = {
			slots: {
				capsule: "conversation.session.header.utilities",
				overlay: "shell.overlay",
				settings: "settings.section",
			},
			pane: ["main.conversation", "conversation.session"],
		};

		//#region helpers
		// 多标签租约：只有一个窗口播声音/发系统通知，避免两个窗口各响一次
		var LEASE_KEY = "dsh-task-capsule.leader";
		var TAB_ID = Math.random().toString(36).slice(2);
		function isLeader() {
			try {
				var raw = localStorage.getItem(LEASE_KEY);
				var v = raw ? JSON.parse(raw) : null;
				// TTL 必须覆盖空闲 8s / 错误 15s 轮询与后台节流，否则两个窗口会轮流接管重复提醒
				var stale = !v || !v.id || Date.now() - (Number(v.at) || 0) > 30000;
				if (stale || v.id === TAB_ID) {
					localStorage.setItem(LEASE_KEY, JSON.stringify({ id: TAB_ID, at: Date.now() }));
					return true;
				}
				return false;
			} catch (e) { return true; }
		}

		// 请求超时：无超时时一次挂起会让 loading 永不复位、两个 store 永久停摆
		var RPC_TIMEOUT_MS = 9000;
		function rpc(prefix, method, args) {
			var ctrl = typeof AbortController === "function" ? new AbortController() : null;
			var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, RPC_TIMEOUT_MS) : null;
			function clearTimer() { if (timer) { clearTimeout(timer); timer = null; } }
			var request;
			try {
				request = fetch("/" + prefix + "/" + method, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(args === undefined ? {} : args),
					signal: ctrl ? ctrl.signal : undefined,
				});
			} catch (e) {
				clearTimer(); // fetch 同步抛（环境无 fetch / URL 非法）也不能漏掉定时器
				throw e;
			}
			return request.then(function (res) {
				// body 读到一半被 abort 时别吞成 {}，否则会把超时误报成 HTTP 200
				return res.json().catch(function (err) { if (err && err.name === "AbortError") throw err; return {}; }).then(function (data) {
					if (res.ok && data && data.ok === true) return data.data;
					throw new Error((data && data.error && data.error.message) || ("HTTP " + res.status));
				});
			}).then(function (data) {
				clearTimer();
				return data;
			}, function (e) {
				clearTimer();
				if (e && e.name === "AbortError") throw new Error(tr("capsule.rpcTimeout") + (RPC_TIMEOUT_MS / 1000) + tr("capsule.rpcTimeoutSuffix"));
				throw e;
			});
		}

		var PHASE_KEYS = { think: "phase.think", write: "phase.write", code: "phase.code", search: "phase.search" };
		function phaseLabel(p) { return tr(PHASE_KEYS[p] || "phase.busy"); }
		var PHASE_COLORS = { think: "#2f6fed", write: "#0d9488", code: "#b45309", search: "#0e7490" };
		function phaseColor(p) { return PHASE_COLORS[p] || "#2f6fed"; }
		var END_KEYS = {
			completed: "end.completed", error: "end.error", aborted: "end.aborted",
			blocked: "end.blocked", "max-tokens": "end.maxTokens", interrupted: "end.interrupted",
			disposed: "end.disposed", unknown: "end.unknown",
		};
		function endLabel(r) { return tr(END_KEYS[r] || "end.unknown"); }
		// 只有明确的 completed 才算成功：空 endReason（会话被关闭/agent 销毁）曾被判成功，属假阳性
		function isSuccessEnd(r) { return r === "completed"; }
		var ERROR_CAT_KEYS = { quota: "error.quota", timeout: "error.timeout", network: "error.network", model: "error.model", other: "error.other" };
		function errorCatLabel(c) { return c ? tr(ERROR_CAT_KEYS[c] || "error.other") : ""; }
		function fmtHHMM(ms) {
			var d = new Date(ms || 0);
			return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
		}

		function fmtClock(ms) {
			var s = Math.max(0, Math.floor((ms || 0) / 1000));
			var hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
			function p(x) { return String(x).padStart(2, "0"); }
			return hh > 0 ? hh + ":" + p(m) + ":" + p(sec) : p(m) + ":" + p(sec);
		}
		function fmtDur(ms) {
			var s = Math.max(0, Math.round((ms || 0) / 1000));
			var hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
			if (hh > 0) return hh + tr("unit.hour") + m + tr("unit.minute") + sec + tr("unit.second");
			if (m > 0) return m + tr("unit.minute") + sec + tr("unit.second");
			return sec + tr("unit.second");
		}
		function truncate(str, max) {
			if (!str) return "";
			return String(str).length > max ? String(str).slice(0, max) + "…" : String(str);
		}

		// 提示音：WebAudio 合成（无音频文件依赖）
		var audioCtx = null;
		function playSound(effect, kind) {
			try {
				var AC = window.AudioContext || window.webkitAudioContext;
				if (!AC) return;
				if (!audioCtx) audioCtx = new AC();
				if (audioCtx.state === "suspended") audioCtx.resume();
				var t0 = audioCtx.currentTime;
				function blip(freq, at, dur, type, gain) {
					var o = audioCtx.createOscillator();
					var g = audioCtx.createGain();
					o.type = type || "sine";
					o.frequency.setValueAtTime(freq, t0 + at);
					g.gain.setValueAtTime(0.0001, t0 + at);
					g.gain.exponentialRampToValueAtTime(gain || 0.18, t0 + at + 0.02);
					g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
					o.connect(g); g.connect(audioCtx.destination);
					o.start(t0 + at); o.stop(t0 + at + dur + 0.05);
				}
				if (kind === "error") {
					blip(330, 0, 0.22, "sawtooth", 0.12);
					blip(196, 0.18, 0.3, "sawtooth", 0.12);
					return;
				}
				if (kind === "confirm") {
					// 等待批准：低沉双音，和完成/选项区分开
					blip(520, 0, 0.2, "triangle", 0.18);
					blip(392, 0.18, 0.26, "triangle", 0.15);
					return;
				}
				if (kind === "ask") {
					// 等待选项：清亮单音
					blip(1040, 0, 0.34, "triangle", 0.2);
					return;
				}
				if (effect === "ding") {
					blip(990, 0, 0.35, "triangle", 0.2);
					return;
				}
				blip(880, 0, 0.16, "sine", 0.16);
				blip(1320, 0.12, 0.28, "sine", 0.16);
			} catch (e) { /* 音频失败静默 */ }
		}

		function systemNotify(title, body, tag, sessionId) {
			try {
				if (typeof window === "undefined" || !("Notification" in window)) return;
				if (Notification.permission !== "granted") return;
				var n = new Notification(title, { body: body, tag: tag });
				// 点通知回到那个会话：否则"跑完了"只是通知你，还得自己找
				n.onclick = function () {
					try { window.focus(); } catch (e) { /* 无窗口焦点时忽略 */ }
					if (sessionId) openSession(sessionId);
					n.close();
				};
			} catch (e) { /* ignore */ }
		}

		// 测试系统通知：设置页一键验证链路；无权限时先请求授权，批准后自动补发
		function sendTestNotify(switchOn) {
			try {
				if (typeof window === "undefined" || !("Notification" in window)) return;
				if (Notification.permission !== "granted") {
					var p = Notification.requestPermission();
					if (p && p.then) p.then(function (r) { if (r === "granted") sendTestNotify(switchOn); });
					return;
				}
				// 开关未开时明确警示「仅权限链路」，避免假阳性（undefined 视为旧调用，不提示）
				var warn = switchOn === false;
				new Notification(warn ? tr("notify.testTitleWarn") : tr("notify.testTitle"), {
					body: warn
						? tr("notify.testBodyDisabled")
						: tr("notify.testBodyOk"),
					tag: "dsh-task-capsule-test",
				});
			} catch (e) { /* ignore */ }
		}
		//#endregion

		//#region stores
		function makeStore(fetcher) {
			return {
				snap: null,
				error: null,
				loading: false,
				listeners: new Set(),
				subscribe: function (fn) {
					this.listeners.add(fn);
					var self = this;
					return function () { self.listeners.delete(fn); };
				},
				// 订阅者抛错会跳过 refresh 的第三跳，loading 永久 true；这里逐个兜住
				emit: function () {
					for (var fn of this.listeners) {
						try { fn(); } catch (e) { console.error("[dsh-task-capsule] store listener error:", e && e.message); }
					}
				},
				refresh: function () {
					var self = this;
					if (self.loading) { self.pendingRefresh = true; return Promise.resolve(); }
					self.loading = true;
					// loading 必须在两条路径上都复位（含同步抛错），否则一次异常即永久停摆
					return Promise.resolve().then(fetcher).then(function (data) {
						self.snap = data; self.error = null; self.emit();
					}, function (e) {
						self.error = (e && e.message) || String(e); self.emit();
					}).then(function () {
						self.loading = false;
						if (self.pendingRefresh) { self.pendingRefresh = false; return self.refresh(); }
					});
				},
			};
		}
		// 单一数据源：notify/status 是 runstate 的超集（快照 + 配置 + 未读），只轮询它，
		// 胶囊/通知/设置三处都从这一个 store 派生，活跃态请求数减半
		var capsuleStore = makeStore(function () { return rpc("dsh-task-capsule/notify", "status"); });
		var runStore = capsuleStore;
		var notifyStore = capsuleStore;

		// 1.4：可选消费官方 0.3+ uiSession.sessionStatus（running/pending/unread 共享态）。
		// 旧宿主没有这个服务时保持 null，全部回落到插件自有 tracker / lastReadAt。
		var nativeStatusMap = null;
		var nativeStatusReady = false;
		var nativeReadingReady = false;
		var nativeStatusSvc = null;
		var nativeStatusListeners = new Set();
		function emitNativeStatus() {
			for (var fn of nativeStatusListeners) { try { fn(); } catch (e) { /* 单个订阅者失败不影响其它 */ } }
		}
		function useNativeStatus() {
			var st = react.useState(0);
			var bump = st[1];
			react.useEffect(function () {
				var fn = function () { bump(function (n) { return n + 1; }); };
				nativeStatusListeners.add(fn);
				return function () { nativeStatusListeners.delete(fn); };
			}, []);
			return (nativeStatusReady && nativeReadingReady) ? nativeStatusMap : null;
		}
		function attachNativeStatus(ctx) {
			try {
				if (!ctx || typeof ctx.inject !== "function") return;
				var attachSvc = function (svc, scope) {
					if (!svc || typeof svc.getSnapshot !== "function" || svc === nativeStatusSvc) return;
					nativeStatusSvc = svc;
					var rr = svc.readingReady;
					var syncReadingReady = function () {
						try { nativeReadingReady = !rr || typeof rr.getSnapshot !== "function" ? true : !!rr.getSnapshot(); }
						catch (e) { nativeReadingReady = false; }
					};
					var publish = function () {
						syncReadingReady();
						try { nativeStatusMap = svc.getSnapshot(); nativeStatusReady = true; } catch (e) { nativeStatusMap = null; nativeStatusReady = false; }
						emitNativeStatus();
					};
					publish();
					var unsub = typeof svc.subscribe === "function" ? svc.subscribe(publish) : null;
					var unsubReady = rr && typeof rr.subscribe === "function" ? rr.subscribe(publish) : null;
					var cleanup = function () {
						if (unsub) { try { unsub(); } catch (e) { /* ignore */ } }
						if (unsubReady) { try { unsubReady(); } catch (e) { /* ignore */ } }
						if (nativeStatusSvc === svc) nativeStatusSvc = null;
						nativeStatusMap = null; nativeStatusReady = false; nativeReadingReady = false; emitNativeStatus();
					};
					if (scope && typeof scope.effect === "function") scope.effect(function () { return cleanup; });
					else if (ctx && typeof ctx.effect === "function") ctx.effect(function () { return cleanup; });
				};
				var bindFromScope = function (scope) {
					var svc = null;
					try { svc = scope.uiSession && scope.uiSession.sessionStatus; } catch (e) { svc = null; }
					if (!svc || typeof svc.getSnapshot !== "function") return;
					attachSvc(svc, scope);
				};
				// DSH 0.4.0 起服务键改为 uiSession:sessionStatus；0.3 仍用 uiSession.sessionStatus，二者都尝试，首次绑定生效
				try { ctx.inject(["uiSession", "uiSession:sessionStatus"], bindFromScope); } catch (e) { /* 旧宿主没有冒号键 */ }
				try { ctx.inject(["uiSession", "uiSession.sessionStatus"], bindFromScope); } catch (e) { /* 新宿主没有点号键 */ }
			} catch (e) { console.warn("[dsh-task-capsule] native sessionStatus unavailable, using local unread:", e && e.message); }
		}
		function nativeUnreadCount(map) {
			var n = 0;
			try { map.forEach(function (s) { if (s && s.completionUnread) n++; }); } catch (e) { /* ignore */ }
			return n;
		}
		// 展开空闲胶囊 = 用户已查看：同步清除官方共享未读（逐个 mark false）并乐观更新本地显示
		function markNativeAllRead(map) {
			if (!map || typeof map.forEach !== "function") return;
			var next = new Map();
			var changed = false;
			map.forEach(function (s, id) {
				if (s && s.completionUnread) {
					changed = true;
					next.set(id, Object.assign({}, s, { completionUnread: false, completionFailed: false }));
					if (nativeStatusSvc && typeof nativeStatusSvc.mark === "function") {
						try { var p = nativeStatusSvc.mark(id, false); if (p && p.catch) p.catch(function () {}); } catch (e) { /* ignore */ }
					}
				} else if (s) next.set(id, s);
			});
			if (changed) { nativeStatusMap = next; nativeStatusReady = true; emitNativeStatus(); }
		}

		// 去重集合放模块作用域：组件重挂载（切主题/布局变化）会丢 useRef 里的状态，
		// 表现为同一批完成补弹一次或漏弹一次
		var seenDone = null;
		var seenApr = new Set();
		var seenAsk = new Set();

		function markAllRead(store) {
			markNativeAllRead(nativeStatusMap);
			rpc("dsh-task-capsule/notify", "read", {}).catch(function () {});
			if (store) store.refresh();
		}

		// 点开某个任务只清该会话未读；其它任务未读不受影响
		function markNativeSessionRead(map, sessionId) {
			if (!map || typeof map.get !== "function" || !sessionId) return;
			var s = map.get(sessionId);
			if (s && (s.completionUnread || s.completionFailed)) {
				var next = new Map(map);
				next.set(sessionId, Object.assign({}, s, { completionUnread: false, completionFailed: false }));
				nativeStatusMap = next; nativeStatusReady = true; emitNativeStatus();
			}
			if (nativeStatusSvc && typeof nativeStatusSvc.mark === "function") {
				try { var p = nativeStatusSvc.mark(sessionId, false); if (p && p.catch) p.catch(function () {}); } catch (e) { /* ignore */ }
			}
		}

		function markSessionRead(sessionId, store) {
			if (!sessionId) return;
			markNativeSessionRead(nativeStatusMap, sessionId);
			rpc("dsh-task-capsule/notify", "read", { sessionId: sessionId }).then(function () { if (store) store.refresh(); }).catch(function () {});
		}

		function openSessionAndRead(sessionId, store) {
			if (!sessionId) return;
			markSessionRead(sessionId, store);
			openSession(sessionId);
		}

		function useStore(store) {
			var state = react.useState(0);
			var bump = state[1];
			react.useEffect(function () {
				return store.subscribe(function () { bump(function (n) { return n + 1; }); });
			}, [store]);
			return store;
		}
		// runStore 全局轮询（胶囊与侧栏入口共享，避免各自轮询/首页无胶囊时停摆）；apply 启停
		var runPollStop = null;
		function startRunPolling() {
			if (runPollStop) return runPollStop;
			var stopped = false, timer = null;
			function loop() {
				runStore.refresh().then(function () {
					if (stopped) return;
					var st = runStore.snap;
					timer = setTimeout(loop, runStore.error ? 15000 : (st && st.active && st.active.length > 0 ? 2000 : 8000));
				});
			}
			loop();
			runPollStop = function () { stopped = true; if (timer) clearTimeout(timer); runPollStop = null; };
			return runPollStop;
		}
		//#endregion

		var ctxRef = { current: null };

		function openSession(sessionId) {
			var ctx = ctxRef.current;
			if (!ctx || !sessionId) return;
			try {
				// 优先 uiWorkspace.openSession：语义含跨工作区自动切换；不可用再回退 sessions.open
				var uw = typeof ctx.get === "function" ? ctx.get("uiWorkspace") : ctx.uiWorkspace;
				if (uw && typeof uw.openSession === "function") { uw.openSession(sessionId); return; }
				var sessions = typeof ctx.get === "function" ? ctx.get("sessions") : ctx.sessions;
				if (sessions && typeof sessions.open === "function") sessions.open(sessionId);
			} catch (e) {
				console.error("[dsh-task-capsule] open session failed:", e && e.message);
			}
		}

		// 会话 pane 容器（与 MCP 徽标同坐标系）：通知卡栈的 portal 目标，右栏展开不压面板
		function useConversationPane() {
			var state = react.useState(null);
			var el = state[0], setEl = state[1];
			react.useEffect(function () {
				// 宿主对每个 slot 渲染 [data-slot="<slot名>"]；data-pane 在官方壳里已不存在，留作旧版回退
				// 宿主 slot 名是点分路径（asar 里核实：main.conversation / conversation.session）；
				// data-slot="conversation" 与 data-pane 都零命中，后者只作旧版回退
				var PANE_SELECTORS = PLATFORM.pane.map(function (n) { return '[data-slot="' + n + '"]'; }).concat('[data-pane="conversation"]');
				var tries = 0;
				function find() {
					var node = null;
					for (var i = 0; i < PANE_SELECTORS.length && !node; i++) node = document.querySelector(PANE_SELECTORS[i]);
					setEl(node && node.isConnected ? node : null);
					return !!node;
				}
				if (find()) return;
				// 最多探 20 次（16s）就停，避免空转到页面结束
				var t = setInterval(function () {
					tries++;
					if (find() || tries >= 20) { clearInterval(t); }
				}, 800);
				return function () { clearInterval(t); };
			}, []);
			return el;
		}

		// Esc 关闭浮层
		function useEscape(open, onClose) {
			react.useEffect(function () {
				if (!open) return;
				function onKey(e) { if (e.key === "Escape") onClose(); }
				document.addEventListener("keydown", onKey, true);
				return function () { document.removeEventListener("keydown", onKey, true); };
			}, [open]);
		}

		// 最近一次快照时刻（列表条目算走秒用；由 Capsule/ToastStack 更新）
		var lastSnapAt = 0;

		// 任务列表条目（胶囊下拉：活跃与最近结束都可以同时看到）
		function taskListNodes(items, activeMode, pick, nativeMap) {
			return items.slice(0, 8).map(function (t) {
				var isAct = activeMode;
				var endReason = isAct ? "" : (t.lastEndReason != null ? t.lastEndReason : t.endReason);
				var ok = isAct ? true : isSuccessEnd(endReason);
				var stopped = !isAct && endReason === "aborted";
				var nat = (!isAct && nativeMap && typeof nativeMap.get === "function") ? nativeMap.get(t.sessionId) : null;
				var unread = !isAct && (!!t.unread || !!(nat && nat.completionUnread));
				var failedNat = !!(nat && nat.completionFailed);
				var meta, dotColor;
				if (isAct) {
					meta = phaseLabel(t.phase) + " " + fmtClock((t.elapsed || 0) + Math.max(0, Date.now() - (lastSnapAt || Date.now())));
					dotColor = phaseColor(t.phase);
				} else {
					meta = fmtHHMM(t.lastEndTime != null ? t.lastEndTime : t.endTime) + " · " + endLabel(endReason) + " " + fmtDur(t.lastDuration != null ? t.lastDuration : t.duration);
					if (t.todayRuns > 1) meta += tr("capsule.todayRunsPrefix") + t.todayRuns + tr("capsule.todayRunsSuffix");
					if (unread) meta += " · " + tr("capsule.unreadTag");
					dotColor = (failedNat || (!ok && !stopped)) ? "var(--pl-err)" : (stopped ? "var(--pl-warn)" : (unread ? "var(--pl-accent)" : "var(--pl-ok)"));
				}
				return h("button", {
					type: "button",
					key: isAct ? t.sessionId : (t.lastRecordId || t.sessionId),
					className: "plp-item",
					role: "menuitem",
					onClick: function () { pick(t.sessionId); },
				},
					h("span", { className: "dot", style: { background: dotColor } }),
					h("span", { className: "t" }, t.title || tr("common.untitled")),
					h("span", { className: "m" }, meta));
			});
		}

		//#region 胶囊 + 列表浮层
		function Capsule(props) {
			var store = useStore(runStore);
			var nativeMap = useNativeStatus();
			var nativeAvailable = !!nativeMap;
			var st = store.snap;
			var popState = react.useState(false);
			var popOpen = popState[0], setPopOpen = popState[1];
			var pillRef = react.useRef(null);
			var popRef = react.useRef(null);

			var active = st && st.active ? st.active : [];
			// 空闲与多任务下拉都按会话聚合：同一会话多次运行只占一行（host 端已按 lastEndTime 排好）
			var recent = st && st.recentSessions ? st.recentSessions : (st && st.recent ? st.recent : []);
			var approvals = active.reduce(function (n, t) { return n + (Array.isArray(t.approvals) ? t.approvals.length : 0); }, 0);
			var asks = active.reduce(function (n, t) { return n + (Array.isArray(t.questions) ? t.questions.length : 0); }, 0);
			var waiting = approvals + asks;
			var unread = nativeAvailable ? nativeUnreadCount(nativeMap) : ((st && st.stats && st.stats.unread) || 0);

			// 耗时本地走秒：轮询 2s 一跳会让秒数一跳跳两格，看着像卡住
			var tickState = react.useState(0);
			var bumpTick = tickState[1];
			react.useEffect(function () {
				if (active.length === 0) return;
				var timer = setInterval(function () { bumpTick(function (n) { return n + 1; }); }, 1000);
				return function () { clearInterval(timer); };
			}, [active.length]);

			// 列表浮层打开时点外部关闭
			react.useEffect(function () {
				if (!popOpen) return;
				function onDown(e) {
					if (popRef.current && popRef.current.contains(e.target)) return;
					if (pillRef.current && pillRef.current.contains(e.target)) return;
					setPopOpen(false);
				}
				document.addEventListener("pointerdown", onDown, true);
				return function () { document.removeEventListener("pointerdown", onDown, true); };
			}, [popOpen]);
			useEscape(popOpen, function () { setPopOpen(false); });

			if (!st) return null;

			// 文案与状态：等待确认 > 进行中 > 空闲（空闲只留一个小圆点入口）
			var cls = "plp-pill", txt = null, title, dotColor = null;
			if (waiting > 0) {
				cls += " plp-wait";
				var parts = [];
				if (approvals > 0) parts.push(approvals + tr("capsule.approvalsSuffix"));
				if (asks > 0) parts.push(asks + tr("capsule.asksSuffix"));
				txt = "✋ " + parts.join(" · ") + (active.length > 1 ? " · " + active.length + tr("capsule.tasksSuffix") : "");
				title = active.length === 1 ? tr("capsule.titleSingleConfirm") : tr("capsule.titleExpand");
			} else if (active.length > 0) {
				cls += " plp-run";
				var newest = active.slice().sort(function (a, b) { return b.startTime - a.startTime; })[0];
				var drift = st && st.now ? (Date.now() - st.now) : 0;
				var elapsed = active.reduce(function (m, t) { return Math.max(m, (t.elapsed || 0) + drift); }, 0);
				txt = active.length + tr("capsule.activeCount") + (active.length > 1 ? tr("capsule.longestPrefix") : "") + fmtClock(elapsed);
				dotColor = phaseColor(newest.phase);
				title = (active.length === 1 ? tr("capsule.titleJump") : tr("capsule.titleExpand")) + " · " + phaseLabel(newest.phase);
			} else {
				cls += " plp-idle";
				if (unread > 0) txt = tr("capsule.idlePrefix") + unread + tr("capsule.unreadSuffix");
				else if (recent.length > 0) txt = tr("capsule.idlePrefix") + tr("capsule.idleRecentPrefix") + recent.length + tr("capsule.idleRecentSuffix");
				else txt = tr("capsule.idleNoTasks");
				title = unread > 0 ? tr("capsule.idlePrefix") + unread + tr("capsule.titleUnread") : (recent.length > 0 ? tr("capsule.idleRecent") : tr("capsule.empty"));
			}

			function handleClick() {
				if (active.length === 1) { openSessionAndRead(active[0].sessionId, runStore); return; }
				// 展开只用于浏览：不自动清未读，点具体任务或“全部已读”才标记
				setPopOpen(!popOpen);
			}

			function pickSession(sid) {
				setPopOpen(false);
				openSessionAndRead(sid, runStore);
			}

			var popChildren = [];
			if (popOpen) {
				if (unread > 0) {
					popChildren.push(h("div", { className: "plp-pop-tools" },
						h("button", {
							type: "button", className: "plp-readall",
							onClick: function (e) { if (e && e.stopPropagation) e.stopPropagation(); markAllRead(runStore); },
						}, tr("capsule.markAllRead"))));
				}
				if (active.length > 0) {
					popChildren.push(h("div", { className: "plp-pop-head" }, tr("pop.activeHead")));
					popChildren.push(taskListNodes(active, true, pickSession, nativeMap));
				}
				if (recent.length > 0) {
					popChildren.push(h("div", { className: "plp-pop-head" }, tr("pop.recentHead")));
					popChildren.push(taskListNodes(recent, false, pickSession, nativeMap));
				}
				if (popChildren.length === 0) popChildren.push(h("div", { className: "plp-pop-head" }, tr("capsule.empty")));
			}

			return h("span", { className: "plp-wrap" },
				h("button", {
					type: "button",
					ref: pillRef,
					className: cls,
					onClick: handleClick,
					title: title,
					"aria-label": (txt ? txt + tr("common.period") : "") + title,
					"aria-haspopup": active.length === 1 ? undefined : "true",
					"aria-expanded": active.length === 1 ? undefined : popOpen,
				},
					h("span", { className: "plp-dot", style: dotColor ? { background: dotColor } : null }),
					txt ? h("span", { className: "plp-txt" }, txt) : null),
				popOpen ? h("div", { ref: popRef, className: "plp-pop", role: "menu" }, popChildren) : null);
		}
		//#endregion

		//#region 通知卡栈
		function ToastStack(props) {
			var store = useStore(notifyStore);
			var pane = useConversationPane();
			// 轮询交给全局的 startRunPolling（同一个 store），这里不再重复拉
			var toastsState = react.useState([]);
			var toasts = toastsState[0], setToasts = toastsState[1];
			var timersRef = react.useRef(new Map());
			var deferredRef = react.useRef(new Set());
			var toastsRef = react.useRef([]);
			toastsRef.current = toasts;

			var st = store.snap;
			if (st && st.now) lastSnapAt = st.now;
			var cfg = (st && st.config) || {};

			function clearTimer(id) {
				var t = timersRef.current.get(id);
				if (t) { clearTimeout(t); timersRef.current.delete(id); }
			}
			function scheduleDismiss(id, ms) {
				clearTimer(id);
				if (!(ms > 0)) return;
				var timer = setTimeout(function (tid) {
					timersRef.current.delete(tid);
					setToasts(function (prev) { return prev.filter(function (x) { return x.id !== tid; }); });
				}, ms, id);
				timersRef.current.set(id, timer);
			}

			// 闸门：正盯着屏幕时发生的完成/出错不打扰（只记未读）；离开期间攒下的，回来结算成一张卡
			var FRESH_MS = 10000;
			var STAY_MS = 8000;
			react.useEffect(function () {
				if (!st) return;
				var visible = typeof document === "undefined" ? true : !document.hidden;
				var focused = typeof document === "undefined" || typeof document.hasFocus !== "function" ? true : document.hasFocus();
				var watching = visible && focused;
				var leader = isLeader(); // 每次轮询都续租约，不只在要提醒时

				// 首帧：已有记录与挂着的审批一律视为已知，刷新页面不补弹
				if (!seenDone) {
					seenDone = new Set((st.recent || []).map(function (r) { return r.sessionId + ":" + r.endTime; }));
					for (var t0 of (st.active || [])) {
						for (var a0 of (t0.approvals || [])) seenApr.add(t0.sessionId + ":" + a0.id);
						for (var q0 of (t0.questions || [])) seenAsk.add(t0.sessionId + ":" + q0.id);
					}
					return;
				}

				// 用户回到窗口：离开期间挂起的非阻塞卡片，看满 8 秒再消失；等待处理的卡不受此限
				if (watching && deferredRef.current.size > 0) {
					var pendingIds = Array.from(deferredRef.current);
					deferredRef.current.clear();
					for (var pid of pendingIds) scheduleDismiss(pid, STAY_MS);
				}

				var pending = [];
				for (var r of (st.recent || [])) {
					if (!r) continue;
					var key = r.sessionId + ":" + r.endTime;
					if (seenDone.has(key)) continue;
					seenDone.add(key);
					if (seenDone.size > 500) seenDone = new Set(Array.from(seenDone).slice(-200));
					var ok = isSuccessEnd(r.endReason);
					var stopped = r.endReason === "aborted";
					if (ok ? cfg.notifyOnComplete === false : cfg.notifyOnError === false) continue;
					// 眼前正在看的不打扰；超过 FRESH_MS 才当"离开期间攒下的"
					var age = Date.now() - (Number(r.endTime) || 0);
					if (watching && age < FRESH_MS) continue;
					pending.push({
						id: key,
						kind: ok ? "done" : (stopped ? "done" : "error"),
						ok: ok,
						stopped: stopped,
						title: (ok ? tr("toast.donePrefix") : (stopped ? "⏹ " : "❌ ") + endLabel(r.endReason) + tr("common.colon")) + (r.title || tr("common.untitled")),
						meta: (r.errorCategory ? "[" + errorCatLabel(r.errorCategory) + "] " : "") + fmtDur(r.duration) + (r.errorMessage ? " · " + truncate(r.errorMessage, 60) : ""),
						sessionId: r.sessionId,
						endReason: r.endReason,
						duration: r.duration || 0,
					});
				}

				var added = [];
				// 多条积压合并成一张：闸门放开后不该被五个「完成」糊脸
				if (pending.length >= 2) {
					var badCount = pending.reduce(function (n, x) { return n + ((!x.ok && !x.stopped) ? 1 : 0); }, 0);
					var stoppedCount = pending.reduce(function (n, x) { return n + (x.stopped ? 1 : 0); }, 0);
					var target = pending.filter(function (x) { return !x.ok && !x.stopped; })[0] || pending[0];
					added.push({
						id: "batch:" + pending[pending.length - 1].id + ":" + pending.length,
						kind: badCount > 0 ? "error" : "done",
						title: "🔔 " + pending.length + tr("toast.finishedCount") + (badCount > 0 ? tr("common.openParen") + badCount + tr("toast.badSuffix") : (stoppedCount > 0 ? tr("common.openParen") + stoppedCount + tr("toast.stoppedSuffix") + tr("common.closeParen") : tr("toast.allDone"))),
						meta: tr("toast.longest") + fmtDur(Math.max.apply(null, pending.map(function (x) { return x.duration || 0; }))) + tr("toast.detailsHint"),
						sessionId: target.sessionId,
						items: pending.map(function (x) { return { id: x.id, title: x.title, meta: x.meta, sessionId: x.sessionId, ok: x.ok, stopped: x.stopped }; }),
					});
				} else if (pending.length === 1) {
					added.push(pending[0]);
				}

				// 等待处理合并为一个开关：工具批准与选项选择都受影响；等待卡常驻到已处理或手动关闭
				var waitEnabled = typeof cfg.notifyOnWait === "boolean" ? cfg.notifyOnWait : (cfg.notifyOnConfirm !== false && cfg.notifyOnAsk !== false);
				var confirmCount = 0;
				var askCount = 0;
				var firstWaitSession = "";
				if (waitEnabled) {
					for (var ta of (st.active || [])) {
						for (var q of (ta.questions || [])) {
							var qkey = ta.sessionId + ":" + q.id;
							if (seenAsk.has(qkey)) continue;
							seenAsk.add(qkey);
							askCount++;
							if (!firstWaitSession) firstWaitSession = ta.sessionId;
							var qHead = q.header || (q.count > 1 ? q.count + tr("ask.questions") : tr("ask.options"));
							added.push({
								id: qkey,
								kind: "ask",
								title: tr("ask.waitingTitle") + qHead + (q.optionCount > 0 ? tr("common.openParen") + q.optionCount + tr("ask.optionCount") : ""),
								meta: truncate(q.text || "", 100),
								sessionId: ta.sessionId,
								resolveKey: qkey,
							});
						}
					}
					for (var t of (st.active || [])) {
						for (var a of (t.approvals || [])) {
							var akey = t.sessionId + ":" + a.id;
							if (seenApr.has(akey)) continue;
							seenApr.add(akey);
							confirmCount++;
							if (!firstWaitSession) firstWaitSession = t.sessionId;
							added.push({
								id: akey,
								kind: "confirm",
								title: tr("confirm.waitingTitle") + (a.toolName || tr("confirm.toolFallback")),
								meta: truncate(a.reason || t.title || "", 80),
								sessionId: t.sessionId,
								resolveKey: akey,
							});
						}
					}
				}

				// 已被回答的审批/选项：撤回对应提示卡，别让旧卡继续挂着
				var liveWait = new Set();
				var totalWaiting = 0;
				for (var tw of (st.active || [])) {
					for (var aw of (tw.approvals || [])) { liveWait.add(tw.sessionId + ":" + aw.id); totalWaiting++; }
					for (var qw of (tw.questions || [])) { liveWait.add(tw.sessionId + ":" + qw.id); totalWaiting++; }
				}
				var prevToasts = toastsRef.current || [];
				for (var pt of prevToasts) {
					if (pt.resolveKey && !liveWait.has(pt.resolveKey)) {
						clearTimer(pt.id);
						deferredRef.current.delete(pt.id);
					}
				}
				setToasts(function (prev) { return prev.filter(function (x) { return !x.resolveKey || liveWait.has(x.resolveKey); }).slice(-5); });
				try {
					if (typeof navigator !== "undefined" && typeof navigator.setAppBadge === "function") {
						if (totalWaiting > 0) navigator.setAppBadge(totalWaiting).catch(function () {});
						else if (typeof navigator.clearAppBadge === "function") navigator.clearAppBadge().catch(function () {});
					}
				} catch (e) { /* Badging API 不可用时忽略 */ }

				if (added.length > 0) {
					setToasts(function (prev) { return prev.concat(added).slice(-5); });
					for (var item of added) {
						if (item.resolveKey) continue; // 等待卡保持到已处理或手动关闭
						if (!watching) deferredRef.current.add(item.id); // 离开期间不自动消失，回来看过再计时
						else scheduleDismiss(item.id, STAY_MS);
					}
					// 每次刷新最多响一次，且只有 leader 窗口发声：多任务结不叠音、多窗口不重响
					if (leader && cfg.soundNotify !== false) {
						var hasRealError = pending.some(function (x) { return !x.ok && !x.stopped; });
						if (confirmCount > 0) playSound("chime", "confirm");
						else if (askCount > 0) playSound("chime", "ask");
						else playSound("chime", hasRealError ? "error" : "ok");
					}
					if (leader && cfg.systemNotify && !watching) {
						var head = confirmCount + askCount > 0
							? (askCount > 0 ? tr("notify.askTitle") : tr("notify.confirmTitle"))
							: (pending.length >= 2 ? "🔔 " + pending.length + tr("toast.finishedCount")
								: (pending.length === 1 ? (pending[0].ok ? tr("notify.doneTitle") : (pending[0].stopped ? tr("notify.stoppedTitle") : tr("notify.failTitle") + endLabel(pending[0].endReason))) : ""));
						var body = askCount > 0 ? (askCount + tr("notify.askBodySuffix"))
							: (confirmCount > 0 ? (confirmCount + tr("notify.confirmBodySuffix")) : (pending.length > 0 ? (pending[0].title || "") : ""));
						if (head) systemNotify(head, body, "dsh-task-capsule-batch", pending.length > 0 ? (pending.filter(function (x) { return !x.ok && !x.stopped; })[0] || pending[0]).sessionId : firstWaitSession);
					}
				}
			}, [st]);

			react.useEffect(function () {
				var timers = timersRef.current;
				var deferred = deferredRef.current;
				return function () { for (var t of timers.values()) clearTimeout(t); timers.clear(); deferred.clear(); };
			}, []);

			function dismiss(id) {
				clearTimer(id);
				deferredRef.current.delete(id);
				setToasts(function (prev) { return prev.filter(function (x) { return x.id !== id; }); });
			}

			// aria-live 容器常驻：与内容同时挂载时部分读屏不播报，空态也保留容器
			// 卡片本体不可点（防误触）：跳转走显式「前往会话」按钮
			// 切会话会换掉 pane 节点：渲染时再判一次 isConnected，失联就回 fixed
			var livePane = pane && pane.isConnected ? pane : null;
			var stackNode = h("div", { className: "pln-stack" + (livePane ? "" : " pln-fixed"), "aria-live": "polite", "aria-atomic": "false" }, toasts.map(function (t) {
				return h("div", {
					key: t.id,
					className: "pln-toast" + (t.kind === "error" ? " err" : t.kind === "ask" ? " ask" : t.kind === "confirm" ? " warn" : ""),
				},
					h("div", { className: "pln-title" }, t.title),
					h("div", { className: "pln-meta" }, t.meta),
					(t.items && t.items.length > 1) ? h("div", { className: "pln-list" }, t.items.slice(0, 6).map(function (it) {
						return h("button", {
							type: "button", key: it.id, className: "pln-item",
							onClick: function () { dismiss(t.id); openSessionAndRead(it.sessionId, store); },
						}, h("span", { className: "dot", style: { background: it.ok ? "var(--pl-ok)" : (it.stopped ? "var(--pl-warn)" : "var(--pl-err)") } }),
							h("span", { className: "t" }, it.title),
							h("span", { className: "m" }, it.meta || ""));
					})) : null,
					t.sessionId ? h("div", { className: "pln-foot" },
						h("button", {
							type: "button",
							className: "pln-go",
							"aria-label": tr("toast.actionLabel"),
							onClick: function () { dismiss(t.id); openSessionAndRead(t.sessionId, store); },
						}, tr("toast.action"))) : null,
					h("button", {
						type: "button",
						className: "pln-close",
						"aria-label": tr("toast.close"),
						onClick: function () { dismiss(t.id); },
					}, "✕"));
			}));
			return livePane ? reactDom.createPortal(stackNode, livePane) : stackNode;
		}
		//#endregion

		//#region 设置页
		function SwitchRow(props) {
			return h("div", { className: "pls-row" },
				h("div", { className: "pls-label" },
					h("div", null, props.label),
					props.desc ? h("div", { className: "pls-desc" }, props.desc) : null),
				h("button", {
					type: "button",
					className: "pls-sw" + (props.on ? " on" : ""),
					role: "switch",
					"aria-checked": !!props.on,
					"aria-label": props.label,
					onClick: props.onToggle,
				}));
		}

		// 系统通知权限状态行：徽标显示授权状态；denied 给系统设置引导；granted 可发测试通知
		function PermRow(props) {
			var perm = props.perm;
			var map = {
				granted: { cls: "ok", label: tr("settings.permGranted") },
				default: { cls: "off", label: tr("settings.permDefault") },
				denied: { cls: "err", label: tr("settings.permDenied") },
				unsupported: { cls: "off", label: tr("settings.permUnsupported") },
			};
			var st = map[perm] || map.unsupported;
			return h("div", { className: "pls-row" },
				h("div", { className: "pls-label" },
					h("div", null, tr("settings.permTitle")),
					perm === "denied" ? h("div", { className: "pls-guide" },
						tr("settings.permDeniedGuide")) : null,
					perm === "default" ? h("div", { className: "pls-desc" }, tr("settings.permGuide")) : null),
				h("span", { className: "pls-badge " + st.cls }, st.label),
				(perm === "granted" || perm === "default") ? h("button", {
					type: "button",
					className: "pls-btn",
					onClick: props.onTest,
				}, perm === "granted" ? tr("settings.permTest") : tr("settings.permRequest")) : null);
		}

		function heroSummary(c) {
			var events = [];
			if (c.notifyOnComplete !== false) events.push(tr("settings.summaryDone"));
			if (c.notifyOnError !== false) events.push(tr("settings.summaryError"));
			if (c.notifyOnWait !== false) events.push(tr("settings.summaryWait"));
			var parts = [];
			if (events.length > 0) parts.push(tr("settings.summaryPrefix") + events.join(tr("common.listSep")));
			else parts.push(tr("settings.summaryNone"));
			parts.push(c.notifySubagents === true ? tr("settings.summarySubagentsOn") : tr("settings.summarySubagentsOff"));
			if (c.soundNotify !== false) parts.push(tr("settings.summarySoundOn"));
			if (c.systemNotify) parts.push(tr("settings.summarySystemOn"));
			return parts.join(tr("settings.summarySeparator")) + tr("common.period");
		}

		function CapsuleSettings() {
			var store = useStore(notifyStore);
			react.useEffect(function () { if (!store.snap) store.refresh(); }, [store]);
			var cfg = (store.snap && store.snap.config) || null;
			var permState = react.useState(function () {
				return (typeof window !== "undefined" && "Notification" in window) ? Notification.permission : "unsupported";
			});
			var perm = permState[0], setPerm = permState[1];
			function refreshPerm() {
				if (typeof window !== "undefined" && "Notification" in window) setPerm(Notification.permission);
			}
			function patch(obj) {
				rpc("dsh-task-capsule/notify", "config", obj).then(function () { return store.refresh(); }).catch(function (e) {
					console.error("[dsh-task-capsule] save notify config failed:", e && e.message);
				});
			}
			if (!cfg) return h("div", { className: "pls-root" }, h("div", { className: "pls-intro" }, tr("settings.loading")));

			return h("div", { className: "pls-root" },
				h("div", { className: "pls-hero" },
					h("div", { className: "pls-hero-title" }, tr("settings.intro1")),
					h("div", { className: "pls-hero-sub" }, heroSummary(cfg))),
				h("div", { className: "pls-card" },
					h("div", { className: "pls-h" }, tr("settings.sectionWhat")),
					h(SwitchRow, {
						label: tr("settings.notifyDone"), desc: tr("settings.notifyDoneDesc"),
						on: cfg.notifyOnComplete !== false,
						onToggle: function () { patch({ notifyOnComplete: cfg.notifyOnComplete === false }); },
					}),
					h(SwitchRow, {
						label: tr("settings.notifyError"), desc: tr("settings.notifyErrorDesc"),
						on: cfg.notifyOnError !== false,
						onToggle: function () { patch({ notifyOnError: cfg.notifyOnError === false }); },
					}),
					h(SwitchRow, {
						label: tr("settings.notifyWait"), desc: tr("settings.notifyWaitDesc"),
						on: cfg.notifyOnWait !== false,
						onToggle: function () { patch({ notifyOnWait: cfg.notifyOnWait === false }); },
					}),
					h(SwitchRow, {
						label: tr("settings.notifySubagents"), desc: tr("settings.notifySubagentsDesc"),
						on: cfg.notifySubagents === true,
						onToggle: function () { patch({ notifySubagents: !(cfg.notifySubagents === true) }); },
					})),
				h("div", { className: "pls-card" },
					h("div", { className: "pls-h" }, tr("settings.sectionHow")),
					h(SwitchRow, {
						label: tr("settings.sound"), desc: tr("settings.soundDesc"),
						on: cfg.soundNotify !== false,
						onToggle: function () { patch({ soundNotify: cfg.soundNotify === false }); },
					}),
					h(SwitchRow, {
						label: tr("settings.systemNotify"), desc: tr("settings.systemNotifyDesc"),
						on: !!cfg.systemNotify,
						onToggle: function () {
							var next = !cfg.systemNotify;
							if (next && typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
								var p = Notification.requestPermission();
								if (p && p.then) p.then(function () { refreshPerm(); });
							}
							patch({ systemNotify: next });
						},
					}),
					cfg.systemNotify ? h(PermRow, { perm: perm, onTest: function () { sendTestNotify(cfg.systemNotify !== false); } }) : null),
				(store.snap && store.snap.stats && store.snap.stats.corruption && store.snap.stats.corruption.length > 0) ? h("div", { className: "pls-warnbox" },
					tr("ledger.corruption") + store.snap.stats.corruption.map(function (c) { return c.file + "（" + c.reason + "）"; }).join(tr("common.listSep")) + " " + tr("ledger.corruptionHint")) : null,
				h(LedgerPanel, null));
		}

		// 账本面板：只保留「今日摘要 + 最近记录 + 简单详情」，高级筛选/导出/等待统计不再进入主界面
		function todayStart() {
			var d = new Date();
			d.setHours(0, 0, 0, 0);
			return d.getTime();
		}

		function summarizeLine(s) {
			if (!s || !s.count) return tr("ledger.emptyTodaySummary");
			var parts = [tr("ledger.summaryPrefix") + s.count + tr("ledger.summaryRunsSuffix")];
			if (s.sessions) parts.push(s.sessions + tr("ledger.sessionsSuffix"));
			parts.push(tr("ledger.summaryTotal") + fmtDur(s.durationMs));
			if (s.failures > 0) parts.push(s.failures + tr("ledger.summaryFailed"));
			if (s.interrupted > 0) parts.push(s.interrupted + tr("ledger.summaryInterrupted") + (s.recovered > 0 ? tr("ledger.summaryRecoveredOpen") + s.recovered + tr("ledger.summaryRecoveredClose") : ""));
			return parts.join(" · ");
		}

		function LedgerPanel() {
			var openState = react.useState(false);
			var open = openState[0], setOpen = openState[1];
			var state = react.useState({ loading: true, error: null, records: [], total: 0, summary: null });
			var view = state[0], setView = state[1];
			var openIdState = react.useState(null);
			var openId = openIdState[0], setOpenId = openIdState[1];

			function fetchRange(offset, append) {
				setView(function (v) { return Object.assign({}, v, { loading: true, error: null }); });
				var day0 = todayStart();
				rpc("dsh-task-capsule/ledger", "query", { since: day0, until: day0 + 86400000, limit: 10, offset: offset || 0 }).then(function (data) {
					setView(function (v) {
						return {
							loading: false, error: null,
							records: append ? v.records.concat(data.records || []) : (data.records || []),
							total: data.total || 0, summary: data.summary || null,
						};
					});
				}).catch(function (e) {
					setView(function (v) { return Object.assign({}, v, { loading: false, error: (e && e.message) || String(e) }); });
				});
			}

			react.useEffect(function () { fetchRange(0, false); }, []);
			react.useEffect(function () {
				function onOpenLedger() {
					setOpen(true);
					fetchRange(0, false);
					setTimeout(function () { var el = document.querySelector(".pls-ledger-card"); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60);
				}
				window.addEventListener("dsh-task-capsule:open-ledger", onOpenLedger);
				return function () { window.removeEventListener("dsh-task-capsule:open-ledger", onOpenLedger); };
			}, []);

			var sum = view.summary;
			var chips = [];
			if (sum && sum.count > 0) {
				chips.push({ t: sum.count + tr("ledger.summaryRunsSuffix"), c: "acc" });
				if (sum.sessions) chips.push({ t: sum.sessions + tr("ledger.sessionsSuffix"), c: "" });
				if (sum.durationMs > 0) chips.push({ t: fmtDur(sum.durationMs), c: "" });
				if (sum.failures > 0) chips.push({ t: tr("ledger.chipFail") + sum.failures, c: "bad" });
				if (sum.interrupted > 0) chips.push({ t: tr("ledger.chipInterrupted") + sum.interrupted, c: "" });
			}

			var body = null;
			if (open && view.error) {
				body = h("div", { className: "pls-desc" },
					tr("ledger.readFailed") + view.error + " ",
					h("button", { type: "button", className: "pls-btn", onClick: function () { fetchRange(0, false); } }, tr("ledger.retry")));
			} else if (open) {
				body = [
					h("div", { className: "pls-desc", style: { margin: "0" } }, summarizeLine(view.summary)),
					view.records.map(function (r) {
						var isOpen = openId === r.recordId;
						var dot = isSuccessEnd(r.endReason) ? "var(--pl-ok)" : (r.endReason === "aborted" ? "var(--pl-warn)" : (r.recovered ? "var(--pl-warn)" : "var(--pl-err)"));
						return h("div", { key: r.recordId, className: "pls-entry" },
							h("button", {
								type: "button",
								className: "pls-entry-head",
								"aria-expanded": isOpen ? "true" : "false",
								onClick: function () { setOpenId(isOpen ? null : r.recordId); },
							},
								h("span", { className: "dot", style: { background: dot } }),
								h("span", { className: "t" }, (r.title || tr("common.untitled")) + (r.recovered ? tr("ledger.recoveredTag") : "") + (r.errorCategory ? " [" + errorCatLabel(r.errorCategory) + "]" : "")),
								h("span", { className: "m" }, fmtDur(r.duration))),
							isOpen ? h("div", { className: "pls-entry-body" },
								h("div", null, tr("ledger.end") + endLabel(r.endReason) + (r.errorMessage ? " · " + truncate(r.errorMessage, 120) : "")),
								h("div", null, (r.steps || 0) + tr("ledger.rowStepsDot") + (r.toolCalls || 0) + tr("ledger.rowToolsLong")),
								r.workspace ? h("div", null, tr("ledger.detailWorkspace") + r.workspace) : null,
								h("div", null, tr("ledger.start") + new Date(r.startTime || 0).toLocaleString() + tr("ledger.startEnd") + new Date(r.endTime || 0).toLocaleString())) : null);
					}),
					(!view.loading && view.records.length === 0) ? h("div", { className: "pls-desc" }, tr("ledger.emptyTodaySummary")) : null,
					view.loading && view.records.length === 0 ? h("div", { className: "pls-desc" }, tr("ledger.loading")) : null,
					view.records.length < view.total
						? h("button", { type: "button", className: "pls-btn", onClick: function () { if (!view.loading) fetchRange(view.records.length, true); } },
							view.loading ? tr("ledger.loading") : tr("ledger.loadMore") + (view.total - view.records.length) + tr("ledger.loadMoreClose"))
						: null,
				];
			}

			return h("div", { className: "pls-card pls-ledger-card" },
				h("button", {
					type: "button",
					className: "pls-ledger-bar",
					"aria-expanded": open ? "true" : "false",
					onClick: function () { setOpen(!open); },
				},
					h("span", { className: "plb-title" }, tr("ledger.title")),
					chips.length === 0 ? h("span", { className: "plb-sub" }, view.loading ? tr("ledger.reading") : tr("ledger.emptyToday")) : null,
					h("span", { style: { flex: "1" } }),
					h("span", { className: "plb-arrow", "aria-hidden": "true" }, open ? tr("ledger.collapse") : tr("ledger.expand"))),
				chips.length > 0 ? h("div", { className: "plb-chips" },
					chips.map(function (c2, i) {
						return h("span", { key: i, className: "plb-chip" + (c2.c ? " plb-chip-" + c2.c : "") }, c2.t);
					})) : null,
				body);
		}
		//#endregion

		//#region plugin body
		var inject = ["slots"];

		function apply(ctx) {
			ctxRef.current = ctx;
			ensureCss();
			attachNativeStatus(ctx);
			// 语言：locale 是可选服务，可能比本插件晚挂载。先按浏览器语言兜底，
			// 服务一出现就接管；两处都拿不到才留在 zh（与旧版 DSH 的行为一致）。
			var localeSvc = null;
			var releaseLocale = null;
			var slotEntries = [];

			function readLocale() {
				if (!localeSvc) return null;
				try {
					var snap = localeSvc.getLocale();
					return snap ? resolveLocaleTag(snap.active) : null;
				} catch (e) { return null; }
			}

			function browserLocale() {
				try {
					if (typeof document !== "undefined" && document.documentElement && document.documentElement.lang) {
						return resolveLocaleTag(document.documentElement.lang);
					}
					if (typeof navigator !== "undefined" && navigator.language) return resolveLocaleTag(navigator.language);
				} catch (e) { /* 读不到就回 zh */ }
				return FALLBACK_LOCALE;
			}

			function applyLocale(next) {
				if (!next || next === activeLocale) return;
				activeLocale = next;
				// 三块 UI 共用同一个 store：emit 一次即整页换语言
				capsuleStore.emit();
				// label 是注册时定型的文本，语言变了要重注册（见下方 relabelSlots）
				relabelSlots();
			}

			function attachLocale() {
				var svc = typeof ctx.get === "function" ? ctx.get("locale") : undefined;
				if (!svc || typeof svc.getLocale !== "function") return false;
				localeSvc = svc;
				applyLocale(readLocale() || browserLocale());
				if (typeof svc.subscribe === "function" && !releaseLocale) {
					releaseLocale = svc.subscribe(function () {
						applyLocale(readLocale() || browserLocale());
					});
				}
				return true;
			}

			applyLocale(browserLocale());
			if (!attachLocale()) {
				var localeTries = 0;
				var localeTimer = setInterval(function () {
					localeTries++;
					if (attachLocale() || localeTries >= 40) clearInterval(localeTimer);
				}, 250);
				ctx.effect(function () {
					return function () { clearInterval(localeTimer); if (releaseLocale) releaseLocale(); };
				}, "dsh-task-capsule: locale");
			} else {
				ctx.effect(function () {
					return function () { if (releaseLocale) releaseLocale(); };
				}, "dsh-task-capsule: locale");
			}

			// runstate 全局轮询（胶囊/侧栏入口共享）；插件卸载时停止
			ctx.effect(function () { return startRunPolling(); }, "dsh-task-capsule: runstate polling");
			var slots = ctx.get("slots");
			if (slots === undefined) {
				console.error(tr("error.noSlots"));
				return;
			}

			// 注册项的 label 是「注册方自己本地化的文本」，注册那一刻取值、之后不会自动更新；
			// 插件常比 locale 服务先挂载，注册时只能按英文兜底。所以语言一变就按新语言重注册。
			function relabelSlots() {
				if (!slotEntries) return;
				slotEntries.forEach(function (entry) {
					if (!entry.alive || typeof entry.remount !== "function") return;
					try { if (entry.dispose) entry.dispose(); } catch (e) { /* 旧注册已失效，继续重注册 */ }
					entry.dispose = null;
					try { entry.remount(); } catch (e) { entry.alive = false; }
				});
			}

			function registerSlot(slotName, id, order, labelKey, Component) {
				slots.inject(slotName, function () {
					var entry = { alive: true, dispose: null, remount: null };
					entry.remount = function () {
						return (entry.dispose = slots.register(
							{ name: slotName, id: id, order: order, label: tr(labelKey) },
							function () { return h(Component, null); }));
					};
					entry.remount();
					slotEntries.push(entry);
					return function () {
						entry.alive = false;
						if (entry.dispose) { try { entry.dispose(); } catch (e) { /* 已卸载 */ } }
						entry.dispose = null;
					};
				});
			}

			// 任务胶囊：in-flow 挂会话 header 右侧 utilities 行（chrome 行，不遮消息区）
			registerSlot(PLATFORM.slots.capsule, "dsh-task-capsule-capsule", 5, "slot.capsuleLabel", Capsule);

			// 通知卡栈：全局浮层
			registerSlot(PLATFORM.slots.overlay, "dsh-task-capsule-overlay", 31, "slot.overlayLabel", ToastStack);

			// 设置页：通知行为配置
			registerSlot(PLATFORM.slots.settings, "dsh-task-capsule", 91, "slot.settingsLabel", CapsuleSettings);
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.name = "dsh-task-capsule";
		return module.exports;
	}
});
