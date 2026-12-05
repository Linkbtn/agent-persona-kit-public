#!/usr/bin/env python3
"""audit_template.py — 记忆/人格体检（通用判据实例化模板）。
用法: python audit_template.py <AGENT_HOME>
退出码 = FAIL 数（0 = 全过）。WARN 不计入退出码。
实例化：改下方 CONFIG 的阈值；判据说明见 references/audit-checklist.md。
关键：B2 指针检查从正文提取反引号路径逐个查存在，不用硬编码清单（硬编码拦不住文本死指针）。
"""
import pathlib, re, sys

CONFIG = {
    "persona_max_bytes": 5 * 1024,
    "cover_max_bytes": 1536,
    "cover_max_lines": 20,
    "final_max_bytes": 8 * 1024,
    "journal_max_bytes": 64 * 1024,
    "journal_max_entries": 120,
    "min_dialogues": 4,
    "backup_patterns": [".bak", ".snapshot", ".old", "~"],
}

RESULTS = []

def check(cid, ok, msg, warn=False):
    RESULTS.append((cid, "WARN" if (warn and not ok) else ("PASS" if ok else "FAIL"), msg))

def read(p):
    return p.read_text(encoding="utf-8") if p.exists() else ""

def extract_pointers(text, md_only=False):
    # 反引号内含路径分隔符的视为指针；跳过占位符（含<>）；md_only 时只要 .md 页指针
    out = []
    for m in re.findall(r"`([^`\n]+)`", text):
        if ("<" in m or ">" in m or m.startswith("http")):
            continue
        if ("\\" in m or "/" in m):
            if md_only and not m.endswith(".md"):
                continue
            out.append(m)
    return out

def main():
    if len(sys.argv) < 2:
        print("用法: python audit_template.py <AGENT_HOME>"); sys.exit(2)
    home = pathlib.Path(sys.argv[1]).expanduser().resolve()
    persona = home / "_性格.md"
    mem = home / "_记忆"
    cover, final, journal = mem / "封面.md", mem / "定稿.md", mem / "流水.md"
    kb = home / "_知识库"
    arch = home / "_归档"

    # A 人格层
    pt = read(persona)
    check("A1", persona.exists() and persona.stat().st_size <= CONFIG["persona_max_bytes"], "性格卡存在且≤硬线")
    decl = ["裁决顺序", "专家", "能力升级"]
    check("A2", all(d in pt for d in decl), "卡头三声明在位")
    check("A3", "只读" in pt, "人格层只读声明在位")
    check("A4", pt.count("→ 我：") + pt.count("→我：") >= CONFIG["min_dialogues"], f"台词≥{CONFIG['min_dialogues']}组")
    check("A5", "冻结" in pt, "用户冻结章在位", warn=True)

    # B 封面
    ct = read(cover)
    if cover.exists():
        check("B1", cover.stat().st_size <= CONFIG["cover_max_bytes"] and len(ct.splitlines()) <= CONFIG["cover_max_lines"], "封面≤1.5KB/20行")
    else:
        check("B1", False, "封面存在")
    ptrs = extract_pointers(ct)
    dead = [p for p in ptrs if not pathlib.Path(p).exists()]
    check("B2", not dead, "封面正文指针全可达" + (f"；死指针: {dead}" if dead else ""))
    check("B3", not re.search(r"\d+\s*(KB|字节|条)\b", ct), "封面无快照统计数字")
    check("B4", ("「" in ct or ">" in ct), "拍板为原文引用", warn=True)

    # C 定稿
    ft = read(final)
    check("C1", final.exists() and final.stat().st_size <= CONFIG["final_max_bytes"], "定稿≤硬线")
    check("C2", "出：" in ft, "进一出「出：」行在位")
    check("C3", not re.search(r"第\s*\d+\s*行", ft), "无裸行号指针")
    sup = re.findall(r"已替代→#(\d+)", ft)
    ids = set(re.findall(r"^## #(\d+)", ft, re.M))
    check("C4", all(s in ids for s in sup), "替代指向无悬空")

    # D 流水
    jt = read(journal)
    check("D1", journal.exists(), "流水存在")
    entries = jt.count("\n## ")
    bad_dec = [b for b in jt.split("\n## ")[1:] if "· 决定" in b.splitlines()[0] and "来源：" not in b]
    check("D2", not bad_dec, f"决定类均带来源（{len(bad_dec)}条缺）")
    if journal.exists() and (journal.stat().st_size > CONFIG["journal_max_bytes"] or entries > CONFIG["journal_max_entries"]):
        rotated = any("流水" in p.name for p in arch.glob("*.md")) if arch.exists() else False
        check("D3", rotated, "超阈值须有轮换归档件")
    else:
        check("D3", True, "流水未超阈值")

    # E 知识库
    readme = kb / "README.md"
    rt = read(readme)
    pages = [p for p in kb.rglob("*.md") if p.name != "README.md"] if kb.exists() else []
    idx_ptrs = extract_pointers(rt, md_only=True)
    missing_files = [p for p in idx_ptrs if not (kb / p).exists() and not pathlib.Path(p).exists()]
    unindexed = [str(p.relative_to(kb)) for p in pages if p.name not in rt and str(p.relative_to(kb)).replace("\\", "/") not in rt]
    check("E1", not missing_files and not unindexed, "索引与文件一一对应" + (f"；缺文件{missing_files} 未索引{unindexed}" if (missing_files or unindexed) else ""))
    fm_ok = all(read(p).startswith("---") for p in pages)
    check("E2", fm_ok, "每页frontmatter在位")
    check("E3", all(len(read(p).split("---")[-1].strip()) >= 40 for p in pages), "每页有路由句/正文", warn=True)
    check("E4", True, "双源检查（多agent时人工核对正本归属）", warn=True)

    # F 归档与检索区
    intruders = []
    for zone in [home, mem, kb]:
        if zone.exists():
            for p in zone.rglob("*"):
                if p.is_file() and any(pat in p.name for pat in CONFIG["backup_patterns"]):
                    intruders.append(str(p))
    intruders = sorted(set(intruders))
    check("F1", not intruders, "检索区无备份/快照" + (f"；入侵: {intruders}" if intruders else ""))
    arch_files = list(arch.glob("*.md")) if arch.exists() else []
    check("F2", all("⛔" in read(p)[:200] for p in arch_files), "归档件带⛔只读头")
    arch_names = [p.name for p in arch_files]
    check("F3", not any(n in ct or n in ft for n in arch_names), "归档件不被当现行口径引用")

    # G 开机链路（文件侧可判部分；平台注入需人工核）
    check("G1", True, "平台偏好含家址与开工必读（人工核）", warn=True)
    check("G2", not dead, "封面指针全可达（联动B2）")

    # H 落盘器
    jscript = mem / "journal.py"
    check("H1", jscript.exists(), "journal脚本在位")
    check("H2", "待核" in read(jscript), "无来源决定降级逻辑在位")

    fails = 0
    for cid, st, msg in RESULTS:
        mark = {"PASS": "✅", "FAIL": "❌", "WARN": "⚠"}[st]
        print(f"{mark} {cid} {msg}")
        if st == "FAIL":
            fails += 1
    print(f"\n{len(RESULTS)}项：FAIL={fails}")
    sys.exit(fails)

if __name__ == "__main__":
    main()
