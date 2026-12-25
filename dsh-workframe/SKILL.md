---
name: dsh-workframe
description: DSH 派单声明闸与三关验收脚本框架：precheck 四项硬条件、workframe-guard 批内计数钩子、ledger/handoff 流水与静态 doctor 归因。
---

# dsh-workframe

## 一、定位

把「先声明、再派单、后验收」落成可跑的脚本与钩子逻辑：派单前用 `precheck.js` 核四项硬条件并写 reserve；宿主内由 `workframe-guard` 在 `tools/pre-execute` 核对本批实发块数对声明与 cap；验收分三张表各记各的数，没有宿主证据只写「实测未验」。

## 二、何时使用

- 要在一次回复里派出多个子代理，需要先声明个数并留账。
- 要验收一个 DSH 插件或 Skill 包：结构、脚本自测、钩子模拟、宿主实测分表报数。
- 要查 read 被硬拦的归因、要只读看当前 cap 与已登记拦截插件。
- 要滚动维护有字节上限的备忘、或按固定头三行同步索引。

不用于：替用户改 profile 或安装插件（本包不自动写 profile、不在真机装插件）；发模型请求；起子代理；替代宿主自身的并发限制。

## 三、工作流

### 3.1 立工作项

复制 `templates/work-item.md` 填目标、目标文件、声明数、cap、产出与回滚。口径报数（declared、cap）与实体报数分开写。

### 3.2 声明与四项硬条件

先写 `host-params.json`（放实例数据目录，即 `--root`／插件 `stateDir` 所指目录；包内 `templates/host-params.json` 只是空位模板）：`allowMore` 必须显式 `false`，`cap` 为正整数，`targetPath` 为绝对路径，`readPaths` 为非空绝对路径数组且不与 targetPath 完全相等，`treeBytes` 小于 `budgetBytes`。再跑：

`node scripts/precheck.js --root <dir> --params <host-params.json> --session <id> --declared <n>`

四项硬条件精确为：`允许再派 !== false`（缺失也算 FAIL）、`declared > cap`（cap 空按 0）、产物路径重叠（规范化绝对路径完全相等 → FAIL；仅目录前缀重叠 → reminder）、树预算不足（树预算空位未配 → 拒新派单 FAIL 并注明未配置）。四项全部满足才追加 reserve.jsonl 并 exit 0；任一 fail 输出 `fails[].code` 并 exit 1，不写状态。六要素缺项只进 `reminders`，不 FAIL。

### 3.3 宿主内派单

宿主加载 `workframe-guard` 后，每个 `assistant/message` 事件同步数出 `tool-call` 块并缓存；随后每次 `tools/pre-execute` 拿同批缓存比对声明与 cap。派单走直发工具；`exec.parent` 存在的 PTC 内层调用一律拒绝。`!exec.agent` 的调用放行且不记账。被拒时看 `error.code`：本包为 `WORKFRAME_OVERDECLARED`。

### 3.4 账本与证据

`ledger.js append` 记 `start|end|fail|retry|cancel|note`，`writer` 与 `--session` 必填；`snapshot` 记 offset、events、lastTs、digest，字节偏移只读到最后一个完整换行，末行不完整报错并返回偏移；`merge` 按 `(ts, writer, seq)` 升序合并；`report` 按 goalKey 汇总，`goalKey` 跨 `id` 累计 `start`，`cancel` 不冲销已发 `start`。流水只在末尾完整换行时追加，残缺行报错不猜。验收证据按 `references/verify.md` 的 host-evidence 格式落到证据目录。

### 3.5 子代理账本

子代理不得再派单；只写自身账本流水（`ledger.js --writer <子代理名>`）与报告骨架，不改主账本，不写验收判词。这一条是软纪律（非阻断提醒，永不拦读）：靠派单包边界约定，未配 `agent_preset` 的 `ToolRestriction` 前宿主不强制收窄；`hooks.js` 不得以此为由硬拦子代理 `read`／`write`（永不拦读与误伤报告落盘）。

### 3.6 验收与交接

跑 `node tests/run.js`（默认 script 模式）得表 1、表 2；真机探针跑过后用 `--mode host --evidence <dir>` 得表 3。交接页用 `handoff-check.js` 验前三行头、下一步、回滚；notes 页用 `selfcheck.js` 查禁词与判词。收尾只写「请验收」，并给出回滚办法。

## 四、脚本

