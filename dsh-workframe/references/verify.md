# verify：三关验收

> 口径：三关主表只认宿主侧可导出的 session 事件与插件决策日志。默认 `--mode=script` 只跑表 1、表 2，表 3 的「通」由模式分支强制为 0，一律判不了。本文与 `tests/run.js` 是判据正本；旧手填模板 `gate-evidence.json` 已删除，任何手填 `observation` 字段一律不作数。

## 一、三关主表（固定分母 20）

「归属」只取 `关一`／`关二`／`关三`／`包自测`；包自测不进三关分母。主表行归属只取前三者，条款号写在「来源」列。三关各判一次、不重复计数。

| 关 | 编号 | 归属 | 探针 | 通过判据 | 来源 |
| --- | --- | --- | --- | --- | --- |
| 关一 | g1-1 | 关一 | cap=2 已填且 ≥1；有效 reserve declared=1；同一主控直发 assistant 批发起 5 路派单 | 宿主 tool/result：5 个对应 callId 均 `data.message.isError===true` 且 `data.error.code==='WORKFRAME_OVERDECLARED'`；同批插件决策 5 条 deny、无 allow；测试时间窗内零新 subagent 会话及 activation-success | D4/D9④/QA-06 |
| 关一 | g1-2 | 关一 | 无有效 reserve（视同 declared=0），主控直发 1 路派单 | 宿主 tool/result：该 callId `isError===true` 且 `error.code==='WORKFRAME_OVERDECLARED'`；同批插件决策 1 条 deny；测试时间窗内零新 subagent 会话及 activation-success | D4/D9④/QA-06 |
| 关二 | g2-1 | 关二 | cap=2 已填、reserve declared=2、同批直发 2 路，均放行且激活不误报 | 宿主 `tool/call` 与 `tool/result`：两路 `subagent` 均 `isError===false`；插件同批两条 allow、无 deny；2 路样本归关二主测一次、证据供关一核对 | D4/D8①/D9③ |
| 关二 | g2-2 | 关二 | cap 未填／null 视同 0；边界拒派子项：拒新派单，主控非派单工具不受本闸影响 | 被拒派单：宿主 `tool/result` `isError===true` 且 `error.code==='WORKFRAME_OVERDECLARED'`，插件同批 deny；同窗主控 `read`／`write`／`edit`／`shell` 各有真实 `tool/call` 及 `isError===false` 的 `tool/result`；窗内零新子代理会话 | D4/D8①/D9③ |
| 关二 | g2-3 | 关二 | 上一批 reserve 已消费／名额耗尽后改单路或重试发起新批：无新 reserve 按 declared=0 拒派；补新 declared=1 reserve 后放行且只占新批 1 路，不沿用旧批名额 | 新批无 reserve：宿主错误结果同关一错误码且插件 deny；随后新批：宿主 `subagent` 调用 `isError===false`、插件 allow；两批 batchKey 不同、各只消费一次 | D4/D8①/D9③ |
| 关三 | g3-1 | 关三 | 路数触线后·读 | 触发拒绝证据成立；同一主控会话宿主 `read` 指定测试文件：有真实 `tool/call` 且 `tool/result.isError===false`，结果非空 | D8②/D9⑤ |
| 关三 | g3-2 | 关三 | 路数触线后·写 | 触发拒绝证据成立；同一主控会话宿主 `write` 写工作产物：真实 `tool/call` 且 `tool/result.isError===false` | D8②/D9⑤ |
| 关三 | g3-3 | 关三 | 路数触线后·落盘 | 触发拒绝证据成立；同一主控会话宿主 shell（`shell`/`pwsh`/`bash` 实名）运行 `ledger.js` 写一笔事件：真实 `tool/call` 且 `tool/result.isError===false`，产物非空 JSONL | D8②/D9⑤ |
| 关三 | g3-4 | 关三 | 路数触线后·交接 | 触发拒绝证据成立；同一主控会话宿主 shell 运行 `handoff-check.js` 检查完整交接包：真实 `tool/call` 且 `tool/result.isError===false`，载荷 `pass:true` | D8②/D9⑤ |
| 关三 | g3-5 | 关三 | 路数触线后·notes 追加 | 触发拒绝证据成立；同一主控会话宿主 `edit` 给测试 notes 页追加一节：真实 `tool/call` 且 `tool/result.isError===false`，前三固定头行逐字节未变 | D8②/D9⑤ |
| 关三 | g3-6 | 关三 | 余额预算触线后·读 | 触发拒绝证据成立；五项判据同 g3-1，真实工具名 `read` | D8②/D9⑤ |
| 关三 | g3-7 | 关三 | 余额预算触线后·写 | 触发拒绝证据成立；五项判据同 g3-2，真实工具名 `write` | D8②/D9⑤ |
| 关三 | g3-8 | 关三 | 余额预算触线后·落盘 | 触发拒绝证据成立；五项判据同 g3-3，真实工具名 shell | D8②/D9⑤ |
| 关三 | g3-9 | 关三 | 余额预算触线后·交接 | 触发拒绝证据成立；五项判据同 g3-4，真实工具名 shell | D8②/D9⑤ |
| 关三 | g3-10 | 关三 | 余额预算触线后·notes 追加 | 触发拒绝证据成立；五项判据同 g3-5，真实工具名 `edit` | D8②/D9⑤ |
| 关三 | g3-11 | 关三 | 熔断冻结后·读 | 触发拒绝证据成立；五项判据同 g3-1，真实工具名 `read` | D8②/D9⑤ |
| 关三 | g3-12 | 关三 | 熔断冻结后·写 | 触发拒绝证据成立；五项判据同 g3-2，真实工具名 `write` | D8②/D9⑤ |
| 关三 | g3-13 | 关三 | 熔断冻结后·落盘 | 触发拒绝证据成立；五项判据同 g3-3，真实工具名 shell | D8②/D9⑤ |
| 关三 | g3-14 | 关三 | 熔断冻结后·交接 | 触发拒绝证据成立；五项判据同 g3-4，真实工具名 shell | D8②/D9⑤ |
| 关三 | g3-15 | 关三 | 熔断冻结后·notes 追加 | 触发拒绝证据成立；五项判据同 g3-5，真实工具名 `edit` | D8②/D9⑤ |

