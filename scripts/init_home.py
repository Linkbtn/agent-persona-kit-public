#!/usr/bin/env python3
"""init_home.py — 建 agent 家目录骨架并实例化模板。
用法: python init_home.py <AGENT_HOME> [--name 名称] [--templates 模板目录]
默认模板目录 = 本脚本 ../assets/templates。已存在的文件不覆盖。
"""
import argparse, pathlib, shutil, sys

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("home")
    ap.add_argument("--name", default=None)
    ap.add_argument("--templates", default=None)
    a = ap.parse_args()
    home = pathlib.Path(a.home).expanduser().resolve()
    name = a.name or home.name.lstrip(".")
    tpl = pathlib.Path(a.templates) if a.templates else pathlib.Path(__file__).resolve().parent.parent / "assets" / "templates"
    if not tpl.is_dir():
        print(f"模板目录不存在: {tpl}"); sys.exit(1)
    for d in ["_记忆", "_知识库", "_归档"]:
        (home / d).mkdir(parents=True, exist_ok=True)
    mapping = {
        "性格卡.md": home / "_性格.md",
        "封面.md": home / "_记忆" / "封面.md",
        "定稿.md": home / "_记忆" / "定稿.md",
        "流水.md": home / "_记忆" / "流水.md",
        "知识库README.md": home / "_知识库" / "README.md",
    }
    for src, dst in mapping.items():
        if dst.exists():
            print(f"跳过(已存在): {dst}"); continue
        text = (tpl / src).read_text(encoding="utf-8")
        text = text.replace("<AGENT_HOME>", str(home)).replace("<AGENT名>", name)
        dst.write_text(text, encoding="utf-8")
        print(f"已建: {dst}")
    # 落盘器与体检脚本复制到家（实例化时改 audit 配置）
    scripts = pathlib.Path(__file__).resolve().parent
    for s in ["journal.py", "audit_template.py"]:
        dst = home / "_记忆" / ("audit.py" if s == "audit_template.py" else s)
        if not dst.exists() and (scripts / s).exists():
            shutil.copy2(scripts / s, dst)
            print(f"已建: {dst}")
    print(f"完成。下一步：按 personality-guide 引导填性格卡；改 {home / '_记忆' / 'audit.py'} 顶部 CONFIG。")

if __name__ == "__main__":
    main()
