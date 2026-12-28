import logging
import hashlib
import datetime
import json
import os
from pathlib import Path
from statistics import mean

from collect_health import BEIJING
from session_store import collect_with_session
from publish_health import api, project


def changes(rows, day):
    lines = []
    for key, label, divisor, unit in (
        ("sleep", "睡眠", 3600, "小时"),
        ("hrv", "夜间 HRV", 1, "毫秒"),
        ("acute", "短期训练负荷", 1, ""),
    ):
        value = rows[day].get(key)
        earlier = [row[key] / divisor for date, row in rows.items() if date < day and key in row]
        if value is None:
            continue
        line = f"{label} {value / divisor:.1f}{unit}"
        if earlier:
            line += f"，此前有记录的 {len(earlier)} 天平均 {mean(earlier):.1f}{unit}"
        lines.append(line + "。")
    return lines


def main():
    session = os.environ.pop("GARMIN_SESSION")
    credentials = {"token": os.environ.pop("SITE_SERVICE_TOKEN"), "writer": os.environ.pop("HEALTH_WRITER")}
    if not session or not all(credentials.values()):
        raise ValueError("Missing Actions secret")
    day = datetime.datetime.now(BEIJING).date()
    label = day.isoformat()
    # Third-party login diagnostics occasionally contain account details.
    logging.disable(logging.CRITICAL)
    snapshot = collect_with_session(day,session,credentials)
    rows = project(snapshot)
    if not ({"sleep", "hrv", "steps"} & rows.get(label, {}).keys()):
        raise ValueError("No Garmin metrics for today")
    summary = changes(rows, label)
    if not summary:
        summary = [f"截至采集时已记录 {rows[label]['steps']} 步。睡眠、夜间 HRV 和短期训练负荷暂无数据。"]
    report = "\n".join(summary)
    rows[label]["report"] = report
    if api(credentials, list(rows.values())).get("accepted") != len(rows):
        raise ValueError("Upload verification failed")
    uploaded = {row["day"]: row for row in api(credentials)}
    if any(uploaded.get(date, {}).get("collected", 0) < row["collected"] or
           not row.keys() - {"day", "collected"} <= set(uploaded[date]["fields"])
           for date, row in rows.items()):
        raise ValueError("Readback verification failed")
    if uploaded[label].get("reportHash") != hashlib.sha256(report.encode("utf-8")).hexdigest():
        raise ValueError("Report verification failed")
    print("Daily report content verified")
    # Keep the personal summary in the private workflow summary, outside the console log.
    with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a", encoding="utf8") as output:
        output.write(f"## 佳明日报 · {label}\n\n")
        output.write(f"北京时间 {snapshot['generated_at']} · 读取异常 {len(snapshot['read_errors'])} 次\n\n")
        output.writelines(f"- {line}\n" for line in summary)
        output.write(f"\n已回读核对网站上的 {len(rows)} 天记录。\n")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"error": type(exc).__name__, "status": getattr(exc, "code", None)}))
        raise SystemExit(1)
