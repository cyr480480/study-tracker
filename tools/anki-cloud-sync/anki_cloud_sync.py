"""AnkiWeb 云端只读同步任务：直接从官方 AnkiWeb 拉取最新集合，聚合后上传至学习打卡站点。

特点：
1. 仅执行只读拉取（NEVER upload=True），绝不向 AnkiWeb 反向写入或覆盖数据。
2. 优先使用加密增量缓存（不含媒体文件），避免每次全量下载触发 AnkiWeb 限流。
3. 优先支持 ANKI_SYNC_KEY（不保存明文密码），也兼容 ANKI_USERNAME + ANKI_PASSWORD。
4. 兼容 V23（含 leeches）与旧版（仅 collected + decks）两代服务端。
"""
import datetime as dt
import hashlib
import io
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener
import zipfile

DEFAULT_URL = "https://your-site.example.com/api/anki"
BEIJING = dt.timezone(dt.timedelta(hours=8))
CACHE_AAD = b"study-tracker-anki-cloud-cache-v1"
CACHE_FILES = ("collection.anki2", "meta.json")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def derive_cache_key(seed: str) -> bytes:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    return HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=None,
        info=b"anki-cloud-sync/cache/v1",
    ).derive(seed.encode("utf-8"))


def seal_cache(col_path: Path, meta: dict, dest: Path, key: bytes) -> int:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(col_path, "collection.anki2")
        zf.writestr("meta.json", json.dumps(meta, ensure_ascii=False, sort_keys=True))
    nonce = os.urandom(12)
    ciphertext = AESGCM(key).encrypt(nonce, buf.getvalue(), CACHE_AAD)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    tmp.write_bytes(nonce + ciphertext)
    tmp.replace(dest)
    return dest.stat().st_size


def open_cache(src: Path, col_path: Path, key: bytes) -> dict | None:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    if not src.is_file():
        return None
    blob = src.read_bytes()
    if len(blob) <= 28:
        return None
    try:
        payload = AESGCM(key).decrypt(blob[:12], blob[12:], CACHE_AAD)
        with zipfile.ZipFile(io.BytesIO(payload)) as zf:
            names = set(zf.namelist())
            if not set(CACHE_FILES).issubset(names):
                return None
            col_path.parent.mkdir(parents=True, exist_ok=True)
            col_path.write_bytes(zf.read("collection.anki2"))
            meta = json.loads(zf.read("meta.json").decode("utf-8"))
            return meta if isinstance(meta, dict) else {}
    except Exception:
        return None


def sync_from_ankiweb(
    col_path: Path,
    *,
    sync_key: str = "",
    endpoint: str = "",
    username: str = "",
    password: str = "",
    collection_cls=None,
    sync_auth_cls=None,
    sync_resp_cls=None,
) -> dict:
    """从官方 AnkiWeb 只读同步集合到 col_path，返回同步摘要元数据。"""
    if collection_cls is None or sync_auth_cls is None or sync_resp_cls is None:
        from anki.collection import Collection
        from anki.sync_pb2 import SyncAuth, SyncCollectionResponse

        collection_cls = collection_cls or Collection
        sync_auth_cls = sync_auth_cls or SyncAuth
        sync_resp_cls = sync_resp_cls or SyncCollectionResponse

    col = collection_cls(str(col_path))
    mode = "incremental"
    resolved_endpoint = endpoint.strip() or None
    try:
        if sync_key.strip():
            auth = sync_auth_cls(hkey=sync_key.strip(), endpoint=resolved_endpoint or "")
        elif username.strip() and password:
            auth = col.sync_login(username.strip(), password, resolved_endpoint)
            if getattr(auth, "endpoint", ""):
                resolved_endpoint = auth.endpoint
        else:
            raise ValueError("Missing AnkiWeb credentials (set ANKI_SYNC_KEY or ANKI_USERNAME + ANKI_PASSWORD)")

        if hasattr(col, "save"):
            try:
                col.save(trx=False)
            except TypeError:
                col.save()

        out = col.sync_collection(auth, sync_media=False)
        if getattr(out, "new_endpoint", ""):
            resolved_endpoint = out.new_endpoint
            auth = sync_auth_cls(hkey=auth.hkey, endpoint=out.new_endpoint)

        required = out.required
        no_changes = getattr(sync_resp_cls, "NO_CHANGES", 0)
        normal_sync = getattr(sync_resp_cls, "NORMAL_SYNC", 1)
        full_sync = getattr(sync_resp_cls, "FULL_SYNC", 2)
        full_download = getattr(sync_resp_cls, "FULL_DOWNLOAD", 3)
        full_upload = getattr(sync_resp_cls, "FULL_UPLOAD", 4)

        if required == full_upload:
            raise RuntimeError("Refusing to upload to AnkiWeb from read-only cloud collector")

        if required in (full_download, full_sync):
            mode = "full_download"
            col.close_for_full_sync()
            try:
                col.full_upload_or_download(
                    auth=auth,
                    server_usn=getattr(out, "server_media_usn", None),
                    upload=False,
                )
            finally:
                col.reopen(after_full_sync=True)
        elif required == no_changes:
            mode = "no_changes"
        elif required == normal_sync:
            mode = "incremental"
        else:
            raise RuntimeError(f"Unexpected AnkiWeb sync state: {required}")
    finally:
        col.close()

    return {
        "mode": mode,
        "endpoint": resolved_endpoint or "",
        "synced_at": dt.datetime.now(BEIJING).isoformat(timespec="seconds"),
    }


