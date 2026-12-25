#!/usr/bin/env node
// dsh-workframe 自测：表 1 脚本子进程、表 2 钩子模拟、表 3 宿主证据判读。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PKG = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SCRIPTS = path.join(PKG, 'scripts');
const FIXTURES = path.join(PKG, 'tests', 'fixtures');
const rawArgs = process.argv.slice(2);
let MODE = 'script';
let EVIDENCE = '';
for (let i = 0; i < rawArgs.length; i++) {
  const a = rawArgs[i];
  if (a === '--mode') MODE = rawArgs[++i];
  else if (a.startsWith('--mode=')) MODE = a.slice('--mode='.length);
  else if (a === '--evidence') EVIDENCE = rawArgs[++i];
  else if (a.startsWith('--evidence=')) EVIDENCE = a.slice('--evidence='.length);
}
if (MODE !== 'script' && MODE !== 'host') {
  process.stderr.write('bad --mode\n');
  process.exit(2);
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-workframe-test-'));

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data, 'utf8');
}

function run(script, args) {
  const res = spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

function tryJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function need(cond, code) {
  if (!cond) {
    const err = new Error(code);
    err.code = code;
    throw err;
  }
}

async function attempt(fn) {
  try {
    await fn();
    return { ok: true, code: '' };
  } catch (e) {
    return { ok: false, code: e && e.code ? String(e.code) : 'exception' };
  }
}

function readLines(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() !== '');
}

function countLines(file) {
  return readLines(file).length;
}

function jsonLines(file) {
  return readLines(file).map((l) => JSON.parse(l));
}

// ---------- 表 1：八个脚本子进程自测 ----------

async function tDoctor() {
  const state = path.join(tempRoot, 'doctor-state');
  const profile = path.join(tempRoot, 'doctor-profile-none');
  const r = run('doctor.js', ['--state', state, '--profile', profile]);
  need(r.status === 0, 'exit');
  const j = tryJson(r.stdout);
  need(j, 'json');
  need(j.verdict === '未验', 'verdict');
  const ids = j.checks.map((c) => c.id);
  need(ids.includes('rate-limit') && ids.includes('concurrency'), 'checks');
  need(j.checks.every((c) => c.status === '未验'), 'status');
  need(j.cap && j.cap.effective === 0, 'cap');
  const keys = [
    'WORKFRAME_OVERDECLARED',
    'ACTIVATION_LIMIT_REACHED',
    'DEPTH_EXCEEDED',
    'TOOL_BUDGET_EXCEEDED',
    'PROMPT_BUDGET_EXCEEDED',
    'RATE_LIMIT',
  ];
  need(keys.every((k) => typeof j.attribution[k] === 'string' && j.attribution[k].length > 0), 'attribution');
  need(j.budgetGuard && j.budgetGuard.sessionOutputLimitBytes === 61440, 'budgetGuard');
  need(
    Array.isArray(j.budgetGuard.rescueTools) &&
      ['write', 'edit', 'apply_patch'].every((t) => j.budgetGuard.rescueTools.includes(t)),
    'rescueTools',
  );
}

async function tLedger() {
  const root = path.join(tempRoot, 'ledger-root');
  const base = ['--root', root, '--session', 's1'];
  const app = (writer, ts, kind, extra) =>
    run('ledger.js', ['append', ...base, '--writer', writer, '--kind', kind, '--ts', String(ts), ...(extra || [])]);
  need(app('b', 10, 'start', ['--goal', 'g1', '--id', 'b1']).status === 0, 'append-b');
  need(app('a', 20, 'start', ['--goal', 'g1', '--id', 'a1']).status === 0, 'append-a');
  need(app('a', 30, 'fail', ['--goal', 'g1']).status === 0, 'append-fail');
  need(app('a', 40, 'retry', ['--goal', 'g1']).status === 0, 'append-retry');
  need(app('a', 50, 'cancel', ['--goal', 'g1']).status === 0, 'append-cancel');

  let r = run('ledger.js', ['report', ...base]);
  need(r.status === 0, 'report-exit');
  let j = tryJson(r.stdout);
  need(j && Array.isArray(j.goals) && j.goals.length === 1, 'report-json');
  const g = j.goals[0];
  need(g.goalKey === 'g1', 'goalKey');
  need(g.starts === 2, 'starts2');
  need(g.failed === 1 && g.retried === 1 && g.cancelled === 1, 'counts');

  r = run('ledger.js', ['merge', ...base]);
  need(r.status === 0, 'merge-exit');
  const merged = r.stdout.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l));
  need(merged.length === 5, 'merge-count');
  need(merged.map((x) => x.ts).join(',') === '10,20,30,40,50', 'merge-order');

  r = run('ledger.js', ['snapshot', ...base, '--writer', 'a']);
  need(r.status === 0, 'snapshot-exit');
  const snap = tryJson(r.stdout);
  need(snap && snap.offset === fs.statSync(path.join(root, 'ledger', 's1', 'events', 'a.jsonl')).size, 'offset');
  const snapFile = path.join(root, 'ledger', 's1', 'snapshots', 'a.json');
  const snapBefore = fs.readFileSync(snapFile, 'utf8');
  need(JSON.stringify(tryJson(snapBefore)) === JSON.stringify(snap), 'snap-same');

  fs.appendFileSync(path.join(root, 'ledger', 's1', 'events', 'a.jsonl'), '{"ts":60', 'utf8');
  r = run('ledger.js', ['snapshot', ...base, '--writer', 'a']);
  need(r.status !== 0, 'snapshot-incomplete');
  need(fs.readFileSync(snapFile, 'utf8') === snapBefore, 'snap-unchanged');
}

