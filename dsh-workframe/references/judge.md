# judge：通用判据

## 一、通用判据声明

1. **结论必有证据**：证据等级只有三种——原文行号、命令输出、实测时点。三者缺一，结论降级为「未证」。没读过的文件不说读过，没跑过的命令不说跑过。
2. **三表分离**：表 1 是包内脚本自测（纯 Node），表 2 是钩子逻辑模拟（mock），表 3 是三关宿主实测。三表数字各记各的，不得合并，不得拿 mock 结果填主表。
3. **未验词分层**：「实测未验」指宿主里没跑；「未验」指只读静态、没有实测证据；「未证」指连原文或输出都拿不出。没有证据时只许用这三个词。
4. **两种报数分开**：口径报数（声明数、cap、登记册行数）与实体报数（实际 deny/allow 次数、audit 行数、新起子代理会话数）分开写，不互相替代。
5. **判词只用否定式或待验式**：如「实测未验」「部分实测，其余未验」「实测未过（有不通项）」「宿主实测已验」。禁肯定式判词与全量判词字面量；`selfcheck.js` 会告警。
6. **干活者与审查者分离**：干活的一方只写「请验收」，不代签，不替审查方下结论。
7. **失败先看 error.code**：`WORKFRAME_OVERDECLARED`、`ACTIVATION_LIMIT_REACHED`、`DEPTH_EXCEEDED`、`TOOL_BUDGET_EXCEEDED`、`PROMPT_BUDGET_EXCEEDED`、`RATE_LIMIT` 六个码归因见 `doctor.js` 的 attribution；read 被硬拦不一定是本包所为，可能是输出预算守卫。`429/RATE_LIMIT` 还须区分直接模型请求限流与切模型时 `context compaction failed`（摘要模型被限，目标新模型未实际发起请求，不得误判新模型无额度；此时勿在厚会话原地换模型，应落交接页开新会话）。
8. **声明后才有正反示例**：正例与反例只用于对照，不替代证据。

## 二、判词与口径

| 情形 | 判词 | 说明 |
| --- | --- | --- |
| 宿主证据齐全且 20 条探针全部满足判据 | 宿主实测已验 | 只针对表 3；表 1、表 2 仍分别报数 |
| 一部分探针满足、一部分缺证据 | 部分实测，其余未验 | 不把缺证据写成通过 |
| 任一探针出现否定证据 | 实测未过（有不通项） | 退出码 1 |
| 一条宿主证据都没有 | 实测未验 | 默认 `--mode script` 的判词 |
| 只读静态配置、未实测 | 未验 | doctor 的六项检查都用这个词 |

口径报数：`cap` 取自 `host-params.json`，空/null/0 一律按 0（拒绝新派单）。`allowMore` 必须显式为 `false`。声明数 `declared` 是正整数。上限看 effective cap，不看记忆里的默认值。

实体报数：`audit.jsonl` 里 `event:'pre-execute'` 的 `decision` 计数、`consumed.jsonl` 行数、`turn-end.jsonl` 行数、`turn-end-counts.json` 计数、新起子代理会话数。数字必须由脚本或原文给出。

## 三、正反示例

> 示例仅演示格式，规则与具体目录无关。

**正例（证据齐全）**

> 依据：包内 `references/verify.md` §一「三关总表」列出表 3 共 20 条探针（关一 2 条、关二 3 条、关三 15 条），§二「宿主证据格式」规定 `host-evidence.json`；`node scripts/precheck.js --root <tmp> --params <host-params.json> --session s1 --declared 1` 输出 `verdict:"pass"` 且 `reserve.reserveId` 非空；实测时点 2026-12-25 18:30。判词：表 1 脚本自测 8／通 8／不通 0，表 2 模拟 12／通 12，表 3 实测未验。

**正例（失败归因）**

> `doctor.js` 输出 `attribution.WORKFRAME_OVERDECLARED` 为 workframe-guard 硬闸；`TOOL_BUDGET_EXCEEDED` 归 dsh-budget-guard。若 read 报错且 error.code 为后者，不算本包拦截。

**反例（不得这样写）**

> 「mock 12 项都绿，所以宿主实测通过。」——mock 不是宿主实测，三表不得混填；没有宿主证据时表 3 只能写「实测未验」。

> 「看 `tool/call` 事件出现 5 次，说明派出了 5 个子代理。」——`tool/call` 只是调用意图，不是实发证据；实发看 `tool/result` 与新增子代理会话，交叉核对本包 audit／其他插件日志；是否被拒看 `toolResult.isError` 与 audit 的 decision。

> 「代码读过了，应该能拦住。」——没在宿主里跑过，不说已验；只能写「未验」并给行号。

> 「全部探针都过了，没有任何问题。」——全量判词只在 20 条宿主证据齐全且逐条核对后由验收方写；干活方只写「请验收」。
