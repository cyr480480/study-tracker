"""读取本站错题导出，仅向本机 AnkiConnect 写入笔记字段。"""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import Request, HTTPRedirectHandler, ProxyHandler, build_opener

class LocalOnly(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def invoke(action, **params):
    payload = json.dumps(dict(action=action, version=6, params=params)).encode()
    req = Request("http://127.0.0.1:8765", payload, {"Content-Type": "application/json"})
    with build_opener(ProxyHandler({}), LocalOnly()).open(req, timeout=15) as response:
        data = json.load(response)
    if data["error"]:
        raise RuntimeError(data["error"])
    return data["result"]

def push(items, call=invoke):
    if call("version") < 6:
        raise RuntimeError("需要 AnkiConnect 6")
    deck = "学习打卡::算法错题"
    model = "学习打卡增量"
    call("createDeck", deck=deck)
    if model not in call("modelNames"):
        call("createModel", modelName=model, inOrderFields=["Front", "Back"],
             cardTemplates=[{"Name": "复习", "Front": "{{Front}}", "Back": "{{FrontSide}}<hr>{{Back}}"}])
    added = updated = 0
    seen = set()
    for item in items:
        key = str(item.get("guid") or item.get("id") or item.get("title") or "")
        if not key or key in seen:
            continue
        seen.add(key)
        tag = "study_id_" + hashlib.sha256(key.encode()).hexdigest()
        fields = {"Front": item.get("front"), "Back": item.get("back")}
        if not all(isinstance(v, str) and v.strip() for v in fields.values()):
            raise ValueError("错题字段缺失")
        ids = call("findNotes", query="tag:" + tag)
        if len(ids) > 1:
            raise RuntimeError("存在多个相同标识的笔记，请先在 Anki 核对")
        if ids:
            call("updateNoteFields", note=dict(id=ids[0], fields=fields))
            updated += 1
        else:
            note = dict(deckName=deck, modelName=model, fields=fields, tags=["学习打卡", tag],
                        options={"allowDuplicate": True})
            if not call("addNotes", notes=[note])[0]:
                raise RuntimeError("Anki 未接受新增笔记")
            added += 1
    return added, updated

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    data = json.loads(parser.parse_args().source.read_text(encoding="utf-8-sig"))
    print("新增 %d，更新 %d" % push(data["problems"]))