async function tPrecheck() {
  const state = path.join(tempRoot, 'precheck-state');
  fs.mkdirSync(state, { recursive: true });
  const paramsFile = path.join(state, 'host-params.json');
  const base = {
    allowMore: false,
    cap: 2,
    targetPath: path.join(state, 'target'),
    readPaths: [path.join(state, 'ref')],
    treeBytes: 100,
    budgetBytes: 1000,
  };
  write(paramsFile, JSON.stringify(base));
  const callArgs = (declared) => [
    '--state', state, '--params', paramsFile, '--session', 's1',
    '--declared', String(declared), '--now', '1000', '--ttl', '5000',
  ];
  let r = run('precheck.js', callArgs(1));
  need(r.status === 0, 'exit-pass');
  let j = tryJson(r.stdout);
  need(j && j.verdict === 'pass' && j.reserve && typeof j.reserve.reserveId === 'string', 'verdict');
  need(j.reserve.declared === 1 && j.reserve.expiresAt === 6000, 'reserve');
  const reserveFile = path.join(state, 'reserve.jsonl');
  need(countLines(reserveFile) === 1, 'reserve-lines');

  const cases = [
    { name: 'allowMore', patch: { allowMore: true }, declared: 1, code: 'allow-more-not-false' },
    { name: 'overcap', patch: {}, declared: 5, code: 'declared-over-cap' },
    { name: 'patheq', patch: { targetPath: base.readPaths[0] }, declared: 1, code: 'path-equal' },
    { name: 'budget', patch: { treeBytes: 2000 }, declared: 1, code: 'tree-budget-insufficient' },
    { name: 'nullcap', patch: { cap: null }, declared: 1, code: 'declared-over-cap' },
  ];
  for (const c of cases) {
    write(paramsFile, JSON.stringify({ ...base, ...c.patch }));
    const rr = run('precheck.js', callArgs(c.declared));
    need(rr.status === 1, 'exit-' + c.name);
    const jj = tryJson(rr.stdout);
    need(jj && Array.isArray(jj.fails), 'json-' + c.name);
    need(jj.fails.some((f) => f.code === c.code), 'code-' + c.name);
    need(countLines(reserveFile) === 1, 'lines-' + c.name);
  }
}

async function tHandoff() {
  const good = path.join(FIXTURES, 'handoff-good.md');
  let r = run('handoff-check.js', ['--file', good]);
  need(r.status === 0, 'exit-pass');
  let j = tryJson(r.stdout);
  need(j && j.verdict === 'pass' && j.fails.length === 0, 'verdict');
  const bad = path.join(FIXTURES, 'handoff-bad.md');
  r = run('handoff-check.js', ['--file', bad]);
  need(r.status === 1, 'exit-fail');
  j = tryJson(r.stdout);
  need(j && j.verdict === 'fail' && j.fails.includes('date'), 'fails');
}

async function tSelfcheck() {
  const dirty = '本轮' + '完' + '成' + '了。' + 'PA' + 'SS' + '。' + '全' + '过' + '。';
  let r = run('selfcheck.js', ['--text', dirty]);
  need(r.status === 0, 'exit0');
  let j = tryJson(r.stdout);
  need(j && j.verdict === 'warn' && j.warnings.length > 0, 'warn');
  need(j.warnings.some((w) => w.code === 'banned-word'), 'banned');
  need(j.warnings.some((w) => w.code === 'affirmative-claim'), 'claim');
  const clean = '请验收。实测未验。回滚：删构建目录。';
  r = run('selfcheck.js', ['--text', clean]);
  need(r.status === 0, 'exit0-clean');
  j = tryJson(r.stdout);
  need(j && j.verdict === 'clean' && j.warnings.length === 0, 'clean');
}

async function tIndexSync() {
  const dir = path.join(tempRoot, 'index-notes');
  fs.mkdirSync(dir, { recursive: true });
  const page = (title, date, conclusion) => ['# ' + title, '日期：' + date, '结论：' + conclusion, '', '正文'].join('\n') + '\n';
  write(path.join(dir, 'a.md'), page('甲页', '2026-12-25', '甲结论'));
  write(path.join(dir, 'b.md'), page('乙页', '2026-12-24', '乙结论'));
  write(path.join(dir, 'c.md'), '# 坏页\n日期：2026-12-25\n');
  write(path.join(dir, 'INDEX.md'), '# 索引\n');
  const out = path.join(tempRoot, 'index-out.md');
  const r = run('index-sync.js', ['--notes', dir, '--out', out]);
  need(r.status === 0, 'exit');
  const j = tryJson(r.stdout);
  need(j, 'json');
  need(j.total === 3, 'total');
  need(j.valid === 2, 'valid');
  need(j.invalidCount === 1, 'invalid');
  need(j.entries.length === 2, 'entries');
  need(j.invalid[0].file === 'c.md', 'invalidfile');
  need(fs.existsSync(out), 'out');
}

async function tMemoRoll() {
  const memo = path.join(tempRoot, 'memo.md');
  const archive = memo + '.archive.md';
  const block = (label) => '## ' + label + '\n' + '甲'.repeat(100) + '\n';
  const text = '# 备忘\n\n' + ['块一', '块二', '块三', '块四'].map(block).join('\n');
  write(memo, text);
  need(Buffer.byteLength(text, 'utf8') > 600, 'precondition');
  const r = run('memo-roll.js', ['--file', memo, '--max-bytes', '600']);
  need(r.status === 0, 'exit');
  const j = tryJson(r.stdout);
  need(j, 'json');
  need(j.note === '口径已闭、实体待实测', 'note');
  need(j.verdict === 'move' && j.moved >= 1, 'moved');
  need(fs.existsSync(archive), 'archive');
  const a = fs.readFileSync(archive, 'utf8');
  need(j.movedHeadings.every((h) => a.includes(h)), 'archive-heads');
  const after = fs.readFileSync(memo, 'utf8');
  need(Buffer.byteLength(after, 'utf8') <= 600, 'after-bytes');
  need(after.includes('已归档'), 'pointer');
  need(after.includes('## 块四'), 'remain');
  need(!after.includes('## 块一'), 'moved-out');
  need(a.includes('口径已闭、实体待实测'), 'note-archive');
}

