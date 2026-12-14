---
title: 外部参照与借鉴清单
status: active
verified: 2026-12-14
owner: agent-persona-kit
---

# 外部参照与借鉴清单

**什么时候读它**：想知道本包哪条设计借鉴了哪个项目/规范、哪条是我们自己踩坑踩出来的；审稿时核对出处有没有标错。每条都写清「借鉴了什么 → 落到本仓哪份文件」「没抄什么」「核验状态」。

> 核验状态三档：✅ 本轮已打开页面核对；⚠️ 实践期检索口径，**未核原文**，引用前自行核对；❌ 取不到。
> 本仓只登记本仓实证过的来源；其他伙伴侧调研的项目清单在各自目录，归并需对方交来后补入，不替编。

## 分类总览

| 类别 | 条目 | 作用 |
|---|---|---|
| A 开放规范 | PLUR Engram Specification｜Agent Skills Specification | 记忆单元数据格式、技能包结构标准 |
| B 实践项目 | PAL｜ReMe (AgentScope)｜LifeOS | 个人记忆层/文件记忆的成熟做法 |
| C 学术依据 | HEART-Bench｜PTCBENCH｜mtLoRA｜认知科学三说 | 性格档案有效性、人格情境漂移、上下文式专家不坍缩 |

---

## A. 开放规范

### A1 · PLUR Engram Specification —— 记忆单元标准

- 链接：https://plur.ai/spec ｜状态：✅ 已核页面
- 是什么：开放的持久 agent 记忆标准；engram 是最小记忆单元，YAML 扁平文件、可手改、git 友好、不依赖数据库。

**借鉴了什么 → 落到本仓哪份**

| 借鉴点 | 本仓落点 |
|---|---|
| 每个记忆单元带元数据：id／status／type／scope／source／rationale／tags | `methodology.md` §二 六轴定位、元数据四件套；知识页 frontmatter |
| `derivation_count`：同一见解被独立复现多次才最有价值 | `memory-guide.md` 晋升闸：≥2 任务复现＋用户批准才进定稿；`shared-foundation.md` 候选转正节奏 |
| 矛盾新信息触发重新巩固（`contradiction_detected`），不悄悄覆盖 | `methodology.md` §四 定稿只换不删、旧值留「已替代→新条目」；`rules-layer.md` 矛盾分栏 |
| 扁平文件、人可读、无数据库驱动 | 全仓纯 Markdown＋指针，不上向量库 |

**没抄什么**

- 不做 activation 检索强度衰减评分公式，不做 Hebbian 关联扩散（spreading activation）。
- 不设注入条数上限（规范写 10 directives＋5 consider＋3 扩散）。
- `derivation_count` 不写死「三次」阈值——本仓用「≥2 复现＋用户点头」。

### A2 · Agent Skills Specification —— 技能包结构标准

- 链接：https://agentskills.io/specification ｜状态：✅ 已核页面
- 是什么：skill 目录与 `SKILL.md` frontmatter 的开放约定；渐进披露——元数据常驻、指令激活才载、资源按需读。

**借鉴了什么 → 落到本仓哪份**

| 借鉴点 | 本仓落点 |
|---|---|
| `SKILL.md` frontmatter 只留 `name`／`description`；description 写「做什么＋何时用」，带触发关键词 | 本包 `SKILL.md` 卡头；各伙伴包触发词 |
| 目录三分：`scripts/` 可执行／`references/` 详文档／`assets/` 模板资源 | 本包目录结构 |
| 渐进披露：主文件短，细节拆 references 按需加载，主文件不超 500 行 | `SKILL.md` 正文只留摘要＋指针，正本在 references |

**没抄什么**

- 不实现 `allowed-tools`／`compatibility` 等实验字段。
- 不绑单一宿主平台；包可被不同 agent 读取。

---

## B. 实践项目

### B1 · PAL —— Portable Agent Layer

- 链接：https://github.com/kovrichard/portable-agent-layer ｜状态：✅ 已核页面（star 数等本轮未核，不写）
- 是什么：跨会话、跨项目、跨厂商 CLI 带同一层记忆；纯文件存于 `~/.pal`，可导出 zip；MIT。

**借鉴了什么 → 落到本仓哪份**

