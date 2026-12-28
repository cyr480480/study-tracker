# -*- coding: utf-8 -*-
"""V18.2 P1-02：Python export_wrong.py 与浏览器 web/js/features/anki-package/ 双向交叉导入验证。

严格隔离：仅在临时目录创建独立 collection.anki2；不读真实 Anki 配置/卡库，
不登录 AnkiWeb、不触发同步、不访问网络（socket 被禁用）。
用法：python tests/v182-apkg-cross-import.py [报告输出路径]
环境：ANKI_APP_PACKAGES（默认 D:/software/anki/app_packages）；EXPORT_WRONG_PY 可覆盖工具路径。
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACKAGES = os.environ.get('ANKI_APP_PACKAGES', 'D:/software/anki/app_packages')
RESULTS = []

def find_tool():
    env = os.environ.get('EXPORT_WRONG_PY')
    candidates = [env] if env else []
    candidates += [
        ROOT.parent.parent / '配套工具' / 'Anki同步' / 'export_wrong.py',
        ROOT.parent / 'V18.2待验收' / 'tools' / 'Anki同步' / 'export_wrong.py',
        ROOT.parent / 'V18.1待验收' / 'tools' / 'Anki同步' / 'export_wrong.py',
        ROOT.parent / 'V18待验收' / 'tools' / 'Anki同步' / 'export_wrong.py',
    ]
    for c in candidates:
        if c and Path(c).is_file():
            return Path(c)
    raise FileNotFoundError('未找到 export_wrong.py: ' + str(candidates))

def record(code, name, ok, detail=''):
    RESULTS.append({'id': code, 'name': name, 'ok': bool(ok), 'detail': detail})
    print(('PASS ' if ok else 'FAIL ') + code + ' ' + name + (' -> ' + str(detail)[:360] if detail else ''))
    if not ok:
        raise AssertionError(code + ' ' + name + ': ' + str(detail)[:600])

def main():
    tmp = Path(tempfile.mkdtemp(prefix='v182-apkg-cross-'))
    for key in ('APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'ANKI_BASE'):
        os.environ[key] = str(tmp / ('env-' + key.lower()))
        (tmp / ('env-' + key.lower())).mkdir(parents=True, exist_ok=True)
    fixtures = tmp / 'fixtures'
    fixtures.mkdir()
    gen = subprocess.run(['node', str(ROOT / 'tests/v182-apkg-fixtures.mjs'), str(fixtures)], cwd=str(ROOT), capture_output=True, text=True, encoding='utf-8', errors='replace')
    if gen.returncode != 0:
        raise RuntimeError('夹具生成失败: ' + gen.stdout[-800:] + gen.stderr[-800:])
    meta = json.loads((fixtures / 'fixtures.json').read_text(encoding='utf-8'))
    expected_guids = meta['guids']
    record('X01', '独立临时目录与 100 题夹具生成', len(expected_guids) == 100 and len(set(expected_guids)) == 100, {'fixtures': len(meta['files']), 'count': meta['count']})

    tool = find_tool()
    def run_py(src, out):
        r = subprocess.run([sys.executable, str(tool), str(fixtures / src), '--out', str(tmp / out)], capture_output=True, text=True, encoding='utf-8', errors='replace')
        return r
    r1 = run_py('problems.json', 'py-full.apkg')
    # genanki 按秒写入 notes.mod。更新样本必须在旧版本之后生成。
    import time
    time.sleep(1.05)
    r2 = run_py('updated.json', 'py-updated.apkg')
    r3 = run_py('mixed.json', 'py-mixed.apkg')
    bad_json = tmp / 'bad.json'; bad_json.write_text('{"version":2,"problems":[]}', encoding='utf-8')
    r4 = subprocess.run([sys.executable, str(tool), str(bad_json), '--out', str(tmp / 'bad.apkg')], capture_output=True, text=True, encoding='utf-8', errors='replace')
    record('X02', 'Python export_wrong.py：100 题生成成功，混合无效条目跳过 3 条，错误 JSON 拒绝',
           r1.returncode == 0 and r2.returncode == 0 and r3.returncode == 0 and r4.returncode != 0 and (tmp / 'py-full.apkg').stat().st_size > 0 and '3 张卡片' in r3.stdout and '跳过 3' in r3.stdout and not (tmp / 'bad.apkg').exists(),
           {'full': r1.stdout.strip().splitlines()[1] if len(r1.stdout.strip().splitlines()) > 1 else '', 'mixed': r3.stdout.strip().splitlines()[1] if len(r3.stdout.strip().splitlines()) > 1 else '', 'bad_rc': r4.returncode})

    if not (Path(PACKAGES) / 'anki' / '_rsbridge.pyd').exists():
        record('X03', '官方 Anki Python 后端可用', False, '未找到 ' + PACKAGES)
    sys.path.insert(0, PACKAGES)
    import anki  # noqa: F401
    from anki.collection import Collection
    from anki.importing import ImportAnkiPackageRequest, ImportAnkiPackageOptions
    try:
        from anki.buildinfo import version as anki_version
    except Exception:
        anki_version = 'unknown'
    record('X03', '官方 Anki Python 后端可用', True, {'anki': anki_version})

    real_socket = socket.socket
    def blocked(*a, **kw):
        raise AssertionError('导入过程禁止网络访问（未授权 AnkiWeb / 同步）')
    socket.socket = blocked

    def new_col(name):
        p = tmp / name / 'collection.anki2'
        p.parent.mkdir(parents=True, exist_ok=True)
        return Collection(str(p)), p

    def imp(col, pkg, update_notes=1):
        return col.import_anki_package(ImportAnkiPackageRequest(
            package_path=str(pkg),
            options=ImportAnkiPackageOptions(merge_notetypes=False, update_notes=update_notes,
                                             update_notetypes=2, with_scheduling=False, with_deck_configs=False)))

    def guids_of(col):
        return [r[0] for r in col.db.all('select guid from notes order by id')]

    def custom_models(col):
        return [m for m in col.models.all() if m['name'] == '学习打卡错题']

    def custom_decks(col):
        return [d for d in col.decks.all_names_and_ids() if d.name == '学习打卡::算法错题']

    # ===== 场景 A：Python export_wrong.py → 官方 Anki =====
    colA, pA = new_col('col-a')
    logA = imp(colA, tmp / 'py-full.apkg')
    gA = guids_of(colA)
    mA, dA = custom_models(colA), custom_decks(colA)
    fldA = colA.db.first('select flds,tags,mid from notes order by id limit 1')
    record('XA1', '场景A Python→Anki：100 笔记/100 卡片、GUID 与 genanki/浏览器口径一致',
           colA.note_count() == 100 and colA.card_count() == 100 and len(logA.log.new) == 100 and sorted(gA) == sorted(expected_guids),
           {'notes': colA.note_count(), 'cards': colA.card_count(), 'new': len(logA.log.new)})
    record('XA2', '场景A 模型 ID=1748202602、模型名与牌组路径正确，内容/标签/Emoji 完整',
           len(mA) == 1 and int(mA[0]['id']) == 1748202602 and len(dA) == 1 and dA[0].name == '学习打卡::算法错题'
           and fldA and '交叉导入题' in fldA[0] and '中文😀' in fldA[0] and '&lt;code&gt;' in fldA[0]
           and '学习打卡' in fldA[1] and '算法错题' in fldA[1] and int(fldA[2]) == 1748202602,
           {'model_id': mA[0]['id'] if mA else None, 'deck': dA[0].name if dA else None, 'mid': fldA[2] if fldA else None})

    # ===== 场景 B：浏览器 builder → 官方 Anki =====
    colB, pB = new_col('col-b')
    logB = imp(colB, fixtures / 'browser-full.apkg')
    gB = guids_of(colB)
    mB, dB = custom_models(colB), custom_decks(colB)
    fldB = colB.db.first('select flds,tags,mid from notes order by id limit 1')
    record('XB1', '场景B 浏览器→Anki：100 笔记/100 卡片，GUID 集合与 Python 完全一致',
           colB.note_count() == 100 and colB.card_count() == 100 and len(logB.log.new) == 100 and sorted(gB) == sorted(gA) == sorted(expected_guids),
           {'notes': colB.note_count(), 'cards': colB.card_count(), 'new': len(logB.log.new)})
    record('XB2', '场景B 模型 ID/名称/牌组/内容与 Python 包一致',
           len(mB) == 1 and int(mB[0]['id']) == 1748202602 and len(dB) == 1 and fldB and '中文😀' in fldB[0]
           and '&lt;code&gt;' in fldB[0] and '学习打卡' in fldB[1] and int(fldB[2]) == 1748202602,
           {'model_id': mB[0]['id'] if mB else None, 'deck': dB[0].name if dB else None})

    def first_cid(col, guid):
        return col.db.scalar('select c.id from cards c join notes n on n.id=c.nid where n.guid=?', guid)
    def set_progress(col, cid):
        col.db.execute('update cards set reps=9,lapses=3,factor=2600,due=777,type=2,queue=2,ivl=5 where id=?', cid)
    def get_progress(col, cid):
        return tuple(col.db.first('select reps,lapses,factor,due,type,queue,ivl from cards where id=?', cid))
    def fields_of(col, guid):
        return col.db.first('select flds from notes where guid=?', guid)[0]

    # ===== 场景 C：同一临时卡库双向交叉导入（重复/更新/进度保留） =====
    # C1：同一卡库先导入 Python 包，再导入浏览器同内容包 → 全部按 GUID 识别为重复，不新增
    cidA1 = first_cid(colA, expected_guids[0])
    set_progress(colA, cidA1)
    prog_before = get_progress(colA, cidA1)
    mA0, dA0 = len(custom_models(colA)), len(custom_decks(colA))
    log_cross = imp(colA, fixtures / 'browser-full.apkg')
    record('XC1', '场景C Python 已导入后导入浏览器同题包：按 GUID 命中已有笔记、不新增笔记/卡片/模型/牌组',
           colA.note_count() == 100 and colA.card_count() == 100 and len(log_cross.log.new) == 0
           and len(log_cross.log.duplicate) + len(log_cross.log.updated) == 100
           and len(custom_models(colA)) == mA0 == 1 and len(custom_decks(colA)) == dA0 == 1,
           {'new': len(log_cross.log.new), 'duplicate': len(log_cross.log.duplicate), 'updated': len(log_cross.log.updated), 'notes': colA.note_count(), 'custom_decks': len(custom_decks(colA))})
    # C2：浏览器已导入后导入 Python 同题包 → 同样不新增
    log_cross2 = imp(colB, tmp / 'py-full.apkg')
    record('XC2', '场景C 浏览器已导入后导入 Python 同题包：按 GUID 命中已有笔记、不新增、模型牌组唯一',
           colB.note_count() == 100 and colB.card_count() == 100 and len(log_cross2.log.new) == 0
           and len(log_cross2.log.duplicate) + len(log_cross2.log.updated) == 100
           and len(custom_models(colB)) == 1 and len(custom_decks(colB)) == 1,
           {'new': len(log_cross2.log.new), 'duplicate': len(log_cross2.log.duplicate), 'updated': len(log_cross2.log.updated)})
    # C3：Python 包更新 → 浏览器已导入卡库按 GUID 更新正文且保留复习进度
    cidB1 = first_cid(colB, expected_guids[0])
    set_progress(colB, cidB1)
    pBeforeB = get_progress(colB, cidB1)
    log_up1 = imp(colB, tmp / 'py-updated.apkg')
    record('XC3', '场景C Python 更新包 → 浏览器卡库：按 GUID 更新正文、不新增、保留复习进度',
           'Python 交叉更新解析' in fields_of(colB, expected_guids[0]) and colB.note_count() == 100 and colB.card_count() == 100
           and len(log_up1.log.new) == 0 and get_progress(colB, cidB1) == pBeforeB,
           {'updated': len(log_up1.log.updated), 'progress': list(get_progress(colB, cidB1))})
    # C4：浏览器更新包 → Python 已导入卡库按 GUID 更新正文且保留复习进度
    log_up2 = imp(colA, fixtures / 'browser-updated.apkg')
    record('XC4', '场景C 浏览器更新包 → Python 卡库：按 GUID 更新正文、不新增、保留复习进度',
           'Python 交叉更新解析' in fields_of(colA, expected_guids[0]) and colA.note_count() == 100 and colA.card_count() == 100
           and len(log_up2.log.new) == 0 and get_progress(colA, cidA1) == prog_before,
           {'updated': len(log_up2.log.updated), 'progress': list(get_progress(colA, cidA1))})
    # C5：双包导读顺序反向（新库先浏览器后 Python）GUID/模型/牌组一致
    colC, pC = new_col('col-c')
    imp(colC, fixtures / 'browser-full.apkg')
    logC = imp(colC, tmp / 'py-full.apkg')
    record('XC5', '场景C 先浏览器后 Python 交叉同库：100 题、无新增、模型/牌组唯一、GUID 相同',
           colC.note_count() == 100 and colC.card_count() == 100 and len(logC.log.new) == 0
           and len(logC.log.duplicate) + len(logC.log.updated) == 100
           and sorted(guids_of(colC)) == sorted(expected_guids) and len(custom_models(colC)) == 1 and len(custom_decks(colC)) == 1,
           {'duplicate': len(logC.log.duplicate), 'updated': len(logC.log.updated), 'guids_match': sorted(guids_of(colC)) == sorted(expected_guids)})

    # ===== 场景 D：无效/混合条目、重复导入与 no-update 策略 =====
    colD, pD = new_col('col-d')
    logD1 = imp(colD, tmp / 'py-mixed.apkg')
    logD2 = imp(colD, fixtures / 'browser-mixed.apkg')
    record('XD1', '场景D 混合无效条目：Python/浏览器均跳过 3 条，仅 3 题入卡库；跨端同 GUID 命中不新增',
           colD.note_count() == 3 and colD.card_count() == 3 and len(logD1.log.new) == 3 and len(logD2.log.new) == 0
           and len(logD2.log.duplicate) + len(logD2.log.updated) == 3,
           {'notes': colD.note_count(), 'py_new': len(logD1.log.new), 'browser_matched': len(logD2.log.duplicate) + len(logD2.log.updated)})
    # NEVER 策略：已有 100 题卡库导入跨端更新包时，已存在 GUID 不被覆盖，也不新增卡片。
    colE, pE = new_col('col-e')
    imp(colE, fixtures / 'browser-full.apkg')
    no_upd = imp(colE, tmp / 'py-updated.apkg', update_notes=2)
    record('XD2', '场景D NEVER 更新策略：跨端更新包不覆盖已有内容、不新增、卡片数不变、卡库完整',
           'Python 交叉更新解析' not in fields_of(colE, expected_guids[0]) and len(no_upd.log.updated) == 0
           and len(no_upd.log.new) == 0 and colE.note_count() == 100 and colE.card_count() == 100 and colE.fix_integrity()[1],
           {'updated': len(no_upd.log.updated), 'new': len(no_upd.log.new), 'notes': colE.note_count(), 'integrity': colE.fix_integrity()[0]})

    # ===== 完整性、隔离与收尾 =====
    ok_integrity = all(c.fix_integrity()[1] for c in (colA, colB, colC, colD, colE))
    record('XE1', '全部 5 个独立临时卡库完整性检查通过，未触碰真实 Anki 目录',
           ok_integrity and all(str(p).startswith(str(tmp)) for p in (pA, pB, pC, pD, pE)),
           {'tempRoot': str(tmp), 'collections': [str(pA), str(pB), str(pC), str(pD), str(pE)], 'network': 'socket disabled'})
    colA.close(); colB.close(); colC.close(); colD.close(); colE.close()
    socket.socket = real_socket

    report = {
        'generatedAt': __import__('datetime').datetime.now().isoformat(),
        'ankiBackend': {'packages': PACKAGES, 'version': anki_version},
        'tool': str(tool),
        'isolation': {'tempDir': str(tmp), 'networkDisabled': True, 'ankiWeb': 'not used', 'sync': 'not used', 'realCollectionRead': False},
        'scenarios': RESULTS,
        'passed': sum(1 for r in RESULTS if r['ok']),
        'failed': sum(1 for r in RESULTS if not r['ok']),
        'summary': {'pythonCount': 100, 'browserCount': 100, 'guids': 100, 'modelId': 1748202602, 'deck': '学习打卡::算法错题', 'crossDuplicateVerified': True, 'progressPreserved': True}
    }
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'tests' / 'v182-apkg-cross-report.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print('\nAPKG 双向交叉导入：' + str(report['passed']) + ' 项通过；报告 ' + str(out))
    shutil.rmtree(tmp, ignore_errors=True)

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('FATAL ' + type(exc).__name__ + ': ' + str(exc)[:1500])
        sys.exit(1)