| 脚本 | 说明 | 用法 |
| --- | --- | --- |
| scripts/precheck.js | 四项硬条件全部满足才追加 reserve | `node scripts/precheck.js --root <dir> --params <file> --session <id> --declared <n>` |
| scripts/leak-scan.js | 本地 denylist 加内置模式扫包目录 | `node scripts/leak-scan.js --denylist <file> <pkgdir>` |
| scripts/doctor.js | 只读静态诊断，六项未验加归因表；禁止主动打模型撞 429、禁止真起满子代理撞池；探不到 `configured:false` 留空位保守按 `cap=0`、正常 exit 0；同时输出 profile 中已启用的其他拦截插件名（如 `budget-guard`） | `node scripts/doctor.js --root <dir> [--profile <path>]` |
| scripts/ledger.js | 追加式流水 append/snapshot/merge/report | `node scripts/ledger.js append --root <dir> --session <s> --writer <w> --kind start --ts <ms> --goal <k>` |
| scripts/handoff-check.js | 交接页头三行与下一步/回滚检查 | `node scripts/handoff-check.js --file <md>` |
| scripts/selfcheck.js | 禁词与判词告警，exit 恒 0 | `node scripts/selfcheck.js --file <md>` 或 `--text "…"` |
| scripts/index-sync.js | 扫顶层 *.md 固定头三行出索引 | `node scripts/index-sync.js --notes <dir> [--out <file>]` |
| scripts/memo-roll.js | 超字节上限搬最旧块到归档并留指针 | `node scripts/memo-roll.js --file <md> [--max-bytes 8192] [--dry-run]` |

## 五、钩子与激活

- 三个钩子：`tools/pre-execute`（prepend 注册，硬闸；只拦 `toolNames` 派单工具，非派单工具一律放行；白名单仅豁免本包钩子，豁免不了宿主池与同机其他拦截插件）、`tools/post-execute`（软纪律，原样返回）、`session/event`（只记账）。钩子内禁止发起任何 LLM 调用；`post-execute`／`session/event` 回调 try/catch 兜底只记本地日志，不抛断宿主。
- 默认配置：`toolNames: ["subagent", "subagent_fork"]`；cap 读 `host-params.json`，也可由钩子配置 `cap` 覆盖。
- 插件实体：`plugin/` 必须有 `hooks.js`、`package.json`（`"type":"module"`、`"exports":{".":"./hooks.js"}`、`"dsh":{"bundle":{"patch":"./cordis.patch.yml"}}`）、`cordis.patch.yml`（`- insert:` 固定 `id: workframe-guard`、包名 `@local/dsh-workframe-guard`、默认 `config: { toolNames: ['subagent', 'subagent_fork'] }`）。
- 安装边界：把本包拷入 `~/.dsh/skills/dsh-workframe/` 只激活 Skill 文本与脚本，不会激活插件。钩子生效须用户拍板后，把 `plugin/` 以 `link:` 加进目标 profile 的 `dependencies`、列入 `dsh.profile.bundles`（推荐此路，照 `budget-guard`；或等价的 profile insert 方式），然后重载或重启宿主。
- profile patch 覆盖只按同 id（`workframe-guard`）改 `config`，不重复 insert。未完成注册＝未装插件。
- 装／未装以宿主进程内是否真触发钩子、有无本包决策证据为准，不以 skills 目录有文件为准。
- `cordis.patch.yml` 只是声明片段，复制包本身不生效。bundle 激活只写文档，等用户拍板；本包不自动替用户写 profile 或 bundles、不在真机装插件、不重启宿主。
- `--mode host` 只在真机探针跑过、证据齐全后才用；默认 script 模式的表 3 一律「判不了」。

## 六、限制

1. v1 只管批内实发对声明与 cap，不跨批累计；跨批并发靠宿主 `maxActiveSubagents`（默认 8，若设置页改过以实时设置为准），cap=2 不承诺任意时刻不超过 2 个。
2. v1 拒绝 `exec.parent !== undefined` 的 PTC 内层派单；派单须走直发工具。
3. 子代理窄口是软纪律；未配 `agent_preset` 的 `ToolRestriction` 前不会强制收窄，未来启用须先确认 profile 已配 preset，否则可能 `PRESET_UNAVAILABLE` 或 `PRESET_NOT_ALLOWED`。
4. doctor 只读静态；实时池占用与宿主豁免只能真机观测，`maxDepth`/`maxActiveSubagents` 是 `volatile()`，默认 1/8 须以设置页实时值为准。doctor 铁律：禁止主动打模型撞 429、禁止真起满子代理撞池；探不到 `configured:false` 留空位保守按 `cap=0`，正常 exit 0；同时输出 profile 中已启用的其他拦截插件名（如 `budget-guard`）。

口径已闭、实体待实测。
