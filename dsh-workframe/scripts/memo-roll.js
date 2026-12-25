#!/usr/bin/env node
// memo-roll：按字节上限把最旧的「## 」块搬到归档文件，先归档回读验证，再原子重写原文件。
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--file') out.file = argv[++i];
    else if (a.startsWith('--file=')) out.file = a.slice(7);
    else if (a === '--max-bytes') out.maxBytes = argv[++i];
    else if (a.startsWith('--max-bytes=')) out.maxBytes = a.slice(12);
    else if (a === '--archive') out.archive = argv[++i];
    else if (a.startsWith('--archive=')) out.archive = a.slice(10);
    else if (!a.startsWith('--')) out._.push(a);
  }
  return out;
}

function die(msg, code = 2) {
  process.stderr.write('memo-roll: ' + msg + '\n');
  process.exit(code);
}

const args = parseArgs(process.argv.slice(2));
if (!args.file || args.file === true) die('--file <memo.md> is required');
const file = path.resolve(String(args.file));
const maxBytes = args.maxBytes !== undefined ? Number(args.maxBytes) : 8192;
if (!Number.isFinite(maxBytes) || maxBytes <= 0) die('--max-bytes must be a positive number');
const archive = args.archive && args.archive !== true ? path.resolve(String(args.archive)) : file + '.archive.md';
const dryRun = args.dryRun === true;

let raw;
try {
  raw = fs.readFileSync(file);
} catch {
  die('cannot read memo file');
}
const text = raw.toString('utf8');
const beforeBytes = raw.length;
const NOTE = '口径已闭、实体待实测';

function atomicWrite(target, data) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = target + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, data, 'utf8');
  fs.renameSync(tmp, target);
}

function baseOut(verdict, extra) {
  return {
    verdict,
    note: NOTE,
    file,
    archive,
    beforeBytes,
    afterBytes: beforeBytes,
    maxBytes,
    moved: 0,
    movedHeadings: [],
    dryRun,
    ...extra,
  };
}

if (beforeBytes <= maxBytes) {
  process.stdout.write(JSON.stringify(baseOut('noop', {}), null, 2) + '\n');
  process.exit(0);
}

const lines = text.split('\n');
const headingIdx = [];
for (let i = 0; i < lines.length; i++) if (/^## /.test(lines[i])) headingIdx.push(i);
if (headingIdx.length < 2) {
  process.stdout.write(JSON.stringify(baseOut('fail', { reason: 'not-enough-blocks' }), null, 2) + '\n');
  process.exit(1);
}
const preamble = lines.slice(0, headingIdx[0]);
const blocks = [];
for (let i = 0; i < headingIdx.length; i++) {
  const start = headingIdx[i];
  const end = i + 1 < headingIdx.length ? headingIdx[i + 1] : lines.length;
  blocks.push(lines.slice(start, end));
}

let chosen = null;
for (let k = 1; k <= blocks.length - 1; k++) {
  const remaining = [...preamble, ...blocks.slice(k).flat()];
  const pointer = '> 已归档：' + archive + '（最旧 ' + k + ' 块）';
  const body = remaining.join('\n').replace(/\n*$/, '\n') + '\n' + pointer + '\n';
  if (Buffer.byteLength(body, 'utf8') <= maxBytes) {
    chosen = { k, body, pointer };
    break;
  }
}
if (!chosen) {
  process.stdout.write(JSON.stringify(baseOut('fail', { reason: 'cannot-fit-with-one-block-left' }), null, 2) + '\n');
  process.exit(1);
}

const movedBlocks = blocks.slice(0, chosen.k);
const movedText = movedBlocks.map((b) => b.join('\n')).join('\n').replace(/\n*$/, '\n');
const movedHeadings = movedBlocks.map((b) => b[0]).filter((l) => /^## /.test(l));
const afterBytes = Buffer.byteLength(chosen.body, 'utf8');

let archiveNext;
if (fs.existsSync(archive)) {
  const prev = fs.readFileSync(archive, 'utf8');
  archiveNext = prev.replace(/\n*$/, '\n') + '\n' + movedText;
} else {
  archiveNext = '# 归档：' + path.basename(file) + '\n' + NOTE + '\n\n' + movedText;
}

if (!dryRun) {
  atomicWrite(archive, archiveNext);
  const back = fs.readFileSync(archive, 'utf8');
  const missing = movedHeadings.filter((h) => !back.includes(h));
  if (missing.length > 0) die('archive verify failed', 1);
  atomicWrite(file, chosen.body);
}

process.stdout.write(
  JSON.stringify(
    baseOut('move', {
      afterBytes: dryRun ? beforeBytes : afterBytes,
      moved: chosen.k,
      movedHeadings,
      pointer: chosen.pointer,
    }),
    null,
    2,
  ) + '\n',
);
process.exit(0);