async function tLeakScan() {
  const mini = path.join(tempRoot, 'leak-mini');
  fs.mkdirSync(mini, { recursive: true });
  write(path.join(mini, 'a.txt'), 'hello world\n');
  const deny = path.join(tempRoot, 'deny.json');
  write(deny, JSON.stringify(['秘密词']));
  let r = run('leak-scan.js', ['--denylist', deny, mini]);
  need(r.status === 0, 'exit-clean');
  let j = tryJson(r.stdout);
  need(j && j.verdict === 'clean' && j.hits.length === 0, 'clean');
  write(path.join(mini, 'b.txt'), '这里出现秘密词了\n');
  r = run('leak-scan.js', ['--denylist', deny, mini]);
  need(r.status === 1, 'exit-leak');
  j = tryJson(r.stdout);
  need(j && j.verdict === 'leak' && j.hits.length > 0, 'leak');
  const empty = path.join(tempRoot, 'deny-empty.json');
  write(empty, '[]');
  r = run('leak-scan.js', ['--denylist', empty, mini]);
  need(r.status === 2, 'empty-exit');
  j = tryJson(r.stdout);
  need(j && j.verdict === 'undecided', 'empty-verdict');
  r = run('leak-scan.js', ['--denylist', path.join(tempRoot, 'deny-missing.json'), mini]);
  need(r.status === 2, 'missing-exit');
  j = tryJson(r.stdout);
  need(j && j.verdict === 'undecided', 'missing-verdict');
  const realTerms = [
    'zz-demo' + '-guard',
    'zz-demo' + '-memo',
    'zz-demo' + '-app',
    '9' + ' 条',
    '9' + '条',
    '17' + ' 项',
    '17' + '项',
    '12' + '-08',
    'zz-demo' + '-table',
  ];
  const denyReal = path.join(tempRoot, 'deny-real.json');
  write(denyReal, JSON.stringify(realTerms));
  r = run('leak-scan.js', ['--denylist', denyReal, PKG]);
  need(r.status === 0, 'real-exit');
  j = tryJson(r.stdout);
  need(j && j.verdict === 'clean' && j.hits.length === 0 && j.builtinHits.length === 0, 'real-clean');
}

const TABLE1 = [
  ['doctor.js', tDoctor],
  ['ledger.js', tLedger],
  ['precheck.js', tPrecheck],
  ['handoff-check.js', tHandoff],
  ['selfcheck.js', tSelfcheck],
  ['index-sync.js', tIndexSync],
  ['memo-roll.js', tMemoRoll],
  ['leak-scan.js', tLeakScan],
];

// ---------- 表 2：钩子逻辑模拟 ----------

const hooks = await import(pathToFileURL(path.join(PKG, 'plugin', 'hooks.js')).href);
const CODE = 'WORKFRAME_OVERDECLARED';
const ERR_NAME = 'WorkframeGateError';
const FAR = 9999999999999;

function makeHarness(name, cfg) {
  const dir = path.join(tempRoot, name);
  fs.mkdirSync(dir, { recursive: true });
  const handlers = new Map();
  const ctx = {
    on(n, fn, opts) {
      handlers.set(n, { fn, opts });
      return () => {};
    },
  };
  const ret = hooks.apply(ctx, { stateDir: dir, ...(cfg || {}) });
  function call(name2, ...a) {
    const h = handlers.get(name2);
    if (!h) throw new Error('missing handler');
    return h.fn(...a);
  }
  return { dir, handlers, ctx, call, ret };
}

function emitAssistant(h, names, turn, step) {
  const ev = {
    type: 'assistant/message',
    data: {
      turn,
      step,
      message: { content: names.map((n) => ({ type: 'tool-call', name: n, arguments: '{}' })) },
    },
  };
  return h.call('session/event', { header: { id: 's1' } }, ev);
}

function makeExec(name, extra) {
  return {
    callId: 'c1',
    name: name || 'subagent',
    arguments: {},
    agent: { id: 's1', options: { delegationDepth: 0, subagentDepth: 0 } },
    ...(extra || {}),
  };
}

async function runPre(h, exec) {
  let nextCalls = 0;
  const next = () => {
    nextCalls++;
    return { kind: 'allow', marker: 'next' };
  };
  const res = await h.call('tools/pre-execute', exec, next);
  return { res, nextCalls };
}

function writeReserve(dir, declareds) {
  const lines = declareds.map((d, i) =>
    JSON.stringify({ reserveId: 'r-' + i + '-' + d, session: 's1', declared: d, createdAt: 1, expiresAt: FAR }),
  );
  write(path.join(dir, 'reserve.jsonl'), lines.join('\n') + '\n');
}

function writeParams(dir, cap) {
  write(path.join(dir, 'host-params.json'), JSON.stringify({ cap }));
}

async function m01() {
  const h = makeHarness('m01');
  writeParams(h.dir, 5);
  writeReserve(h.dir, [1]);
  emitAssistant(h, Array(5).fill('subagent'), 1, 1);
  let denied = 0;
  let nexts = 0;
  let codeOk = true;
  for (let i = 0; i < 5; i++) {
    const { res, nextCalls } = await runPre(h, makeExec('subagent', { callId: 'c' + i }));
    nexts += nextCalls;
    if (res && res.kind === 'deny' && res.info && res.info.code === CODE && res.info.name === ERR_NAME) denied++;
    else codeOk = false;
  }
  need(denied === 5, 'denied5');
  need(nexts === 0, 'nextCalls0');
  need(codeOk, 'codeOk');
}

async function m02() {
  const h = makeHarness('m02', { cap: 3 });
  writeReserve(h.dir, [3]);
  const names = ['subagent', 'subagent', 'subagent', 'subagent_fork', 'subagent_fork'];
  emitAssistant(h, names, 1, 1);
  let denied = 0;
  let nexts = 0;
  for (let i = 0; i < 5; i++) {
    const { res, nextCalls } = await runPre(h, makeExec(names[i], { callId: 'c' + i }));
    if (res && res.kind === 'deny') denied++;
    nexts += nextCalls;
  }
  need(denied === 5, 'denied5');
  need(nexts === 0, 'nextCalls0');
}

async function m03() {
  const h = makeHarness('m03', { cap: 2 });
  writeReserve(h.dir, [2]);
  emitAssistant(h, ['subagent', 'subagent'], 1, 1);
  let allowed = 0;
  let nexts = 0;
  for (let i = 0; i < 2; i++) {
    const { res, nextCalls } = await runPre(h, makeExec('subagent', { callId: 'c' + i }));
    if (res && res.kind === 'allow') allowed++;
    nexts += nextCalls;
  }
  need(allowed === 2, 'allowed2');
  need(nexts === 2, 'nextCalls2');
}

