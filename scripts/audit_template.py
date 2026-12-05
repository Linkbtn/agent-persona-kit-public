#!/usr/bin/env python3
"""audit_template.py — 记忆/人格体检（通用判据实例化模板）。
用法: python audit_template.py <AGENT_HOME>
退出码 = FAIL 数（0 = 全过）。WARN 与「人工核」不计入退出码。
实例化：改下方 CONFIG 的阈值；判据说明见 references/audit-checklist.md。
关键：
- B2 指针检查从**检索区全层**正文提取反引号路径逐个查存在，不用硬编码清单。
- 占位符残留＝内容没真填＝FAIL；**刚 init 的空壳必须 ❌**（空壳全过＝判据太浅）。
- G1 开机入口为机器可判；平台注入等无法机器判的项单独列「人工核」，不混进自动 PASS。
- I 组判规矩层（元原则），J 组判性格可执行性（P1–P4）：形容词不算数。
"""
import pathlib, re, sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

CONFIG = {
    "persona_max_bytes": 5 * 1024,
    "cover_max_bytes": 1536,
    "cover_max_lines": 20,
    "final_max_bytes": 8 * 1024,
    "journal_max_bytes": 64 * 1024,
    "journal_max_entries": 120,
    "min_dialogues": 4,
    "backup_patterns": [".bak", ".snapshot", ".old", "~"],
    "boot_entry": "_开机入口.md",
    "max_principles": 10,
    # 页时效与二手摘编（建议值；字段/页不存在时不触发，实例化后生效）
    "verify_expire_days": 90,
    "dead_page_days": 14,
    "secondhand_marker": "二手摘编",
}

RESULTS = []
MANUAL = []

def check(cid, ok, msg, warn=False):
    RESULTS.append((cid, "WARN" if (warn and not ok) else ("PASS" if ok else "FAIL"), msg))

def manual(msg):
    MANUAL.append(msg)

def read(p):
    return p.read_text(encoding="utf-8") if p.exists() else ""

def strip_comments(text):
    return re.sub(r"<!--.*?-->", "", text, flags=re.S)

def placeholders(text):
    # 去掉 HTML 注释后，<...> 形式占位符（模板未填痕迹）
    return re.findall(r"<[^<>\n]{1,60}>", strip_comments(text))

def extract_pointers(text, md_only=False):
    # 反引号内含路径分隔符的视为指针；跳过占位符（含<>）与注释；md_only 时只要 .md 页指针
    out = []
    for m in re.findall(r"`([^`\n]+)`", strip_comments(text)):
        if ("<" in m or ">" in m or m.startswith("http")):
            continue
        if ("\\" in m or "/" in m):
            if md_only and not m.endswith(".md"):
                continue
            out.append(m)
    return out

def parse_principles(text):
    # 元原则条目：以 "## N · 名称" 起头；返回 [(名称, 该条全文)]
    out = []
    for b in re.split(r"^## ", strip_comments(text), flags=re.M)[1:]:
        head = b.splitlines()[0] if b.splitlines() else ""
        m = re.match(r"(\d+)\s*·\s*(.+)", head)
        if m:
            out.append((m.group(2).strip()[:16], b))
    return out

def parse_refusals(text):
    # 「不会做的事」段内以 "- " 起头、且不含占位符的条目
    body = strip_comments(text)
    m = re.search(r"^## \d+ · 不会做的事.*?$(.*?)(?=^## |\Z)", body, flags=re.M | re.S)
    if not m:
        return []
    return [ln.strip() for ln in m.group(1).splitlines()
            if ln.strip().startswith("-") and "<" not in ln and len(ln.strip()) > 4]

