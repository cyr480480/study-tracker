function validateData(s, repairs) {
  function check(ok, field) {
    if (!ok) throw new Error('请检查备份中的' + field);
  }
  function record(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function list(obj, key) {
    check(obj[key] === undefined || Array.isArray(obj[key]), key);
    return obj[key] || [];
  }
  function validId(id) {
    return typeof id === 'string' && !!id.trim() && !(id in Object.prototype);
  }
  function date(k) {
    return typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(Date.parse(k)) && new Date(k).toISOString().slice(0,10) === k;
  }
  function strings(obj, fields) {
    fields.split(' ').forEach(function (f) {
      check(obj[f] === undefined || typeof obj[f] === 'string', f);
    });
  }
  const light=s?.settings?.studyPlan?.lightDate;
  check(light===undefined||date(light),'轻量计划日期');
  function business(v){
    for(const name of ['baiduFsId','baiduRootFsId'])check(v[name]===undefined||(typeof v[name]==='string'&&/^\d{1,24}$/.test(v[name])),'网盘编号');
    for(const name of ['baiduDir','baiduPath'])check(v[name]===undefined||(typeof v[name]==='string'&&v[name].startsWith('/')&&v[name].length<=4096&&!v[name].includes('..')&&!/[\\\u0000-\u001f]/.test(v[name])),'网盘路径');
    check(v.fileSize===undefined||(Number.isSafeInteger(v.fileSize)&&v.fileSize>=0),'文件大小');
    check(v.baiduIsDir===undefined||typeof v.baiduIsDir==='boolean','目录类型');
    check(v.shareCode===undefined||/^[a-zA-Z0-9]{4}$/.test(v.shareCode),'提取码');
    const links=list(v,'links');
    check(links.length<=20&&links.every(l=>record(l)&&['course','episode','problem','mistake','resource','weread'].includes(l.type)&&validId(l.id)&&
      (l.label===undefined||typeof l.label==='string')&&Object.keys(l).every(k=>['id','type','label'].includes(k))),'关联条目');
    const ref=v.externalRef;
    check(ref===undefined||(record(ref)&&ref.type==='weread'&&validId(ref.bookId)&&validId(ref.noteId)&&Object.keys(ref).length===3),'书摘来源');
  }
  function item(v, ids) {
    check(record(v), '条目');
    business(v);
    strings(v, 'id title url note statement analysis platform color mastery time cat difficulty status fileName folderName fileType fileKey');
    check(!v.url || /^https?:\/\//i.test(v.url.trim()), '链接');
    if (v.id !== undefined) {
      check(validId(v.id) && !ids.has(v.id), '重复或无效的 ID');
      ids.add(v.id);
    }
    ['doneAt','completedAt','lastStudied','firstDone','lastAt'].forEach(function (f) {
      check(v[f] === undefined || v[f] === '' || date(v[f]), f);
    });
    ['done','archived'].forEach(function (f) {
      check(v[f] === undefined || typeof v[f] === 'boolean', f);
    });
    ['platform','cat','mastery','difficulty','status'].forEach(function (f) {
      check(!(v[f] in Object.prototype), f);
    });
  }
  function checkKeys(value) {
    if (value && typeof value === 'object') Object.keys(value).forEach(function (k) {
      check(k !== '__proto__' && k !== 'constructor' && k !== 'prototype', '字段名');
      checkKeys(value[k]);
    });
  }
  checkKeys(s);
  check(record(s) && Array.isArray(s.courses), '课程列表');
  list(s,'mistakes').forEach(m=>{check(record(m),'错题');business(m);});
  const taskIds = new Set();
  list(s,'tasks').forEach(t => {
    check(record(t) && validId(t.id) && !taskIds.has(t.id) && date(t.date) &&
      typeof t.title === 'string' && t.title.trim() && typeof t.done === 'boolean','每日任务');
    taskIds.add(t.id);
  });
  check(s.schema === undefined || s.schema === 1 || s.schema === 2, '版本号');
  ['settings','days','algo'].forEach(function (k) {
    check(s[k] === undefined || record(s[k]), k);
  });
  delete s.ankiCards;
  const logs = new Set();
  list(s,'examLogs').forEach(e=>{
    check(record(e) && validId(e.id) && !logs.has(e.id) && date(e.date) &&
      ['math','english','politics','408'].includes(e.subject) && typeof e.title==='string' &&
      typeof e.kind==='string' && Number.isInteger(e.minutes) && e.minutes>=0 && e.minutes<=1440,'考研记录');
    strings(e,'topic note stage');
    check(e.retries===undefined || (Number.isSafeInteger(e.retries)&&e.retries>=0),'重做次数');
    check(e.fixed===undefined || typeof e.fixed==='boolean','错题状态');
    check(['words','correct','total','score'].every(k=>e[k]==null || (Number.isFinite(e[k]) && e[k]>=0)),'考研统计');
    logs.add(e.id);
  });
  var settings = s.settings || {};
  const fs=settings.fsrs||{};
  for(const name of ['easyDays','loadBalance'])check(fs[name]===undefined||typeof fs[name]==='boolean','FSRS 开关');
  check(fs.dailyReviewLimit===undefined||(Number.isInteger(fs.dailyReviewLimit)&&fs.dailyReviewLimit>=0&&fs.dailyReviewLimit<=500),'复习上限');
  check(fs.sortMode===undefined||['due','retrievability-desc','overdueness'].includes(fs.sortMode),'复习顺序');
  check(fs.weights===undefined||(Array.isArray(fs.weights)&&[17,19,21].includes(fs.weights.length)&&fs.weights.every(v=>Number.isFinite(v)&&Math.abs(v)<=100)&&fs.weights.slice(0,4).every(v=>v>0)),'FSRS 权重');
  check(settings.fsrs?.enableFuzz === undefined || typeof settings.fsrs.enableFuzz === 'boolean', 'FSRS 间隔微扰');
  check(settings.dailyGoal === undefined || (Number.isFinite(settings.dailyGoal) && settings.dailyGoal >= 1 && settings.dailyGoal <= 50), '每日目标');
  check(s.createdAt === undefined || (Number.isFinite(s.createdAt) && !Number.isNaN(new Date(s.createdAt).getTime())), '创建时间');
  check(settings.targetDate === undefined || settings.targetDate === '' || date(settings.targetDate), '目标日期');
  if(s.archivedYears!==undefined){
    check(record(s.archivedYears),'归档索引');
    for(const [year,summary] of Object.entries(s.archivedYears)){
      check(/^\d{4}$/.test(year)&&record(summary)&&Object.keys(summary).length===4&&
        ['minutes','activeDays','episodes','problems'].every(k=>Number.isFinite(summary[k])&&summary[k]>=0),'归档摘要');
      check(!Object.keys(s.days||{}).some(d=>d.startsWith(year+'-'))&&
        ![...(s.examLogs||[]),...(s.tasks||[])].some(x=>x.date.startsWith(year+'-')),'请先解冻对应年份');
    }
  }
  var courses = new Set(), episodes = new Set(), resources = new Set(), problems = new Set();
  function checkEpisode(ep) {
    // 旧版按标题粘贴可能产生相同的课时 ID。保留首条历史引用，后续课时重新编号。
    if (ep && episodes.has(ep.id)) {
      check(!!repairs, '重复课时编号');
      ep.id = 'e_' + crypto.randomUUID();
      repairs.duplicates++;
    }
    item(ep, episodes);
    check(ep.durationSec===undefined || (Number.isInteger(ep.durationSec)&&ep.durationSec>=0&&ep.durationSec<=86400),'课时时长');
  }
  s.courses.forEach(function (c) {
    item(c, courses);
    check(c.examSubject === undefined || c.examSubject === '' || ['math','english','politics','408'].includes(c.examSubject), '考研科目');
    list(c, 'episodes').forEach(checkEpisode);
    list(c, 'chapters').forEach(function (ch) {
      check(record(ch), '章节');
      strings(ch, 'title');
      list(ch, 'episodes').forEach(checkEpisode);
    });
    check(list(c, 'localRes').every(validId), '关联资料');
  });
  list(s, 'resources').forEach(function (r) { item(r, resources); });
  var algo = s.algo || {};
  list(algo, 'problems').concat(list(algo, 'history')).forEach(function (p) {
    item(p, problems);
    check(list(p,'syncAttempts').every(validId), '刷题同步编号');
    const sessions=new Set();
    list(p,'training').forEach(s=>{
      check(record(s) && validId(s.id) && !sessions.has(s.id) && date(s.date) &&
        ['独立完成','看提示','未通过'].includes(s.result) && Number.isFinite(s.minutes) && s.minutes>=0,'练习详情');
      strings(s,'reason code');
      strings(s,'subject courseId episodeId taskId label interruption');
      sessions.add(s.id);
    });
    var rounds = new Set();
    list(p, 'practiceNotes').forEach(function (n) {
      check(record(n) && Number.isSafeInteger(n.round) && n.round > 0 &&
        n.round <= Number(p.attempts) && !rounds.has(n.round), '刷题心得次数');
      check((n.date === '' || date(n.date)) && typeof n.note === 'string' && n.note.trim(), '刷题心得');
      rounds.add(n.round);
    });
    check(list(p, 'tags').every(function (t) { return typeof t === 'string'; }), '标签');
  });
  Object.keys(s.days || {}).forEach(function (k) {
    var d = s.days[k];
    check(date(k) && record(d), '每日记录');
    strings(d, 'note');
    const sessions = new Set();
    list(d,'focusSessions').forEach(s=>{
      check(record(s) && validId(s.id) && !sessions.has(s.id) && Number.isInteger(s.minutes) &&
        s.minutes>0 && s.minutes<=1440,'专注记录');
      strings(s,'subject courseId episodeId taskId label interruption');
      sessions.add(s.id);
    });
    check(list(d,'interruptions').every(r=>record(r)&&validId(r.id)&&typeof r.reason==='string'&&Number.isFinite(r.at)),'专注中断');
    check(d.minutes === undefined || (Number.isFinite(d.minutes) && d.minutes >= 0 && d.minutes <= 1440), '学习时长');
    var problemIds = list(d, 'problems');
    check(problemIds.every(validId) && new Set(problemIds).size === problemIds.length, '刷题记录');
    list(d, 'episodes').forEach(function (x) {
      check(record(x), '课时记录');
      strings(x, 'ep title course t');
    });
  });
}

export { validateData };
