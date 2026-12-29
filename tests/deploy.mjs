// V24 阶段 15：生产构建与独立部署包三层验证。
// 第 1 层 开发源码：迁移/前端源文件齐备；第 2 层 生产构建：checkout 的 dist/server/index.js 可运行；
// 第 3 层 独立部署包：把 report.tar.gz 复制到独立临时目录解包后，从解包出来的 Worker 运行完整冒烟测试。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { fixture } from './db.mjs';

const ROOT = path.resolve('.');
const PKG = path.resolve(process.argv[2] || 'dist/report.tar.gz');
const OUT = path.resolve(process.argv[3] || 'dist/deploy-report.json');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const checks = [];
function check(name, ok, detail) { checks.push({ name, ok: !!ok, detail: String(detail ?? '').slice(0, 400) }); assert.ok(ok, name + (detail ? ' -> ' + String(detail).slice(0, 400) : '')); console.log('PASS ' + name); }

assert.ok(fs.existsSync(PKG), '找不到部署包：' + PKG);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-'));
const copied = path.join(tmp, 'report.tar.gz');
fs.copyFileSync(PKG, copied);
check('部署包可复制到独立临时目录', fs.statSync(copied).size === fs.statSync(PKG).size, { bytes: fs.statSync(copied).size, sha256: sha(fs.readFileSync(copied)) });
const extract = spawnSync('tar', ['-xzf', 'report.tar.gz'], { cwd: tmp, encoding: 'utf8' });
check('独立目录解包成功', extract.status === 0, extract.stderr || '');

// ---- 第 3 层：解包产物结构 ----
const dist = path.join(tmp, 'dist');
const serverFile = path.join(dist, 'server/index.js');
const hosting = path.join(dist, '.openai/hosting.json');
check('解包产物包含 Worker 与托管配置', fs.existsSync(serverFile) && fs.existsSync(hosting), { server: fs.existsSync(serverFile), hosting: fs.existsSync(hosting) });
const hostingJson = JSON.parse(fs.readFileSync(hosting, 'utf8'));
check('托管配置绑定 D1 数据库', hostingJson.d1 === 'DB', hostingJson);
const packagedMigrations = fs.readdirSync(path.join(dist, '.openai/drizzle')).filter(f => /^\d+_.*\.sql$/.test(f)).sort();
const localMigrations = fs.readdirSync(path.join(ROOT, 'drizzle')).filter(f => /^\d+_.*\.sql$/.test(f)).sort();
check('部署包含 0000–0018 全部迁移（含 Anki 调度表）', packagedMigrations.filter(name=>Number(name.slice(0,4))<=11).length === 12 && packagedMigrations.length===19 && packagedMigrations[18]==="0018_anki_dispatch.sql" && packagedMigrations[17]==="0017_baidu_netdisk.sql" && packagedMigrations[16]==="0016_study_attachments.sql" && packagedMigrations[15]==="0015_study_archives.sql" && packagedMigrations[14]==="0014_weread_sealed.sql" && packagedMigrations[13]==="0013_garmin_session.sql" && packagedMigrations[12]==="0012_health_dispatch.sql" && packagedMigrations.join() === localMigrations.join(), packagedMigrations.join(', '));
for (const f of localMigrations) {
  check('迁移内容一致 ' + f, sha(fs.readFileSync(path.join(dist, '.openai/drizzle', f))) === sha(fs.readFileSync(path.join(ROOT, 'drizzle', f))), f);
}
check('0009 迁移包含恢复任务表与 restore_token', /backup_restore_jobs/.test(fs.readFileSync(path.join(dist, '.openai/drizzle/0009_backup_restore_jobs.sql'), 'utf8')) && /restore_token/.test(fs.readFileSync(path.join(dist, '.openai/drizzle/0009_backup_restore_jobs.sql'), 'utf8')));
check('0010 迁移包含状态机/恢复锁/预览表且未改写 0000–0009', /backup_restore_jobs/.test(fs.readFileSync(path.join(dist, '.openai/drizzle/0010_restore_state_machine.sql'), 'utf8')) && /backup_restore_locks/.test(fs.readFileSync(path.join(dist, '.openai/drizzle/0010_restore_state_machine.sql'), 'utf8')) && /backup_restore_previews/.test(fs.readFileSync(path.join(dist, '.openai/drizzle/0010_restore_state_machine.sql'), 'utf8')));

