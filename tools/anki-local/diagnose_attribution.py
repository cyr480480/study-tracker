#!/usr/bin/env python3
"""Anki 历史作答归属只读诊断（V18.1 配套，供 Codex 在用户授权范围内核验）。

只读打开 Anki collection.anki2 / .anki21，绝不写入、绝不登录 AnkiWeb、不读取真实配置。
只输出匿名聚合统计：总作答数、可归属数、无法可靠归属数及原因分类、作答/用时守恒核对。
不打印卡片 ID、笔记内容、牌组名称、个人笔记或任何可识别信息。

用法：
  python diagnose_attribution.py <collection.anki2路径> [--json]
"""
import sys
import json
import sqlite3
from collections import Counter

REASONS = {
    "card_missing": "revlog 对应的卡片已不存在（已删除卡片）",
    "deck_missing": "卡片存在但 did 无法关联当前牌组（已删除牌组）",
    "odid_missing": "筛选/手动调度记录的 odid 无法关联牌组",
    "filtered_deck": "筛选牌组且 odid 也无法还原原始牌组（归入 odid_missing）",
    "did_zero": "did 为 0 或非法值",
    "nonstandard_type": "非标准复习类型或无法判定归属的 revlog",
}


def open_readonly(path):
    # immutable=1 避免 SQLite 创建 -wal/-shm 或任何写操作
    uri = "file:" + path.replace("?", "%3f").replace("#", "%23") + "?mode=ro&immutable=1"
    con = sqlite3.connect(uri, uri=True)
    con.execute("PRAGMA query_only=ON")
    return con


def diagnose(path):
    con = open_readonly(path)
    try:
        col = con.execute("SELECT decks FROM col LIMIT 1").fetchone()
        decks = json.loads(col[0]) if col and col[0] else {}
        deck_ids = set(decks.keys()) | {str(k) for k in decks.keys()}
        cards = {}
        for cid, did, odid in con.execute("SELECT id, did, odid FROM cards"):
            cards[int(cid)] = (int(did or 0), int(odid or 0))
        total = 0
        attributed = 0
        unassigned = Counter()
        total_time = 0
        attributed_time = 0
        unassigned_time = 0
        ratings = Counter()
        days = set()
        for cid, _, time_ms, typ, ease in con.execute("SELECT cid, id, time, type, ease FROM revlog"):
            total += 1
            t = int(time_ms or 0)
            total_time += t
            ratings[int(ease or 0)] += 1
            c = cards.get(int(cid))
            reason = None
            if c is None:
                reason = "card_missing"
            else:
                did, odid = c
                effective = odid if odid else did
                if effective <= 0:
                    reason = "odid_missing" if odid else "did_zero"
                elif str(effective) not in deck_ids:
                    reason = "odid_missing" if odid else "deck_missing"
                elif int(typ or 0) not in (0, 1, 2, 3, 4, 5):
                    reason = "nonstandard_type"
                # odid 有效时按原始牌组可靠归属；筛选牌组本身不单独记为无法归属。
            if reason:
                unassigned[reason] += 1
                unassigned_time += t
            else:
                attributed += 1
                attributed_time += t
        return {
            "readonly": True,
            "total_answers": total,
            "attributed_answers": attributed,
            "unassigned_answers": sum(unassigned.values()),
            "total_time_ms": total_time,
            "attributed_time_ms": attributed_time,
            "unassigned_time_ms": unassigned_time,
            "conservation_answers_ok": attributed + sum(unassigned.values()) == total,
            "conservation_time_ok": attributed_time + unassigned_time == total_time,
            "ratings": {str(k): v for k, v in sorted(ratings.items())},
            "unassigned_reasons": [
                {"code": k, "count": v, "meaning": REASONS.get(k, "其他")}
                for k, v in sorted(unassigned.items())
            ],
            "note": "仅统计匿名聚合值；无法可靠还原归属的记录保持独立历史统计，不猜测归属。真实归属仍待用户授权后核验。",
        }
    finally:
        con.close()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("用法：python diagnose_attribution.py <collection.anki2路径> [--json]")
        sys.exit(2)
    try:
        result = diagnose(sys.argv[1])
    except Exception as exc:  # noqa: BLE001
        print("只读诊断失败：" + type(exc).__name__ + ": " + str(exc))
        sys.exit(1)
    if "--json" in sys.argv:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        for key in ("total_answers", "attributed_answers", "unassigned_answers",
                    "total_time_ms", "attributed_time_ms", "unassigned_time_ms",
                    "conservation_answers_ok", "conservation_time_ok"):
            print(key + ": " + str(result[key]))
        for item in result["unassigned_reasons"]:
            print("  " + item["code"] + ": " + str(item["count"]) + " (" + item["meaning"] + ")")
        print(result["note"])
