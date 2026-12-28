"""AnkiWeb 云端只读同步任务单元测试（离线隔离，不访问真实 AnkiWeb 或站点）。"""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from urllib.error import HTTPError

from anki_cloud_sync import (
    aggregate,
    derive_cache_key,
    open_cache,
    seal_cache,
    summarize,
    sync_from_ankiweb,
    upload,
)


class FakeSyncAuth:
    def __init__(self, hkey="", endpoint=""):
        self.hkey = hkey
        self.endpoint = endpoint


class FakeSyncResp:
    NO_CHANGES = 0
    NORMAL_SYNC = 1
    FULL_SYNC = 2
    FULL_DOWNLOAD = 3
    FULL_UPLOAD = 4

    def __init__(self, required, new_endpoint="", server_media_usn=12):
        self.required = required
        self.new_endpoint = new_endpoint
        self.server_media_usn = server_media_usn


def make_fake_collection(resp, *, login_endpoint="https://sync21.ankiweb.net/"):
    events = []

    class FakeCollection:
        def __init__(self, path):
            self.path = Path(path)
            events.append(("open", self.path.name))

        def sync_login(self, username, password, endpoint):
            events.append(("login", username, endpoint))
            return FakeSyncAuth(hkey="fake-hkey", endpoint=endpoint or login_endpoint)

        def save(self, trx=False):
            events.append(("save", trx))

        def sync_collection(self, auth, sync_media=False):
            events.append(("sync_collection", auth.hkey, auth.endpoint, sync_media))
            return resp

        def close_for_full_sync(self):
            events.append(("close_for_full_sync",))

        def full_upload_or_download(self, *, auth, server_usn, upload):
            events.append(("full_upload_or_download", auth.hkey, auth.endpoint, server_usn, upload))

        def reopen(self, after_full_sync=False):
            events.append(("reopen", after_full_sync))

        def close(self):
            events.append(("close",))

    return FakeCollection, events