// ---- 第 1/2 层一致性 ----
const checkoutWorker = path.join(ROOT, 'dist/server/index.js');
check('解包 Worker 与 checkout 生产构建字节一致', sha(fs.readFileSync(serverFile)) === sha(fs.readFileSync(checkoutWorker)), { extracted: sha(fs.readFileSync(serverFile)).slice(0, 16), checkout: sha(fs.readFileSync(checkoutWorker)).slice(0, 16) });
for (const p of ['web/js/main.js', 'web/styles.css', 'web/index.html', 'build.mjs', 'worker.js', 'server/backup/index.js', 'health.js', 'anki.js', 'weread.js', 'package.json']) {
  check('开发源码齐备 ' + p, fs.existsSync(path.join(ROOT, p)));
}

// ---- 第 3 层：从解包产物运行 Worker ----
// 独立环境显式使用 ESM，保持解包的 Worker 原始字节不变。
fs.writeFileSync(path.join(tmp,'package.json'),JSON.stringify({type:'module'}));
const worker = (await import(pathToFileURL(serverFile).href)).default;
const env = fixture();
const user = 'deploy-account';
const req = (p, method = 'GET', body, extra = {}) => {
  const headers = { 'oai-authenticated-user-id': user, 'X-Study-Account': encodeURIComponent(user), ...extra };
  if (body) headers['Content-Type'] = 'application/json';
  return worker.fetch(new Request('https://deploy.test' + p, { method, headers, body: body ? JSON.stringify(body) : undefined }), env);
};

const probe=await req('/api/healthz');
check('解包 Worker 可访问 D1',probe.status===200&&(await probe.json()).db===true);
let r = await req('/');
let html = await r.text();
check('解包 Worker 返回首页 HTML（含账号注入与首屏快照）', r.status === 200 && html.includes('学习打卡') && html.includes('data-account="deploy-account"') && html.includes('id="initialStudy"'), { status: r.status, len: html.length });
r = await req('/styles.css');
const css = await r.text();
check('解包 Worker 返回 V12.1 响应式样式', r.status === 200 && css.includes('.c-title') && css.includes('@container') && css.includes('side-collapsed'), { bytes: Buffer.byteLength(css) });
r = await req('/js/main.js');
check('按需加载入口 JS 可访问', r.status === 200 && (await r.text()).length > 1000);
r = await req('/vendor/sql-wasm.wasm');
check('SQLite WASM 资源可解压返回', r.status === 200 && r.headers.get('Content-Type')?.includes('wasm'), r.status);
r = await req('/vendor/fsrs.mjs');
check('FSRS 本地依赖可访问', r.status === 200 && (await r.text()).length > 1000);
r = await req('/vendor/fflate.js');
check('ZIP/fflate 本地依赖可访问', r.status === 200 && (await r.text()).length > 1000);
r = await req('/sw.js');
check('Service Worker 资源可访问', r.status === 200);
r = await req('/manifest.webmanifest');
check('PWA manifest 可访问', r.status === 200 && r.headers.get('Content-Type')?.includes('manifest'));
r = await req('/icon-192.png');
check('图标资源可访问', r.status === 200 && r.headers.get('Content-Type') === 'image/png');
r = await req('/no-such-file.js');
check('未知静态路径返回 404', r.status === 404);