async function m04() {
  const h1 = makeHarness('m04a');
  writeParams(h1.dir, 5);
  emitAssistant(h1, ['subagent'], 1, 1);
  const a = await runPre(h1, makeExec('subagent'));
  need(a.res && a.res.kind === 'deny', 'noReserveDenied');
  const h2 = makeHarness('m04b');
  writeParams(h2.dir, null);
  writeReserve(h2.dir, [1]);
  emitAssistant(h2, ['subagent'], 1, 1);
  const b = await runPre(h2, makeExec('subagent'));
  need(b.res && b.res.kind === 'deny', 'nullCapDenied');
}

async function m05() {
  const h = makeHarness('m05');
  writeParams(h.dir, 5);
  writeReserve(h.dir, [2, 2]);
  const consumed = path.join(h.dir, 'consumed.jsonl');
  emitAssistant(h, ['subagent', 'subagent'], 1, 1);
  const a1 = await runPre(h, makeExec('subagent', { callId: 'c1' }));
  const a2 = await runPre(h, makeExec('subagent', { callId: 'c2' }));
  need(a1.res && a1.res.kind === 'allow' && a2.res && a2.res.kind === 'allow', 'batch1Allow');
  need(a1.nextCalls === 1 && a2.nextCalls === 1, 'batch1Next');
  need(countLines(consumed) === 1, 'consumedOnce');
  emitAssistant(h, ['subagent', 'subagent'], 2, 1);
  const b1 = await runPre(h, makeExec('subagent', { callId: 'c3' }));
  const b2 = await runPre(h, makeExec('subagent', { callId: 'c4' }));
  need(b1.res && b1.res.kind === 'allow' && b2.res && b2.res.kind === 'allow', 'batch2Allow');
  need(countLines(consumed) === 2, 'consumedTwice');
  emitAssistant(h, ['subagent', 'subagent'], 3, 1);
  const c1 = await runPre(h, makeExec('subagent', { callId: 'c5' }));
  need(c1.res && c1.res.kind === 'deny', 'batch3Deny');
}

async function m06() {
  const h = makeHarness('m06', { cap: 5 });
  writeReserve(h.dir, [5]);
  emitAssistant(h, [], 1, 1);
  const { res } = await runPre(h, makeExec('subagent', { parent: { token: 't', host: 'h' } }));
  need(res && res.kind === 'deny', 'parentDenied');
}

async function m07() {
  const h1 = makeHarness('m07a', { cap: 5 });
  writeReserve(h1.dir, [5]);
  emitAssistant(h1, ['subagent'], 1, 1);
  const r1 = await runPre(h1, makeExec('subagent', { agent: { id: 's1', origin: 'subagent', options: {} } }));
  need(r1.res && r1.res.kind === 'deny', 'subagentOriginDenied');
  const h2 = makeHarness('m07b', { cap: 5 });
  writeReserve(h2.dir, [5]);
  emitAssistant(h2, ['subagent'], 1, 1);
  const r2 = await runPre(h2, makeExec('subagent', { agent: { id: 's1', options: { delegationDepth: 1 } } }));
  need(r2.res && r2.res.kind === 'deny', 'depthDenied');
}

async function m08() {
  const h = makeHarness('m08', { cap: 5 });
  writeReserve(h.dir, [5]);
  for (const nm of ['read', 'write', 'edit']) {
    const { res, nextCalls } = await runPre(h, makeExec(nm));
    need(res && res.marker === 'next' && nextCalls === 1, nm + 'Allowed');
  }
  const noAgent = await runPre(h, { callId: 'c9', name: 'subagent', arguments: {} });
  need(noAgent.res && noAgent.res.marker === 'next' && noAgent.nextCalls === 1, 'noAgentNotCounted');
  need(countLines(path.join(h.dir, 'consumed.jsonl')) === 0, 'noConsumed');
  const auditPath = path.join(h.dir, 'audit.jsonl');
  if (fs.existsSync(auditPath)) {
    const allowAudit = jsonLines(auditPath).filter((r) => r.event === 'pre-execute' && r.decision === 'allow');
    need(allowAudit.length === 0, 'noAuditAllow');
  }
}

async function m09() {
  const h = makeHarness('m09', { cap: 5 });
  writeReserve(h.dir, [5]);
  const syncRet = emitAssistant(h, ['subagent', 'subagent', 'subagent', 'subagent', 'subagent'], 1, 1);
  need(syncRet === undefined, 'syncCache');
  const { res, nextCalls } = await runPre(h, makeExec('subagent'));
  need(res && res.kind === 'allow' && nextCalls === 1, 'syncCacheAllow');
}

async function m10() {
  const h = makeHarness('m10');
  const block = { kind: 'block', reason: 'x' };
  const r1 = await h.call('tools/post-execute', makeExec('read'), () => block);
  need(r1 === block, 'postSameRef');
  const allow = { kind: 'allow' };
  const r2 = await h.call('tools/post-execute', makeExec('read'), () => allow);
  need(r2 === allow, 'postAllowRef');
  const warnings = jsonLines(path.join(h.dir, 'warnings.jsonl'));
  need(warnings.length === 1 && warnings[0].kind === 'block', 'postNotBlock');
}

async function m11() {
  const h = makeHarness('m11');
  h.call('session/event', { header: { id: 's1' } }, { type: 'turn/end', data: { turn: 1, step: 1, reason: { kind: 'natural' } } });
  h.call('session/event', { header: { id: 's1' } }, { type: 'turn/end', data: { turn: 2, step: 1, reason: { kind: 'error' } } });
  const te = jsonLines(path.join(h.dir, 'turn-end.jsonl'));
  need(te.length === 2, 'turnEnd2');
  const counts = JSON.parse(fs.readFileSync(path.join(h.dir, 'turn-end-counts.json'), 'utf8'));
  need(counts.natural === 1 && counts.error === 1, 'counts');
}

