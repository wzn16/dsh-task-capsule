// dsh-task-capsule · 宿主共享内核：会话级任务追踪（胶囊/通知共用一份数据）。
// 从 dsh-dock src/task-track.js 精简移植：去掉动画专用字段（motionTicks/lastMotionAt），
// 保留阶段推导、等待确认（approvals）、token 累计、会话标题与结束归档。
//
// 用法（index.js）：
//   const tracker = createTracker(ctx)
//   tracker.snapshot(Date.now())            // → { now, active: [...], recent: [...] }
//   const off = tracker.onFinish((rec) => {}) // 任务结束回调
//   tracker.dispose()                        // 退订会话事件

import { createLedger, summarizeRecords, classifyError, summarizeSessions, isAutomatedSession } from './ledger.js'
import { EVENTS } from './platform.js'
import { readConfig } from './config.js'

/** 内存里最近完成记录保留条数（新→旧）；持久层另有 1000 条上限。 */
const MAX_COMPLETED = 30

/** DSH 子代理会话：只看 header.origin === 'subagent'，不能把普通 fork 当子代理。 */
export function isSubagentSession(session) {
  if (!session || typeof session !== 'object') return false
  if (session.origin === 'subagent') return true
  return !!(session.header && typeof session.header === 'object' && session.header.origin === 'subagent')
}

