// dsh-workframe-guard v1
// 三个事件分支：tools/pre-execute（prepend）、tools/post-execute、session/event。
// 设计口径：批大小只认 assistant/message 同步缓存；reserve 按字节偏移增量读。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const name = 'workframe-guard';
export const inject = ['tools'];

const DEFAULT_TOOL_NAMES = ['subagent', 'subagent_fork'];
const ERROR_NAME = 'WorkframeGateError';
const ERROR_CODE = 'WORKFRAME_OVERDECLARED';

function normalizeCap(raw) {
  let n = raw;
  if (typeof raw === 'string') n = raw.trim() === '' ? NaN : Number(raw);
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function appendLine(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(obj) + '\n', 'utf8');
  } catch {
    /* 记录失败不影响放行判定 */
  }
}

function str(value) {
  return typeof value === 'string' && value !== '' ? value : null;
}

function isSubagent(agent) {
  if (!agent || typeof agent !== 'object') return false;
  const options = agent.options && typeof agent.options === 'object' ? agent.options : {};
  const origin =
    str(agent.origin) ??
    str(options.origin) ??
    str(agent.session?.header?.origin) ??
    str(agent.session?.origin) ??
    str(agent.meta?.origin);
  const d1 = Number(options.delegationDepth ?? agent.delegationDepth ?? 0) || 0;
  const d2 = Number(options.subagentDepth ?? agent.subagentDepth ?? 0) || 0;
  return origin === 'subagent' || Math.max(d1, d2) > 0;
}

function resolveSessionId(exec) {
  const agent = exec?.agent;
  const candidates = [
    agent?.session?.header?.id,
    agent?.session?.id,
    agent?.sessionId,
    agent?.id,
    exec?.sessionId,
    exec?.session?.header?.id,
    exec?.session?.id,
    exec?.agent?.header?.id,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c !== '') return c;
  }
  return 'unknown';
}

function sessionIdOf(session, event) {
  const candidates = [
    session?.header?.id,
    session?.id,
    event?.sessionId,
    event?.session?.header?.id,
    event?.session?.id,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c !== '') return c;
  }
  return 'unknown';
}

function deny(reason) {
  return {
    kind: 'deny',
    reason,
    info: { name: ERROR_NAME, code: ERROR_CODE },
  };
}

