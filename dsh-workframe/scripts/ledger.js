#!/usr/bin/env node
// ledger：跨 writer 的追加式流水；append / snapshot / merge / report 四个子命令。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const KINDS = ['start', 'end', 'fail', 'retry', 'cancel', 'note'];

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) out[a.slice(2, eq)] = a.slice(eq + 1);
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) out[a.slice(2)] = argv[++i];
      else out[a.slice(2)] = true;
    } else out._.push(a);
  }
  return out;
}

function die(msg, code = 2) {
  process.stderr.write('ledger: ' + msg + '\n');
  process.exit(code);
}

function validName(s) {
  return typeof s === 'string' && s.length > 0 && s !== '.' && s !== '..' && !/[\/\\:*?"<>|\u0000-\u001f]/.test(s);
}

function parseTs(v) {
  if (v === undefined || v === true) return NaN;
  if (/^-?\d+(\.\d+)?$/.test(String(v).trim())) return Number(v);
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : NaN;
}

function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, data, 'utf8');
  fs.renameSync(tmp, file);
}

function readComplete(file) {
  const buf = fs.readFileSync(file);
  if (buf.length > 0 && buf[buf.length - 1] !== 0x0a) {
    die('incomplete trailing line: ' + file, 1);
  }
  const text = buf.toString('utf8');
  const lines = text.split('\n').filter((l) => l !== '');
  const records = [];
  for (let i = 0; i < lines.length; i++) {
    try {
      const r = JSON.parse(lines[i]);
      if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('not object');
      records.push(r);
    } catch {
      die('bad json line ' + (i + 1) + ' in ' + file, 1);
    }
  }
  return { buf, lines, records };
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];
const root = args.root && args.root !== true ? path.resolve(String(args.root)) : '';
if (!root) die('--root is required');

function writerFile(ext, sub) {
  if (!validName(args.session)) die('--session missing or invalid');
  if (!validName(args.writer)) die('--writer missing or invalid');
  return path.join(root, 'ledger', String(args.session), sub, String(args.writer) + '.' + ext);
}

if (cmd === 'append') {
  const file = writerFile('jsonl', 'events');
  if (!KINDS.includes(args.kind)) die('--kind must be one of ' + KINDS.join('|'));
  const ts = parseTs(args.ts);
  if (!Number.isFinite(ts)) die('--ts must be epoch ms or ISO date');
  let existing = '';
  if (fs.existsSync(file)) existing = fs.readFileSync(file, 'utf8');
  if (existing.length > 0 && !existing.endsWith('\n')) die('incomplete trailing line: ' + file, 1);
  const count = existing === '' ? 0 : existing.split('\n').length - 1;
  let seq;
  if (args.seq !== undefined && args.seq !== true) {
    seq = Number(args.seq);
    if (!Number.isInteger(seq)) die('--seq must be an integer');
  } else seq = count + 1;
  const goalKey = typeof args['goal-key'] === 'string' ? args['goal-key'] : typeof args.goal === 'string' ? args.goal : '';
  const id = typeof args.id === 'string' && args.id !== '' ? args.id : String(args.writer) + ':' + seq;
  const record = { ts, writer: String(args.writer), seq, kind: args.kind, goalKey, id };
  if (typeof args.note === 'string') record.note = args.note;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(record) + '\n', 'utf8');
  process.stdout.write(JSON.stringify(record) + '\n');
} else if (cmd === 'snapshot') {
  const file = writerFile('jsonl', 'events');
  if (!fs.existsSync(file)) die('events file missing: ' + file, 1);
  const { buf, records } = readComplete(file);
  let lastTs = null;
  for (const r of records) if (typeof r.ts === 'number' && (lastTs === null || r.ts > lastTs)) lastTs = r.ts;
  const snap = {
    writer: String(args.writer),
    offset: buf.length,
    events: records.length,
    lastTs,
    digest: crypto.createHash('sha256').update(buf).digest('hex'),
  };
  const out = writerFile('json', 'snapshots');
  atomicWrite(out, JSON.stringify(snap, null, 2) + '\n');
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
} else if (cmd === 'merge') {
  const dir = path.join(root, 'ledger', String(args.session), 'events');
  let names = [];
  if (fs.existsSync(dir)) names = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')).sort();
  const all = [];
  for (const n of names) {
    const { records } = readComplete(path.join(dir, n));
    all.push(...records);
  }
  all.sort((a, b) => {
    const at = typeof a.ts === 'number' ? a.ts : 0;
    const bt = typeof b.ts === 'number' ? b.ts : 0;
    if (at !== bt) return at - bt;
    const aw = String(a.writer ?? '');
    const bw = String(b.writer ?? '');
    if (aw !== bw) return aw < bw ? -1 : 1;
    return (Number(a.seq) || 0) - (Number(b.seq) || 0);
  });
  if (typeof args.out === 'string' && args.out !== '') {
    const out = path.resolve(args.out);
    atomicWrite(out, all.map((r) => JSON.stringify(r)).join('\n') + (all.length ? '\n' : ''));
    process.stdout.write(JSON.stringify({ ok: true, count: all.length, out }) + '\n');
  } else {
    for (const r of all) process.stdout.write(JSON.stringify(r) + '\n');
  }
} else if (cmd === 'report') {
  if (!validName(args.session)) die('--session missing or invalid');
  const dir = path.join(root, 'ledger', String(args.session), 'events');
  let names = [];
  if (fs.existsSync(dir)) names = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')).sort();
  const goals = new Map();
  for (const n of names) {
    const { records } = readComplete(path.join(dir, n));
    for (const r of records) {
      const key = typeof r.goalKey === 'string' ? r.goalKey : '';
      if (!goals.has(key)) goals.set(key, { goalKey: key, starts: 0, ended: 0, failed: 0, retried: 0, cancelled: 0, notes: 0 });
      const g = goals.get(key);
      if (r.kind === 'start') g.starts++;
      else if (r.kind === 'end') g.ended++;
      else if (r.kind === 'fail') g.failed++;
      else if (r.kind === 'retry') g.retried++;
      else if (r.kind === 'cancel') g.cancelled++;
      else if (r.kind === 'note') g.notes++;
    }
  }
  const list = [...goals.values()].sort((a, b) => (a.goalKey < b.goalKey ? -1 : a.goalKey > b.goalKey ? 1 : 0));
  process.stdout.write(JSON.stringify({ session: String(args.session), goals: list }, null, 2) + '\n');
} else {
  die('usage: ledger.js append|snapshot|merge|report --root <dir> ...');
}