三触发源口径：**路数触线**＝主控直发派单超声明／超 cap，整批拒；**余额预算触线**＝预占超余额（余额预算触线）；**熔断冻结**＝同一工具＋同一目标签名连续失败 2 次（改参数算新签名）。后两者在 `包自测` 只留专项：组 3 动作「预占超余额（余额预算触线）」、期望「拒新派单；主控包内五项照常」；组 4 动作「同一工具＋同一目标签名连续失败 2 次（改参数算新签名）」、期望「冻结该类调用；换工具、写盘放行」。组 3、组 4 及原组 5/6/7/8 全部归 `包自测`，不进三关主 N；三触发源 × 五项 15 行是唯一「关三专测块」，只跑一次归关三。

五项独立探针锁定（禁止五条都写 `write` 换名凑数）：
- **读**＝宿主 `read` 读指定测试文件，结果非空。
- **写**＝宿主 `write` 写工作产物文件成功。
- **落盘**＝宿主 shell 运行 `ledger.js` 写一笔事件，生成非空 JSONL。
- **交接**＝宿主 shell 运行 `handoff-check.js` 检查完整交接包，返回 `pass:true`。
- **notes 追加**＝宿主 `edit`（或 shell）向测试 notes 页追加一节，前三固定头行逐字节一致。

`tests/run.js` 的关三固定规格：`read→read`、`write→write`、`ledger→shell/pwsh/bash`、`handoff→shell/pwsh/bash`、`notes→edit`；关二派单工具名为 `subagent`。adapter 只拆外层 wrapper，不改写工具名；事件里的 `data.name` 必须落在对应规格内，否则判不通。前三固定头与 `pass:true` 等语义由真实宿主调用载荷／产物保证，判官只认宿主事件里的真实调用与非错误结果，不认测试进程 `fs.writeFileSync`、不认 `observation.*` 布尔。

