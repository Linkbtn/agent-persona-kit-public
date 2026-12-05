#!/usr/bin/env python3
"""journal.py — 流水落盘器（只追加）。
用法: python journal.py --home <AGENT_HOME> --type 决定|事件|否定 --content "…" [--src "用户原话锚"] [--tag …]
铁律：决定类必须带 --src，否则降级"待核"。超阈值提示轮换（不自动改写历史）。
"""
import argparse, datetime, pathlib, sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

MAX_BYTES = 64 * 1024
MAX_ENTRIES = 120

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--home", required=True)
    ap.add_argument("--type", required=True, choices=["决定", "事件", "否定"])
    ap.add_argument("--content", required=True)
    ap.add_argument("--src", default="")
    ap.add_argument("--tag", default="")
    a = ap.parse_args()
    j = pathlib.Path(a.home).expanduser() / "_记忆" / "流水.md"
    if not j.exists():
        print(f"流水不存在: {j}"); sys.exit(1)
    typ = a.type
    note = ""
    if typ == "决定" and not a.src.strip():
        typ = "待核"
        note = "（决定类无来源，降级待核）"
    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    block = f"\n## {now} · {typ}{note}\n{a.content}\n"
    if a.src.strip():
        block += f"来源：「{a.src}」\n"
    if a.tag.strip():
        block += f"标签：{a.tag}\n"
    with j.open("a", encoding="utf-8") as f:
        f.write(block)
    size = j.stat().st_size
    entries = j.read_text(encoding="utf-8").count("\n## ")
    print(f"已追加 [{typ}] {now}；当前 {size}B / {entries} 条")
    if size > MAX_BYTES or entries > MAX_ENTRIES:
        print("⚠ 超阈值：请把最早一半整块移 _归档/（加⛔只读头），不要逐条挑。")

if __name__ == "__main__":
    main()
