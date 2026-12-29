import { readRaw, writeRaw, initEngine } from './storage-engine.js';
import { validateData } from './validate.js';
/* =========================================================
 * 数据模型与持久化：state / ui、读取与规范化、旧数据迁移、写回本地存储
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { KEY, MASTERY_MAP, RES_CAT_MAP, ALGO_PLATFORM_MAP, DIFF_MAP, ALGO_STATUS_MAP, COLORS } from './config.js';
import { uid, nowMs, toast, todayStr } from './util.js';

/* ---------------- 数据模型 ---------------- */
function newState() {
  return {
    schema: 2,
    createdAt: nowMs(),
    updatedAt: nowMs(),
    settings: { dailyGoal: 3, targetDate: '' },
    courses: [],
    days: {},
    resources: [],
    examLogs: [],
    tasks: [],
    mistakes: [],
    studyPlan: { done: {}, order: {}, locks: [] },
    algo: { problems: [], history: [] }
  };
}

var state = { schema: 2 };
var ui = {
  courseQuery: '',
  openChapters: {},
  showAllDone: {},
  activeDay: '',
  noteDrafts: Object.create(null),
  todayDraft: {},
  view: 'today',
  courseTab: 'active',      // active | history
  openNotes: {},            // 展开笔记的课时
  justDone: '',             // 刚勾选的课时（做动画）
  libQuery: '',
  libCat: 'all',
  algoOpen: new Set(),
  algoQuery: '',
  algoDiff: 'all',
  algoStatus: 'all',
  algoTag: '',
  algoSet: 'mine',     // mine | hot100
  algoDocEdit: null,   // 正在内联编辑题目/解析：{ id, doc } 或 { seq }
  algoDocDraft: { statement: '', analysis: '' }
};

// 原始版本用于检测其他标签页的写入，快照用于失败回滚。
var storageStatus = { raw: null, failed: false, snapshot: '', duplicates: 0 };

function load() {
  try {
    if(localStorage.getItem(KEY)?.startsWith('idb:')&&!engineInitialized)return newState();
    storageStatus.raw = readRaw();
    if (storageStatus.raw === null) return newState();
    const source=JSON.parse(storageStatus.raw);
    const legacy=Object.hasOwn(source,'ankiCards');
    const data=normalize(source,storageStatus);
    if(legacy && readRaw()===storageStatus.raw){
      const clean=JSON.stringify(data);
      localStorage.setItem(KEY,clean);
      storageStatus.raw=clean;
    }
    return data;
  } catch (e) {
    storageStatus.failed = true;
    console.warn('读取本地数据失败', e);
    return newState();
  }
}

// v3：把旧版「章节 → 课时」结构拍平为课程直接持有课时列表
function migrateCourseToFlat(c) {
  if (!Array.isArray(c.episodes)) c.episodes = [];
  var chs = Array.isArray(c.chapters) ? c.chapters : [];
  if (chs.length) {
    var multi = chs.length > 1;
    chs.forEach(function (ch) {
      (Array.isArray(ch.episodes) ? ch.episodes : []).forEach(function (e) {
        if (!e.title) e.title = '未命名课时';
        if (c.episodes.some(function (x) { return x && x.id && x.id === e.id; })) return;
        // 多章节时把章节名并入课时标题，避免信息丢失（示例数据不合并，保持标题干净）
        if (multi && ch.title && !c.demo && String(e.title).indexOf(ch.title + ' · ') !== 0) {
          e.title = ch.title + ' · ' + e.title;
        }
        c.episodes.push(e);
      });
    });
  }
  delete c.chapters;
  delete c.demo;
  return c;
}