| 借鉴点 | 本仓落点 |
|---|---|
| 立意「Stop re-explaining yourself to every AI tool」——不用对每个 AI 重新讲一遍自己 | `shared-foundation.md` §一 三个痛点；共用底座存在的理由 |
| 纠错后先起草规则，用户批准后全家遵循（`pal cli rule approve`） | `shared-foundation.md` 候选→用户点头→转正；档案不四家自定 |
| 五阶段 observe／plan／execute／verify／learn，做完要有证据 | `methodology.md` §七 验收须带实测依据；`audit-checklist.md` 负向测试 |
| 记忆纯文件、可导出、不锁单一工具 | 全仓文件＋指针；跨家只迁指针不迁副本 |

**没抄什么**

- **不装运行时**：PAL 依赖 Bun（不支持 Node），且只接编码类 CLI（Claude Code／opencode／Cursor／Copilot CLI／Codex／Antigravity）；本仓服务桌面端多家平台，不走 CLI。
- 不做后台会话自动摘要、本地晨间面板、命令执行前钩子护栏。

### B2 · ReMe —— AgentScope 文件原生记忆

- 链接：https://docs.agentscope.io/reme/latest/en/concepts ｜状态：✅ 已核页面
- 是什么：长期记忆即本地文件，用户可读、可搜、可改、可删、可备份；源对话、日卡、沉淀记忆分层；链接可追溯。

**借鉴了什么 → 落到本仓哪份**

| 借鉴点 | 本仓落点 |
|---|---|
| 文件即记忆，用户拥有并可纠正；索引是可重建的派生态 | `methodology.md` 单一真相源；`memory-guide.md` 索引由脚本重生不手写 |
| 源材料／日卡／沉淀记忆分开，要精炼也要遗忘 | `memory-guide.md` 流水（Episodic）／定稿（Semantic）／知识库分家 |
| provenance 字段保身份；链接保留来源与相关上下文 | 流水条带来源锚；定稿带来源＋状态；指针写路径＋标题锚 |
| 价值在帮未来行动，不在存多少文件；敏感信息不因「可能有用」就存 | `shared-foundation.md` 三条硬边界；私事不进共用区 |

**没抄什么**

- 不做 BM25／embedding 向量索引；不接 AgentScope 框架。
- 不用 wikilink 语法（`[[...]]`），本仓用反引号路径＋指针页。

### B3 · LifeOS —— ⚠️ 未核原文

- 链接：https://github.com/danielmiessler/LifeOS ｜状态：❌ 本轮仓库被合规限制未取到；⚠️ 条目名与细节待核
- 记录：PAL 页面自述受 Daniel Miessler 这项工作启发；理念是把个人事务组织成一套 AI 可用的操作系统。本仓**未直接照搬其目录结构**；待能打开原文后补「借鉴点／未抄」两栏，再从 ⚠️ 转 ✅。

---

## C. 学术依据

> 以下编号与数字均为实践期检索口径，**未逐篇核对原文**；引用前自行核对，核对后改标 ✅ 已核＋日期。已核／未核分开标，不混。

| 条目 | 编号（⚠️待核） | 用来支持哪条判断 | 状态 |
|---|---|---|---|
| HEART-Bench | arXiv 2605.30058 | 性格档案使一致性 64.93%→77.71%（数字待核）：人格层值得建、值得冻结 | ⚠️ 未核原文 |
| PTCBENCH | arXiv 2602.00016 | 情境会改变人格表现：光有性格卡不够，须配体检闸 | ⚠️ 未核原文 |
| mtLoRA | ICLR 2026 | 多任务微调 5→15 任务准确率 88.2%→2.0% 灾难退化（数字待核）：反证上下文式专家（技能包）不改权重、不坍缩性格 | ⚠️ 未核原文 |
| ACT-R（Anderson 1993）／Hebb（1949）／Ebbinghaus 遗忘曲线（1885） | 转引自 PLUR spec | 按需检索＋使用强化＋不用则忘，是 Episodic 衰减与 recalled 层的认知依据 | ⚠️ 未核原文 |

---

## 附：哪些是我们自己踩坑踩出来的（无外部参照）

以下条目不来自上述项目，来自本仓落地事故与负向测试，见 `methodology.md` §五、§八：

- 注入点必须实测自证——文件自称「开机必读」没有任何机制执行。
- 「开机必读」提示词钩子不等于平台加载器。
- 同一文件内不许两套口径，先读到的赢。
- 指针盲区在知识页正文，不只路由表/索引。
- 空跑闸门不上；假闸门比没闸门更坏（给虚假安全感）。
- 备份必须在改动之前落；改后副本哈希相同，回滚路径等于不存在。
- 汇总数字只由脚本实算，手写结论性数字一律待核。