export function createTracker(ctx) {
  const activeSessions = new Map() // sessionId -> 追踪记录
  const completedSessions = [] // 最近完成（新→旧）
  const finishListeners = new Set()
  const waitListeners = new Set()
  const waitResolvedListeners = new Set()
  const workspaceBySession = new Map()
  const subagentBySession = new Map()
  const disposers = []

  // 账本：收尾记录落盘，重启后仍能看到历史与未读；顺带把崩溃前挂着的任务补成 interrupted
  const ledger = createLedger({ log: console })
  try {
    ledger.load()
    const recovered = ledger.recoverOpen()
    if (recovered.length > 0) {
      for (const r of recovered.slice().reverse()) completedSessions.unshift(r)
      console.log('[dsh-task-capsule] recovered', recovered.length, 'interrupted task(s) from open.json')
    }
  } catch (e) {
    console.error('[dsh-task-capsule] ledger load failed:', (e && e.message) || String(e))
  }

  function num(v) { return typeof v === 'number' && Number.isFinite(v) ? v : 0 }

  function extractText(content) {
    if (!Array.isArray(content)) return ''
    const parts = []
    for (const block of content) {
      if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim()
  }

  function truncate(str, max = 160) {
    if (!str) return ''
    return String(str).length > max ? String(str).slice(0, max) + '…' : str
  }

  // 工具名 → 阶段：检索类工具 = search，其余 = code
  function phaseOfToolName(name) {
    const n = String(name || '').toLowerCase()
    if (/web|search|fetch|grep|glob|find|read|ls$|^ls|tree|locate/.test(n)) return 'search'
    return 'code'
  }

  // 会话标题：官方标题服务，取不到回退首条用户输入（firstPrompt）
  async function getSessionTitle(sessionId, sessionQuery) {
    try {
      if (!sessionQuery) return ''
      if (typeof sessionQuery.readTitle === 'function') {
        const snap = await sessionQuery.readTitle(sessionId)
        if (snap && snap.title) return snap.title
      }
      if (typeof sessionQuery.readSession === 'function') {
        const snap = await sessionQuery.readSession(sessionId)
        if (snap && snap.header && snap.header.title) return snap.header.title
      }
    } catch { /* 标题取不到就用 firstPrompt 兜底 */ }
    return ''
  }

  let lastWorkspaceRefresh = 0
  let refreshWorkspacesFn = null

  function openSnapshotItems() {
    return [...activeSessions.entries()].map(([sessionId, x]) => ({
      sessionId, title: x.title || truncate(x.firstPrompt, 60) || '', startTime: x.startTime,
      lastActivityAt: x.lastActivityAt, steps: x.steps, turns: x.turns, toolCalls: x.toolCalls,
      isSubagent: x.isSubagent === true,
    }))
  }

  function notifySubagentsEnabled() {
    try { return readConfig(ctx).notifySubagents === true } catch { return false }
  }

  function addActiveSession(sid, sessionQuery, extra = {}) {
    if (activeSessions.has(sid)) return activeSessions.get(sid)
    // 项目映射可能在插件启动时尚未就绪（或会话稍后才变为 live）：会话开始时补拉一次，节流 10s
    if (!workspaceBySession.has(sid) && typeof refreshWorkspacesFn === 'function' && Date.now() - lastWorkspaceRefresh > 10000) {
      lastWorkspaceRefresh = Date.now()
      try { refreshWorkspacesFn() } catch { /* ignore */ }
    }
    const record = {
      isSubagent: extra.isSubagent === true || subagentBySession.get(sid) === true,
      startTime: Date.now(),
      title: '',
      turns: 0, // 会话全局轮次序号（旧口径，仅兼容保留）
      runTurns: 0, // 本次运行跨过的轮次数（新口径）
      seenTurns: new Set(),
      steps: 0,
      toolCalls: 0,
      models: new Set(),
      provider: '',
      endReason: '',
      errorMessage: '',
      firstPrompt: '',
      workspace: workspaceBySession.get(sid) || '',
      replyPreview: '',
      // 工具等待用户确认（dsh 会话流 approval/asked）：浏览器侧据此弹"需确认"通知
      approvals: new Map(), // approvalId -> { toolName, reason, askedAt }
      questions: new Map(), // ask_user_question 等待用户选择：qid -> { askedAt, ... }
      approvalLog: [], // 已决审批：{ id, toolName, askedAt, decidedAt, waitMs }
      questionLog: [], // 已决提问：{ id, askedAt, resolvedAt, waitMs }
      questionCount: 0,
      questionWaitMs: 0,
      questionPendingWaitMs: 0,
      phase: 'think',
      phaseAt: Date.now(),
      lastActivityAt: Date.now(),
      ...extra,
    }
    activeSessions.set(sid, record)
    try { ledger.saveOpen(openSnapshotItems(), Date.now(), true) } catch { /* ignore */ }
    getSessionTitle(sid, sessionQuery).then((title) => {
      const s = activeSessions.get(sid)
      if (s) s.title = title
    })
    return record
  }

  // 任务结束：归档 + 通知订阅者（浏览器侧通知由消费方决定怎么用）
  function finishSession(sid) {
    const session = activeSessions.get(sid)
    if (!session) return
    activeSessions.delete(sid)
    const endTime = Date.now()
    const isSubagent = session.isSubagent === true || subagentBySession.get(sid) === true
    if (isSubagent && !notifySubagentsEnabled()) {
      // 运行期间用户关掉了子代理提醒：静默收尾，不写账本、不再触发提醒，只撤回等待卡
      for (const aid of session.approvals.keys()) emitWaitResolved({ sessionId: sid, kind: 'confirm', id: aid })
      for (const qid of session.questions.keys()) emitWaitResolved({ sessionId: sid, kind: 'ask', id: qid })
      try { ledger.saveOpen(openSnapshotItems(), endTime, true) } catch { /* ignore */ }
      return
    }
    const duration = endTime - session.startTime
    // 收尾时还挂着的等待也要计入：否则“等了一小时没人点，最后关掉”会被记成纯运行时间
    const pendingApprovalWaitMs = [...session.approvals.values()].reduce((sum, a) => sum + Math.max(0, endTime - (Number(a.askedAt) || endTime)), 0)
    const pendingQuestionWaitMs = [...session.questions.values()].reduce((sum, q) => sum + Math.max(0, endTime - (Number(q.askedAt) || endTime)), 0) + (Number(session.questionPendingWaitMs) || 0)
    const record = {
      sessionId: sid,
      title: session.title || truncate(session.firstPrompt, 60) || '',
      duration,
      turns: session.turns,
      runTurns: session.runTurns || session.seenTurns.size || 0,
      steps: session.steps,
      toolCalls: session.toolCalls,
      models: [...session.models],
      provider: session.provider,
      endReason: session.endReason,
      errorMessage: session.errorMessage,
      errorCategory: classifyError(session.endReason, session.errorMessage),
      // 助手正文不下发：浏览器侧零引用，留着等于每次轮询都把原文发一遍
      approvals: session.approvalLog.slice(),
      approvalCount: session.approvalLog.length,
      approvalWaitMs: session.approvalLog.reduce((sum, a) => sum + (Number(a.waitMs) || 0), 0),
      pendingApprovalWaitMs,
      questions: session.questionLog.slice(),
      questionCount: session.questionCount,
      questionWaitMs: session.questionWaitMs,
      questionPendingWaitMs: pendingQuestionWaitMs,
      workspace: session.workspace || workspaceBySession.get(sid) || '',
      replyPreview: session.replyPreview || '',
      isSubagent,
      startTime: session.startTime,
      endTime,
    }
    // 收尾时仍挂着的等待全部视为已失效，通知收件箱据此自动确认
    for (const aid of session.approvals.keys()) emitWaitResolved({ sessionId: sid, kind: 'confirm', id: aid })
    for (const qid of session.questions.keys()) emitWaitResolved({ sessionId: sid, kind: 'ask', id: qid })
    // 落盘优先：先写账本再广播，浏览器刷新/重启也能看到这条
    const saved = ledger.append(record)
    // 收尾立即强制刷新 open.json，避免已完成会话被下一次重启误判为 interrupted
    try { ledger.saveOpen(openSnapshotItems(), endTime, true) } catch { /* ignore */ }
    completedSessions.unshift(saved)
    if (completedSessions.length > MAX_COMPLETED) completedSessions.pop()
    for (const fn of finishListeners) {
      try { fn(record) } catch (e) {
        console.error('[dsh-task-capsule] task-track finish listener error:', e && e.message)
      }
    }
  }

  function emitWait(payload) {
    for (const fn of waitListeners) {
      try { fn(payload) } catch (e) { console.error('[dsh-task-capsule] task-track wait listener error:', e && e.message) }
    }
  }

  function emitWaitResolved(payload) {
    for (const fn of waitResolvedListeners) {
      try { fn(payload) } catch (e) { console.error('[dsh-task-capsule] task-track wait-resolved listener error:', e && e.message) }
    }
  }

  function handleSessionEvent(sessionQuery, session, event) {
    const sid = typeof session === 'object' && session ? (session.id || '') : String(session || '')
    if (!sid || !event || !event.type) return
    if (isSubagentSession(session)) subagentBySession.set(sid, true)
    // 子代理提醒默认关闭：未开启时完全不跟踪子代理会话（不占胶囊、不写账本、不弹提醒）
    if (subagentBySession.get(sid) === true && !activeSessions.has(sid) && !notifySubagentsEnabled()) return

    if (event.type === 'step/start') {
      const s = addActiveSession(sid, sessionQuery, { startTime: event.time || Date.now() })
      s.steps++
      s.phase = 'think' // 新步骤：模型正在推理下一步
      s.phaseAt = event.time || Date.now()
      s.lastActivityAt = s.phaseAt
      if (event.data && event.data.turn !== undefined) {
        // turns 是会话全局轮次序号（旧口径）；runTurns 只数本次运行跨过的轮次
        s.turns = Math.max(s.turns, num(event.data.turn) + 1)
        s.seenTurns.add(num(event.data.turn))
        s.runTurns = s.seenTurns.size
      }
      return
    }
    const s = activeSessions.get(sid)
    if (!s) return
    const now = event.time || Date.now()
    // 流级阶段：chunk 高频到达（每 token 一条），只做最廉价的阶段切换
    if (event.type === 'assistant/chunk') {
      const chunk = event.data && event.data.chunk
      const ctype = chunk && chunk.type
      if (ctype === 'reasoning-delta') {
        s.phase = 'think'
        s.phaseAt = now
      } else if (ctype === 'text-delta') {
        s.phase = 'write'
        s.phaseAt = now
      }
      s.lastActivityAt = now
      return
    }
    if (event.type === 'turn/end' && s.questions.size > 0) {
      // 回合都结束了还挂着的提问必是残留；残留等待也要记账，不能静默清掉
      for (const [qid, q] of s.questions.entries()) {
        s.questionPendingWaitMs += Math.max(0, now - (Number(q.askedAt) || now))
        emitWaitResolved({ sessionId: sid, kind: 'ask', id: qid })
      }
      s.questions.clear()
    }
    if (event.type === 'turn/end' && event.data && event.data.reason) {
      const reason = event.data.reason
      // 只有明确的 kind 才采信：空 kind 曾被兜成 completed，等于把未知当成功
      s.endReason = (typeof reason.kind === 'string' && reason.kind) ? reason.kind : 'unknown'
      if (reason.kind === 'error' && reason.error) {
        const msg = (reason.error && (reason.error.message || reason.error.code)) || ''
        s.errorMessage = typeof msg === 'string' ? msg : String(msg)
      }
    } else if (event.type === 'approval/asked' && event.data) {
      // 工具等待用户确认/批准：挂在会话记录上，/status 下发给浏览器弹"需确认"通知
      const id = typeof event.data.id === 'string' ? event.data.id : ''
      if (id) {
        s.approvals.set(id, {
          toolName: typeof event.data.toolName === 'string' ? event.data.toolName : '',
          reason: typeof event.data.reason === 'string' ? truncate(event.data.reason, 200) : '',
          askedAt: event.time || Date.now(),
        })
        emitWait({
          id,
          sessionId: sid,
          title: s.title || truncate(s.firstPrompt, 60) || '',
          kind: 'confirm',
          toolName: typeof event.data.toolName === 'string' ? event.data.toolName : '',
          reason: typeof event.data.reason === 'string' ? truncate(event.data.reason, 120) : '',
        })
      }
      s.lastActivityAt = now
    } else if (event.type === 'approval/decided' && event.data) {
      const aid = typeof event.data.id === 'string' ? event.data.id : ''
      const pend = s.approvals.get(aid)
      if (pend) {
        // 审批等待时长：原生不记这个账，只有持续记录才拿得到
        pend.decidedAt = now
        pend.waitMs = Math.max(0, now - (pend.askedAt || now))
        s.approvalLog.push({ id: aid, toolName: pend.toolName, askedAt: pend.askedAt, decidedAt: pend.decidedAt, waitMs: pend.waitMs })
        if (s.approvalLog.length > 20) s.approvalLog.shift()
      }
      s.approvals.delete(aid)
      if (pend) emitWaitResolved({ sessionId: sid, kind: 'confirm', id: aid })
    } else if (event.type === 'tool/call') {
      s.toolCalls++
      s.phase = phaseOfToolName(event.data && event.data.name)
      s.phaseAt = now
      // 选项选择会停住整个回合等你拍板：与审批一样属于"有东西等你"，只是入口不同。
      // 载荷事实（issue #1 贡献者实测）：id 字段叫 callId；arguments 是 JSON 字符串，
      // 形如 {questions:[{header, question, options:[]}]}。解析失败只影响摘要，不影响等待态判定。
      const d = event.data || {}
      if (String(d.name || '').toLowerCase() === 'ask_user_question') {
        if (!(typeof d.callId === 'string' && d.callId)) return // 没有 callId 就对不上 tool/result，不记
        const qid = d.callId
        let info = { count: 0, header: '', text: '', optionCount: 0 }
        try {
          const parsed = typeof d.arguments === 'string' ? JSON.parse(d.arguments) : (d.arguments || null)
          const list = parsed && Array.isArray(parsed.questions) ? parsed.questions : []
          const first = list.length > 0 ? list[0] : null
          info = {
            count: list.length,
            header: first && typeof first.header === 'string' ? truncate(first.header, 60) : '',
            text: first && typeof first.question === 'string' ? truncate(first.question, 200) : '',
            optionCount: first && Array.isArray(first.options) ? first.options.length : 0,
          }
        } catch { /* arguments 不是合法 JSON：仍然记等待，只是摘要为空 */ }
        s.questions.set(qid, {
          askedAt: now,
          count: info.count,
          header: info.header,
          text: info.text,
          optionCount: info.optionCount,
        })
        s.questionCount++
        emitWait({
          id: qid,
          sessionId: sid,
          title: s.title || truncate(s.firstPrompt, 60) || '',
          kind: 'ask',
          text: [info.header, info.text].filter(Boolean).join(' · '),
        })
      }
    } else if (event.type === 'tool/result' && event.data) {
      // 载荷是嵌套的：data.message.source.callId（宿主 appendToolResult 里构造），顶层没有 id
      const src = (event.data.message && event.data.message.source) || {}
      const rid = (typeof src.callId === 'string' && src.callId)
        || (typeof event.data.callId === 'string' && event.data.callId)
        || ''
      if (rid) {
        const q = s.questions.get(rid)
        if (q) {
          const waitMs = Math.max(0, now - (Number(q.askedAt) || now))
          s.questionWaitMs += waitMs
          s.questionLog.push({ id: rid, askedAt: q.askedAt, resolvedAt: now, waitMs })
          if (s.questionLog.length > 20) s.questionLog.shift()
          s.questions.delete(rid)
          emitWaitResolved({ sessionId: sid, kind: 'ask', id: rid })
        }
      }
    } else if (event.type === 'user/message') {
      if (!s.firstPrompt && event.data && event.data.content) {
        const text = extractText(event.data.content)
        if (text) s.firstPrompt = text
      }
    } else if (event.type === 'request/context' && event.data) {
      if (event.data.provider) s.provider = event.data.provider
      if (event.data.model) s.models.add(event.data.model)
    } else if (event.type === 'request/header' && event.data && event.data.header && event.data.header.config) {
      const c = event.data.header.config
      if (c.provider) s.provider = c.provider
      if (c.model) s.models.add(c.model)
    }
    if (event.type !== 'request/header' && event.type !== 'request/context') s.lastActivityAt = now
  }

  function handleAgentStatus(sessionQuery, agent, status) {
    const sid = agent && agent.id ? String(agent.id) : ''
    if (!sid) return
    if (agent && isSubagentSession(agent.session)) subagentBySession.set(sid, true)
    if (subagentBySession.get(sid) === true && !activeSessions.has(sid) && !notifySubagentsEnabled()) return
    if (status === 'running') {
      const record = addActiveSession(sid, sessionQuery)
      if (agent.options) {
        if (agent.options.model) record.models.add(agent.options.model)
        if (agent.options.provider) record.provider = agent.options.provider
      }
    } else if (status === 'idle') {
      // 异常路径收尾时没有 endReason：标 unknown，避免被客户端当成成功
      const rec = activeSessions.get(sid)
      if (rec && !rec.endReason) rec.endReason = 'unknown'
      finishSession(sid)
    }
  }

  // 不能在 setup 时软获取 sessionQuery（可能早于服务激活），用 inject 等就绪
  disposers.push(ctx.inject(['sessionQuery'], (sqCtx) => {
    const sessionQuery = sqCtx.sessionQuery
    // 工作区元数据：listSessions 轻量返回 header.cwd；只做内存映射，用于项目筛选/回填旧记录
    const refreshWorkspaces = () => {
      try {
        if (!sessionQuery || typeof sessionQuery.listSessions !== 'function') return
        Promise.resolve(sessionQuery.listSessions()).then((list) => {
          if (!Array.isArray(list)) return
          for (const rec of list) {
            const h = rec && rec.header
            if (h && h.id) {
              const id = String(h.id)
              workspaceBySession.set(id, typeof h.cwd === 'string' ? h.cwd : '')
              if (h.origin === 'subagent' || (rec && rec.origin === 'subagent')) subagentBySession.set(id, true)
            }
          }
        }).catch(() => {})
      } catch { /* 旧版没有 listSessions：项目字段留空 */ }
    }
    refreshWorkspacesFn = refreshWorkspaces
    refreshWorkspaces()
    const wsTimer = setInterval(refreshWorkspaces, 60000)
    if (typeof wsTimer.unref === 'function') wsTimer.unref()
    disposers.push(() => clearInterval(wsTimer))
    disposers.push(sqCtx.on(EVENTS.sessionEvent, (session, event) => {
      try {
        handleSessionEvent(sessionQuery, session, event)
      } catch (err) {
        console.error('[dsh-task-capsule] task-track handle event error', err)
      }
    }))
    disposers.push(sqCtx.on(EVENTS.agentStatus, (payload) => {
      try {
        handleAgentStatus(sessionQuery, payload && payload.agent, payload && payload.status)
      } catch (err) {
        console.error('[dsh-task-capsule] task-track handle agent/status error', err)
      }
    }))
    // agent 销毁兜底归档（会话直接关闭时也产出完成记录）
    disposers.push(sqCtx.on(EVENTS.agentDisposed, (payload) => {
      try {
        const sid = payload && payload.agent && payload.agent.id ? String(payload.agent.id) : ''
        if (sid) {
          // 会话被直接关闭：显式标 disposed，不让空 endReason 冒充完成
          const rec = activeSessions.get(sid)
          if (rec && !rec.endReason) rec.endReason = 'disposed'
          finishSession(sid)
        }
      } catch (err) {
        console.error('[dsh-task-capsule] task-track handle agent/disposed error', err)
      }
    }))
  }))

  function enrichRecords() {
    const showSubagents = notifySubagentsEnabled()
    return ledger.records().filter((r) => showSubagents || r.isSubagent !== true).map((r) => {
      const ws = r.workspace || workspaceBySession.get(r.sessionId) || ''
      return ws === r.workspace ? r : Object.assign({}, r, { workspace: ws })
    })
  }

  function filterLedgerRecords(records, since, until, opts) {
    const q = typeof opts.query === 'string' ? opts.query.trim().toLowerCase() : ''
    const onlyFail = opts.onlyFail === true
    const model = typeof opts.model === 'string' ? opts.model.trim().toLowerCase() : ''
    const workspace = typeof opts.workspace === 'string' ? opts.workspace.trim() : ''
    return records.filter((r) => {
      if (workspace) {
        if (workspace === '__none__') { if (r.workspace) return false }
        else if ((r.workspace || '') !== workspace) return false
      }
      const end = r.endTime || 0
      if (end < since || end >= until) return false
      if (onlyFail) {
        const cut = r.endReason === 'interrupted' || r.endReason === 'disposed' || r.recovered === true
        if (cut || r.endReason === 'completed') return false
      }
      if (model) {
        const ms = Array.isArray(r.models) ? r.models.join(' ').toLowerCase() : ''
        if (!ms.includes(model)) return false
      }
      if (q) {
        const hay = [r.title, r.sessionId, r.errorMessage, r.workspace || '', Array.isArray(r.models) ? r.models.join(' ') : ''].join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }

  return {
    /** 当前快照（活跃任务 + 最近完成），供 /status 路由下发。 */
    snapshot(now) {
      const at = typeof now === 'number' ? now : Date.now()
      let cfg = null
      try { cfg = readConfig(ctx) } catch { cfg = null }
      const showSubagents = !!(cfg && cfg.notifySubagents === true)
      const active = []
      for (const [sid, s] of activeSessions) {
        if (s.isSubagent === true && !showSubagents) continue
        active.push({
          sessionId: sid,
          title: s.title || truncate(s.firstPrompt, 60) || '',
          startTime: s.startTime,
          elapsed: at - s.startTime,
          turns: s.turns,
          steps: s.steps,
          toolCalls: s.toolCalls,
          models: [...s.models],
          provider: s.provider,
          phase: s.phase,
          phaseAt: s.phaseAt,
          lastActivityAt: s.lastActivityAt,
          isSubagent: s.isSubagent === true,
          approvals: [...s.approvals.entries()].map(([id, v]) => ({ id, ...v })),
          questions: [...s.questions.entries()].map(([id, v]) => ({ id, ...v })),
        })
      }
      // 最近完成以落盘账本为准（重启后仍在），内存数组只做加速
      const allStored = ledger.records()
      const stored = (allStored.length > 0 ? allStored : completedSessions)
        .filter((r) => (showSubagents || r.isSubagent !== true) && !isAutomatedSession(r))
      const recent = stored.slice(0, 20)
      const baseStats = ledger.stats()
      const unreadState = ledger.unreadState(stored)
      const stats = Object.assign({}, baseStats, { unread: unreadState.unread, unreadSessionIds: unreadState.unreadSessionIds })
      const unreadIds = new Set(unreadState.unreadSessionIds)
      const recentSessions = summarizeSessions(stored, at, true).slice(0, 20).map((s) => Object.assign({}, s, { unread: unreadIds.has(s.sessionId) }))
      // 运行中快照顺手落盘（内部 5s 节流），崩溃后靠它恢复
      ledger.saveOpen(active, at)
      return { now: at, active, recent, recentSessions, stats }
    },
    /** 任务结束订阅（返回退订函数）；异常不会打断其他订阅者。 */
    onFinish(fn) {
      if (typeof fn !== 'function') return () => {}
      finishListeners.add(fn)
      return () => { finishListeners.delete(fn) }
    },
    /** 等待用户操作订阅（审批/选项出现时）。 */
    onWait(fn) {
      if (typeof fn !== 'function') return () => {}
      waitListeners.add(fn)
      return () => { waitListeners.delete(fn) }
    },
    /** 等待已解决（批准/选项被回答、回合结束或任务收尾）。 */
    onWaitResolved(fn) {
      if (typeof fn !== 'function') return () => {}
      waitResolvedListeners.add(fn)
      return () => { waitResolvedListeners.delete(fn) }
    },
    /** 账本区间查询：账本面板与对账都走这里，只读。 */
    ledgerQuery(opts) {
      const o = opts || {}
      const since = Number(o.since) || 0
      const until = Number(o.until) || (Date.now() + 1)
      const limit = Math.max(1, Math.min(100, Number(o.limit) || 10))
      const offset = Math.max(0, Number(o.offset) || 0)
      const allRecords = enrichRecords()
      const timeScoped = allRecords.filter((r) => (r.endTime || 0) >= since && (r.endTime || 0) < until)
      const workspaces = [...new Set(timeScoped.map((r) => r.workspace || '').filter(Boolean))].sort()
      const all = filterLedgerRecords(allRecords, since, until, o)
      return {
        since, until, offset, limit,
        total: all.length,
        records: all.slice(offset, offset + limit),
        summary: summarizeRecords(all),
        workspaces,
      }
    },
    /** 区间导出：一次拉全量（当前代 + 两代轮转），支持与 query 相同的筛选。 */
    ledgerExport(opts) {
      const o = opts || {}
      const since = Number(o.since) || 0
      const until = Number(o.until) || (Date.now() + 1)
      const records = filterLedgerRecords(enrichRecords(), since, until, o)
      return { since, until, count: records.length, records, summary: summarizeRecords(records) }
    },
    /** 标记已读（浏览器展开下拉时调用）。 */
    markRead(at) {
      return ledger.markRead(at)
    },
    /** 只标记单个会话已读（点开某个任务时调用）。 */
    markSessionRead(sessionId, at) {
      return ledger.markSessionRead(sessionId, at)
    },
    /** 账本磁盘路径与统计（设置页/排障用）。 */
    ledgerInfo() {
      return { paths: ledger.paths, stats: ledger.stats() }
    },
    /** 退订会话事件（插件卸载时调用）。 */
    dispose() {
      finishListeners.clear()
      waitListeners.clear()
      waitResolvedListeners.clear()
      activeSessions.clear()
      completedSessions.length = 0
      while (disposers.length > 0) {
        const fn = disposers.pop()
        try { if (typeof fn === 'function') fn() } catch { /* 退订失败不影响卸载 */ }
      }
    },
  }
}