export function apply(ctx, config = {}) {
  const cfg = config && typeof config === 'object' ? config : {};
  const toolNames = new Set(
    Array.isArray(cfg.toolNames) && cfg.toolNames.length > 0
      ? cfg.toolNames.filter((x) => typeof x === 'string' && x !== '')
      : DEFAULT_TOOL_NAMES,
  );
  const stateDir =
    str(cfg.stateDir) ||
    str(process.env.WORKFRAME_STATE_DIR) ||
    path.join(os.homedir(), '.dsh', 'workframe');
  const reservePath = path.join(stateDir, 'reserve.jsonl');
  const consumedPath = path.join(stateDir, 'consumed.jsonl');
  const auditPath = path.join(stateDir, 'audit.jsonl');
  const warnPath = path.join(stateDir, 'warnings.jsonl');
  const turnEndPath = path.join(stateDir, 'turn-end.jsonl');
  const countsPath = path.join(stateDir, 'turn-end-counts.json');
  const hostParamsPath = path.join(stateDir, 'host-params.json');

  // ---- 每批状态（一次 apply 一份闭包） ----
  const latestBySession = new Map();
  const batchState = new Map();
  const consumedIds = new Set();
  let consumedLoaded = false;
  let turnEndCounts = {};

  function loadConsumed() {
    if (consumedLoaded) return;
    consumedLoaded = true;
    let text;
    try {
      text = fs.readFileSync(consumedPath, 'utf8');
    } catch {
      return;
    }
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line);
        if (rec && typeof rec.reserveId === 'string') consumedIds.add(rec.reserveId);
      } catch {
        /* 坏行跳过，不阻断 */
      }
    }
  }

  // ---- reserve.jsonl 增量读取：只处理到最后一个完整 \n ----
  const reserveState = { offset: 0, tail: Buffer.alloc(0), records: [], bad: 0 };

  function parseReserveChunk(complete) {
    const lines = complete.toString('utf8').split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        reserveState.bad += 1;
        continue;
      }
      if (!rec || typeof rec !== 'object') {
        reserveState.bad += 1;
        continue;
      }
      if (typeof rec.reserveId !== 'string' || rec.reserveId === '') {
        rec.reserveId = 'auto-' + reserveState.records.length;
      }
      reserveState.records.push(rec);
    }
  }

  function readNewReserves() {
    let stat;
    try {
      stat = fs.statSync(reservePath);
    } catch {
      return;
    }
    if (stat.size < reserveState.offset) {
      reserveState.offset = 0;
      reserveState.tail = Buffer.alloc(0);
      reserveState.records = [];
    }
    if (stat.size === reserveState.offset) return;
    const len = stat.size - reserveState.offset;
    let fd;
    let buf;
    try {
      fd = fs.openSync(reservePath, 'r');
      buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, reserveState.offset);
    } catch {
      return;
    } finally {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch {
          /* ignore */
        }
      }
    }
    reserveState.offset += buf.length;
    const data = Buffer.concat([reserveState.tail, buf]);
    const lastNl = data.lastIndexOf(0x0a);
    if (lastNl === -1) {
      reserveState.tail = data;
      return;
    }
    parseReserveChunk(data.subarray(0, lastNl + 1));
    reserveState.tail = data.subarray(lastNl + 1);
  }

  function findReserve(sessionId) {
    readNewReserves();
    loadConsumed();
    const now = Date.now();
    for (const rec of reserveState.records) {
      const sid = rec.session ?? rec.sessionId;
      if (sid !== sessionId) continue;
      if (consumedIds.has(rec.reserveId)) continue;
      if (rec.expiresAt !== undefined && rec.expiresAt !== null) {
        const exp = Number(rec.expiresAt);
        if (Number.isFinite(exp) && exp <= now) continue;
      }
      return rec;
    }
    return null;
  }

  function getCap() {
    if (Object.prototype.hasOwnProperty.call(cfg, 'cap')) return normalizeCap(cfg.cap);
    const params = readJson(hostParamsPath);
    if (params && typeof params === 'object') return normalizeCap(params.cap);
    return 0;
  }

  function audit(rec) {
    appendLine(auditPath, rec);
  }

  async function preExecute(...args) {
    const next = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;
    const exec = args[0] && typeof args[0] === 'object' ? args[0] : null;
    if (!exec) return next ? next() : undefined;
    const toolName = exec.name ?? exec.toolName;
    // 只拦 toolNames 里的派单工具；主控包内 read/write/edit/shell 一律直通。
    if (!toolNames.has(toolName)) return next ? next() : undefined;
    const agent = exec.agent;
    // D4 第 1 步：没有 agent 的调用放行，且不记派单账。
    if (!agent) return next ? next() : undefined;

    const sessionId = resolveSessionId(exec);
    const cached = latestBySession.get(sessionId);
    const batchKey = cached
      ? cached.batchKey
      : sessionId + ':' + (exec.turn ?? '?') + ':' + (exec.step ?? '?');

    let state = batchState.get(batchKey);
    if (!state) {
      let decision;
      if (isSubagent(agent)) {
        decision = deny('子代理会话不得再派单：v1 只认主控直发工具。');
      } else if (exec.parent !== undefined) {
        decision = deny('PTC 内层调用带 parent，禁止内层派单；请改走直发工具。');
      } else if (!cached) {
        decision = deny('未观测到本批 assistant/message 的 tool-call 计数，不能证明 n<=declared。');
      } else {
        const n = cached.blockCount;
        // D4②/DEV-05：只认 assistant/message 同步段绑定的 reserve，本处不再读盘捞新记录。
        const declared = cached.boundDeclared;
        const cap = getCap();
        if (n > declared) {
          decision = deny('本批派单 n=' + n + ' 超过 reserve 声明 declared=' + declared + '。');
        } else if (declared > cap) {
          decision = deny('reserve 声明 declared=' + declared + ' 超过 cap=' + cap + '。');
        } else {
          decision = { kind: 'allow' };
          const boundId = cached.boundReserveId;
          if (boundId !== null && boundId !== undefined) {
            consumedIds.add(boundId);
            appendLine(consumedPath, { reserveId: boundId, batchKey });
          }
        }
      }
      state = { decision };
      batchState.set(batchKey, state);
    }
    audit({
      event: 'pre-execute',
      batchKey,
      sessionId,
      name: typeof toolName === 'string' ? toolName : null,
      callId: exec.callId ?? null,
      decision: state.decision.kind,
      code: state.decision.kind === 'deny' ? ERROR_CODE : null,
    });
    if (state.decision.kind === 'deny') {
      return {
        kind: 'deny',
        reason: state.decision.reason,
        info: { name: ERROR_NAME, code: ERROR_CODE },
      };
    }
    return next ? next() : undefined;
  }

  async function postExecute(...args) {
    const next = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;
    const decision = next ? await next() : undefined;
    try {
      const kind = decision && typeof decision === 'object' ? decision.kind : null;
      if (kind && kind !== 'allow') {
        appendLine(warnPath, { event: 'post-execute-warning', kind });
      }
    } catch {
      /* 告警记录失败不改写下游决定 */
    }
    return decision;
  }

  function onAssistantMessage(session, event) {
    const sid = sessionIdOf(session, event);
    const data = event?.data && typeof event.data === 'object' ? event.data : {};
    const message = data.message && typeof data.message === 'object' ? data.message : data;
    const content = Array.isArray(message.content)
      ? message.content
      : Array.isArray(data.content)
        ? data.content
        : [];
    const names = [];
    for (const block of content) {
      if (block && block.type === 'tool-call' && typeof block.name === 'string') names.push(block.name);
    }
    const dispatch = names.filter((n) => toolNames.has(n));
    const turn = data.turn ?? message.turn ?? event.turn ?? 0;
    const step = data.step ?? message.step ?? event.step ?? 0;
    const batchKey = sid + ':' + turn + ':' + step;
    const signature =
      String(message.id ?? data.id ?? '') + '|' + names.join(',');
    // 同一 turn/step 再次出现（例如测试复用桩）按新批处理。
    batchState.delete(batchKey);
    // 同步段（首个 await 前）绑定本批可用的最早未消费未过期 reserve；
    // 之后的 pre-execute 只判这份绑定值，同批预支/后补的 reserve 不会改写本批判定。
    const bound = findReserve(sid);
    latestBySession.set(sid, {
      batchKey,
      turn,
      step,
      blockCount: dispatch.length,
      names: dispatch,
      signature,
      boundReserveId: bound ? bound.reserveId : null,
      boundDeclared: bound ? normalizeCap(bound.declared) : 0,
    });
  }

  function onTurnEnd(session, event) {
    const data = event?.data && typeof event.data === 'object' ? event.data : {};
    const rawReason = data.reason ?? event?.reason ?? {};
    const reasonKind =
      typeof rawReason === 'string' ? rawReason : String(rawReason?.kind ?? 'unknown');
    appendLine(turnEndPath, {
      event: 'turn/end',
      sessionId: sessionIdOf(session, event),
      turn: data.turn ?? event?.turn ?? null,
      step: data.step ?? event?.step ?? null,
      reasonKind,
    });
    turnEndCounts[reasonKind] = (turnEndCounts[reasonKind] ?? 0) + 1;
    try {
      const sorted = {};
      for (const key of Object.keys(turnEndCounts).sort()) sorted[key] = turnEndCounts[key];
      fs.mkdirSync(stateDir, { recursive: true });
      fs.writeFileSync(countsPath, JSON.stringify(sorted) + '\n', 'utf8');
    } catch {
      /* 计数落盘失败不影响宿主事件 */
    }
  }

  // session/event 回调：真实签名 (session, event)，同步执行，不含 await。
  function sessionEvent(...args) {
    let session;
    let event;
    if (args.length >= 2 && args[1] && typeof args[1] === 'object' && typeof args[1].type === 'string') {
      session = args[0];
      event = args[1];
    } else if (args[0] && typeof args[0] === 'object' && typeof args[0].type === 'string') {
      event = args[0];
      session = args[1] ?? event.session;
    } else {
      session = args[0];
      event = args[1];
    }
    if (!event || typeof event !== 'object') return;
    try {
      if (event.type === 'assistant/message') onAssistantMessage(session, event);
      else if (event.type === 'turn/end') onTurnEnd(session, event);
    } catch {
      /* 钩子回调兜底：不抛给宿主 */
    }
  }

  ctx.on('tools/pre-execute', preExecute, { prepend: true });
  ctx.on('tools/post-execute', postExecute);
  ctx.on('session/event', sessionEvent);

  return { stateDir, toolNames: [...toolNames] };
}

export default { name, inject, apply };
