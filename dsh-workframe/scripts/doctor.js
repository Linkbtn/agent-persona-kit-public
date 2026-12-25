#!/usr/bin/env node
// doctor：只读静态诊断；不请求模型、不起子代理、不探测宿主豁免。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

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

const args = parseArgs(process.argv.slice(2));
function failOut(msg) {
  process.stderr.write(msg + '\n');
  process.exit(2);
}
function readOption(name, usage) {
  const v = args[name];
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.trim() === '') failOut('doctor: --' + name + ' ' + usage);
  return v;
}
const rootArg = readOption('root', 'requires a directory value');
const stateArg = readOption('state', 'requires a directory value');
const paramsArg = readOption('host-params', 'requires a file path value');
const profileArg = readOption('profile', 'requires a directory value');
// --root <dir> 为实例数据根（与 --state 同义，优先于 --state）；脚本 --root 与插件 stateDir 须指同一目录。
const stateDir = path.resolve(rootArg !== undefined ? rootArg : (stateArg || process.env.WORKFRAME_STATE_DIR || path.join(os.homedir(), '.dsh', 'workframe')));
const paramsPath = path.resolve(paramsArg || path.join(stateDir, 'host-params.json'));
const profilePath = path.resolve(profileArg || path.join(os.homedir(), '.dsh', 'profiles'));

let params = null;
try {
  params = JSON.parse(fs.readFileSync(paramsPath, 'utf8'));
} catch {
  params = null;
}
const rawCap = params && typeof params === 'object' && Object.prototype.hasOwnProperty.call(params, 'cap') ? params.cap : null;
let effective = 0;
let capNote = '';
if (!params) {
  capNote = 'host-params 缺失或无法解析，cap 按 0，拒绝新派单';
} else if (typeof rawCap === 'string' && rawCap.trim() !== '' && Number.isFinite(Number(rawCap))) {
  effective = Number(rawCap) > 0 ? Math.floor(Number(rawCap)) : 0;
  capNote = '来自 host-params.json 的 cap';
} else if (typeof rawCap === 'number' && Number.isFinite(rawCap) && rawCap > 0) {
  effective = Math.floor(rawCap);
  capNote = '来自 host-params.json 的 cap';
} else {
  capNote = '空/null/0 按 0，拒绝新派单';
}

// interceptors 只从 profile 的启用声明结构化读取：
// 1) package.json 的 dsh.profile.bundles 是启用 bundle 清单，dependencies 仅安装、不列入；
// 2) cordis.patch.yml 只认第 0 列 `- ` 顶层条目，及其恰两空格缩进的 id/name/disabled/enabled 字段；
// 3) 不递归目录，不读 node_modules/plugins/日志/备份，不扫 config 子树、注释、环境变量名或任意文本。
// 条件开关（!!js 等）无法静态求值，按「不能确认启用」跳过；真机实际加载仍须另行观测。
const INTERCEPTOR_TOKENS = new Set(['guard', 'guards', 'gate', 'gates', 'workframe', 'budget', 'budgets']);
const ENTRY_FIELDS = new Set(['id', 'name', 'disabled', 'enabled']);
const interceptors = new Set();
let profileNote = '';
let profileReadIssue = false;

function isInterceptorName(s) {
  if (typeof s !== 'string' || s === '') return false;
  const tokens = s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase().split(/[^a-z0-9]+/);
  return tokens.some((t) => INTERCEPTOR_TOKENS.has(t));
}

function isOwnWorkframe(s) {
  const v = String(s).toLowerCase();
  return v === 'workframe-guard' || v === 'dsh-workframe-guard' || v.endsWith('/workframe-guard') || v.endsWith('/dsh-workframe-guard');
}