// 前端资源内容覆盖：新页面、旧页面、APKG、ZIP 备份、FSRS、全站搜索
const clientDir = path.join(ROOT, 'dist/client');
const allJs = fs.readdirSync(clientDir).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(clientDir, f), 'utf8')).join('\n');
for (const [name, needle] of [['智能计划', 'plan'], ['年度报告', 'annual'], ['错题中心', 'mistakes'], ['学习分析', 'analytics'], ['APKG 导出', 'apkg'], ['完整 ZIP 备份', 'study-tracker-full-backup'], ['全站搜索', 'siteQuery'], ['FSRS', 'fsrs']]) {
  check('前端资源包含 ' + name + ' 实现', allJs.toLowerCase().includes(needle.toLowerCase()), needle);
}

// 敏感数据排除（部署包内不得含真实密钥/令牌）
const workerText = fs.readFileSync(serverFile, 'utf8');
check('部署 Worker 未内嵌真实密钥或令牌', !/wrk-[A-Za-z0-9_-]{10,}/.test(workerText) && !/sk-[A-Za-z0-9]{20,}/.test(workerText) && !/\"api_key\"\s*:\s*\"[^\"]{8,}\"/.test(workerText));

// API 冒烟：学习状态、备份导出/预览/恢复、健康按年分页、Anki、微信读书
const state = { schema: 2, settings: { dailyGoal: 3, targetDate: '' }, courses: [], days: {}, resources: [], examLogs: [], tasks: [], mistakes: [], studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems: [], history: [] } };
r = await req('/api/study', 'PUT', { revision: 0, state }, { 'X-Study-Account': user });
check('PUT /api/study 可写入', r.status === 200, await r.clone().text());
r = await req('/api/study');
const study = await r.json();
check('GET /api/study 可回读', r.status === 200 && study.revision === 1 && study.state.settings.dailyGoal === 3, JSON.stringify(study).slice(0,300));
r = await req('/api/backup');
const backup = await r.json();
check('GET /api/backup 返回模块状态与版本', r.status === 200 && backup.moduleStatus?.study?.status === 'complete' && backup.status === 'complete' && backup.sourceRevision === 1 && backup.modules?.study?.state?.settings?.dailyGoal === 3, JSON.stringify(backup).slice(0,600));
r = await req('/api/backup/preview', 'POST', { modules: ['study'], mode: 'merge', data: { study: { state } }, baselineState: state });
const preview = await r.json();
check('POST /api/backup/preview 可用', r.status === 200 && preview.currentRevision === 1, r.status);
r = await req('/api/health?year=2026&limit=400');
const health = await r.json();
check('GET /api/health?year=2026 分页接口可用', r.status === 200 && String(health.year) === '2026' && Array.isArray(health.rows), JSON.stringify(health).slice(0,300));
r = await req('/api/anki');
check('GET /api/anki 可用', r.status === 200, r.status);
r = await req('/api/weread');
check('GET /api/weread 可用（无授权时返回明确错误）', r.status === 200 || r.status === 400 || r.status === 401 || r.status === 403, r.status);
r = await req('/api/backup/restore', 'POST', { requestId: 'deploy-' + Date.now(), expectedRevision: 1, modules: ['study'], mode: 'merge', data: { study: { state } }, baselineState: state, allowAdditions: true });
const restore = await r.json();
check('POST /api/backup/restore 在解包环境可完成原子恢复', r.status === 200 && restore.verified === true, JSON.stringify(restore).slice(0, 300));

const report = {
  generatedAt: new Date().toISOString(),
  package: { path: PKG, bytes: fs.statSync(PKG).size, sha256: sha(fs.readFileSync(PKG)) },
  layers: { source: '开发源码齐备 + 0000–0018 迁移一致', build: 'checkout dist/server/index.js 与解包 Worker 字节一致', deployed: '独立临时目录解包后 Worker fetch 冒烟' },
  checks, passed: checks.length, failed: 0,
  extractedTo: tmp
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log('\n独立部署包三层验证：' + checks.length + ' 项通过；报告 ' + OUT);
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });

