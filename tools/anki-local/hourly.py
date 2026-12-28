"""Windows 计划任务入口。仅在本机保存最近一次运行的状态。"""
import datetime as dt
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sync import snapshot, sync

def now():
    return dt.datetime.now(dt.timezone.utc).astimezone(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")

def run():
    path = Path(os.environ["LOCALAPPDATA"]) / "StudyTrackerAnki" / "last-run.json"
    status = {"started": now(), "verified": False, "stage": "snapshot"}
    try:
        data = snapshot()
        cards = sum(sum(d["counts"]) for d in data["decks"])
        if not cards:
            raise ValueError("Empty collection")
        status.update(collected=data["collected"], cards=cards,
                      answers=sum(sum(r[3:]) for d in data["decks"] for r in d["days"]),
                      stage="upload_and_readback")
        sync(data)
        status.update(verified=True, stage="complete")
    except Exception as exc:
        status.update(error=type(exc).__name__, code=getattr(exc, "code", None))
    status["finished"] = now()
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(status, indent=2), encoding="utf-8")
    temp.replace(path)
    return 0 if status["verified"] else 1

if __name__ == "__main__":
    sys.exit(run())
