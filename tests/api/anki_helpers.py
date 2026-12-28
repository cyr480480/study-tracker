import hashlib
import io
import json
import sys
import tempfile
from pathlib import Path
import sqlite3
import unittest
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools" / "anki-local"))
from push_ankiconnect import push
from sync import aggregate, upload

class AnkiHelpers(unittest.TestCase):
    def test_incremental(self):
        calls = []
        def call(action, **args):
            calls.append(action)
            return {"version": 6, "modelNames": ["学习打卡增量"], "findNotes": [42] if "addNotes" in calls else [], "addNotes": [42]}.get(action)
        rows = [dict(id="m", front="题", back="答案")]
        self.assertEqual(push(rows, call), (1, 0))
        rows[0]["back"] = "新解析"
        self.assertEqual(push(rows, call), (0, 1))
        self.assertEqual(calls[-1], "updateNoteFields")

    def test_snapshot(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "test.db"
            db = sqlite3.connect(path)
            db.executescript("""
              CREATE TABLE decks(id,name);
              INSERT INTO decks VALUES(1,'测试');
              CREATE TABLE cards(id,nid,did,odid,queue,type,reps,lapses,ivl);
              CREATE TABLE revlog(id,cid,time,ease,type);
              CREATE TABLE notes(id,sfld);
              INSERT INTO cards VALUES(1,1,1,0,2,2,12,6,4),(2,1,1,0,-1,2,42,19,2);
            """)
            db.execute("INSERT INTO notes VALUES(1,?)", ("摘"*120,))
            db.commit()
            db.close()
            self.assertEqual(aggregate(path)["leeches"], [dict(deckPath="测试", title="摘"*80, reps=12, lapses=6, ivl=4)])

    def test_snapshot_omits_empty_leeches(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "empty-leeches.db"
            db = sqlite3.connect(path)
            db.executescript("""
              CREATE TABLE decks(id,name);
              INSERT INTO decks VALUES(1,'测试');
              CREATE TABLE cards(id,nid,did,odid,queue,type,reps,lapses,ivl);
              CREATE TABLE revlog(id,cid,time,ease,type);
              CREATE TABLE notes(id,sfld);
              INSERT INTO cards VALUES(1,1,1,0,2,2,5,2,4);
              INSERT INTO notes VALUES(1,'普通卡');
            """)
            db.commit()
            db.close()
            self.assertNotIn("leeches", aggregate(path))

    def test_upload_falls_back_on_legacy_400(self):
        saved = {"digest": None}
        calls = []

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
                calls.append(req.data)
                if req.data is not None:
                    parsed = json.loads(req.data.decode())
                    if len(parsed) != 2:
                        raise HTTPError(req.full_url, 400, "Bad Request", {}, io.BytesIO(b'{"error":"format"}'))
                    saved["digest"] = hashlib.sha256(req.data).hexdigest()
                return Resp({"digest": saved["digest"]})

        data = {"collected": 1234, "decks": [{"path": ["测试"], "counts": [1,0,0,0,0,0], "days": []}], "leeches": [{"deckPath": "测试", "title": "卡", "lapses": 6, "reps": 10, "ivl": 5}]}
        digest = upload(data, {"Content-Type": "application/json"}, opener=Opener(), url="https://example.test/api/anki")
        self.assertEqual(digest, saved["digest"])
        self.assertEqual(len(calls), 3)
        self.assertNotIn("leeches", json.loads(calls[1].decode()))

if __name__ == "__main__":
    unittest.main()