function scalarValue(raw) {
  const s = raw === undefined || raw === null ? '' : String(raw).trim();
  if (s === '') return '';
  if (s[0] === "'") {
    let out = '';
    for (let i = 1; i < s.length; i++) {
      if (s[i] === "'") {
        if (s[i + 1] === "'") {
          out += "'";
          i++;
        } else break;
      } else out += s[i];
    }
    return out;
  }
  if (s[0] === '"') {
    for (let i = 1; i < s.length; i++) {
      if (s[i] === '\\') {
        i++;
        continue;
      }
      if (s[i] === '"') {
        try {
          return JSON.parse(s.slice(0, i + 1));
        } catch {
          return s.slice(1, i);
        }
      }
    }
    return s;
  }
  return s.replace(/\s+#.*$/, '').trim();
}

function assignEntryField(entry, key, raw) {
  if (ENTRY_FIELDS.has(key)) entry[key] = scalarValue(raw);
}

function parsePatch(text) {
  const entries = [];
  let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    if (line.trim() === '' || /^\s*#/.test(line)) continue;
    if (/^-(?:\s|$)/.test(line)) {
      cur = { id: '', name: '', disabled: undefined, enabled: undefined };
      entries.push(cur);
      const m = /^-\s+([A-Za-z][\w-]*):(?:\s*(.*))?$/.exec(line);
      if (m) assignEntryField(cur, m[1], m[2]);
      continue;
    }
    if (!cur) continue;
    if (/^\s/.test(line)) {
      const m = /^ {2}([A-Za-z][\w-]*):(?:\s*(.*))?$/.exec(line);
      if (m) assignEntryField(cur, m[1], m[2]);
      continue;
    }
    cur = null;
  }
  return entries;
}

function isEntryEnabled(entry) {
  const d = entry.disabled === undefined ? '' : entry.disabled.toLowerCase();
  const en = entry.enabled === undefined ? '' : entry.enabled.toLowerCase();
  if (d !== '' && d !== 'true' && d !== 'false') return false;
  if (en !== '' && en !== 'true' && en !== 'false') return false;
  if (d === 'true' || en === 'false') return false;
  return true;
}

function collectProfile(dir, out) {
  const patchFile = path.join(dir, 'cordis.patch.yml');
  const pkgFile = path.join(dir, 'package.json');
  let entries = [];
  let bundles = [];
  try {
    entries = parsePatch(fs.readFileSync(patchFile, 'utf8'));
  } catch (err) {
    if (!err || err.code !== 'ENOENT') profileReadIssue = true;
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    const list = pkg && pkg.dsh && pkg.dsh.profile && Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : [];
    bundles = list.filter((x) => typeof x === 'string' && x !== '');
  } catch (err) {
    if (!err || err.code !== 'ENOENT') profileReadIssue = true;
  }
  const activeNames = new Set();
  const blockedNames = new Set();
  for (const entry of entries) {
    const enabled = isEntryEnabled(entry);
    for (const v of [entry.id, entry.name]) {
      if (!v) continue;
      if (enabled) activeNames.add(v);
      else blockedNames.add(v);
    }
    if (!enabled) continue;
    if (entry.id && isInterceptorName(entry.id)) {
      if (!isOwnWorkframe(entry.id)) out.add(entry.id);
    } else if (entry.name && isInterceptorName(entry.name)) {
      if (!isOwnWorkframe(entry.name)) out.add(entry.name);
    }
  }
  for (const bundle of bundles) {
    if (!isInterceptorName(bundle) || isOwnWorkframe(bundle)) continue;
    if (activeNames.has(bundle) || blockedNames.has(bundle)) continue;
    out.add(bundle);
  }
}

function listProfileDirs(root) {
  let st;
  try {
    st = fs.statSync(root);
  } catch {
    return null;
  }
  if (!st.isDirectory()) return [];
  let ents;
  try {
    ents = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return null;
  }
  const direct = ents.some((e) => e.isFile() && (e.name === 'cordis.patch.yml' || e.name === 'package.json'));
  if (direct) return [root];
  return ents
    .filter((e) => e.isDirectory() && e.name !== 'node_modules' && e.name !== '.plugin-manager')
    .map((e) => path.join(root, e.name))
    .sort();
}

if (!fs.existsSync(profilePath)) {
  profileNote = 'profile 路径不存在，interceptors 记空';
} else {
  const dirs = listProfileDirs(profilePath);
  if (dirs === null) {
    profileNote = 'profile 读取失败，interceptors 记空';
  } else {
    for (const dir of dirs) {
      try {
        collectProfile(dir, interceptors);
      } catch {
        profileReadIssue = true;
      }
    }
    if (profileReadIssue) profileNote = '部分 profile 文件读取或解析失败，仅列可确认项';
  }
}
const interceptorList = [...interceptors].sort();

const checks = [
  { id: 'rate-limit', label: '429 限流', status: '未验', detail: '只读配置，不发模型请求' },
  { id: 'concurrency', label: '并发容量', status: '未验', detail: '只读配置，不起子代理、不占池' },
  { id: 'cap', label: '声明上限', status: '未验', detail: '只读 host-params：effective=' + effective + '；' + capNote },
  { id: 'budget-guard', label: '输出预算守卫', status: '未验', detail: '只读归因表，不触发输出预算' },
  {
    id: 'interceptors',
    label: '已登记拦截插件',
    status: '未验',
    detail: interceptorList.length ? interceptorList.join(', ') : '未从 profile 读到匹配插件名' + (profileNote ? '；' + profileNote : ''),
  },
  { id: 'exempt', label: '宿主豁免探测', status: '未验', detail: '静态诊断无法证明宿主是否豁免；须真机探针' },
];

const out = {
  verdict: '未验',
  checks,
  cap: { raw: rawCap === undefined ? null : rawCap, effective, note: capNote },
  interceptors: interceptorList,
  budgetGuard: {
    name: 'dsh-budget-guard',
    sessionOutputLimitBytes: 61440,
    rescueTools: ['write', 'edit', 'apply_patch'],
    effect: '输出预算触顶后会硬拦 read（read 不在 rescueTools 内），read 失败不等于本包拦截',
  },
  attribution: {
    WORKFRAME_OVERDECLARED: 'workframe-guard 的 tools/pre-execute 硬闸拒绝：本批实发块数超过声明或 cap',
    ACTIVATION_LIMIT_REACHED: '宿主激活上限（非本包拦截）',
    DEPTH_EXCEEDED: '宿主嵌套深度上限（非本包拦截）',
    TOOL_BUDGET_EXCEEDED: 'dsh-budget-guard 工具输出预算硬拦',
    PROMPT_BUDGET_EXCEEDED: '提示词预算触顶（非本包拦截）',
    RATE_LIMIT: '模型 429 限流',
  },
  limits: [
    'v1 只管批内实发对声明与 cap；跨批并发靠宿主 maxActiveSubagents（写默认 8，若设置页改过以实时设置为准）。',
    'v1 拒绝 exec.parent 存在的 PTC 内层派单；派单须走直发工具。',
    '子代理窄口是软纪律，未配 agent_preset 的 ToolRestriction 前不强制收窄。',
    'doctor 只读静态；实时池占用与宿主豁免只能真机观测。maxDepth 写默认 1，若设置页改过以实时设置为准。',
  ],
};
process.stdout.write(JSON.stringify(out, null, 2) + '\n');
process.exit(0);