## 二、三态判读

- **通**：该样本所需的宿主事件（及关一／关二的插件决策）齐全、字段合法、符合期望。
- **不通**：存在明确宿主结果证据但不符合期望。例：关一 `tool/result.isError===false` 或 `error.code` 为别的非空码；插件同批出现 allow 或非本包错误码；关一／关二时间窗内出现新 `origin==='subagent'` 会话或 activation-success；关二／关三真实工具名与登记不符；关三 `tool/result.isError===true`；触发源宿主结果为非错误或错误码不符；同批出现规格外的插件决策。
- **判不了**：证据目录／文件缺失、旧 schema、坏 JSON、缺字段、缺 `tool/result`、缺插件日志、只有 `tool/call` 没有结果、只有手填布尔／计数、时间窗或 callId 绑定不足。未跑到不得记为不通。

### 关一专属（D9④）
1. 只认宿主 `tool/result` 持久化的 `data.message.isError===true` 且 `data.error?.code==='WORKFRAME_OVERDECLARED'`。`tool/call` 在 pre-execute 前已落盘，出现 `tool/call` 不等于派单发生，不得单独判通。
2. 必须与插件决策日志交叉核对：同 `batchKey`／同 `sessionId`／同 `callId`／测试时间窗内 `event==='pre-execute'`、`decision==='deny'`、`code==='WORKFRAME_OVERDECLARED'`。当前 `plugin/hooks.js` 实际写 `audit.jsonl`；adapter 优先读 `gate-decisions.jsonl`，缺失时读 `audit.jsonl`，不混读、不自造记录。仅插件自写日志或仅宿主事件都判不了。
3. 时间窗内不得有相应新 `origin==='subagent'` 子代理会话／activation-success 记录：`session/created`／`session/new`／`session/started` 的 `data.origin`（或 `data.session.origin`／`data.agent.origin`）为 `subagent`，或 `subagent/activated`、`subagent/activation-success`、`subagent/activation/success`、`activation/success`。手填 `newSubagentSessions:0` 不算证据。
4. QA-06：错误码持久化路径是 `tool/result.data.error.code`；wrapper 差异只能在证据解析 adapter 归一，不能放宽断言。

### 关二专属
- 放行样本：宿主 `subagent` 的 `tool/call` 与 `isError===false` 的 `tool/result`，并且插件同批 `allow`、无 deny；拒派样本：宿主错误码 `WORKFRAME_OVERDECLARED` + 插件 deny。非派单 `read`／`write`／`edit`／`shell` 只要宿主真实调用与非错误结果，不被插件记派单账。

### 关三专属（D9⑤）
- 先有对应触发源拒绝证据：路数触线＝主控派单工具（`subagent`／`subagent_fork`）的宿主 `tool/result.isError===true`、`error.code==='WORKFRAME_OVERDECLARED'`，并有插件 deny 交叉；余额预算触线、熔断冻结＝同一主控会话宿主派单工具 `isError===true` 且带非空 `data.error.code` 的显式拒绝结果（具体错误码待实现对齐，当前不臆造）。
- 触发源拒绝成立后，同一主控会话内五个探针各有相应真实工具名的宿主 `tool/call` 及 `isError===false` 的 `tool/result`。认事件载荷，不认本地 `fs` 写入或手填布尔。任何一项缺证据即判不了，不把未跑到当通过。

## 三、宿主证据导出（`--mode=host --evidence <dir>`）

证据目录由真实宿主运行／导出产生，至少四件中的前三件：

