# carriers：载体与状态格式

## 一、状态目录

流程脚本运行数据根一律显式传 `--root <dir>`；`--root` 与插件配置 `stateDir` 同义，须指同一目录。统一推荐显式 `--root`，不默认依赖 `process.cwd()`。钩子自身解析顺序：钩子配置 `stateDir` → 环境变量 `WORKFRAME_STATE_DIR` → `~/.dsh/workframe`。`host-params.json` 放实例数据目录（`--root`／`stateDir` 所指目录），包内 `templates/host-params.json` 只是空位模板。

| 文件 | 写入方 | 内容 |
| --- | --- | --- |
| reserve.jsonl | precheck.js | 声明记录，一行一条 |
| consumed.jsonl | hooks.js | 已消费的 reserveId 与 batchKey |
| audit.jsonl | hooks.js | 每次 pre-execute 的 decision |
| warnings.jsonl | hooks.js | post-execute 非 allow 的告警 |
| turn-end.jsonl | hooks.js | 每个 turn/end 一行 |
| turn-end-counts.json | hooks.js | 按 reasonKind 累计 |
| host-params.json | 用户配置（放实例数据目录） | allowMore、cap、targetPath、readPaths、treeBytes、budgetBytes |

## 二、reserve.jsonl

- 一行一个 JSON：`{reserveId, session, declared, createdAt, expiresAt}`。
- `reserveId` 形如 `r-<已有换行数>-<declared>`；`createdAt` 为毫秒数；`expiresAt=createdAt+ttl`（ttl 默认 120000）。
- precheck 全部通过才创建目录并追加；任一 fail 不写任何状态。
- 钩子增量读该文件，按 `session`（或 `sessionId`）匹配最新未过期记录；`expiresAt` 存在且不晚于当前时间即跳过；坏行计 `bad` 跳过；缺 `reserveId` 补 `auto-<index>`。
- 消费：放行时若命中 reserve 记录，把 `reserveId` 加入已消费集合并向 consumed.jsonl 追加 `{reserveId, batchKey}`；同一 reserveId 只记一次。
- 过期或未命中 reserve 时，仍要求 `assistant/message` 缓存证明实发块数不超过声明与 cap，否则拒绝。

## 三、ledger 流水

- 路径：`<root>/ledger/<session>/events/<writer>.jsonl`；快照：`<root>/ledger/<session>/snapshots/<writer>.json`。
- `--session` 与 `--writer` 必填；writer 名字校验：非空，不是 `.` 或 `..`，不含 `/ \ : * ? " < > |` 与控制字符。
- 事件字段：`ts`（毫秒数或 ISO 转毫秒）、`writer`、`seq`（整数，默认已有行数+1）、`kind`（start|end|fail|retry|cancel|note）、`goalKey`、`id`（默认 `<writer>:<seq>`），可选 `note`。
- append：已有文件末尾无换行（残缺行）时报错退出，不猜、不补。
- snapshot：字节偏移只读到最后一个完整 `\n`；末行不完整报错并返回偏移、不写快照；逐行 JSON 解析失败也退出；原子写 `{writer, offset, events, lastTs, digest}`，`digest` 为已读字节的 sha256 hex。
- merge：读 events 下全部 `*.jsonl`（文件名排序），按 `(ts, writer, seq)` 升序；`--out` 原子写，否则逐行输出。
- report：按 `goalKey` 汇总 `{goalKey, starts, ended, failed, retried, cancelled, notes}`；`starts` 跨 id 累加，`cancel` 只加 `cancelled` 不减 `starts`。

## 四、模板

| 模板 | 用途 |
| --- | --- |
| templates/host-params.json | host-params 空位模板（只是空位，实际文件放实例数据目录）：allowMore=false、cap、targetPath、readPaths、treeBytes、budgetBytes |
| templates/work-item.md | 工作项：目标、声明数、cap、产出、回滚 |
| templates/handoff.md | 交接页：前三行头 + 已做／未做／下一步／回滚 |
| templates/notes-page.md | notes 页：前三行头 + 做了什么／实测未验／下一步／回滚 |
| templates/review-request.md | 送审件：被审路径、三表输出、已知限制、请验收 |
| templates/ledger-event.json | 单条 ledger 事件空位 |

## 五、激活边界

- 把本包拷入 `~/.dsh/skills/dsh-workframe/` 只激活 Skill 文本与脚本，**不会激活插件**。
- 插件实体在 `plugin/`：`hooks.js`、`package.json`（`"type":"module"`、`"exports":{".":"./hooks.js"}`、`"dsh":{"bundle":{"patch":"./cordis.patch.yml"}}`）、`cordis.patch.yml`（`- insert:` 固定 `id: workframe-guard`、包名 `@local/dsh-workframe-guard`、默认 `config: { toolNames: ['subagent', 'subagent_fork'] }`）。
- 钩子生效须用户拍板后，把 `plugin/` 以 `link:` 加进目标 profile 的 `dependencies`、列入 `dsh.profile.bundles`（推荐此路，照 `budget-guard`；或等价的 profile insert 方式），然后重载或重启宿主。
- profile patch 覆盖只按同 id（`workframe-guard`）改 `config`，不重复 insert。未完成注册＝未装插件。
- 装／未装以宿主进程内是否真触发钩子、有无本包决策证据为准，不以 skills 目录有文件为准。
- 本包不自动写任何 profile、bundles 或激活配置，不在真机装插件、不重启宿主；bundle 激活只写文档，等用户拍板。
- `cordis.patch.yml` 只是声明片段，复制包本身不生效。
- 宿主模式（`--mode host`）只在真机探针跑过、证据目录落盘后才使用；默认 `--mode script` 不声称宿主实测。