function normalize(s, repairs) {
  validateData(s, repairs || { duplicates: 0 });
  s.examLogs = s.examLogs || [];
  s.tasks = s.tasks || [];
  s.mistakes = Array.isArray(s.mistakes) ? s.mistakes.filter(x => x && typeof x === 'object') : [];
  s.studyPlan = s.studyPlan && typeof s.studyPlan === 'object' ? s.studyPlan : { done: {}, order: {}, locks: [] };
  if (!s.studyPlan.done || typeof s.studyPlan.done !== 'object') s.studyPlan.done = {};
  if (!s.studyPlan.order || typeof s.studyPlan.order !== 'object') s.studyPlan.order = {};
  if (!Array.isArray(s.studyPlan.locks)) s.studyPlan.locks = [];
  s.schema = 2;
  s.settings = Object.assign({ dailyGoal: 3, targetDate: '' }, s.settings || {});
  if(s.settings.studyPlan?.lightDate&&!s.settings.studyPlan.specialDays?.[s.settings.studyPlan.lightDate])delete s.settings.studyPlan.lightDate;
  if(s.settings.fsrs&&typeof s.settings.fsrs==='object')s.settings.fsrs={easyDays:false,loadBalance:false,dailyReviewLimit:0,sortMode:'due',...s.settings.fsrs};
  s.courses = Array.isArray(s.courses) ? s.courses : [];
  if(s.archivedYears&&!Object.keys(s.archivedYears).length)delete s.archivedYears;
  for(const v of [...s.courses,...s.courses.flatMap(c=>c.episodes||[]),...s.mistakes,...(s.resources||[]),...(s.algo?.problems||[])]){
    if(v.links)v.links=v.links.map(l=>({...l}));
    if(v.baiduFsId)v.baiduFsId=String(v.baiduFsId);
    if(v.baiduRootFsId)v.baiduRootFsId=String(v.baiduRootFsId);
  }
  s.days = s.days && typeof s.days === 'object' ? s.days : {};
  s.resources = Array.isArray(s.resources) ? s.resources : [];
  s.courses.forEach(function (c, i) {
    c.id = c.id || uid('c');
    c.title = c.title || '未命名课程';
    c.platform = c.platform || 'bilibili';
    c.url = c.url || '';
    c.note = c.note || '';
    c.color = c.color || COLORS[i % COLORS.length];
    c.createdAt = c.createdAt || nowMs();
    c.lastStudied = c.lastStudied || '';
    c.archived = !!c.archived;
    c.completedAt = c.completedAt || '';
    c.localRes = Array.isArray(c.localRes) ? c.localRes.filter(Boolean) : [];
    // v3：课程直接持有课时列表；旧版「章节」结构自动拍平迁移
    migrateCourseToFlat(c);
    c.episodes.forEach(function (e) {
      if (!Number.isInteger(e.durationSec)||e.durationSec<0||e.durationSec>86400) delete e.durationSec;
      e.id = e.id || uid('e');
      e.title = e.title || '未命名课时';
      e.done = !!e.done;
      e.doneAt = e.done ? (e.doneAt || '') : '';
      e.time = e.time || '';
      e.url = e.url || '';
      e.note = e.note || '';
      e.mastery = MASTERY_MAP[e.mastery] ? e.mastery : '';
      e.updatedAt = e.updatedAt || 0;
    });
  });
  s.resources.forEach(function (r) {
    r.id = r.id || uid('r');
    r.title = r.title || '未命名资源';
    r.url = r.url || '';
    r.cat = RES_CAT_MAP[r.cat] ? r.cat : 'other';
    r.note = r.note || '';
    r.createdAt = r.createdAt || nowMs();
    r.fileName = r.fileName || '';
    r.folderName = r.folderName || '';
    r.fileCount = Number(r.fileCount) || 0;
    r.fileSize = Number(r.fileSize) || 0;
    r.fileType = r.fileType || '';
  });

  // 算法刷题
  s.algo = s.algo && typeof s.algo === 'object' ? s.algo : { problems: [] };
  s.algo.problems = Array.isArray(s.algo.problems) ? s.algo.problems : [];
  s.algo.history = s.algo.history || [];
  s.algo.history.forEach(function (p) {
    p.id = p.id || uid('p');
    p.title = p.title || '未命名题目';
    p.platform = ALGO_PLATFORM_MAP[p.platform] ? p.platform : 'other';
    p.difficulty = DIFF_MAP[p.difficulty] ? p.difficulty : 'medium';
  });
  s.algo.problems.forEach(function (p) {
    p.id = p.id || uid('p');
    p.title = p.title || '未命名题目';
    p.platform = ALGO_PLATFORM_MAP[p.platform] ? p.platform : 'leetcode';
    p.difficulty = DIFF_MAP[p.difficulty] ? p.difficulty : 'medium';
    p.url = p.url || '';
    p.status = ALGO_STATUS_MAP[p.status] ? p.status : 'todo';
    p.tags = Array.isArray(p.tags) ? p.tags.filter(Boolean) : [];
    p.note = p.note || '';
    p.statement = typeof p.statement === 'string' ? p.statement : '';
    p.analysis = typeof p.analysis === 'string' ? p.analysis : '';
    p.attempts = Number.isSafeInteger(Number(p.attempts)) && Number(p.attempts) > 0 ? Number(p.attempts) : 0;
    p.practiceNotes = (p.practiceNotes || []).sort(function (a, b) { return b.round - a.round; });
    p.firstDone = p.firstDone || '';
    p.lastAt = p.lastAt || '';
    p.createdAt = p.createdAt || nowMs();
  });

  Object.keys(s.days).forEach(function (k) {
    var d = s.days[k] || {};
    d.minutes = Number(d.minutes) || 0;
    d.note = d.note || '';
    d.episodes = Array.isArray(d.episodes) ? d.episodes : [];
    d.problems = Array.isArray(d.problems) ? d.problems : [];
  });
  return s;
}