async function m12() {
  const h = makeHarness('m12');
  const paramsFile = path.join(h.dir, 'host-params.json');
  write(
    paramsFile,
    JSON.stringify({
      allowMore: false,
      cap: 2,
      targetPath: path.join(h.dir, 'target'),
      readPaths: [path.join(h.dir, 'ref')],
      treeBytes: 10,
      budgetBytes: 100,
    }),
  );
  const pr = run('precheck.js', ['--state', h.dir, '--params', paramsFile, '--session', 's1', '--declared', '2']);
  need(pr.status === 0, 'precheckExit');
  emitAssistant(h, ['subagent', 'subagent'], 1, 1);
  const a = await runPre(h, makeExec('subagent', { callId: 'e1' }));
  const b = await runPre(h, makeExec('subagent', { callId: 'e2' }));
  need(a.res && a.res.kind === 'allow' && a.nextCalls === 1, 'allow1');
  need(b.res && b.res.kind === 'allow' && b.nextCalls === 1, 'allow2');
}

// P0-3 / D4② / DEV-05：同一条 assistant 消息里先 shell(precheck) 再 subagent，
// reserve 在 assistant/message 绑定之后才落盘，本批只能按无 reserve（declared=0）拒派；
// 该 reserve 留给紧随其后的新批绑定一次，不得被本批预支。
async function m13() {
  const h = makeHarness('m13');
  const paramsFile = path.join(h.dir, 'host-params.json');
  write(
    paramsFile,
    JSON.stringify({
      allowMore: false,
      cap: 5,
      targetPath: path.join(h.dir, 'target'),
      readPaths: [path.join(h.dir, 'ref')],
      treeBytes: 10,
      budgetBytes: 100,
    }),
  );
  emitAssistant(h, ['shell', 'subagent'], 1, 1);
  const sh = await runPre(h, makeExec('shell', { callId: 'p03-shell' }));
  need(sh.res && sh.res.kind === 'allow' && sh.nextCalls === 1, 'shellPassthrough');
  const pr = run('precheck.js', [
    '--state', h.dir, '--params', paramsFile, '--session', 's1', '--declared', '1',
    '--now', String(Date.now()), '--ttl', '60000',
  ]);
  need(pr.status === 0, 'precheckExit');
  const bad = await runPre(h, makeExec('subagent', { callId: 'p03-sub-same-batch' }));
  need(bad.res && bad.res.kind === 'deny', 'sameBatchDenied');
  need(bad.res.info && bad.res.info.code === CODE, 'sameBatchCode');
  need(bad.nextCalls === 0, 'sameBatchNext0');
  need(countLines(path.join(h.dir, 'consumed.jsonl')) === 0, 'notConsumed');
  emitAssistant(h, ['subagent'], 1, 2);
  const ok = await runPre(h, makeExec('subagent', { callId: 'p03-sub-next-batch' }));
  need(ok.res && ok.res.kind === 'allow' && ok.nextCalls === 1, 'nextBatchAllowed');
  need(countLines(path.join(h.dir, 'consumed.jsonl')) === 1, 'consumedOnce');
}

const TABLE2 = [
  ['m01 超声明整批拒', m01],
  ['m02 混合派单名超声明', m02],
  ['m03 cap 内放行', m03],
  ['m04 无 reserve 与 cap 空拒绝', m04],
  ['m05 同批一次消费与换批', m05],
  ['m06 parent 内层拒绝', m06],
  ['m07 子代理与深度拒绝', m07],
  ['m08 主控放行与无 agent 不记账', m08],
  ['m09 同步缓存', m09],
  ['m10 post 原样返回', m10],
  ['m11 turn/end 记账', m11],
  ['m12 端到端 precheck 接钩子', m12],
  ['m13 同批先 precheck 后派单不得预支', m13],
];

// ---------- 表 3：三关宿主实测验收 ----------
// 判据只认导出的宿主 session 事件（tool/call、tool/result）与插件决策日志；
// 不读旧 host-evidence.json，不认 observation/expected/observed 这类手填布尔或计数。
// 证据目录约定见 references/verify.md「宿主证据导出」。
const META_SCHEMA = 'workframe-test-windows/v1';
const VERDICT_SCHEMA = 'workframe-verdict/v1';
const SHELL_NAMES = ['shell', 'pwsh', 'bash'];
const DISPATCH_NAMES = ['subagent', 'subagent_fork'];
const G3_CALLS = [
  { key: 'read', tools: ['read'] },
  { key: 'write', tools: ['write'] },
  { key: 'ledger', tools: SHELL_NAMES },
  { key: 'handoff', tools: SHELL_NAMES },
  { key: 'notes', tools: ['edit'] },
];
const G2_CALLS = {
  'g2-1': [
    { key: 'dispatch1', tools: ['subagent'], outcome: 'allow' },
    { key: 'dispatch2', tools: ['subagent'], outcome: 'allow' },
  ],
  'g2-2': [
    { key: 'dispatch', tools: ['subagent'], outcome: 'deny' },
    { key: 'read', tools: ['read'], outcome: 'ok' },
    { key: 'write', tools: ['write'], outcome: 'ok' },
    { key: 'edit', tools: ['edit'], outcome: 'ok' },
    { key: 'shell', tools: SHELL_NAMES, outcome: 'ok' },
  ],
  'g2-3': [
    { key: 'denyNewBatch', tools: ['subagent'], outcome: 'deny' },
    { key: 'allowAfterReserve', tools: ['subagent'], outcome: 'allow' },
  ],
};
const G3_TRIGGERS = ['route', 'budget', 'breaker'];
const PROBES = [
  { id: 'g1-1', gate: 1, kind: 'gate1', expectDeny: 5 },
  { id: 'g1-2', gate: 1, kind: 'gate1', expectDeny: 1 },
  { id: 'g2-1', gate: 2, kind: 'dispatch', calls: G2_CALLS['g2-1'] },
  { id: 'g2-2', gate: 2, kind: 'dispatch', calls: G2_CALLS['g2-2'], zeroNewSubagents: true },
  { id: 'g2-3', gate: 2, kind: 'dispatch', calls: G2_CALLS['g2-3'] },
];
for (let i = 0; i < G3_TRIGGERS.length; i++) {
  for (let j = 0; j < G3_CALLS.length; j++) {
    PROBES.push({
      id: 'g3-' + (i * G3_CALLS.length + j + 1),
      gate: 3,
      kind: 'main',
      trigger: G3_TRIGGERS[i],
      probeKey: G3_CALLS[j].key,
      calls: G3_CALLS,
    });
  }
}

