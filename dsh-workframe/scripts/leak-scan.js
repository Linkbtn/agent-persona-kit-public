#!/usr/bin/env node
// leak-scan：按本地 denylist（不入包）加内置拼接模式扫描包目录。
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--denylist') {
      out.denylist = argv[++i];
    } else if (a === '--pkg') {
      out.pkg = argv[++i];
    } else if (a.startsWith('--denylist=')) {
      out.denylist = a.slice('--denylist='.length);
    } else if (a.startsWith('--pkg=')) {
      out.pkg = a.slice('--pkg='.length);
    } else if (a.startsWith('--')) {
      out[a.slice(2)] = true;
    } else {
      out._.push(a);
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const pkgDir = path.resolve(args.pkg || args._[0] || '');
const denyPath = args.denylist ? path.resolve(args.denylist) : '';

function undecided(reason, extra) {
  process.stderr.write('leak-scan: ' + reason + '\n');
  process.stdout.write(
    JSON.stringify({ verdict: 'undecided', assertion: '判不了', reason, denylistTerms: 0, filesScanned: 0, hits: [], builtinHits: [], ...extra }, null, 2) + '\n',
  );
  process.exit(2);
}

if (!pkgDir || !fs.existsSync(pkgDir) || !fs.statSync(pkgDir).isDirectory()) {
  undecided('包目录不存在或不是目录');
}
if (!denyPath) undecided('未传 --denylist <本地清单路径>');

let raw;
try {
  raw = fs.readFileSync(denyPath, 'utf8');
} catch {
  undecided('denylist 清单不存在或不可读');
}
let terms;
try {
  terms = JSON.parse(raw);
} catch {
  undecided('denylist 清单 JSON 解析失败');
}
if (!Array.isArray(terms)) undecided('denylist 清单不是数组');
if (terms.length === 0) undecided('denylist 清单为空数组，不能作为脱敏断言依据');
if (!terms.every((t) => typeof t === 'string' && t.length > 0)) {
  undecided('denylist 清单必须全部是非空字符串');
}

const BUILTIN_STRINGS = [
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
const PRIVATE_A = 'C' + '1';
const PRIVATE_B = 'G' + '1';
const BUILTIN_REGEX = [
  { label: PRIVATE_A + ' 私域代号', re: new RegExp('(^|[^A-Za-z0-9])' + PRIVATE_A + '([^A-Za-z0-9]|$)') },
  { label: PRIVATE_B + ' 私域代号', re: new RegExp('(^|[^A-Za-z0-9])' + PRIVATE_B + '([^A-Za-z0-9]|$)') },
  { label: 'notes 必读依赖', re: new RegExp('\\.dsh[\\\\/]+notes') },
];

function walk(dir, out) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (ent.isFile()) out.push(full);
  }
}

const files = [];
walk(pkgDir, files);

const hits = [];
const builtinHits = [];
let filesScanned = 0;
for (const file of files) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  filesScanned++;
  const rel = path.relative(pkgDir, file).split(path.sep).join('/');
  const lines = text.split('\n');
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    for (const term of terms) {
      let idx = line.indexOf(term);
      let guard = 0;
      while (idx !== -1 && guard < 20) {
        hits.push({ term, file: rel, line: li + 1 });
        idx = line.indexOf(term, idx + term.length);
        guard++;
      }
    }
    for (const s of BUILTIN_STRINGS) {
      if (line.includes(s)) builtinHits.push({ term: s, file: rel, line: li + 1 });
    }
    for (const { label, re } of BUILTIN_REGEX) {
      if (re.test(line)) builtinHits.push({ term: label, file: rel, line: li + 1 });
    }
  }
}

const clean = hits.length === 0 && builtinHits.length === 0;
const out = {
  verdict: clean ? 'clean' : 'leak',
  denylistTerms: terms.length,
  filesScanned,
  hits: hits.slice(0, 200),
  builtinHits: builtinHits.slice(0, 200),
};
process.stdout.write(JSON.stringify(out, null, 2) + '\n');
process.exit(clean ? 0 : 1);