def main():
    if len(sys.argv) < 2:
        print("用法: python audit_template.py <AGENT_HOME>"); sys.exit(2)
    home = pathlib.Path(sys.argv[1]).expanduser().resolve()
    persona = home / "_性格.md"
    mem = home / "_记忆"
    cover, final, journal = mem / "封面.md", mem / "定稿.md", mem / "流水.md"
    kb = home / "_知识库"
    arch = home / "_归档"
    boot = home / CONFIG["boot_entry"]

    # A 人格层
    pt = read(persona)
    check("A1", persona.exists() and persona.stat().st_size <= CONFIG["persona_max_bytes"], "性格卡存在且≤硬线")
    decl = ["裁决顺序", "专家", "能力升级"]
    check("A2", all(d in pt for d in decl), "卡头三声明在位")
    check("A3", "只读" in pt, "人格层只读声明在位")
    real_dlg = [ln for ln in pt.splitlines() if ("→ 我：" in ln or "→我：" in ln) and "<" not in ln]
    check("A4", len(real_dlg) >= CONFIG["min_dialogues"], f"非模板台词≥{CONFIG['min_dialogues']}组（实{len(real_dlg)}）")
    check("A5", "冻结" in pt, "用户冻结章在位", warn=True)
    ph = placeholders(pt)
    check("A6", not ph, f"性格卡占位符残留=0（实{len(ph)}）")

    # J 性格可执行化（P1–P4）：形容词不算数，必须落到行为/例外/链/锚定
    jud = [ln for ln in pt.splitlines() if ln.strip().startswith("-") and "可判：" in ln and "<" not in ln]
    check("J1", len(jud) >= 3, f"三词各配可判行为≥3（实{len(jud)}）")
    refusals = parse_refusals(pt)
    bad_ref = [r for r in refusals if ("除非" not in r and "无例外" not in r)]
    check("J2", bool(refusals) and not bad_ref,
          f"硬拒绝每条带「除非/无例外」（{len(bad_ref)}条缺）" + (f"；缺: {[b[:16] for b in bad_ref]}" if bad_ref else ""))
    chain_rows = [ln for ln in pt.splitlines()
                  if ln.strip().startswith("|") and "\\" in ln and "<" not in ln]
    check("J3", bool(chain_rows), f"P3 触发链指向具体分区（有效行{len(chain_rows)}）")
    check("J4", "锚定" in pt, "P4 锚定在位")
    check("J5", "锚定" in pt and ("语域" in pt or "边界" in pt), "锚定写明边界（不得夸大成性格不漂）")

    # I 规矩层（元原则）：裁决顺序里排第一的东西必须有户口
    rules = home / "_规矩.md"
    rr = read(rules)
    pr = parse_principles(rr)
    check("I1", rules.exists(), "元原则层 _规矩.md 存在")
    check("I2", 0 < len(pr) <= CONFIG["max_principles"], f"元原则条数 1–{CONFIG['max_principles']}（实{len(pr)}）")
    bad_pr = [n for n, body in pr if not ("可判" in body and "反例" in body and "闸门" in body)]
    check("I3", bool(pr) and not bad_pr, "每条元原则带 可判/反例/闸门" + (f"；缺项: {bad_pr}" if bad_pr else ""))
    check("I4", ("元原则" in rr and "裁决顺序" in rr), "声明元原则位次（≥具体规矩）")
    check("I5", "第五层" in rr, "声明「不是第五层」（领域规矩不搬进来）")
    no_gate = [ln for ln in rr.splitlines() if "闸门" in ln and ("⚠️" in ln or "无闸门" in ln)]
    check("I6", all("靠" in ln or "超档" in ln for ln in no_gate), "无闸门条目须写「靠什么保证」")
    check("I7", not placeholders(rr), f"规矩层占位符残留=0（实{len(placeholders(rr))}）")

    # B 封面＋检索区全层指针
    ct = read(cover)
    if cover.exists():
        check("B1", cover.stat().st_size <= CONFIG["cover_max_bytes"] and len(ct.splitlines()) <= CONFIG["cover_max_lines"], "封面≤1.5KB/20行")
    else:
        check("B1", False, "封面存在")
    # 全层扫描：家根 md＋_记忆 md＋_知识库 md（归档退出检索区，不扫）
    zone_files = list(home.glob("*.md"))
    if mem.exists():
        zone_files += list(mem.glob("*.md"))
    if kb.exists():
        zone_files += [p for p in kb.rglob("*.md")]
    dead = []
    for p in zone_files:
        for ptr in extract_pointers(read(p)):
            cand = pathlib.Path(ptr)
            if not (cand.exists() or (home / ptr).exists() or (kb / ptr).exists()):
                dead.append(f"{p.name}:{ptr}")
    check("B2", not dead, "检索区全层指针可达" + (f"；死指针: {dead}" if dead else ""))
    check("B3", not re.search(r"\d+\s*(KB|字节|条)\b", ct), "封面无快照统计数字")
    check("B4", ("「" in ct or ">" in ct), "拍板为原文引用", warn=True)
    cph = placeholders(ct)
    check("B5", not cph, f"封面占位符残留=0（实{len(cph)}）")

    # C 定稿
    ft = read(final)
    check("C1", final.exists() and final.stat().st_size <= CONFIG["final_max_bytes"], "定稿≤硬线")
    check("C2", "出：" in ft, "进一出「出：」行在位")
    check("C3", not re.search(r"第\s*\d+\s*行", ft), "无裸行号指针")
    sup = re.findall(r"已替代→#(\d+)", ft)
    ids = set(re.findall(r"^## #(\d+)", ft, re.M))
    check("C4", all(s in ids for s in sup), "替代指向无悬空")
    fph = placeholders(ft)
    check("C5", not fph, f"定稿占位符残留=0（实{len(fph)}）")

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
    jph = placeholders(jt)
    check("D4", not jph, f"流水占位符残留=0（实{len(jph)}）")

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

    # E4 页时效：字段存在才判（空壳/未用这个机制的库不误报）。不自动删、不自动 stale，处置权在人。
    import datetime as _dt
    today = _dt.date.today()
    stale, dead = [], []
    for p in pages:
        pt = read(p)
        vm = re.search(r"(?m)^verified_at:\s*(\d{4}-\d{2}-\d{2})", pt)
        cm = re.search(r"(?m)^created:\s*(\d{4}-\d{2}-\d{2})", pt)
        um = re.search(r"(?m)^used_count:\s*(\d+)", pt)
        if vm:
            try:
                if (today - _dt.date.fromisoformat(vm.group(1))).days > CONFIG["verify_expire_days"]:
                    stale.append(p.name)
            except ValueError:
                pass
        if cm and um and um.group(1) == "0":
            try:
                if (today - _dt.date.fromisoformat(cm.group(1))).days > CONFIG["dead_page_days"]:
                    dead.append(p.name)
            except ValueError:
                pass
    if stale or dead:
        msg = "页时效复核"
        if stale:
            msg += f"；超期页{len(stale)}个{stale}→刷新verified_at"
        if dead:
            msg += f"；死页{len(dead)}个{dead}→真用过或降权"
        check("E4", False, msg, warn=True)
    else:
        check("E4", True, "页时效正常（无超期页/死页）")

    # E5 二手摘编四要素：只扫含头标标记的页，缺项 WARN（资料侧，不进主分区是放置纪律，非本项判据）
    markers = CONFIG["secondhand_marker"]
    sh_pages = [p for p in home.rglob("*.md") if markers in read(p)[:400] and "_归档" not in str(p)]
    bad_sh = []
    for p in sh_pages:
        st = read(p)
        miss = []
        if not re.search(r"二手摘编\s*[·・]?\s*\*{0,2}非原文", st):
            miss.append("头标")
        if not re.search(r"(?m)^>\s*\*{0,2}来源", st):
            miss.append("来源")
        if not re.search(r"\d{4}-\d{2}-\d{2}", st):
            miss.append("日期")
        if not re.search(r"转引|二次转述|非原文", st):
            miss.append("转引标注")
        if miss:
            bad_sh.append(f"{p.name}(缺{'+'.join(miss)})")
    if bad_sh:
        check("E5", False, "二手摘编缺要素：" + "、".join(bad_sh), warn=True)
    else:
        check("E5", True, f"二手摘编四要素齐（{len(sh_pages)}页）")

    manual("多 agent 正本归属/双源：人工核对一区一家正本，别处只放指针")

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
    stray_arch = [str(p) for p in zone_files if "⛔" in read(p)[:200]]
    check("F4", not stray_arch, "检索区无带⛔作废头文件（旧件须退出检索区）" + (f"；残留: {stray_arch}" if stray_arch else ""))

    # G 开机链路（机器可判部分）
    bt = read(boot)
    boot_ok = boot.exists() and str(persona) in bt and str(cover) in bt and persona.exists() and cover.exists()
    check("G1", boot_ok, "开机入口在位且含性格卡/封面真实路径可达")
    check("G2", not dead, "检索区全层指针可达（联动B2）")
    manual("平台偏好/系统注入含家址与「开工先读封面＋性格卡」：人工核（文件层已由 G1 判）")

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
    if MANUAL:
        print("\n人工核（不计入退出码，须另行确认）：")
        for m in MANUAL:
            print(f"  ☐ {m}")
    sys.exit(fails)

if __name__ == "__main__":
    main()