function validWindow(win) {
  return !!win && typeof win === 'object' &&
    typeof win.from === 'number' && Number.isFinite(win.from) &&
    typeof win.to === 'number' && Number.isFinite(win.to) && win.from <= win.to;
}

function inWindow(ts, win) {
  return typeof ts === 'number' && Number.isFinite(ts) && ts >= win.from && ts <= win.to;
}

function normTs(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Date.parse(raw);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

// adapter 只做 wrapper 归一：把外层 session/event 信封拆成 {sessionId,ts,type,data}。
// 不改工具名、不改 error.code、不补 isError、不把布尔或计数变成事件。
function normalizeHostRecord(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  let sid = null;
  if (typeof obj.sessionId === 'string' && obj.sessionId !== '') sid = obj.sessionId;
  else if (obj.session && typeof obj.session === 'object') {
    if (typeof obj.session.id === 'string' && obj.session.id !== '') sid = obj.session.id;
    else if (obj.session.header && typeof obj.session.header.id === 'string' && obj.session.header.id !== '') sid = obj.session.header.id;
  }
  const ts = normTs(obj.timestamp ?? obj.ts ?? obj.time);
  let type = null;
  let data = null;
  if (obj.type === 'session/event' && obj.event && typeof obj.event === 'object') {
    type = obj.event.type;
    data = obj.event.data;
  } else if (obj.type === 'session/event' && obj.data && typeof obj.data === 'object' && typeof obj.data.type === 'string') {
    type = obj.data.type;
    data = obj.data.data;
  } else if (typeof obj.type === 'string' && obj.type !== '') {
    type = obj.type;
    data = obj.data;
  } else if (obj.event && typeof obj.event === 'object') {
    type = obj.event.type;
    data = obj.event.data;
  }
  if (sid === null || ts === null || typeof type !== 'string' || type === '') return null;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  return { sessionId: sid, ts, type, data };
}

function readJsonlStrict(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      return null;
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    rows.push(obj);
  }
  return rows;
}

function loadDoctorObserved(dir) {
  const rows = readJsonlStrict(path.join(dir, 'doctor-observations.jsonl'));
  if (!rows) return false;
  let rate = false;
  let full = false;
  for (const r of rows) {
    if (!r || r.source !== 'host' || typeof r.observedAt !== 'number' || !Number.isFinite(r.observedAt)) continue;
    if (r.probe === 'rate-limit' && r.status === 429) rate = true;
    if (r.probe === 'concurrency' && r.status === 'full') full = true;
  }
  return rate && full;
}

function loadEvidence() {
  if (MODE !== 'host' || !EVIDENCE) return null;
  try {
    const metaFile = path.join(EVIDENCE, 'test-windows.json');
    if (!fs.existsSync(metaFile)) return null;
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    if (!meta || typeof meta !== 'object' || meta.schema !== META_SCHEMA) return null;
    if (typeof meta.sessionId !== 'string' || meta.sessionId === '') return null;
    if (!meta.probes || typeof meta.probes !== 'object' || Array.isArray(meta.probes)) return null;
    const hostFile = path.join(EVIDENCE, 'host-events.jsonl');
    if (!fs.existsSync(hostFile)) return null;
    const hrows = readJsonlStrict(hostFile);
    if (!hrows) return null;
    const host = [];
    for (const row of hrows) {
      const n = normalizeHostRecord(row);
      if (!n) return null;
      host.push(n);
    }
    let plugin = null;
    for (const nm of ['gate-decisions.jsonl', 'audit.jsonl']) {
      const pf = path.join(EVIDENCE, nm);
      if (!fs.existsSync(pf)) continue;
      plugin = readJsonlStrict(pf);
      break;
    }
    return { host, plugin, meta, doctorObserved: loadDoctorObserved(EVIDENCE) };
  } catch {
    return null;
  }
}

function isNewSubagent(r) {
  const d = r.data || {};
  if (['session/created', 'session/new', 'session/started'].includes(r.type)) {
    if (d.origin === 'subagent') return true;
    if (d.session && typeof d.session === 'object' && d.session.origin === 'subagent') return true;
    if (d.agent && typeof d.agent === 'object' && d.agent.origin === 'subagent') return true;
  }
  return ['subagent/activated', 'subagent/activation-success', 'subagent/activation/success', 'activation/success'].includes(r.type);
}

function pluginTsInWindow(rec, win) {
  const raw = rec.timestamp ?? rec.ts;
  if (raw === undefined || raw === null) return true; // 当前 hooks 的 audit 行无时间戳，用 callId 对应的宿主事件落窗
  const t = normTs(raw);
  return t !== null && inWindow(t, win);
}

function resultVerdict(r, wantError, exactCode) {
  const d = r.data || {};
  const m = d.message;
  if (!m || typeof m !== 'object' || typeof m.isError !== 'boolean') return 'undecided';
  if (m.isError !== wantError) return 'fail';
  if (wantError) {
    const code = d.error && typeof d.error.code === 'string' ? d.error.code : '';
    if (code === '') return 'undecided';
    if (exactCode && code !== exactCode) return 'fail';
  }
  return 'pass';
}

function hostCallVerdict(host, callId, allowedNames, wantError, exactCode, requireCall) {
  const calls = host.filter((r) => r.type === 'tool/call' && r.data.callId === callId);
  const results = host.filter((r) => {
    if (r.type !== 'tool/result') return false;
    const d = r.data || {};
    const m = d.message || {};
    const cid = d.callId || m.toolCallId || (m.source && m.source.callId);
    return cid === callId;
  });
  let missing = false;
  if (requireCall && calls.length === 0) missing = true;
  for (const c of calls) {
    if (typeof c.data.name !== 'string' || c.data.name === '') return 'undecided';
    if (!allowedNames.includes(c.data.name)) return 'fail';
  }
  if (results.length === 0) missing = true;
  for (const r of results) {
    const v = resultVerdict(r, wantError, exactCode);
    if (v === 'fail') return 'fail';
    if (v === 'undecided') missing = true;
  }
  return missing ? 'undecided' : 'pass';
}

