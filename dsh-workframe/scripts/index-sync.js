#!/usr/bin/env node
// index-sync：扫 notes 顶层 *.md 的固定头三行，输出索引；--out 时原子写索引文件。
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--notes') out.notes = argv[++i];
    else if (a.startsWith('--notes=')) out.notes = a.slice(8);
    else if (a === '--out') out.out = argv[++i];
    else if (a.startsWith('--out=')) out.out = a.slice(6);
    else if (!a.startsWith('--')) out._.push(a);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.notes || args.notes === true) {
  process.stderr.write('index-sync: --notes <dir> is required\n');
  process.exit(2);
}
const notesDir = path.resolve(String(args.notes));
if (!fs.existsSync(notesDir) || !fs.statSync(notesDir).isDirectory()) {
  process.stderr.write('index-sync: notes dir missing\n');
  process.exit(2);
}

const files = fs.readdirSync(notesDir).filter((n) => n.endsWith('.md') && n !== 'INDEX.md').sort();
const entries = [];
const invalid = [];

function validDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

for (const name of files) {
  let text;
  try {
    text = fs.readFileSync(path.join(notesDir, name), 'utf8');
  } catch {
    invalid.push({ file: name, reason: 'unreadable' });
    continue;
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const lines = text.split(/\r?\n/);
  const L1 = lines[0] ?? '';
  const L2 = lines[1] ?? '';
  const L3 = lines[2] ?? '';
  let reason = null;
  if (!/^# \S/.test(L1)) reason = 'L1 须为「# 标题」';
  else if (!/^日期：(\d{4})-(\d{2})-(\d{2})$/.test(L2)) reason = 'L2 须为「日期：YYYY-MM-DD」';
  else if (!validDate(L2.slice(3))) reason = 'L2 日期无效';
  else if (!/^结论：\S/.test(L3)) reason = 'L3 须为「结论：…」';
  if (reason) {
    invalid.push({ file: name, reason });
    continue;
  }
  entries.push({ file: name, title: L1.slice(2).trim(), date: L2.slice(3), conclusion: L3.slice(3).trim() });
}

const out = { total: files.length, valid: entries.length, invalidCount: invalid.length, invalid, entries };

if (typeof args.out === 'string' && args.out !== '') {
  const target = path.resolve(args.out);
  const md = ['# notes 索引', '', '| 日期 | 标题 | 文件 | 结论 |', '| --- | --- | --- | --- |']
    .concat(entries.map((e) => '| ' + e.date + ' | ' + e.title.replace(/\|/g, '\\|') + ' | ' + e.file + ' | ' + e.conclusion.replace(/\|/g, '\\|') + ' |'))
    .join('\n') + '\n';
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = target + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, md, 'utf8');
  fs.renameSync(tmp, target);
}

process.stdout.write(JSON.stringify(out, null, 2) + '\n');
process.exit(0);