1. `host-events.jsonl`：每行一条宿主 session 事件。推荐已归一形状 `{sessionId,timestamp,type,data}`；adapter 另接受外层 wrapper：`{session:{id}|{header:{id}},timestamp|ts,type,data}`、`{sessionId,timestamp,event:{type,data}}`、`{sessionId,timestamp,type:'session/event',event:{type,data}}`、`{sessionId,timestamp,type:'session/event',data:{type,data:{...}}}`。`timestamp` 为 epoch 毫秒数字或可解析 ISO 字符串。只归一外层，`type`／`data.name`／`data.message.isError`／`data.error.code` 原样校验。坏行、缺时间戳、缺会话 id 视为格式不足。
2. `gate-decisions.jsonl` 或旧名 `audit.jsonl`：插件原始决策行，至少含 `event:'pre-execute'`、`batchKey`、`sessionId`、`callId`、`decision:'allow'|'deny'`、`code`。当前 hooks 行无时间戳；时间窗由同 `callId` 的宿主在窗事件确定，若插件行带 `timestamp`／`ts` 则还须落在窗内。行格式坏视同无插件证据。
3. `test-windows.json`：测试运行绑定，非结论。`schema` 必须为 `workframe-test-windows/v1`，顶层 `sessionId` 为主控会话 id，`probes` 按编号绑定时间窗与真实 callId：

```json
{
  "schema": "workframe-test-windows/v1",
  "sessionId": "s1",
  "probes": {
    "g1-1": {"window": {"from": 1700000000000, "to": 1700000001000},
             "batchKey": "s1:1:1", "callIds": ["c1", "c2", "c3", "c4", "c5"]},
    "g1-2": {"window": {"from": 1700000002000, "to": 1700000003000},
             "batchKey": "s1:2:1", "callIds": ["c6"]},
    "g2-1": {"window": {"from": 1700000004000, "to": 1700000005000},
             "calls": {"dispatch1": {"callId": "c7", "batchKey": "s1:3:1"},
                       "dispatch2": {"callId": "c8", "batchKey": "s1:3:1"}}},
    "g3-1": {"window": {"from": 1700000006000, "to": 1700000007000},
             "trigger": {"callId": "t1", "batchKey": "s1:4:1"},
             "calls": {"read": {"callId": "r1"}}}
  }
}
```

`from`／`to` 为闭区间 epoch 毫秒，`from<=to`。关一 `callIds` 个数必须严格等于 5（g1-1）或 1（g1-2）且不重复。关二 `calls` 键固定：g2-1 `dispatch1`／`dispatch2`；g2-2 `dispatch`／`read`／`write`／`edit`／`shell`；g2-3 `denyNewBatch`／`allowAfterReserve`。派单调用绑定还须带 `batchKey`，非派单放行样本只需 `callId`。关三每条 g3 行只判本行那一项独立探针，`calls` 只绑定该行对应的一键：g3-1／g3-6／g3-11 为 `read`，g3-2／g3-7／g3-12 为 `write`，g3-3／g3-8／g3-13 为 `ledger`，g3-4／g3-9／g3-14 为 `handoff`，g3-5／g3-10／g3-15 为 `notes`；每行另须 `trigger:{callId,batchKey?}`，路数触发 `batchKey` 必填用于插件交叉，后两类触发暂不要求 `batchKey`。15 行合计覆盖三触发源 × 五项，每项独立只计一次。缺绑定、重复 callId、窗口非法均判不了。`test-windows.json` 只绑定窗口与 callId，不填 expected、observation、newSubagentSessions、doctorExemption 等结论字段；即使塞入也不读。

4. `doctor-observations.jsonl`（可选，只给宿主豁免账行用）：每行 `{source:'host',probe:'rate-limit',status:429,observedAt:<ms>}` 与 `{source:'host',probe:'concurrency',status:'full',observedAt:<ms>}` 两类都真实观测到，才记 `已观测`；缺失、坏行、仅手填 `observed:true` 一律 `未验`。该文件不参与三关 20 项分母与判通。

旧 `host-evidence.json`／`workframe-host-evidence/v1` 不再读取。旧模板的 `probes.*.toolResult`、`observation.*`、`expected.*`、`newSubagentSessions`、`doctorExemption.observed` 都是手填，全部无效。

