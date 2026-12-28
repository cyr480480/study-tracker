"""仅上传 Anki 牌组和作答统计。用 --check 仅在本机核对。"""
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import time
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPRedirectHandler, Request

URL = os.environ.get("ANKI_SITE_URL", "https://your-site.example.com/api/anki")
PROFILE = Path(os.environ["APPDATA"]) / "Anki2" / "账户 1" / "collection.anki2"


def snapshot():
    import tempfile
    import shutil
    files=[Path(str(PROFILE)+suffix) for suffix in ("","-wal","-journal")]
    def versions():
        return [(st.st_size,st.st_mtime_ns) if (st:=p.stat() if p.exists() else None) else None for p in files]
    with tempfile.TemporaryDirectory(prefix="anki-stats-") as folder:
        for attempt in range(4):
            before=versions()
            dest=Path(folder)/str(attempt)
            dest.mkdir()
            try:
                for p,v in zip(files,before):
                    if v: shutil.copyfile(p,dest/p.name)
            except FileNotFoundError:
                continue
            if before==versions() and not before[2]:
                return aggregate(dest/PROFILE.name)
            time.sleep(1)
        raise RuntimeError("Anki collection is changing")


def aggregate(path):
    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=8)
    db.create_collation("unicase", lambda a,b: (a.casefold()>b.casefold())-(a.casefold()<b.casefold()))
    try:
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        stamp = time.time_ns() // 1000000
        # 过滤牌组中的卡片归回原牌组。卡片状态顺序：新卡、学习、复习、重学、暂停、搁置。
        decks = {did:dict(path=name.split("\x1f"), counts=[0]*6, days=[])
                 for did,name in db.execute("SELECT id,name FROM decks NOT INDEXED")}
        def deck(did):
            return decks.setdefault(did,dict(path=["未归属牌组"],counts=[0]*6,days=[]))
        for did,status,total in db.execute("""
            SELECT coalesce(nullif(odid,0),did),
              CASE WHEN queue=-1 THEN 4 WHEN queue<0 THEN 5 ELSE type END, count(*)
            FROM cards GROUP BY 1,2"""):
            deck(did)["counts"][status] += total
        # 只统计真实按键，排除手动调度。已删除的卡片仅计入未归属历史。
        for did,day,*values in db.execute("""
            SELECT coalesce(nullif(c.odid,0),c.did), date(r.id/1000,'unixepoch','+8 hours'),
              count(distinct r.cid),sum(max(0,r.time)),sum(r.ease=1),sum(r.ease=2),
              sum(r.ease=3),sum(r.ease=4)
            FROM revlog r LEFT JOIN cards c ON r.cid=c.id
            WHERE r.ease BETWEEN 1 AND 4 AND r.type IN (0,1,2,3)
            GROUP BY 1,2 ORDER BY 2"""):
            deck(did)["days"].append([day,*values])
        result = dict(collected=stamp, decks=list(decks.values()))
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='notes'").fetchone():
            leeches = [
                dict(deckPath="::".join(deck(did)["path"])[:1024], title=str(title or "")[:80],
                     lapses=lapses, reps=reps, ivl=ivl)
                for did, title, lapses, reps, ivl in db.execute("""
                    SELECT coalesce(nullif(c.odid,0),c.did), substr(n.sfld,1,80), c.lapses, c.reps, c.ivl
                    FROM cards c JOIN notes n ON n.id=c.nid
                    WHERE c.queue<>-1 AND c.lapses>=6
                    ORDER BY c.lapses DESC,c.id LIMIT 30""")
            ]
            if leeches:
                result["leeches"] = leeches
        return result
    finally:
        db.close()


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


def upload(data, headers, opener=None, url=URL):
    opener = opener or build_opener(NoRedirect())
    def send(payload_dict):
        body = json.dumps(payload_dict, ensure_ascii=False, separators=(",", ":")).encode()
        digest = hashlib.sha256(body).hexdigest()
        for payload in (body, None):
            with opener.open(Request(url, data=payload, headers=headers), timeout=40) as response:
                result = json.load(response)
                if result.get("digest") != digest:
                    raise ValueError("Readback mismatch")
        return digest

    try:
        return send(data)
    except HTTPError as exc:
        if exc.code == 400 and "leeches" in data:
            return send({k: v for k, v in data.items() if k != "leeches"})
        raise


def sync(data):
    script = r"""
    $ErrorActionPreference='Stop'
    $env:PSModulePath=Join-Path $PSHOME 'Modules'
    function Read-LocalSecret($path) {
      $protected=ConvertTo-SecureString ((Get-Content -Raw -LiteralPath (Join-Path $env:LOCALAPPDATA $path)).Trim())
      return [System.Net.NetworkCredential]::new('', $protected).Password
    }
    $token=(Read-LocalSecret 'StudyTrackerHealth\service.dpapi' | ConvertFrom-Json).token
    $writer=Read-LocalSecret 'StudyTrackerAnki\writer.dpapi'
    [Console]::Write((@{token=$token;writer=$writer}|ConvertTo-Json -Compress))
    """
    keys=json.loads(subprocess.check_output(["powershell.exe","-NoProfile","-NonInteractive","-Command",script],
                    creationflags=subprocess.CREATE_NO_WINDOW,stderr=subprocess.DEVNULL))
    headers={"OAI-Sites-Authorization":"Bearer "+keys["token"],"X-Anki-Key":keys["writer"],
             "Content-Type":"application/json"}
    upload(data, headers)


if __name__=="__main__":
    try:
        data=snapshot()
        decks=data["decks"]
        totals=[sum(d["counts"][i] for d in decks) for i in range(6)]
        days=[r for d in decks for r in d["days"]]
        print("decks",len(decks),"cards",sum(totals),"states",totals,"answers",sum(sum(r[3:]) for r in days),
              "days",len(set(r[0] for r in days)),"milliseconds",sum(r[2] for r in days))
        if not sum(totals):
            raise ValueError("Empty collection")
        if sys.argv[1:]==["--sync"]:
            sync(data)
            print("Anki sync and readback verified")
    except Exception as exc:
        print("Anki sync failed",type(exc).__name__,getattr(exc,"code",""))
        sys.exit(1)
