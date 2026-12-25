# dsh-workframe · DSH 派单闸与综合框架 Skill 包

给 DeepSeek Harness（DSH）主控 Agent 用的「派单纪律 + 机器硬闸 + 工作落盘工具箱」：
既是一套文本 Skill（`SKILL.md` + `references/` 四卡），也是一个可注册进 profile 的 Cordis bundle 插件（`plugin/`），在 `tools/pre-execute` 层真实拦截违规派单。

> 🧪 **试用版（Trial）· v1.0.0-trial（2026-12-25）**
> 个人实践总结，非 DSH 官方产品。先在独立测试 profile 里试用，确认符合你的习惯后再挂进日常主 profile。

## 一、备注（本次更新了什么）

- **首次公开子包**：与仓库根目录的「认知四层方法论包」配套但相互独立，不安装根目录包也能单用本包。
- **核心机制**：派单工具（`subagent`、`subagent_fork`）发起前必须先经 `scripts/precheck.js` 写入一条 `reserve`（名额条）；插件钩子核对「模型该批 `assistant/message` 实际发出的派单 tool-call 块数 n」与「reserve 声明的 `declared`」。
  - `n > declared`（声明 1 实发 5 等超发）：**整批 0 新增放行**，全部返回 `kind: 'deny'`、`code: 'WORKFRAME_OVERDECLARED'`。
  - 无 reserve、reserve 过期、`declared > cap`、`cap` 为空/0：拒绝派单。
  - **主控白名单直通**：`read/write/edit/shell` 等非派单工具不受派单闸限制（避免「限额触线后主控连读写都废了」）。
  - 禁止子代理再派单（`origin='subagent'` / 深度>0）、禁止 PTC/`run_code` 内层派单（`exec.parent !== undefined`）、禁止同批边跑 precheck 边派单预支名额。
  - 审计逐路落盘（每路各写一条 `allow`/`deny` 审计，但名额消费按批只算一次）。
- **v1.0.0-trial 相对内部初稿的修正**：修好了 `cordis.patch.yml` bundle patch 格式（对齐 `dsh.bundle.patch` 与 `- insert:` 约定）；修好了测试判卷读取 `tool/result` 的真实字段位置（`data.message.toolCallId`）；审计改为逐路记录；移除手填证据假绿灯路径。

## 二、实测状态（诚实口径，不吹）

| 项目 | 结果 | 说明 |
|---|---|---|
| 包内脚本自测（表 1） | 8/8 通过 | `node tests/run.js` |
| 钩子模拟自测（表 2） | 13/13 通过 | 明确标注为「模拟」，不冒充真机 |
| 离线默认主表（三关 20 条） | 共 20／通 0／不通 0／判不了 20，判词「实测未验」 | **这是刻意设计**：没装插件跑真宿主时不许报 PASS |
| 独立真宿主 QA profile 实测 | **主表 20/20 通（关一 2/2、关二 3/3、关三 15/15），0 判不了**，双跑判卷逐字节一致 | 使用官方 `runProfile()` + `@deepseek-ai/dsh-base` + 真实 `ctx.tools.execute` 管线，导出真实 session `tool/call`、`tool/result` 事件驱动 `--mode=host` 判卷 |
| 包外独立钩子边界桩 | 15/15 通过 | 含跨会话串用 reserve、过期 reserve、混合批、`subagent_fork`、PTC 内层非派单放行等 |
| 宿主侧外部豁免（模型 429 限流 / 宿主并发池打满后的主控豁免） | **未验** | 判词如实报「主控证据已齐；宿主豁免未验」，需自行在目标宿主观察 |

## 三、安装与试用步骤

### 1. 准备插件目录
将本仓库的 `dsh-workframe/plugin` 目录放在本机固定位置（插件是 Cordis bundle，仅把 `SKILL.md` 拷进 skills 目录**不会**激活钩子）。

### 2. 注册进目标 profile
假设目标 profile 目录为 `<PROFILE_DIR>`（内含 `package.json` 与 `cordis.patch.yml`）：

1. 备份 `<PROFILE_DIR>/package.json` 与 `<PROFILE_DIR>/cordis.patch.yml`。
2. 在 `<PROFILE_DIR>/package.json` 的 `dependencies` 中加入：
   ```json
   "@local/dsh-workframe-guard": "link:<dsh-workframe/plugin 的绝对路径>"
   ```
   并在 `dsh.profile.bundles` 数组中加入 `"@local/dsh-workframe-guard"`。
   确认 `node_modules/@local/dsh-workframe-guard` 软链接指向该 `plugin` 目录（Windows 可用 `New-Item -ItemType SymbolicLink` 建立）。
3. 在 `<PROFILE_DIR>/cordis.patch.yml` 末尾追加顶层 `- id:` 项（**不要套 `- insert:`**，与 profile 内其他顶层插件项平级）：
   ```yaml
   - id: workframe-guard
     name: '@local/dsh-workframe-guard'
     config:
       stateDir: '<账本目录绝对路径，默认 ~/.dsh/workframe>'
       toolNames:
         - subagent
         - subagent_fork
   ```
   **不要在 `config` 里写 `cap`**：`cfg.cap` 优先级最高，写死会覆盖 `host-params.json`，导致调额度必须改配置重启。

### 3. 写限额参数文件 `host-params.json`
在 `stateDir` 下创建 `host-params.json`（缺文件或缺字段会导致全拒或 precheck 不通过）：
```json
{
  "cap": 4,
  "allowMore": false,
  "targetPath": "<本次写入目标绝对路径>",
  "readPaths": ["<允许读取目录绝对路径>"],
  "budgetBytes": 1048576,
  "treeBytes": 0
}
```
- `allowMore` 必须显式为 `false`；`cap` 为正整数；`targetPath` 不能等于 `readPaths` 中的目录。
- `budgetBytes > 0`、`treeBytes >= 0` 且 `treeBytes < budgetBytes`。