def aggregate(path: Path) -> dict:
    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=8)
    db.create_collation("unicase", lambda a, b: (a.casefold() > b.casefold()) - (a.casefold() < b.casefold()))
    try:
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        stamp = time.time_ns() // 1000000
        # 过滤牌组中的卡片归回原牌组。卡片状态顺序：新卡、学习、复习、重学、暂停、搁置。
        decks = {
            did: dict(path=name.split("\x1f"), counts=[0] * 6, days=[])
            for did, name in db.execute("SELECT id,name FROM decks NOT INDEXED")
        }

        def deck(did):
            return decks.setdefault(did, dict(path=["未归属牌组"], counts=[0] * 6, days=[]))

        for did, status, total in db.execute(
            """
            SELECT coalesce(nullif(odid,0),did),
              CASE WHEN queue=-1 THEN 4 WHEN queue<0 THEN 5 ELSE type END, count(*)
            FROM cards GROUP BY 1,2"""
        ):
            deck(did)["counts"][status] += total

        # 只统计真实按键，排除手动调度。已删除的卡片仅计入未归属历史。
        for did, day, *values in db.execute(
            """
            SELECT coalesce(nullif(c.odid,0),c.did), date(r.id/1000,'unixepoch','+8 hours'),
              count(distinct r.cid),sum(max(0,r.time)),sum(r.ease=1),sum(r.ease=2),
              sum(r.ease=3),sum(r.ease=4)
            FROM revlog r LEFT JOIN cards c ON r.cid=c.id
            WHERE r.ease BETWEEN 1 AND 4 AND r.type IN (0,1,2,3)
            GROUP BY 1,2 ORDER BY 2"""
        ):
            deck(did)["days"].append([day, *values])

        result = dict(collected=stamp, decks=list(decks.values()))
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='notes'").fetchone():
            leeches = [
                dict(
                    deckPath="::".join(deck(did)["path"])[:1024],
                    title=str(title or "")[:80],
                    lapses=lapses,
                    reps=reps,
                    ivl=ivl,
                )
                for did, title, lapses, reps, ivl in db.execute(
                    """
                    SELECT coalesce(nullif(c.odid,0),c.did), substr(n.sfld,1,80), c.lapses, c.reps, c.ivl
                    FROM cards c JOIN notes n ON n.id=c.nid
                    WHERE c.queue<>-1 AND c.lapses>=6
                    ORDER BY c.lapses DESC,c.id LIMIT 30"""
                )
            ]
            if leeches:
                result["leeches"] = leeches
        return result
    finally:
        db.close()


