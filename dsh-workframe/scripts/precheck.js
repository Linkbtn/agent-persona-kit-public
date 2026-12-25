#!/usr/bin/env node
// precheck：派单前四项硬条件全部满足才追加 reserve.jsonl；任一项 fail 不写状态。
// 用法：--root <dir> 为实例数据根（与 --state 同义，优先于 --state；默认 $WORKFRAME_STATE_DIR 或 ~/.dsh/workframe）。
// 脚本 --root 与插件 stateDir 须指同一目录；--params <file> 可显式覆盖 host-params.json 路径。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) {
        out[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          out[a.slice(2)] = next;
          i++;
        } else {
          out[a.slice(2)] = true;
        }
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

function failOut(msg) {
  process.stderr.write(msg + '\n');
  process.exit(2);
}

const args = parseArgs(process.argv.slice(2));
function readOption(name, usage) {
  const v = args[name];
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.trim() === '') failOut('precheck: --' + name + ' ' + usage);
  return v;
}
const rootArg = readOption('root', 'requires a directory value');
const stateArg = readOption('state', 'requires a directory value');
const paramsArg = readOption('params', 'requires a file path value');
const nowArg = readOption('now', 'requires a numeric value');
const ttlArg = readOption('ttl', 'requires a positive numeric value');
const stateDir = path.resolve(rootArg !== undefined ? rootArg : (stateArg || process.env.WORKFRAME_STATE_DIR || path.join(os.homedir(), '.dsh', 'workframe')));
const paramsPath = path.resolve(paramsArg || path.join(stateDir, 'host-params.json'));
const session = typeof args.session === 'string' ? args.session : '';
const declaredRaw = args.declared;
const now = nowArg !== undefined ? Number(nowArg) : Date.now();
const ttl = ttlArg !== undefined ? Number(ttlArg) : 120000;
if (!Number.isFinite(now)) failOut('precheck: --now must be a number');
if (!Number.isFinite(ttl) || ttl <= 0) failOut('precheck: --ttl must be a positive number');

const fails = [];
const reminders = [];

function fail(code, detail) {
  fails.push({ code, detail });
}

let params = null;
let paramsReadError = null;
try {
  params = JSON.parse(fs.readFileSync(paramsPath, 'utf8'));
} catch (err) {
  paramsReadError = err && err.code ? err.code : 'PARSE_ERROR';
}
if (!params || typeof params !== 'object' || Array.isArray(params)) {
  fail('params-missing', 'host-params 不存在或无法解析：' + paramsPath);
  params = {};
}

if (!session) fail('session-missing', '缺少 --session');

let declared = NaN;
if (declaredRaw !== undefined && declaredRaw !== true && String(declaredRaw).trim() !== '') {
  declared = Number(declaredRaw);
}
if (!Number.isInteger(declared) || declared <= 0) {
  fail('declared-invalid', '--declared 必须是正整数');
}

const allowMore = params.allowMore;
if (allowMore !== false) {
  fail('allow-more-not-false', 'allowMore 必须显式为 false；缺失按不放行处理');
}

let cap = params.cap;
if (typeof cap === 'string') cap = cap.trim() === '' ? NaN : Number(cap);
if (typeof cap !== 'number' || !Number.isFinite(cap) || cap <= 0) cap = 0;
cap = Math.floor(cap);

if (Number.isInteger(declared) && declared > cap) {
  fail('declared-over-cap', 'declared=' + declared + ' 超过 cap=' + cap + (cap === 0 ? '（空/null/0 按 0 处理）' : ''));
}

function normPath(p) {
  let s = path.resolve(p);
  if (process.platform === 'win32') s = s.toLowerCase();
  if (s.length > 1 && (s.endsWith('/') || s.endsWith('\\'))) s = s.slice(0, -1);
  return s;
}

const target = params.targetPath;
if (typeof target !== 'string' || target === '' || !path.isAbsolute(target)) {
  fail('target-missing', 'targetPath 必须是绝对路径');
}

let readPaths = params.readPaths;
if (!Array.isArray(readPaths) || readPaths.length === 0) {
  fail('readpaths-invalid', 'readPaths 必须是非空绝对路径数组');
  readPaths = [];
}

const targetNorm = typeof target === 'string' && target !== '' && path.isAbsolute(target) ? normPath(target) : null;
for (const rp of readPaths) {
  if (typeof rp !== 'string' || rp === '' || !path.isAbsolute(rp)) {
    fail('readpath-invalid', 'readPaths 含非绝对路径项');
    continue;
  }
  const rpNorm = normPath(rp);
  if (targetNorm !== null && targetNorm === rpNorm) {
    fail('path-equal', 'targetPath 与 readPaths 项规范化后完全相等：' + rpNorm);
  } else if (targetNorm !== null) {
    const sep = path.sep;
    if (targetNorm.startsWith(rpNorm + sep) || rpNorm.startsWith(targetNorm + sep)) {
      reminders.push({ code: 'path-prefix-overlap', detail: '目录前缀重叠，请人工确认：' + rpNorm });
    }
  }
}

const budgetBytes = params.budgetBytes;
const treeBytes = params.treeBytes;
const budgetOk = typeof budgetBytes === 'number' && Number.isFinite(budgetBytes) && budgetBytes > 0;
const treeOk = typeof treeBytes === 'number' && Number.isFinite(treeBytes) && treeBytes >= 0;
if (!budgetOk) fail('budget-unconfigured', 'budgetBytes 未配置或非正数');
if (!treeOk) fail('tree-bytes-unconfigured', 'treeBytes 未配置或为负数');
if (budgetOk && treeOk && treeBytes >= budgetBytes) {
  fail('tree-budget-insufficient', 'treeBytes=' + treeBytes + ' 不小于 budgetBytes=' + budgetBytes);
}

const verdict = fails.length === 0 ? 'pass' : 'fail';
let reserve = null;
if (verdict === 'pass') {
  fs.mkdirSync(stateDir, { recursive: true });
  const reservePath = path.join(stateDir, 'reserve.jsonl');
  let existing = '';
  try {
    existing = fs.readFileSync(reservePath, 'utf8');
  } catch {
    existing = '';
  }
  let lines = 0;
  for (let i = 0; i < existing.length; i++) if (existing[i] === '\n') lines++;
  const reserveId = 'r-' + lines + '-' + declared;
  reserve = { reserveId, declared, expiresAt: now + ttl };
  const record = {
    reserveId,
    session,
    declared,
    createdAt: now,
    expiresAt: reserve.expiresAt,
  };
  fs.appendFileSync(reservePath, JSON.stringify(record) + '\n', 'utf8');
}

const out = {
  verdict,
  session: session || null,
  declared: Number.isInteger(declared) ? declared : null,
  cap,
  allowMore: allowMore === undefined ? null : allowMore,
  fails,
  reminders,
  reserve,
};
process.stdout.write(JSON.stringify(out, null, 2) + '\n');
process.exit(verdict === 'pass' ? 0 : 1);