class TestAnkiCloudSync(unittest.TestCase):
    @unittest.skipUnless(importlib.util.find_spec("cryptography"), "cryptography not installed in local env")
    def test_cache_roundtrip_and_tamper_rejection(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            src_col = root / "collection.anki2"
            src_col.write_bytes(b"SQLite-fixture-bytes-123456")
            cache_file = root / "state.enc"
            key = derive_cache_key("hkey-1|writer-1")
            meta = {"endpoint": "https://sync21.ankiweb.net/", "mode": "incremental"}

            size = seal_cache(src_col, meta, cache_file, key)
            self.assertGreater(size, 28)

            restored = root / "restored.anki2"
            loaded = open_cache(cache_file, restored, key)
            self.assertEqual(loaded, meta)
            self.assertEqual(restored.read_bytes(), src_col.read_bytes())

            # 错误密钥或密文损坏必须安全回退为 None，不能崩溃
            wrong_key = derive_cache_key("hkey-2|writer-1")
            self.assertIsNone(open_cache(cache_file, root / "bad.anki2", wrong_key))
            cache_file.write_bytes(b"corrupted-short")
            self.assertIsNone(open_cache(cache_file, root / "bad2.anki2", key))

    def test_incremental_sync_with_sync_key_skips_login(self):
        resp = FakeSyncResp(FakeSyncResp.NORMAL_SYNC, new_endpoint="https://sync22.ankiweb.net/")
        cls, events = make_fake_collection(resp)
        with tempfile.TemporaryDirectory() as folder:
            meta = sync_from_ankiweb(
                Path(folder) / "collection.anki2",
                sync_key="my-hkey",
                endpoint="https://sync21.ankiweb.net/",
                collection_cls=cls,
                sync_auth_cls=FakeSyncAuth,
                sync_resp_cls=FakeSyncResp,
            )
        self.assertEqual(meta["mode"], "incremental")
        self.assertEqual(meta["endpoint"], "https://sync22.ankiweb.net/")
        self.assertFalse(any(e[0] == "login" for e in events))
        self.assertIn(("sync_collection", "my-hkey", "https://sync21.ankiweb.net/", False), events)
        self.assertEqual(events[-1], ("close",))

    def test_full_download_and_full_sync_never_upload(self):
        for req_state in (FakeSyncResp.FULL_DOWNLOAD, FakeSyncResp.FULL_SYNC):
            resp = FakeSyncResp(req_state, new_endpoint="https://sync23.ankiweb.net/", server_media_usn=99)
            cls, events = make_fake_collection(resp)
            with tempfile.TemporaryDirectory() as folder:
                meta = sync_from_ankiweb(
                    Path(folder) / "collection.anki2",
                    username="u@example.com",
                    password="pw",
                    collection_cls=cls,
                    sync_auth_cls=FakeSyncAuth,
                    sync_resp_cls=FakeSyncResp,
                )
            self.assertEqual(meta["mode"], "full_download")
            self.assertEqual(meta["endpoint"], "https://sync23.ankiweb.net/")
            full_calls = [e for e in events if e[0] == "full_upload_or_download"]
            self.assertEqual(len(full_calls), 1)
            # 第 5 项是 upload 标志，强制为 False（只读拉取）
            self.assertIs(full_calls[0][4], False)
            self.assertEqual(full_calls[0][2], "https://sync23.ankiweb.net/")
            self.assertIn(("close_for_full_sync",), events)
            self.assertIn(("reopen", True), events)

    def test_full_upload_refused_for_readonly_safety(self):
        resp = FakeSyncResp(FakeSyncResp.FULL_UPLOAD)
        cls, events = make_fake_collection(resp)
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaisesRegex(RuntimeError, "Refusing to upload"):
                sync_from_ankiweb(
                    Path(folder) / "collection.anki2",
                    sync_key="my-hkey",
                    collection_cls=cls,
                    sync_auth_cls=FakeSyncAuth,
                    sync_resp_cls=FakeSyncResp,
                )
        self.assertFalse(any(e[0] == "full_upload_or_download" for e in events))
        self.assertEqual(events[-1], ("close",))

    def test_aggregate_beijing_day_and_empty_leeches(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "col.anki2"
            db = sqlite3.connect(path)
            db.executescript(
                """
                CREATE TABLE decks(id,name);
                INSERT INTO decks VALUES(1,'考研\x1f408');
                CREATE TABLE cards(id,nid,did,odid,queue,type,reps,lapses,ivl);
                CREATE TABLE revlog(id,cid,time,ease,type);
                CREATE TABLE notes(id,sfld);
                INSERT INTO cards VALUES(10,100,1,0,2,2,8,2,10);
                INSERT INTO notes VALUES(100,'进程调度');
                -- 2026-12-27 16:30:00 UTC = 2026-12-28 00:30:00 北京时间
                INSERT INTO revlog VALUES(1798389000000,10,5000,3,1);
                """
            )
            db.commit()
            db.close()

            data = aggregate(path)
            self.assertNotIn("leeches", data)
            stats = summarize(data)
            self.assertEqual(stats["cards"], 1)
            self.assertEqual(stats["answers"], 1)
            self.assertEqual(stats["recent"], [("2026-12-28", 1)])

    def test_upload_legacy_400_fallback_and_retry_502(self):
        state = {"digest": None, "calls": 0}

        class Resp:
            def __init__(self, payload):
                self._buf = io.BytesIO(json.dumps(payload).encode())

            def read(self):
                return self._buf.read()

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        class Opener:
            def open(self, req, timeout=40):
                state["calls"] += 1
                if state["calls"] == 1:
                    raise HTTPError(req.full_url, 502, "Bad Gateway", {}, io.BytesIO(b""))
                if req.data is not None:
                    parsed = json.loads(req.data.decode())
                    if len(parsed) != 2:
                        raise HTTPError(req.full_url, 400, "Bad Request", {}, io.BytesIO(b'{"error":"format"}'))
                    state["digest"] = hashlib.sha256(req.data).hexdigest()
                return Resp({"digest": state["digest"]})

        data = {
            "collected": 1798438192301,
            "decks": [{"path": ["考研"], "counts": [0, 0, 1, 0, 0, 0], "days": []}],
            "leeches": [{"deckPath": "考研", "title": "卡", "lapses": 6, "reps": 10, "ivl": 3}],
        }
        digest = upload(
            data,
            {"token": "tok", "writer": "wr"},
            url="https://example.test/api/anki",
            opener=Opener(),
            sleep=lambda _: None,
        )
        self.assertEqual(digest, state["digest"])
        # 1: 502 retry -> 2: 400 with leeches -> 3: 200 without leeches -> 4: GET readback
        self.assertEqual(state["calls"], 4)


if __name__ == "__main__":
    unittest.main()