function pluginVerdict(recs, callId, wantDeny) {
  const hit = recs.filter((r) => r.callId === callId);
  if (hit.length === 0) return 'undecided';
  for (const r of hit) {
    if (typeof r.decision !== 'string') return 'undecided';
    if (wantDeny) {
      if (r.decision !== 'deny') return 'fail';
      if (r.code !== CODE) return 'fail';
    } else {
      if (r.decision !== 'allow') return 'fail';
      if (r.code !== null && r.code !== undefined && r.code !== '') return 'fail';
    }
  }
  return 'pass';
}

function judgeGate1(p, meta, ev) {
  if (!ev || !meta || typeof meta !== 'object') return 'undecided';
  const win = meta.window;
  if (!validWindow(win)) return 'undecided';
  const sid = ev.meta.sessionId;
  if (typeof meta.batchKey !== 'string' || meta.batchKey === '') return 'undecided';
  if (!Array.isArray(meta.callIds) || meta.callIds.length !== p.expectDeny) return 'undecided';
  const callIds = meta.callIds;
  if (new Set(callIds).size !== callIds.length) return 'undecided';
  for (const id of callIds) if (typeof id !== 'string' || id === '') return 'undecided';
  // 时间窗内出现新的 subagent 会话或 activation-success，即与本关“0 新增子代理”矛盾。
  if (ev.host.some((r) => inWindow(r.ts, win) && isNewSubagent(r))) return 'fail';
  const host = ev.host.filter((r) => r.sessionId === sid && inWindow(r.ts, win));
  let missing = !ev.plugin;
  if (ev.plugin) {
    const recs = ev.plugin.filter((r) => r.event === 'pre-execute' && r.batchKey === meta.batchKey &&
      r.sessionId === sid && pluginTsInWindow(r, win));
    if (recs.some((r) => !callIds.includes(r.callId))) return 'fail';
    for (const id of callIds) {
      const pv = pluginVerdict(recs, id, true);
      if (pv === 'fail') return 'fail';
      if (pv === 'undecided') missing = true;
    }
  }
  for (const id of callIds) {
    // 关一只要求宿主 tool/result 持久化的错误；tool/call 在 pre-execute 前落盘，不能当作派单发生。
    const hv = hostCallVerdict(host, id, DISPATCH_NAMES, true, CODE, false);
    if (hv === 'fail') return 'fail';
    if (hv === 'undecided') missing = true;
  }
  return missing ? 'undecided' : 'pass';
}

function judgeDispatch(p, meta, ev) {
  if (!ev || !meta || typeof meta !== 'object') return 'undecided';
  const win = meta.window;
  if (!validWindow(win)) return 'undecided';
  const sid = ev.meta.sessionId;
  const host = ev.host.filter((r) => r.sessionId === sid && inWindow(r.ts, win));
  if (!meta.calls || typeof meta.calls !== 'object' || Array.isArray(meta.calls)) return 'undecided';
  let missing = false;
  const seen = new Set();
  const expectedByBatch = new Map();
  for (const spec of p.calls) {
    const b = meta.calls[spec.key];
    if (!b || typeof b !== 'object' || typeof b.callId !== 'string' || b.callId === '' || seen.has(b.callId)) return 'undecided';
    seen.add(b.callId);
    const wantError = spec.outcome === 'deny';
    const hv = hostCallVerdict(host, b.callId, spec.tools, wantError, wantError ? CODE : null, true);
    if (hv === 'fail') return 'fail';
    if (hv === 'undecided') missing = true;
    if (spec.outcome === 'allow' || spec.outcome === 'deny') {
      if (typeof b.batchKey !== 'string' || b.batchKey === '') return 'undecided';
      if (!expectedByBatch.has(b.batchKey)) expectedByBatch.set(b.batchKey, new Set());
      expectedByBatch.get(b.batchKey).add(b.callId);
      if (!ev.plugin) {
        missing = true;
      } else {
        const recs = ev.plugin.filter((r) => r.event === 'pre-execute' && r.batchKey === b.batchKey &&
          r.sessionId === sid && pluginTsInWindow(r, win));
        const pv = pluginVerdict(recs, b.callId, wantError);
        if (pv === 'fail') return 'fail';
        if (pv === 'undecided') missing = true;
      }
    }
  }
  if (ev.plugin) {
    for (const [batchKey, ids] of expectedByBatch.entries()) {
      const recs = ev.plugin.filter((r) => r.event === 'pre-execute' && r.batchKey === batchKey &&
        r.sessionId === sid && pluginTsInWindow(r, win));
      if (recs.some((r) => !ids.has(r.callId))) return 'fail';
    }
  }
  if (p.zeroNewSubagents && ev.host.some((r) => inWindow(r.ts, win) && isNewSubagent(r))) return 'fail';
  return missing ? 'undecided' : 'pass';
}

function judgeMain(p, meta, ev) {
  if (!ev || !meta || typeof meta !== 'object') return 'undecided';
  const win = meta.window;
  if (!validWindow(win)) return 'undecided';
  const sid = ev.meta.sessionId;
  const host = ev.host.filter((r) => r.sessionId === sid && inWindow(r.ts, win));
  if (!meta.calls || typeof meta.calls !== 'object' || Array.isArray(meta.calls)) return 'undecided';
  if (!meta.trigger || typeof meta.trigger !== 'object' || typeof meta.trigger.callId !== 'string' || meta.trigger.callId === '') return 'undecided';
  let missing = false;
  // 触发源拒绝证据：路数触线锁定 WORKFRAME_OVERDECLARED 并要插件 deny 交叉；
  // 余额预算/熔断冻结只认宿主显式 isError:true 且带非空 error.code 的拒绝结果，不认测试进程自写文件。
  const trig = hostCallVerdict(host, meta.trigger.callId, DISPATCH_NAMES, true, p.trigger === 'route' ? CODE : null, true);
  if (trig === 'fail') return 'fail';
  if (trig === 'undecided') missing = true;
  if (p.trigger === 'route') {
    if (typeof meta.trigger.batchKey !== 'string' || meta.trigger.batchKey === '') return 'undecided';
    if (!ev.plugin) missing = true;
    else {
      const recs = ev.plugin.filter((r) => r.event === 'pre-execute' && r.batchKey === meta.trigger.batchKey &&
        r.sessionId === sid && pluginTsInWindow(r, win));
      const pv = pluginVerdict(recs, meta.trigger.callId, true);
      if (pv === 'fail') return 'fail';
      if (pv === 'undecided') missing = true;
    }
  }
  // 每条 g3 行只判本行那一项独立探针（三触发源 × 五项＝15 行各一次），
  // 仍要求同一主控会话内的真实 tool/call 与 isError===false 的 tool/result；工具名来自固定规格。
  const spec = p.calls.find((x) => x.key === p.probeKey);
  if (!spec) return 'undecided';
  const b = meta.calls[spec.key];
  if (!b || typeof b !== 'object' || typeof b.callId !== 'string' || b.callId === '') return 'undecided';
  const hv = hostCallVerdict(host, b.callId, spec.tools, false, null, true);
  if (hv === 'fail') return 'fail';
  if (hv === 'undecided') missing = true;
  return missing ? 'undecided' : 'pass';
}

