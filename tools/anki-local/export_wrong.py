"""把学习打卡导出的错题 JSON 生成 Anki 卡包（.apkg）。

用法：
  python export_wrong.py                     自动读取「下载」目录里最新的 学习打卡-错题-*.json
  python export_wrong.py 错题.json           指定输入文件
  python export_wrong.py 错题.json --out 某卡包.apkg
"""
import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path

try:
    import genanki
except ImportError:
    print("缺少 genanki：请先运行  python -m pip install genanki")
    sys.exit(1)

DECK_ID = 1748202601
MODEL_ID = 1748202602
MODEL_NAME = "学习打卡错题"
DECK_NAME = "学习打卡::算法错题"
MAX_CARDS = 2000

CSS = """
.card { font-family: -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
  font-size: 15px; line-height: 1.75; color: #1f2430; background: #fbfcff; text-align: left; padding: 14px 16px; }
.card-title { font-size: 20px; font-weight: 700; margin-bottom: 4px; overflow-wrap: anywhere; }
.card-title a { color: inherit; text-decoration: none; }
.card-meta { color: #6b7385; font-size: 13px; margin-bottom: 10px; }
.card-statement, .card-analysis { overflow-wrap: anywhere; }
.card-label { font-weight: 700; font-size: 13px; color: #3b6fc4; margin: 14px 0 6px; letter-spacing: .04em; }
.card-section:first-child .card-label { margin-top: 0; }
.mistake, .thought { background: #f1f4fa; border-left: 3px solid #8aa4d6; border-radius: 6px; padding: 8px 12px; margin: 8px 0; }
.mistake-meta, .thought-meta { font-size: 12px; color: #6b7385; margin-bottom: 4px; }
.mistake p, .thought p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.muted { color: #888; }
.src { margin-top: 14px; font-size: 13px; }
.src a { color: #3b6fc4; }
pre { background: #1e2430; color: #e6edf3; border-radius: 8px; padding: 10px 12px; overflow-x: auto;
  font-size: 13px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
code { font-family: Consolas, "SFMono-Regular", "Microsoft YaHei", monospace; }
:not(pre) > code { background: #eef1f7; padding: 1px 5px; border-radius: 4px; }
blockquote { margin: 8px 0; padding-left: 10px; border-left: 3px solid #b9c4da; color: #555; }
table { border-collapse: collapse; margin: 8px 0; }
th, td { border: 1px solid #cdd5e3; padding: 4px 8px; }
hr { border: 0; border-top: 1px solid #d8dfec; margin: 14px 0; }
.nightMode.card, .card.nightMode, .nightMode .card, .night_mode.card, .night_mode .card {
  color: #e6ebf5; background: #1b2230; }
.nightMode .card-label, .night_mode .card-label, .nightMode .src a, .night_mode .src a { color: #8fb4ff; }
.nightMode .mistake, .night_mode .mistake, .nightMode .thought, .night_mode .thought {
  background: #242d3d; border-left-color: #5b7cb8; }
.nightMode .card-meta, .night_mode .card-meta, .nightMode .mistake-meta, .night_mode .mistake-meta,
.nightMode .thought-meta, .night_mode .thought-meta { color: #9aa7bd; }
.nightMode :not(pre) > code, .night_mode :not(pre) > code { background: #2b3547; }
"""


def newest_export():
    home = Path.home()
    dirs = [Path.cwd(), home / "Downloads", home / "下载", home / "Desktop", home / "OneDrive" / "Downloads"]
    files = []
    for folder in dirs:
        if folder.is_dir():
            files.extend(folder.glob("学习打卡-错题-*.json"))
    return max(files, key=lambda p: p.stat().st_mtime) if files else None


def clean_tags(tags, extra=()):
    result, seen = [], set()
    for raw in list(tags or []) + list(extra):
        if not isinstance(raw, str):
            continue
        tag = re.sub(r"[#^]", "", re.sub(r"[\s,]+", "_", raw.strip()))[:40]
        if tag and tag not in seen:
            seen.add(tag)
            result.append(tag)
    return result[:12]


def clean_html(value, limit):
    if not isinstance(value, str):
        return ""
    value = value.strip()
    return value if len(value) <= limit else value[:limit] + "\n<p>…</p>"


def build_package(problems):
    model = genanki.Model(
        MODEL_ID,
        MODEL_NAME,
        fields=[{"name": "Front"}, {"name": "Back"}],
        templates=[{
            "name": "错题卡",
            "qfmt": "{{Front}}",
            "afmt": "{{FrontSide}}\n<hr id=answer>\n{{Back}}",
        }],
        css=CSS,
    )
    deck = genanki.Deck(DECK_ID, DECK_NAME)
    skipped = 0
    for item in problems:
        if not isinstance(item, dict):
            skipped += 1
            continue
        front = clean_html(item.get("front"), 200000)
        back = clean_html(item.get("back"), 300000)
        if not front or not back:
            skipped += 1
            continue
        key = str(item.get("id") or item.get("title") or front)[:200]
        note = genanki.Note(
            model=model,
            fields=[front, back],
            tags=clean_tags(item.get("tags"), ["学习打卡", "算法错题"]),
            guid=genanki.guid_for("study-tracker-wrong", key),
        )
        deck.add_note(note)
    return deck, skipped


def main(argv=None):
    parser = argparse.ArgumentParser(description="把学习打卡导出的错题 JSON 转成 Anki 卡包（.apkg）")
    parser.add_argument("source", nargs="?", help="站点导出的 学习打卡-错题-*.json")
    parser.add_argument("--out", help="输出的 .apkg 路径")
    args = parser.parse_args(argv)

    source = Path(args.source).expanduser() if args.source else newest_export()
    if not source:
        print("没有在「下载」等目录找到 学习打卡-错题-*.json。")
        print("请先在站点「算法刷题 → 错题」里点「Anki 错题 → 下载错题 JSON」，或把 JSON 文件拖到这个脚本/bat 上。")
        return 1
    if not source.is_file():
        print("找不到文件：" + str(source))
        return 1
    try:
        data = json.loads(source.read_text(encoding="utf-8-sig"))
    except Exception as exc:
        print("无法读取 JSON：" + str(exc))
        return 1
    if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("problems"), list):
        print("文件格式不对：请在站点「算法刷题 → 错题」里重新导出错题 JSON。")
        return 1
    problems = data["problems"]
    if not problems:
        print("这份 JSON 里没有选中的题目。")
        return 1
    if len(problems) > MAX_CARDS:
        print("题目太多（%d），只保留前 %d 道。" % (len(problems), MAX_CARDS))
        problems = problems[:MAX_CARDS]
    deck, skipped = build_package(problems)
    if not deck.notes:
        print("没有可用的错题卡片。")
        return 1
    out = (Path(args.out).expanduser() if args.out
           else source.with_name("学习打卡错题-%s.apkg" % datetime.now().strftime("%Y-%m-%d")))
    genanki.Package(deck).write_to_file(str(out))
    print("已生成卡包：%s" % out)
    print("共 %d 张卡片（跳过 %d 条无效题目），牌组「%s」，模型「%s」。" % (len(deck.notes), skipped, DECK_NAME, MODEL_NAME))
    print("下一步：打开 Anki → 文件 → 导入 → 选择这个 .apkg；重复导入同一道题会更新原卡片。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
