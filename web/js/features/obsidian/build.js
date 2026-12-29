import {examDate} from '../../core/exam-date.js';
import {diskUrl} from '../../core/baidu-share.js';
/* =========================================================
 * Obsidian 同步 · 笔记生成
 *   obsBuild() 把当前学习数据渲染成 [{path, content}]
 *   六个生成器（总览 / 课程 / 每日 / 算法 / 资源 / 说明）共用同一份
 *   文件名表与链接规则，所以保留在 obsBuild 内部作为闭包
 * =======================================================*/
import { MASTERY_MAP, PLATFORM_TAGS, RES_CATS, DIFF_MAP, ALGO_STATUS, ALGO_PLATFORM_MAP } from '../../core/config.js';
import { todayStr, fmtCn, shiftDay } from '../../core/util.js';
import { state } from '../../core/store.js';
import { activeCourses, historyCourses, globalStats, courseStats, streak, longestStreak, totalMinutes, totalStudyDays, dayHasContent } from '../../core/stats.js';
import { libraryStats, findResource } from '../library-data.js';
import { historicalProblem, algoStats, problemNotesText } from '../../views/algo/index.js';
import { obs, OBS_TIP } from './state.js';
import { pad3, obsName, obsUnique, tc, quote, obsFM, obsModuleRoot, obsWhereRes } from './format.js';
import { allMistakes, algoToMistake, mistakeDue } from '../../core/mistakes.js';
import { fsrsSettings } from '../../core/review/fsrs.js';
import { annualReport, annualMarkdown } from '../../core/annual.js';

