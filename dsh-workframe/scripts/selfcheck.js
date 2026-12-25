#!/usr/bin/env node
// selfcheck：文本用语与交接口径告警；只告警不阻断，exit 恒 0。
import fs from 'node:fs';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file') out.file = argv[++i];
    else if (a.startsWith('--file=')) out.file = a.slice(7);
    else if (a === '--text') out.text = argv[++i];
    else if (a.startsWith('--text=')) out.text = a.slice(7);
    else if (!a.startsWith('--')) out._.push(a);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
let text = '';
if (typeof args.file === 'string') {
  try {
    text = fs.readFileSync(args.file, 'utf8');
  } catch {
    process.stderr.write('selfcheck: cannot read file\n');
    process.exit(2);
  }
} else if (typeof args.text === 'string') {
  text = args.text;
} else if (args._[0] && args._[0] !== '-') {
  try {
    text = fs.readFileSync(args._[0], 'utf8');
  } catch {
    process.stderr.write('selfcheck: cannot read file\n');
    process.exit(2);
  }
} else {
  text = fs.readFileSync(0, 'utf8');
}
if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

const BANNED = ['完' + '成', '定' + '稿', '完' + '善'];
const CLAIM = 'PA' + 'SS';
const ALLCLAIM = '全' + '过';
const NEG = /不许|不得|禁|非|不报|否定|勿/;

const warnings = [];
const lines = text.split(/\r?\n/);
for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  for (const w of BANNED) {
    if (line.includes(w)) warnings.push({ code: 'banned-word', detail: '第 ' + (i + 1) + ' 行含禁词：' + w });
  }
  if (line.includes(CLAIM) && !NEG.test(line)) {
    warnings.push({ code: 'affirmative-claim', detail: '第 ' + (i + 1) + ' 行含肯定式判词，且该行无否定词' });
  }
  if (line.includes(ALLCLAIM) && !NEG.test(line)) {
    warnings.push({ code: 'all-pass-claim', detail: '第 ' + (i + 1) + ' 行含全量判词，且该行无否定词' });
  }
}
if (!text.includes('回滚')) warnings.push({ code: 'missing-rollback', detail: '未出现「回滚」' });
if (!text.includes('实测未验')) warnings.push({ code: 'missing-unverified', detail: '未出现「实测未验」' });

const out = { verdict: warnings.length ? 'warn' : 'clean', warnings };
process.stdout.write(JSON.stringify(out, null, 2) + '\n');
process.exit(0);
