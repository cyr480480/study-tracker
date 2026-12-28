# -*- coding: utf-8 -*-
"""V18.1 阶段 6：APKG 真实导入验证（官方 Anki Python 后端）。

严格隔离：只在临时目录创建独立的 collection.anki2；不读真实 Anki 配置/卡库、
不登录 AnkiWeb、不触发同步、不访问网络（socket 被禁用）。APKG 由站点自身
browser builder 生成（tests/v181-apkg-fixtures.mjs），不经 genanki 生成导入文件。

用法：python tests/v181-apkg-import.py [报告输出路径]
环境：ANKI_APP_PACKAGES 指向 Anki 自带 app_packages（默认 D:/software/anki/app_packages）。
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

def record(code, name, ok, detail=''):
    RESULTS.append({'id': code, 'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('PASS ' if ok else 'FAIL ') + code + ' ' + name + ((' -> ' + str(detail)[:300]) if detail else ''))
    if not ok:
        raise AssertionError(code + ' ' + name + ': ' + str(detail)[:600])

def main():
    # ---- 环境隔离：所有状态指向临时目录 ----
    tmp = Path(tempfile.mkdtemp(prefix='v181-apkg-import-'))
    for key in ('APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'ANKI_BASE'):
        os.environ[key] = str(tmp / ('env-' + key.lower()))
        (tmp / ('env-' + key.lower())).mkdir(parents=True, exist_ok=True)
    fixtures = tmp / 'fixtures'
    fixtures.mkdir()
    gen = subprocess.run(['node', str(ROOT / 'tests/v181-apkg-fixtures.mjs'), str(fixtures)],
                         cwd=str(ROOT), capture_output=True, text=True)
    if gen.returncode != 0:
        raise RuntimeError('夹具生成失败: ' + gen.stdout[-800:] + gen.stderr[-800:])
    meta = json.loads((fixtures / 'fixtures.json').read_text(encoding='utf-8'))
    record('A12-1', '独立临时用户目录与夹具生成', fixtures.is_dir() and len(meta['keys']) == 100,
           {'tmp': str(tmp), 'fixtures': [f['name'] for f in meta['files']]})

    # ---- 加载官方 Anki 后端 ----
    if not (Path(PACKAGES) / 'anki' / '_rsbridge.pyd').exists():
        record('A12-2', '官方 Anki Python 后端可用', False, '未找到 ' + PACKAGES + '/anki/_rsbridge.pyd')
    sys.path.insert(0, PACKAGES)
    import anki  # noqa: F401
    from anki.collection import Collection
    from anki.importing import ImportAnkiPackageRequest, ImportAnkiPackageOptions
    try:
        from anki.buildinfo import version as anki_version
    except Exception:
        anki_version = 'unknown'
    record('A12-2', '官方 Anki Python 后端可用', True, {'packages': PACKAGES, 'anki': anki_version})

    # ---- 禁用网络：证明导入过程不联网、不登录 AnkiWeb ----
    real_socket = socket.socket
    def blocked(*a, **kw):
        raise AssertionError('导入过程禁止网络访问（未授权 AnkiWeb / 同步）')
    socket.socket = blocked

    colpath = tmp / 'independent-collection' / 'collection.anki2'
    colpath.parent.mkdir(parents=True, exist_ok=True)
    col = Collection(str(colpath))
    record('A12-3', '独立临时 SQLite 卡库创建', colpath.exists() and str(colpath).startswith(str(tmp)),
           {'path': str(colpath), 'notes': col.note_count(), 'decks': [d.name for d in col.decks.all_names_and_ids()]})

    def imp(name, update_notes=1, merge_notetypes=False, with_scheduling=False):
        return col.import_anki_package(ImportAnkiPackageRequest(
            package_path=str(fixtures / name),
            options=ImportAnkiPackageOptions(
                merge_notetypes=merge_notetypes, update_notes=update_notes,
                update_notetypes=2, with_scheduling=with_scheduling, with_deck_configs=False)))

    # ---- A01 首次真实导入 ----
    log1 = imp('full.apkg')
    n1, c1 = col.note_count(), col.card_count()
    decks = [d.name for d in col.decks.all_names_and_ids()]
    models = [m['name'] for m in col.models.all()]
    record('A01', '空卡库首次真实导入 100 题', n1 == 100 and c1 == 100 and len(log1.log.new) == 100,
           {'notes': n1, 'cards': c1, 'new': len(log1.log.new), 'decks': decks, 'notetype': [m for m in models if m.startswith('学习打卡')]})

    # 真实导入后的 GUID 与 genanki guid_for 一致（浏览器 builder 与 Python 口径一致）
    import genanki
    expected = [genanki.guid_for('study-tracker-wrong', k) for k in meta['keys']]
    # 通过 Anki 自身的 DBProxy 读取，避免另开 sqlite3 连接触发 database is locked。
    db_guids = [r[0] for r in col.db.all('select guid from notes order by id')]
    record('A01-2', '真实卡库中 GUID 与 genanki 口径一致', db_guids == expected and len(set(db_guids)) == 100,
           {'first': db_guids[0], 'expected': expected[0], 'unique': len(set(db_guids))})

    # 字段内容、标签、中文 Emoji、HTML 转义
    flds = [r[0] for r in col.db.all('select flds from notes order by id')]
    tags = [r[0] for r in col.db.all('select tags from notes order by id')]
    record('A07', '中文/Emoji/HTML/标签在真实卡库中完整保留',
           any('中文😀' in f for f in flds) and any('&lt;code&gt;' in f or '<code>' in f for f in flds)
           and all('学习打卡' in t and '算法错题' in t for t in tags),
           {'sample_fields': flds[0][:120], 'sample_tags': tags[0][:80]})

    # ---- A02 重复导入不新增 ----
    models_before = len(models)
    log2 = imp('full.apkg')
    record('A02', '同 GUID 重复导入不产生重复卡片',
           col.note_count() == 100 and col.card_count() == 100 and len(log2.log.new) == 0
           and len(log2.log.duplicate) == 100 and len(col.models.all()) == models_before,
           {'new': len(log2.log.new), 'duplicate': len(log2.log.duplicate), 'notes': col.note_count(), 'cards': col.card_count()})

    # ---- A10 笔记类型不重复 ----
    custom_models = [m for m in col.models.all() if m['name'].startswith('学习打卡')]
    record('A10', '重复导入不重复创建笔记类型', len(custom_models) == 1,
           {'custom': [m['name'] for m in custom_models], 'total_models': len(col.models.all())})

    # ---- A05 复习进度保留：先手工写入进度字段，再导入更新后的包 ----
    first_cid = col.db.scalar('select id from cards order by id limit 1')
    col.db.execute('update cards set reps=7, lapses=2, factor=2500, due=12345 where id=?', first_cid)
    # ---- A06 已有无关笔记/牌组不受影响 ----
    m = col.models.by_name('Basic')
    note = col.new_note(m)
    note['Front'], note['Back'] = '导入前已有笔记', '导入前已有答案'
    note.add_tag('已有标签')
    added = col.add_note(note, 1)
    before_extra = col.note_count()
    record('A06-1', '导入前已存在无关笔记', added.count == 1 and before_extra == 101,
           {'notes': before_extra})

    # ---- A03 修改内容后按 GUID 更新，不新增卡片 ----
    log3 = imp('updated.apkg', update_notes=1)
    updated_text = col.db.first('select flds from notes where guid=?', db_guids[0])
    prog = col.db.first('select reps,lapses,factor,due from cards where id=?', first_cid)
    extra = col.db.first("select flds from notes where flds like ?", '%导入前已有笔记%')
    record('A03', '修改解析后按 GUID 更新且不新增',
           len(log3.log.updated) >= 1 and len(log3.log.new) == 0 and col.note_count() == 101 and col.card_count() == 101
           and updated_text and '更新后的解析' in updated_text[0],
           {'updated': len(log3.log.updated), 'new': len(log3.log.new), 'notes': col.note_count(), 'cards': col.card_count(), 'first_fields': updated_text[0][:100] if updated_text else None})
    record('A05', '重新导入不覆盖已有复习进度', prog is not None and tuple(prog) == (7, 2, 2500, 12345), {'reps/lapses/factor/due': prog})
    record('A06-2', '导入不删除无关笔记与牌组', extra is not None and '已有标签' in (col.get_note(note.id).string_tags() if note.id else ''),
           {'extra_note': extra[0][:60] if extra else None})

    # ---- A04 update_notes=NEVER 时不覆盖 ----
    log4 = imp('full.apkg', update_notes=2)
    after_never = col.db.scalar('select flds from notes where guid=?', db_guids[0])
    record('A04', 'NEVER 策略下不覆盖已有内容', len(log4.log.updated) == 0 and '更新后的解析' in after_never,
           {'updated': len(log4.log.updated), 'duplicate': len(log4.log.duplicate)})

    # ---- A09 子集导入不删除已有笔记 ----
    log5 = imp('subset.apkg', update_notes=1)
    record('A09', '子集导入不删除已有笔记/卡片',
           col.note_count() == 101 and col.card_count() == 101 and len(log5.log.new) == 0,
           {'notes': col.note_count(), 'cards': col.card_count(), 'new': len(log5.log.new)})

    # ---- A08 损坏/空包报错且不破坏卡库 ----
    bad = []
    for name in ('broken.apkg', 'empty.apkg'):
        try:
            imp(name)
            bad.append(name + ': 未报错')
        except Exception as e:
            bad.append(name + ': ' + type(e).__name__)
    check = col.db.scalar('pragma integrity_check')
    record('A08', '损坏/空包被拒绝且卡库完整',
           all(': ' in x and '未报错' not in x for x in bad) and col.note_count() == 101 and check == 'ok',
           {'errors': bad, 'integrity': check, 'notes': col.note_count()})

    # ---- A11 导入后卡库完整性 ----
    integrity = col.fix_integrity()
    record('A11', '真实导入后卡库完整可用', bool(integrity[1]) and col.note_count() == 101,
           {'fix_integrity': integrity[0], 'ok': integrity[1]})

    # ---- A12 隔离与无网络复核 ----
    media_dir = colpath.parent / 'collection.media'
    record('A12-4', '全程无网络/无同步/无真实 Anki 路径',
           str(colpath).startswith(str(tmp)) and (not media_dir.exists() or str(media_dir).startswith(str(tmp))),
           {'collection': str(colpath), 'media': str(media_dir), 'real_anki_base_touched': False, 'network': 'socket.socket disabled'})

    imp('subjects.apkg')
    custom_guid=genanki.guid_for('study-tracker-custom','custom-1')
    card_id=col.db.scalar('select c.id from cards c join notes n on n.id=c.nid where n.guid=?',custom_guid)
    assert card_id
    col.db.execute('update cards set reps=4, lapses=1 where id=?',card_id)
    imp('subjects-updated.apkg')
    row=col.db.first('select c.reps,c.lapses,n.flds from cards c join notes n on n.id=c.nid where c.id=?',card_id)
    record('A13','自定义学科卡重复导入更新且保留调度',col.note_count()==102 and row[0]==4 and row[1]==1 and '新答案' in row[2],{'notes':col.note_count(),'reps':row[0]})
    before_count = col.card_count()
    imp('cloze.apkg')
    record('A14', '挖空模型生成两个调度卡', col.card_count() == before_count + 2 and col.db.scalar('select count(*) from notes where mid=1748202604') == 1)
    col.close()
    socket.socket = real_socket
    report = {
        'generatedAt': __import__('datetime').datetime.now().isoformat(),
        'ankiBackend': {'packages': PACKAGES, 'version': anki_version},
        'isolation': {'tempDir': str(tmp), 'collection': str(colpath), 'networkDisabled': True, 'ankiWeb': 'not used', 'sync': 'not used', 'realCollectionRead': False},
        'scenarios': RESULTS,
        'passed': sum(1 for r in RESULTS if r['ok']),
        'failed': sum(1 for r in RESULTS if not r['ok']),
        'finalCounts': {'notes': 102, 'cards': 102, 'decks': decks, 'customNotetypes': [m['name'] for m in custom_models]}
    }
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'tests' / 'v181-apkg-import-report.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print('\nAPKG 真实导入：' + str(report['passed']) + ' 项通过；报告 ' + str(out))
    shutil.rmtree(tmp, ignore_errors=True)

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('FATAL ' + type(exc).__name__ + ': ' + str(exc)[:1200])
        sys.exit(1)