/* ---- 生成全部笔记：返回 [{path, content}] ---- */
function obsBuild() {
  var root = obsModuleRoot();
  var all = activeCourses().concat(historyCourses());
  var usedC = Object.create(null);
  var cname = {};
  all.forEach(function (c) { cname[c.id] = obsUnique(obsName(c.title, '未命名课程'), usedC); });
  var files = [];

  function courseByTitle(title) {
    for (var i = 0; i < all.length; i++) if (all[i].title === title) return all[i];
    return null;
  }
  function courseLink(c, label) {
    if (!c) return '';
    if (!obs.scope.courses) return label || c.title;
    var alias = (label || c.title).indexOf('|') < 0 ? '|' + (label || c.title) : '';
    return '[[' + root + '/课程/' + cname[c.id] + alias + ']]';
  }

  /* ===== 总览 ===== */
  function overviewNote() {
    var g = globalStats();
    var mins = totalMinutes();
    var out = [];
    out.push(obsFM({ type: '学习打卡/总览', tags: ['学习打卡', '总览'] }));
    out.push('');
    out.push('# 学习打卡总览');
    out.push('');
    out.push(OBS_TIP);
    out.push('');
    out.push('## 总体进度');
    out.push('');
    out.push('| 指标 | 数值 |');
    out.push('| --- | --- |');
    out.push('| 课程 | ' + g.courses + ' 门（归档 ' + historyCourses().length + ' 门） |');
    out.push('| 课时 | ' + g.total + ' 节，已完成 ' + g.done + ' 节 |');
    out.push('| 总进度 | ' + g.pct + '% |');
    out.push('| 学习天数 | ' + totalStudyDays() + ' 天 |');
    out.push('| 累计时长 | ' + mins + ' 分钟（' + (mins / 60).toFixed(1) + ' 小时） |');
    out.push('| 连续打卡 | 当前 ' + streak() + ' 天 · 最长 ' + longestStreak() + ' 天 |');
    out.push('| 每日目标 | ' + (state.settings.dailyGoal || 3) + ' 节 |');
    if (examDate(state.settings)) out.push('| 目标日期 | ' + tc(examDate(state.settings)) + ' |');
    out.push('');

    out.push('## 课程进度');
    out.push('');
    if (!all.length) {
      out.push('_还没有添加课程。_');
    } else {
      out.push('| 课程 | 平台 | 已完成 / 总计 | 进度 | 状态 |');
      out.push('| --- | --- | --- | --- | --- |');
      all.forEach(function (c) {
        var st = courseStats(c);
        var status = c.archived ? '已归档' : (st.total > 0 && st.done === st.total ? '已完成' : (st.done > 0 ? '学习中' : '未开始'));
        out.push('| ' + tc(courseLink(c)) + ' | ' + tc(PLATFORM_TAGS[c.platform] || '其他') +
          ' | ' + st.done + ' / ' + st.total + ' | ' + st.pct + '% | ' + status + ' |');
      });
    }
    out.push('');

    var recent = [];
    for (var i = 0; i < 10; i++) {
      var k = shiftDay(todayStr(), -i);
      if (!dayHasContent(k)) continue;
      var d = state.days[k];
      recent.push([k, (d.episodes || []).length, d.minutes || 0, (d.problems || []).length]);
    }
    out.push('## 最近学习');
    out.push('');
    if (!recent.length) {
      out.push('_最近 10 天还没有打卡记录。_');
    } else {
      out.push('| 日期 | 课时 | 时长 | 刷题 | 记录 |');
      out.push('| --- | --- | --- | --- | --- |');
      recent.forEach(function (r) {
        out.push('| ' + r[0] + ' | ' + r[1] + ' | ' + r[2] + ' 分钟 | ' + r[3] + ' | ' +
          (obs.scope.daily ? '[[' + root + '/每日记录/' + r[0] + ']]' : '—') + ' |');
      });
    }
    out.push('');

    var focus = [], fuzzy = [], review = [];
    all.forEach(function (c) {
      (c.episodes || []).forEach(function (e) {
        if (e.mastery === 'focus') focus.push([c, e]);
        else if (e.mastery === 'fuzzy') fuzzy.push([c, e]);
        else if (e.mastery === 'review') review.push([c, e]);
      });
    });
    out.push('## 需要回看');
    out.push('');
    if (!focus.length && !fuzzy.length && !review.length) {
      out.push('_没有标记「重点关注 / 还有疑问 / 需要复习」的课时。_');
    } else {
      [['重点', focus], ['疑问', fuzzy], ['复习', review]].forEach(function (g2) {
        if (!g2[1].length) return;
        out.push('### ' + g2[0] + '（' + g2[1].length + '）');
        out.push('');
        g2[1].slice(0, 20).forEach(function (pair) {
          out.push('- ' + pair[1].title + ' — ' + courseLink(pair[0]));
        });
        out.push('');
      });
    }

    out.push('## 其他模块');
    out.push('');
    if (obs.scope.algo) out.push('- [[' + root + '/算法刷题]]');
    if (obs.scope.library) out.push('- [[' + root + '/资源库]]');
    if (obs.scope.daily) out.push('- 每日记录在 `' + root + '/每日记录/` 目录下，一天一篇');
    return out.join('\n');
  }

  /* ===== 课程 ===== */
  function courseNote(c) {
    var st = courseStats(c);
    var status = c.archived ? '已归档' : (st.total > 0 && st.done === st.total ? '已完成' : (st.done > 0 ? '学习中' : '未开始'));
    var out = [];
    out.push(obsFM({
      type: '学习打卡/课程',source_id:c.id,subject:c.examSubject,episodes_done:st.done,updated_at:c.updatedAt,
      course: c.title,
      platform: PLATFORM_TAGS[c.platform] || '其他',
      done: st.done,
      total: st.total,
      progress: st.pct,
      status: status,
      lastStudied: c.lastStudied || '',
      tags: ['学习打卡', '课程']
    }));
    out.push('');
    out.push('# ' + c.title);
    if(c.baiduDir)out.push('[百度网盘目录]('+diskUrl(c.baiduDir)+')');
    out.push('');
    out.push(OBS_TIP);
    out.push('');
    out.push('| 项目 | 内容 |');
    out.push('| --- | --- |');
    out.push('| 平台 | ' + tc(PLATFORM_TAGS[c.platform] || '其他') + ' |');
    if (c.url) out.push('| 课程链接 | ' + tc(c.url) + ' |');
    out.push('| 进度 | ' + st.done + ' / ' + st.total + '（' + st.pct + '%） |');
    out.push('| 状态 | ' + status + ' |');
    if (c.lastStudied) out.push('| 最近学习 | ' + tc(c.lastStudied) + ' |');
    out.push('');

    out.push('## 课时清单');
    out.push('');
    var eps = c.episodes || [];
    if (!eps.length) {
      out.push('_还没有添加课时。_');
    } else {
      eps.forEach(function (e, i) {
        var line = (e.done ? '- [x] ' : '- [ ] ') + pad3(i + 1) + ' ' + e.title;
        if (e.done && e.doneAt) line += ' · ' + e.doneAt;
        if (e.mastery && MASTERY_MAP[e.mastery]) line += ' · ' + MASTERY_MAP[e.mastery].label;
        out.push(line);
      });
    }
    out.push('');

    var noted = eps.filter(function (e) { return e.note; });
    out.push('## 课时笔记');
    out.push('');
    if (!noted.length) {
      out.push('_还没有课时笔记。_');
      out.push('');
    } else {
      noted.forEach(function (e) {
        out.push('### ' + e.title);
        out.push('');
        out.push(quote(e.note));
        out.push('');
      });
    }

    if (c.note) {
      out.push('## 课程笔记');
      out.push('');
      out.push(quote(c.note));
      out.push('');
    }

    var linked = (c.localRes || []).map(findResource).filter(Boolean);
    if (linked.length) {
      out.push('## 关联资料');
      out.push('');
      linked.forEach(function (r) { out.push('- **' + r.title + '**' + obsWhereRes(r)); });
      out.push('');
    }

    var days = Object.keys(state.days).filter(function (k) {
      return (state.days[k].episodes || []).some(function (x) { return x.course === c.title; });
    }).sort().reverse();
    if (days.length) {
      out.push('## 打卡记录');
      out.push('');
      days.slice(0, 30).forEach(function (k) {
        var n = (state.days[k].episodes || []).filter(function (x) { return x.course === c.title; }).length;
        out.push('- ' + (obs.scope.daily ? '[[' + root + '/每日记录/' + k + '|' + k + ']]' : k) + '（' + n + ' 节）');
      });
      out.push('');
    }
    out.push('回到 [[' + root + '/学习打卡总览]]');
    return out.join('\n');
  }

  /* ===== 每日记录 ===== */
  function dayNote(k) {
    var d = state.days[k];
    var prev = shiftDay(k, -1), next = shiftDay(k, 1);
    var out = [];
    out.push(obsFM({
      type: '学习打卡/每日记录',source_id:k,episodes_done:(d.episodes||[]).length,updated_at:d.updatedAt,
      date: k,
      minutes: d.minutes || 0,
      episodes: (d.episodes || []).length,
      problems: (d.problems || []).length,
      tags: ['学习打卡', '每日记录']
    }));
    out.push('');
    out.push('# ' + fmtCn(k));
    out.push('');
    out.push(OBS_TIP);
    out.push('');
    out.push('- 学习时长：**' + (d.minutes || 0) + ' 分钟**');
    out.push('- 完成课时：**' + (d.episodes || []).length + ' 节**');
    if ((d.problems || []).length) out.push('- 刷题：**' + d.problems.length + ' 道**');
    out.push('');

    out.push('## 完成的课时');
    out.push('');
    if (!(d.episodes || []).length) {
      out.push('_这天没有勾选课时。_');
    } else {
      (d.episodes || []).forEach(function (x) {
        var line = '- [x] ' + x.title;
        var c = courseByTitle(x.course);
        if (c) line += ' — ' + courseLink(c, x.course);
        else if (x.course) line += ' — ' + x.course;
        if (x.t) line += ' · ' + x.t;
        out.push(line);
      });
    }
    out.push('');

    if ((d.problems || []).length) {
      out.push('## 刷题');
      out.push('');
      d.problems.forEach(function (pid) {
        var p = historicalProblem(pid);
        if (!p) return;
        out.push('- [x] ' + p.title + '（' + DIFF_MAP[p.difficulty].label + ' · ' +
          (ALGO_PLATFORM_MAP[p.platform] || ALGO_PLATFORM_MAP.other).label + '）');
      });
      out.push('');
    }

    if (d.note) {
      out.push('## 今日笔记');
      out.push('');
      out.push(quote(d.note));
      out.push('');
    }

    out.push('---');
    out.push('');
    var nav = [];
    if (dayHasContent(prev)) nav.push('← ' + (obs.scope.daily ? '[[' + root + '/每日记录/' + prev + '|' + prev + ']]' : prev));
    if (dayHasContent(next)) nav.push((obs.scope.daily ? '[[' + root + '/每日记录/' + next + '|' + next + ']]' : next) + ' →');
    if (nav.length) out.push(nav.join(' · '));
    out.push('');
    out.push('回到 [[' + root + '/学习打卡总览]]');
    return out.join('\n');
  }

  /* ===== 算法刷题 ===== */
  function algoNote() {
    var ast = algoStats();
    var ps = state.algo.problems;
    var out = [];
    out.push(obsFM({
      type: '学习打卡/算法',
      total: ast.total, mastered: ast.mastered, review: ast.review,
      doing: ast.doing, todo: ast.todo,
      tags: ['学习打卡', '算法']
    }));
    out.push('');
    out.push('# 算法刷题');
    out.push('');
    out.push(OBS_TIP);
    out.push('');
    out.push('| 状态 | 数量 |');
    out.push('| --- | --- |');
    out.push('| 已掌握 | ' + ast.mastered + ' |');
    out.push('| 待复习 | ' + ast.review + ' |');
    out.push('| 在练 | ' + ast.doing + ' |');
    out.push('| 未开始 | ' + ast.todo + ' |');
    out.push('| 合计 | ' + ast.total + ' |');
    out.push('');
    if (!ps.length) {
      out.push('_还没有记录题目。_');
      return out.join('\n');
    }
    ALGO_STATUS.forEach(function (s) {
      var list = ps.filter(function (p) { return p.status === s.v; });
      if (!list.length) return;
      out.push('## ' + s.label + '（' + list.length + '）');
      out.push('');
      out.push('| 题目 | 难度 | 平台 | 练过 | 最近 | 标签 |');
      out.push('| --- | --- | --- | --- | --- | --- |');
      list.forEach(function (p) {
        out.push('| ' + tc(p.url ? '[' + p.title + '](' + p.url + ')' : p.title) + ' | ' +
          DIFF_MAP[p.difficulty].label + ' | ' +
          (ALGO_PLATFORM_MAP[p.platform] || ALGO_PLATFORM_MAP.other).label + ' | ' +
          (p.attempts || 0) + ' | ' + tc(p.lastAt) + ' | ' + tc((p.tags || []).join('、')) + ' |');
      });
      out.push('');
    });
    var withNote = ps.filter(function (p) { return p.note || p.practiceNotes.length || p.statement || p.analysis; });
    if (withNote.length) {
      out.push('## 题目与解析');
      out.push('');
      withNote.forEach(function (p) {
        out.push('### ' + p.title);
        out.push('');
        if (p.url) {
          out.push('链接：' + p.url);
          out.push('');
        }
        if (p.statement) {
          out.push('#### 题目');
          out.push('');
          out.push(p.statement);
          out.push('');
        }
        if (p.analysis) {
          out.push('#### 解析');
          out.push('');
          out.push(p.analysis);
          out.push('');
        }
        var notes = problemNotesText(p);
        if (notes) {
          out.push('#### 刷题心得');
          out.push('');
          out.push(quote(notes));
          out.push('');
        }
      });
    }
    return out.join('\n');
  }

  /* ===== 资源库 ===== */
  function libraryNote() {
    var st = libraryStats();
    var out = [];
    out.push(obsFM({ type: '学习打卡/资源库', total: st.total, tags: ['学习打卡', '资源'] }));
    out.push('');
    out.push('# 资源库');
    out.push('');
    out.push(OBS_TIP);
    out.push('');
    out.push('共 ' + st.total + ' 条资料：' + RES_CATS.filter(function (c) { return st.by[c.v]; })
      .map(function (c) { return c.label + ' ' + st.by[c.v]; }).join(' · '));
    out.push('');
    if (!state.resources.length) {
      out.push('_还没有添加资料。_');
      return out.join('\n');
    }
    RES_CATS.forEach(function (cat) {
      var list = state.resources.filter(function (r) { return r.cat === cat.v; });
      if (!list.length) return;
      out.push('## ' + cat.label + '（' + list.length + '）');
      out.push('');
      if (cat.v === 'local') {
        list.forEach(function (r) {
          out.push('- **' + r.title + '**' + obsWhereRes(r));
          if (r.note) out.push('  > ' + r.note.replace(/\r?\n/g, ' '));
        });
      } else {
        out.push('| 名称 | 地址 | 备注 |');
        out.push('| --- | --- | --- |');
        list.forEach(function (r) {
          var nameCell = r.url ? '[' + r.title + '](' + r.url + ')' : r.title;
          out.push('| ' + tc(nameCell) + ' | ' + tc(r.url || '—') + ' | ' + tc(r.note || '') + ' |');
        });
      }
      out.push('');
    });
    return out.join('\n');
  }

  /* ===== 说明 ===== */
  function readmeNote() {
    var out = [];
    out.push(obsFM({ type: '学习打卡/说明', tags: ['学习打卡', '说明'] }));
    out.push('');
    out.push('# 学习打卡 · Obsidian 模块说明');
    out.push('');
    out.push('这个文件夹由本地网站「学习打卡」同步生成，作用是让你在 Obsidian 里**检索、串联、写长笔记**。');
    out.push('');
    out.push('## 目录结构');
    out.push('');
    out.push('```');
    out.push(root + '/');
    out.push('├── 学习打卡总览.md      统计 + 待回看清单');
    out.push('├── 课程/<课程名>.md      每门课一篇：课时清单 + 笔记 + 关联资料');
    out.push('├── 每日记录/<日期>.md    每天一篇：完成的课时 + 笔记');
    out.push('├── 算法刷题.md          按状态分组的题目表');
    out.push('├── 资源库.md            按分类整理的学习资料');
    out.push('└── _说明.md             本文件');
    out.push('```');
    out.push('');
    out.push('## 几条重要约定');
    out.push('');
    out.push('1. **生成区由网站维护**：每篇笔记里 `<!-- STUDY-TRACKER:START -->` 与 `<!-- STUDY-TRACKER:END -->` 之间由网站单向更新。直接在生成区里改表格、改勾选，下次同步会提示冲突，可选择跳过、另存副本或确认覆盖。');
    out.push('2. **写自己的内容**：把个人笔记写在 `<!-- STUDY-TRACKER:END -->` 之后（或者在别的文件夹新建笔记后用 `[[ ]]` 关联），同步时标记后的内容会原样保留。旧版没有标记的文件首次同步会先预览；若与生成内容不同会按冲突处理，不会直接覆盖。');
    out.push('3. **课程改名**会在下次同步时生成新文件，旧文件需要你手动删掉。');
    out.push('4. 本地资料（PDF / 视频等）存在网站浏览器的 IndexedDB 里，`资源库.md` 只记录**文件名 / 文件夹名 / 大小**——浏览器出于安全不会把磁盘绝对路径交给网页。需要记绝对路径的话，在该资料的备注里手动写上即可。');
    out.push('');
    out.push('## 建议装的插件（可选）');
    out.push('');
    out.push('- **Dataview**：装了之后可以在任意笔记里用 `TABLE` 查询汇总，例如列出所有进度低于 50% 的课程。');
    out.push('- **Calendar**：配合 `每日记录/` 目录，按日历回看每天的打卡。');
    out.push('- **Graph View**：课程和每日记录之间已用 wikilink 连好，直接看知识图谱。');
    return out.join('\n');
  }

  function mistakesNote() {
    if (!obs.scope.mistakes) return null;
    const list = allMistakes(state);
    const out = [obsFM({ type: '学习打卡/错题中心', tags: ['学习打卡', '错题中心'] }), '', '# 错题中心', '', OBS_TIP, ''];
    out.push('| 题目 | 科目 | 知识点 | 掌握 | 错因 |', '| --- | --- | --- | --- | --- |');
    for (const m of list) out.push('| ' + tc(m.title) + ' | ' + tc(m.subject) + ' | ' + tc(m.topic || m.chapter) + ' | ' + tc(m.mastery) + ' | ' + tc((m.reasons || []).join('、')) + ' |');
    out.push('');
    for (const m of list) {
      out.push('## ' + m.title, '');
      for(const link of m.links||[])out.push('关联 [['+String(link.label||link.id).replace(/[\\[\\]\\n]/g,' ')+']]');
      if (m.statement) out.push('### 题目', '', m.statement, '');
      if (m.answer) out.push('### 正确答案', '', m.answer, '');
      if (m.myAnswer) out.push('### 我的答案', '', m.myAnswer, '');
      if (m.analysis) out.push('### 解析', '', m.analysis, '');
      if (m.note) out.push('### 笔记', '', quote(m.note), '');
      if (m.reasons?.length) out.push('- 错因：' + m.reasons.join('、'));
      if (m.history?.length) out.push('- 最近复习：' + m.history.slice(-5).map(h => h.date + ' ' + h.result).join('；'));
      out.push('');
    }
    return out.join('\n');
  }
  function reviewNote() {
    if (!obs.scope.review) return null;
    const mode = fsrsSettings(state.settings).mode;
    const list = (state.algo?.problems || []).map(p => ({ p, m: algoToMistake(p, state) })).filter(x => x.m);
    const out = [obsFM({ type: '学习打卡/复习', tags: ['学习打卡', 'FSRS'] }), '', '# 复习计划', '', '当前模式：**' + (mode === 'fsrs' ? 'FSRS 智能复习' : '固定间隔 1/3/7/14/30 天') + '**', '', OBS_TIP, '', '| 题目 | 掌握 | 下次复习 | 稳定性 | 难度 | 复习次数 |', '| --- | --- | --- | --- | --- | --- |'];
    for (const { p, m } of list) {
      const c = m.fsrs?.card;
      out.push('| ' + tc(p.title) + ' | ' + tc(m.mastery) + ' | ' + tc(mistakeDue(m) ? '今日到期' : (m.nextReviewAt ? new Date(m.nextReviewAt + 28800000).toISOString().slice(0, 10) : '—')) + ' | ' + tc(c?.stability != null ? Number(c.stability).toFixed(2) : '—') + ' | ' + tc(c?.difficulty != null ? Number(c.difficulty).toFixed(2) : '—') + ' | ' + (c?.reps ?? m.history.length) + ' |');
    }
    return out.join('\n');
  }
  function reportNotes() {
    if (!obs.scope.reports) return [];
    function rangeMd(title, start, end) {
      const out = ['# ' + title, '', OBS_TIP, '', `统计范围：${start} 至 ${end}`, ''];
      let minutes = 0, days = 0, episodes = 0, problems = 0;
      for (const [k, d] of Object.entries(state.days || {})) if (k >= start && k <= end && d) { minutes += d.minutes || 0; days++; episodes += (d.episodes || []).length; problems += (d.problems || []).length; }
      const tasks = (state.tasks || []).filter(t => t.date >= start && t.date <= end);
      out.push(`- 学习 ${days} 天，共 ${minutes} 分钟`, `- 完成课时 ${episodes} 节`, `- 刷题 ${problems} 题次`, `- 任务完成 ${tasks.filter(t => t.done).length} / ${tasks.length}`, '');
      const exams = (state.examLogs || []).filter(e => e.date >= start && e.date <= end);
      if (exams.length) { out.push('## 考研分科记录', ''); for (const e of exams.slice().sort((a, b) => b.date.localeCompare(a.date))) out.push(`- ${e.date} ${e.title} · ${e.minutes} 分钟`); out.push(''); }
      const top = Object.entries(state.days || {}).filter(([k]) => k >= start && k <= end).map(([k, d]) => [k, d.note]).filter(x => x[1]);
      if (top.length) { out.push('## 每日笔记', ''); for (const [k, note] of top) out.push('### ' + k, '', quote(note), ''); }
      return out.join('\n');
    }
    const today = todayStr();
    const weekStart = shiftDay(today, -((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7));
    const monthStart = today.slice(0, 8) + '01';
    const year = today.slice(0, 4);
    const files = [
      { path: '报告/周报-' + weekStart + '.md', content: rangeMd('学习周报 · ' + weekStart, weekStart, shiftDay(weekStart, 6)) },
      { path: '报告/月报-' + today.slice(0, 7) + '.md', content: rangeMd('学习月报 · ' + today.slice(0, 7), monthStart, today) },
      { path: '报告/年度报告-' + year + '.md', content: annualMarkdown(annualReport(state, year)) }
    ];
    return files;
  }
  if (obs.scope.overview) files.push({ path: '学习打卡总览.md', content: overviewNote() });
  if (obs.scope.courses) {
    all.forEach(function (c) { files.push({ path: '课程/' + cname[c.id] + '.md', content: courseNote(c) }); });
  }
  if (obs.scope.daily) {
    Object.keys(state.days).filter(dayHasContent).sort().reverse().forEach(function (k) {
      files.push({ path: '每日记录/' + k + '.md', content: dayNote(k) });
    });
  }
  if (obs.scope.algo) files.push({ path: '算法刷题.md', content: algoNote() });
  if (obs.scope.library) files.push({ path: '资源库.md', content: libraryNote() });
  const mn = mistakesNote(); if (mn) files.push({ path: '错题中心.md', content: mn });
  const rn = reviewNote(); if (rn) files.push({ path: 'FSRS复习计划.md', content: rn });
  if (obs.scope.reports) files.push(...reportNotes());
  if(obs.scope.detailed){
    const used={};
    function single(type,item){
      const card=item.fsrs?.card;
      const meta=obsFM({type:'学习打卡/'+type,source_id:item.id,subject:item.subject,mastery:item.mastery,difficulty:item.difficulty,
        due:card?.due||item.nextReviewAt,fsrs_stability:card?.stability,minutes:item.minutes,updated_at:item.updatedAt,title:item.title});
      const path=type+'/'+obsUnique(obsName(item.title,'未命名'),used)+'.md';
      files.push({path,content:[meta,'# '+item.title,item.statement,item.answer,item.analysis,item.note,item.baiduPath?'[百度网盘]('+diskUrl(item.baiduPath.slice(0,item.baiduPath.lastIndexOf('/')))+')':''].filter(Boolean).join('\n\n')});
    }
    if(obs.scope.mistakes)for(const m of state.mistakes)single('错题',m);
    if(obs.scope.algo)for(const p of state.algo.problems)single('算法题',p);
    if(obs.scope.courses)for(const c of all)for(const ep of c.episodes)single('课时',{...ep,subject:c.examSubject});
  }
  files.push({ path: '_说明.md', content: readmeNote() });
  return files;
}

export { obsBuild };