def upload(data: dict, credentials: dict, *, url: str = DEFAULT_URL, opener=None, sleep=time.sleep) -> str:
    opener = opener or build_opener(NoRedirect())
    headers = {
        "OAI-Sites-Authorization": "Bearer " + credentials["token"],
        "X-Anki-Key": credentials["writer"],
        "Content-Type": "application/json",
    }

    def request_with_retry(req: Request):
        for attempt in range(3):
            try:
                with opener.open(req, timeout=40) as response:
                    return json.load(response)
            except (URLError, TimeoutError) as exc:
                if attempt == 2 or (isinstance(exc, HTTPError) and exc.code < 500 and exc.code != 429):
                    raise
                sleep(4 * (attempt + 1))

    def send(payload_dict: dict) -> str:
        body = json.dumps(payload_dict, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        digest = hashlib.sha256(body).hexdigest()
        for payload in (body, None):
            result = request_with_retry(Request(url, data=payload, headers=headers))
            if result.get("digest") != digest:
                raise ValueError("Readback mismatch")
        return digest

    try:
        return send(data)
    except HTTPError as exc:
        if exc.code == 400 and "leeches" in data:
            return send({k: v for k, v in data.items() if k != "leeches"})
        raise


def summarize(data: dict) -> dict:
    decks = data["decks"]
    totals = [sum(d["counts"][i] for d in decks) for i in range(6)]
    by_day: dict[str, int] = {}
    total_ms = 0
    for d in decks:
        for row in d["days"]:
            by_day[row[0]] = by_day.get(row[0], 0) + sum(row[3:])
            total_ms += row[2]
    recent = sorted(by_day.items())[-5:]
    return {
        "decks": len(decks),
        "cards": sum(totals),
        "answers": sum(by_day.values()),
        "days": len(by_day),
        "milliseconds": total_ms,
        "recent": recent,
    }


def write_step_summary(meta: dict, stats: dict) -> None:
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not summary_path:
        return
    with Path(summary_path).open("a", encoding="utf-8") as out:
        out.write(f"## AnkiWeb 云端同步 · {meta['synced_at']}\n\n")
        out.write(
            f"- 同步模式：`{meta['mode']}`\n"
            f"- 卡片总数：**{stats['cards']}**（牌组 {stats['decks']} 个）\n"
            f"- 累计作答：**{stats['answers']}** 次（活跃 {stats['days']} 天）\n"
        )
        if stats["recent"]:
            recent_str = " / ".join(f"{day}: {cnt} 次" for day, cnt in stats["recent"])
            out.write(f"- 最近活跃日：{recent_str}\n")
        out.write("\n已完成站点回读校验。\n")


def main() -> int:
    sync_key = os.environ.pop("ANKI_SYNC_KEY", "").strip()
    endpoint = os.environ.pop("ANKI_SYNC_ENDPOINT", "").strip()
    username = os.environ.pop("ANKI_USERNAME", "").strip()
    password = os.environ.pop("ANKI_PASSWORD", "")
    credentials = {
        "token": os.environ.pop("SITE_SERVICE_TOKEN", "").strip(),
        "writer": os.environ.pop("ANKI_WRITER", "").strip(),
    }
    url = os.environ.get("ANKI_SITE_URL", DEFAULT_URL).strip() or DEFAULT_URL
    cache_file = Path(os.environ.get("ANKI_CACHE_FILE", ".cache/anki-state.enc"))

    if not credentials["token"] or not credentials["writer"]:
        raise ValueError("Missing SITE_SERVICE_TOKEN or ANKI_WRITER")
    if not sync_key and not (username and password):
        raise ValueError("Missing ANKI_SYNC_KEY or ANKI_USERNAME/ANKI_PASSWORD")

    cache_seed = (sync_key or f"{username}:{password}") + "|" + credentials["writer"]
    cache_key = derive_cache_key(cache_seed)

    with tempfile.TemporaryDirectory(prefix="anki-cloud-") as folder:
        col_path = Path(folder) / "collection.anki2"
        cached_meta = open_cache(cache_file, col_path, cache_key)
        if cached_meta:
            print("Restored encrypted Anki incremental cache")
            if not endpoint and cached_meta.get("endpoint"):
                endpoint = cached_meta["endpoint"]
        else:
            print("No reusable cache found; will initialize from AnkiWeb")

        meta = sync_from_ankiweb(
            col_path,
            sync_key=sync_key,
            endpoint=endpoint,
            username=username,
            password=password,
        )
        data = aggregate(col_path)
        stats = summarize(data)
        if not stats["cards"]:
            raise ValueError("Empty collection after AnkiWeb sync")

        upload(data, credentials, url=url)
        sealed_bytes = seal_cache(col_path, meta, cache_file, cache_key)
        print(
            "AnkiWeb cloud sync verified:",
            f"mode={meta['mode']}",
            f"cards={stats['cards']}",
            f"answers={stats['answers']}",
            f"days={stats['days']}",
            f"cache_bytes={sealed_bytes}",
        )
        write_step_summary(meta, stats)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(json.dumps({"error": type(exc).__name__, "status": getattr(exc, "code", None)}))
        raise SystemExit(1)