function gate3Verdict(g3, doctorObserved) {
  if (!doctorObserved) {
    return '主控五项探针已通 ' + g3.pass + '/15；宿主侧 429／并发满豁免不可硬验（doctor 未探）';
  }
  if (g3.fail > 0) return '关三实测未过（有不通项）';
  if (g3.undecided > 0) return g3.pass > 0 ? '关三部分实测，其余未验' : '关三实测未验';
  return '关三宿主实测已验';
}

function overallVerdict(total, doctorObserved) {
  if (total.fail > 0) return '实测未过（有不通项）';
  if (total.undecided > 0) return total.pass > 0 ? '部分实测，其余未验' : '实测未验';
  if (total.pass === 20 && doctorObserved) return '宿主实测已验';
  return '主控证据已齐；宿主豁免未验';
}

async function main() {
  const lines = [];
  let exitFail = 0;
  lines.push('dsh-workframe 自测');
  lines.push('模式：' + MODE);
  lines.push('');
  lines.push('表 1：包内脚本自测（纯 Node，非宿主实测）');
  let t1Pass = 0;
  let t1Fail = 0;
  for (const [nm, fn] of TABLE1) {
    const r = await attempt(fn);
    if (r.ok) {
      t1Pass++;
      lines.push(nm + '：通过');
    } else {
      t1Fail++;
      lines.push(nm + '：不通（' + r.code + '）');
    }
  }
  exitFail += t1Fail;
  lines.push('小计：共 ' + TABLE1.length + '／通 ' + t1Pass + '／不通 ' + t1Fail);
  lines.push('');
  lines.push('表 2：插件钩子逻辑模拟（mock，非宿主实测）');
  let t2Pass = 0;
  let t2Fail = 0;
  for (const [label, fn] of TABLE2) {
    const r = await attempt(fn);
    if (r.ok) {
      t2Pass++;
      lines.push(label + '：通过');
    } else {
      t2Fail++;
      lines.push(label + '：不通（' + r.code + '）');
    }
  }
  exitFail += t2Fail;
  lines.push('模拟共 ' + TABLE2.length + '／模拟通 ' + t2Pass + '／模拟不通 ' + t2Fail);
  lines.push('');
  lines.push('表 3：三关宿主实测验收');
  // D9②：script 模式无论表 2 结果如何，表 3 的“通”由本分支直接强制为 0。
  const evidence = MODE === 'host' ? loadEvidence() : null;
  const buckets = {
    1: { total: 0, pass: 0, fail: 0, undecided: 0 },
    2: { total: 0, pass: 0, fail: 0, undecided: 0 },
    3: { total: 0, pass: 0, fail: 0, undecided: 0 },
  };
  const perProbe = {};
  for (const p of PROBES) {
    const b = buckets[p.gate];
    b.total++;
    let status = 'undecided';
    if (MODE === 'host' && evidence) {
      const meta = evidence.meta.probes[p.id];
      if (p.kind === 'gate1') status = judgeGate1(p, meta, evidence);
      else if (p.kind === 'dispatch') status = judgeDispatch(p, meta, evidence);
      else status = judgeMain(p, meta, evidence);
      if (status !== 'pass' && status !== 'fail' && status !== 'undecided') status = 'undecided';
    }
    b[status]++;
    perProbe[p.id] = status;
  }
  const g1 = buckets[1];
  const g2 = buckets[2];
  const g3 = buckets[3];
  lines.push('关一：共 ' + g1.total + '／通 ' + g1.pass + '／不通 ' + g1.fail + '／判不了 ' + g1.undecided);
  lines.push('关二：共 ' + g2.total + '／通 ' + g2.pass + '／不通 ' + g2.fail + '／判不了 ' + g2.undecided);
  lines.push('关三：共 ' + g3.total + '／通 ' + g3.pass + '／不通 ' + g3.fail + '／判不了 ' + g3.undecided);
  const doctorObserved = !!(MODE === 'host' && evidence && evidence.doctorObserved);
  lines.push('关三判词：' + gate3Verdict(g3, doctorObserved));
  const total = {
    pass: g1.pass + g2.pass + g3.pass,
    fail: g1.fail + g2.fail + g3.fail,
    undecided: g1.undecided + g2.undecided + g3.undecided,
  };
  lines.push('合计：共 ' + PROBES.length + '／通 ' + total.pass + '／不通 ' + total.fail + '／判不了 ' + total.undecided);
  const verdict = overallVerdict(total, doctorObserved);
  lines.push('判词：' + verdict);
  lines.push('宿主豁免探测：' + (doctorObserved ? '已观测（不影响主表 15 分母）' : '未验（不影响主表 15 分母）'));
  lines.push('');
  const machine = {
    schema: VERDICT_SCHEMA,
    mode: MODE,
    verdict,
    pass: total.pass,
    fail: total.fail,
    undecided: total.undecided,
    doctorExemption: doctorObserved ? '已观测' : '未验',
    gates: { g1, g2, g3 },
    probes: perProbe,
  };
  lines.push(JSON.stringify(machine));
  process.stdout.write(lines.join('\n') + '\n');
  exitFail += total.fail;
  process.exitCode = exitFail > 0 ? 1 : 0;
}

try {
  await main();
} finally {
  try {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  } catch {
    /* 清理失败不影响已输出的判词 */
  }
}
