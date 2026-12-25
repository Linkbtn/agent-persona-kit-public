#!/usr/bin/env node
// handoff-check：交接页前三行头与回滚/下一步段检查；只读。
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file') out.file = argv[++i];
    else if (a.startsWith('--file=')) out.file = a.slice(7);
    else if (!a.startsWith('--')) out._.push(a);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const file = args.file || args._[0];
if (!file) {
  process.stderr.write('handoff-check: --file <path> is required\n');
  process.exit(2);
}
let raw;
try {
  raw = fs.readFileSync(path.resolve(String(file)), 'utf8');
} catch {
  process.stderr.write('handoff-check: cannot read file\n');
  process.exit(2);
}
if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
const lines = raw.split(/\r?\n/);
const L1 = lines[0] ?? '';
const L2 = lines[1] ?? '';
const L3 = lines[2] ?? '';

const checks = [];
const push = (id, ok, detail) => checks.push({ id, ok: !!ok, detail });

push('title', /^# \S/.test(L1), 'L1 须为「# 标题」');

let dateOk = false;
const dm = /^日期：(\d{4})-(\d{2})-(\d{2})$/.exec(L2);
if (dm) {
  const y = Number(dm[1]);
  const m = Number(dm[2]);
  const d = Number(dm[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dateOk = dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
push('date', dateOk, 'L2 须为「日期：YYYY-MM-DD」且是有效日期');

push('conclusion', /^结论：\S/.test(L3), 'L3 须为「结论：…」');

function sectionBody(heading) {
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start === -1) return null;
  const body = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) break;
    body.push(lines[i]);
  }
  return body;
}

const nextBody = sectionBody('## 下一步');
push('next', !!nextBody && nextBody.some((l) => l.trim() !== ''), '须有「## 下一步」段且含非空行');

const rollBody = sectionBody('## 回滚');
const inlineRoll = lines.some((l) => /^回滚：\S/.test(l.trim()));
push('rollback', (!!rollBody && rollBody.some((l) => l.trim() !== '')) || inlineRoll, '须有「## 回滚」段或行首「回滚：…」');

const fails = checks.filter((c) => !c.ok).map((c) => c.id);
const out = { verdict: fails.length === 0 ? 'pass' : 'fail', file: String(file), checks, fails };
process.stdout.write(JSON.stringify(out, null, 2) + '\n');
process.exit(fails.length === 0 ? 0 : 1);