### 4. 重启宿主并做零成本自检
重启 DSH 宿主使 bundle 生效后：
```bash
node <dsh-workframe>/scripts/doctor.js --state <stateDir>
```
`doctor.js` 只读不联网，退出码 0 即可。不必一上来就在生产会话里跑真派单压测。

## 四、日常使用与工具脚本

### 主控派单纪律
每次准备派子代理前，**先跑 precheck 拿 reserve，再在同一批里发出派单工具调用**：
```bash
node scripts/precheck.js --state <stateDir> --session <当前真实sessionId> --declared <本批路数>
```
- reserve 默认有效期 **120 秒**（`--ttl` 可调，单位 ms），且**一批只消费一次**，下一批须重新 precheck。
- 若本次 `targetPath`/`readPaths`/预算与默认 `host-params.json` 不同，可用 `--params <本次params.json>` 传入临时参数文件。
- 不要手动清空或删除 `reserve.jsonl`、`consumed.jsonl`（行号参与 `reserveId` 生成，与已消费账本对应）。

### 附带的本地脚本（全部纯本地运行，不调用模型、不耗积分）
- `scripts/precheck.js`：派单前预检并写 `reserve.jsonl`（任一项 fail 不写状态）。
- `scripts/doctor.js`：只读环境与配置体检（区分本包拒绝码与输出预算守卫拒绝码）。
- `scripts/ledger.js` / `scripts/handoff-check.js`：工作账本追加与交接页头格式校验。
- `scripts/memo-roll.js` / `scripts/index-sync.js` / `scripts/selfcheck.js`：备忘滚动、索引同步与包自检。
- `scripts/leak-scan.js --denylist <非空词表.json> <目录>`：脱敏扫描；词表为空数组、文件缺失或 JSON 损坏时以退出码 `2` 判「判不了」，不报假干净。
- `node tests/run.js`：跑表 1（8 项脚本自测）+ 表 2（13 项钩子模拟）+ 主表离线口径（固定 20 判不了）。
- `node tests/run.js --mode=host --evidence <证据目录>`：仅当证据目录含从真实宿主 session 导出的 `host-events.jsonl`、插件 `audit.jsonl` 与 `test-windows.json` 绑定关系时才判真机主表；手填 `observation` 布尔值不会被采纳。

### 四张参考卡（`references/`）
- `judge.md`：四问判据与任务分类（探索性开放调研 `free` 限步数＋出口、「先记下不做」只登记待办不占派单路数、429 归因区分等）。
- `gates.md`：闸门清单与档位（并发池容量 vs 模型 429 分行、硬闸/软纪律/无闸门标注）。
- `verify.md`：三关验收表（关一 2 条、关二 3 条、关三 15 条＝三触发源×主控五项能力）与证据导出规范。
- `carriers.md`：四层载体与纪律对照（**表头明确：分类与载体纪律本身不产生执法约束**，执法由钩子与脚本承担）。

## 五、已知边界与避坑提醒

1. **429 归因**：`turn/end` 出现 `RATE_LIMIT/429` 时要区分「目标模型本身被限流」和「切换模型时上下文压缩（compaction）请求被限流（`context compaction failed`）」。若 profile 的 `summarizationProvider`/`summarizationModel` 固定指向一个正在限流的渠道，换任何新模型都会在压缩旧上下文时失败，新模型根本没收到请求。此时建议在原会话落交接页、开干净新会话直接选其他渠道模型，不要在厚上下文老会话里反复原地切模型。
2. **与输出预算守卫共存**：若同环境装有工具输出字节/token 预算守卫（如 budget-guard 类插件），`read` 等工具被拦时需先查 `doctor.js` 归因表区分拦截来源。本包只拦派单工具，不拦主控读写落盘。

## 六、引用与出处（References & Credits）

- **运行平台与插件机制**：DeepSeek Harness（DSH，`@deepseek-ai/dsh-base`、`dsh-tools`、`dsh-tool-subagent` 工具执行管线与 `tools/pre-execute` 瀑布事件）及 Cordis 插件系统（https://github.com/cordisjs/cordis ）。本包插件通过 Cordis bundle patch（`dsh.bundle.patch` 与 `- insert:` 补丁约定）挂载。
- **配套方法论**：本仓库根目录的认知四层自建体系（人格／长期记忆／知识库／工作记忆，见 `../SKILL.md`）。本包借用其「分类归属判据」与「载体纪律」思想，但明确**四层分类本身不产生执法约束**，硬约束全部落在本包插件钩子与校验脚本中。
- **格式参考**：插件 bundle 声明与挂载格式参照 DSH 生态中输出预算守卫类插件（budget-guard 类实现）的公开 bundle 约定，未复制其源码。
- **创作与协作署名**：由 **Linkbtn** 拍板需求与验收标准、**哈斯**（DSH 内 Agent）主体编码与多轮整改、**八戒**（WorkBuddy 内 Agent）制定验收判据、独立边界测试与真宿主 QA profile 实测驱动。2026-12-25 脱敏后公开。
- **文字引用格式**：`Linkbtn 等. dsh-workframe: DSH 派单闸与综合框架 Skill 包（v1.0.0-trial）[EB/OL]. (2026-12-25). https://github.com/Linkbtn/agent-persona-kit-public/tree/main/dsh-workframe`
- **许可证**：沿用本仓库根目录 `LICENSE`（MIT License，Copyright (c) 2026 Linkbtn）。欢迎试用与反馈问题，引用请保留出处与上述试用版说明。