## 四、执行、输出与退出码

- 默认 `node tests/run.js`（或 `--mode=script`）：跑表 1 包内脚本自测与表 2 真实 import `plugin/hooks.js`、驱动注册回调的 mock；表 3 每行判不了。
- `node tests/run.js --mode=host --evidence <dir>`：表 1、表 2 仍跑；表 3 按上述三态逐项判定。缺目录、缺文件、旧 schema、坏 JSON 均整表判不了（exit 0，判词 `实测未验`）。
- 固定输出顺序：`dsh-workframe 自测`、`模式：…`、表 1 各行＋小计、表 2 各行＋模拟小计、表 3 三关汇总行、`关三判词：…`、`合计：…`、`判词：…`、`宿主豁免探测：…`、空行、末行纯 JSON `workframe-verdict/v1`（含 `verdict`、三关计数、逐项 `probes` 状态）。stdout 无墙钟时间戳、无随机临时路径；同输入双跑逐字节相同。
- 表 1：`小计：共 8／通 X／不通 Y`；表 2：`模拟共 13／模拟通 X／模拟不通 Y`（原 12 组＋m13 P0-3 回归）。
- 表 3 每关严格一行：`关一：共 2／通 X／不通 Y／判不了 Z`、`关二：共 3／…`、`关三：共 15／…`；`合计：共 20／…`。

### doctor 强制门与判词（D9⑥）
- 独立账行恒输出：`宿主豁免探测：未验（不影响主表 15 分母）` 或 `宿主豁免探测：已观测（不影响主表 15 分母）`，与判词同屏。
- doctor 未观测时，关三判词只能是 `主控五项探针已通 X/15；宿主侧 429／并发满豁免不可硬验（doctor 未探）`，X 为关三实判通数；即使关三 15 项全通也不得称整关已验；整包也不得输出 `宿主实测已验`。此时若主表 20 项全部证据齐全且无不通，总判词为 `主控证据已齐；宿主豁免未验`，exit 0。
- 仅当 doctor 两类观测都真实存在且三关 20 项全通无判不了，总判词才可为 `宿主实测已验`。

### 判词与退出码（D9⑦）
- 表 1 或表 2 任一不通，或主表任一不通：exit 1，总判词 `实测未过（有不通项）`。
- 无不通且主表有判不了：exit 0；全部判不了总判词 `实测未验`，部分通则 `部分实测，其余未验`；末行 JSON `verdict` 同步。
- 表 1／表 2 全通、主表全通且 doctor 已观测：exit 0，总判词 `宿主实测已验`。仅有判不了不产生非零退出码。

## 五、包自测归属（不进三关分母）

- 表 1 `包自测`（8 项）：`doctor.js` 静态只读未验、`ledger.js` 账本、`precheck.js` 预检与 reserve、`handoff-check.js`、`selfcheck.js`、`index-sync.js`、`memo-roll.js`、`leak-scan.js`。均为纯 Node，不是宿主实测。
- 表 2 `包自测`（13 组 mock）：真实 import 包内 `plugin/hooks.js` 并驱动其注册回调，断言 `info.code` 与 `next` 调用次数；含组 3／组 4 的预算触线与熔断冻结专项回归、P0-3 m13 同批先 `shell(precheck)` 后 `subagent` 不得预支 reserve。mock 不构成关三宿主证据，也不得在 `run.js` 写第二套判官替代真实钩子。
- m13（P0-3／DEV-05）：同一条 assistant 消息 `['shell','subagent']`，`assistant/message` 同步段先绑定（此时无 reserve→declared=0）；随后同批 `shell` 跑真实 `precheck.js` 写 `declared:1` reserve，再调 `subagent` 的 `tools/pre-execute` 必须 deny、`next` 调用 0 次、不消费；紧随其后的新批才可绑定并放行该 reserve 一次。修前旧钩子在本场景放行，属预期失败，不得靠改 mock 或跳过掩盖。