// 保持编辑弹窗持有的对象引用，失败后可以直接重试。
function restoreSnapshot(current, saved) {
  if (!saved || typeof saved !== 'object') return saved;
  if (Array.isArray(saved)) {
    var byId = new Map();
    (current || []).forEach(function (v) { if (v && v.id) byId.set(v.id, v); });
    return saved.map(function (v) { return restoreSnapshot(v && byId.get(v.id), v); });
  }
  if (!current) return saved;
  Object.keys(current).forEach(function (k) { if (!Object.hasOwn(saved, k)) delete current[k]; });
  Object.keys(saved).forEach(function (k) { current[k] = restoreSnapshot(current[k], saved[k]); });
  return current;
}

function save(next, recovery) {
  var data = next || state;
  try {
    if (storageStatus.failed && !recovery) throw new Error('请先导出原始数据，再恢复有效备份');
    if (readRaw() !== storageStatus.raw) {
      throw new Error('其他页面已修改数据，请复制未保存的内容并刷新页面');
    }
    if(!next&&!recovery){
      const year=todayStr().slice(0,4);
      for(const problem of data.algo?.problems||[]){
        if(!problem.firstDone||!problem.firstDone.startsWith(year))continue;
        problem.annualMastery={...problem.annualMastery,[year]:problem.status==='mastered'};
      }
    }
    if(data.archivedYears)validateData(data);
    data.updatedAt = nowMs();
    var json = JSON.stringify(data);
    checkSize(json);
    const previous=storageStatus.snapshot,raw=storageStatus.raw;
    writeRaw(json,()=>{
      storageStatus.raw=raw;
      storageStatus.snapshot=previous;
      replaceState(JSON.parse(previous));
      toast('IndexedDB 保存失败，已回滚','err');
      window.dispatchEvent(new Event('study-saved'));
    });
    storageStatus.raw = storageStatus.snapshot = json;
    storageStatus.failed = false;
    if (next) {
      replaceState(next);
      ui.reading = null;
      ui.noteDrafts = Object.create(null);
      ui.openNotes = {};
      ui.algoOpen.clear();
      ui.todayDraft = {};
      ui.courseTab = 'active';
      ui.courseQuery = ui.libQuery = ui.algoQuery = ui.algoTag = '';
      ui.libCat = ui.algoStatus = ui.algoDiff = 'all';
    }
    window.dispatchEvent(new Event('study-saved'));
    return true;
  } catch (e) {
    if (!next) restoreSnapshot(state, JSON.parse(storageStatus.snapshot));
    toast('保存失败：' + (e.name === 'QuotaExceededError' ? '浏览器空间不足，请先备份并释放空间' : e.message), 'err');
    return false;
  }
}

function dayRec(date, create) {
  var d = state.days[date];
  if (!d && create) {
    d = state.days[date] = { minutes: 0, note: '', episodes: [], problems: [] };
  }
  if (d && !Array.isArray(d.problems)) d.problems = [];
  if (d && !Array.isArray(d.episodes)) d.episodes = [];
  return d;
}

function replaceState(next) {
  Object.keys(state).forEach(function (k) { delete state[k]; });
  Object.assign(state, next);
}
// 首次装载：读本地数据并写入 state（load 内部会 normalize 旧数据）
let engineInitialized=false;
export async function readyStorage(){
  await initEngine();
  engineInitialized=true;
  if(localStorage.getItem(KEY)?.startsWith('idb:')){
    storageStatus.failed=false;
    replaceState(load());
    storageStatus.snapshot=JSON.stringify(state);
    checkSize(storageStatus.snapshot);
  }
}
replaceState(load());
storageStatus.snapshot = JSON.stringify(state);

export {
  state, ui, newState, load, storageStatus,
  migrateCourseToFlat, normalize, save, dayRec,
  replaceState
};

let dismissedSize=false;
export function warnSize(){
  const box=document.getElementById('storageWarning');
  if(!box||dismissedSize)return;
  box.hidden=false;
  document.getElementById('dismissStorage').onclick=()=>{dismissedSize=true;box.hidden=true;};
}
function checkSize(json){
  if(json.length>=1500000&&new Blob([json]).size>=4500000)warnSize();
}
checkSize(storageStatus.snapshot);
