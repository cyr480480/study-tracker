import {baidu} from './server/baidu.js';
import { attachments } from './server/attachments.js';
import { archive } from './server/archive.js';
import { assets } from './dist/.assets.mjs';
import { reply } from './server/http.js';
import { validateData } from './web/js/core/validate.js';
import { anki, collectAnki } from './anki.js';
import { health, collectGarmin } from './health.js';
import { weread } from './weread.js';
import { backupRequest } from './server/backup/index.js';
import { bili } from './bili.js';
// 由 Sites 在请求到达 Worker 前验证访问者身份。任何读写都只使用该身份。
const endpoint = '/api/study';
const limit = 12 * 1024 * 1024;
async function readStudy(db, user, since = -1) {
    const row = await db.prepare('SELECT revision, updated_at, CASE WHEN revision <> ? THEN payload END AS data FROM study_records WHERE account = ?')
      .bind(since,user).first();
    if (!row) return {revision:0, state:null};
    const result = {revision:row.revision, savedAt:row.updated_at};
    if (row.data) {
      const bytes = new Uint8Array(row.data);
      const stream = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
      result.state = await new Response(stream).json();
      if(Object.hasOwn(result.state,'ankiCards')){
        result.legacyCards=true;
        delete result.state.ankiCards;
      }
    }
    return result;
}
// 按原版本号清理压缩快照，保留其他字段和时间，避免覆盖并发写入。
async function removeCards(db,user) {
  for(const table of ['study_records','study_history']){
    const rows=await db.prepare('SELECT revision FROM '+table+' WHERE account=?').bind(user).all();
    for(const {revision} of rows.results){
      const row=await db.prepare('SELECT payload FROM '+table+' WHERE account=? AND revision=?').bind(user,revision).first();
      if(!row)continue;
      const data=await new Response(new Response(new Uint8Array(row.payload)).body.pipeThrough(new DecompressionStream('gzip'))).json();
      if(!Object.hasOwn(data,'ankiCards'))continue;
      delete data.ankiCards;
      const stream=new Response(JSON.stringify(data)).body.pipeThrough(new CompressionStream('gzip'));
      const clean=await new Response(stream).arrayBuffer();
      await db.prepare('UPDATE '+table+' SET payload=? WHERE account=? AND revision=?').bind(clean,user,revision).run();
    }
  }
  return reply({clean:true});
}
async function study(request, db, user, url) {
  const method = request.method;
  // 同一浏览器切换账号后，旧页面不能向另一个账号写入本地缓存。
  if (request.headers.get('X-Study-Account') !== encodeURIComponent(user)) return reply({error:'account'},403);
  if (method === 'GET' && url.searchParams.has('history')) {
    const revision = Number(url.searchParams.get('history'));
    if (!revision) {
      const rows = await db.prepare('SELECT revision,updated_at FROM study_history WHERE account=? ORDER BY revision DESC LIMIT 30').bind(user).all();
      return reply(rows.results);
    }
    const row = await db.prepare('SELECT payload FROM study_history WHERE account=? AND revision=?').bind(user,revision).first();
    if (!row) return reply({error:'expired'},404);
    const stream = new Response(new Uint8Array(row.payload)).body.pipeThrough(new DecompressionStream('gzip'));
    const previous = await new Response(stream).json();
    delete previous.ankiCards;
    return reply(previous);
  }
  if (method === 'GET') return reply(await readStudy(db,user,Number(url.searchParams.get('since') || -1)));
  if (method !== 'PUT' && method !== 'POST') return reply({error:'method'},405);
  const origin = request.headers.get('Origin');
  if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') return reply({error:'origin'},403);
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply({error:'type'},415);
  if(method==='POST' && url.searchParams.has('removeCards'))return removeCards(db,user);
  if (Number(request.headers.get('Content-Length')) > limit) return reply({error:'size'},413);
  let state, revision;
  try {
    const encoding=request.headers.get('Content-Encoding');
    if(encoding&&encoding!=='gzip'&&encoding!=='identity')return reply({error:'encoding'},415);
    let body;
    if(encoding==='gzip'){
      const reader=request.body.pipeThrough(new DecompressionStream('gzip')).getReader();
      const chunks=[];
      let size=0;
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>limit){reader.cancel().catch(()=>{});return reply({error:'size'},413);}
        chunks.push(value);
      }
      body=await new Blob(chunks).arrayBuffer();
    }else body=await request.arrayBuffer();
    if (body.byteLength > limit) return reply({error:'size'},413);
    ({state,revision} = JSON.parse(new TextDecoder().decode(body)));
    if (!Number.isSafeInteger(revision) || revision < 0 || state.schema !== 2 ||
        !state.days || !state.algo || !Array.isArray(state.resources)) throw Error();
    validateData(state);
  } catch { return reply({error:'data'},400); }
  if(revision||state.archivedYears){
    const rows=await db.prepare('SELECT year,summary FROM study_archives WHERE account=?').bind(user).all();
    const archived=Object.fromEntries(rows.results.map(r=>[r.year,JSON.parse(r.summary)]));
    if(JSON.stringify(archived)!==JSON.stringify(state.archivedYears||{}))return reply({error:'archive_index'},409);
  }
  const compressed = new Response(JSON.stringify(state)).body.pipeThrough(new CompressionStream('gzip'));
  const payload = await new Response(compressed).arrayBuffer();
  if (payload.byteLength > 1800000) return reply({error:'size'},413);
  const now = Date.now();
  // 条件写入，禁止过期设备直接覆写。首次创建也必须原子判重。
  const stmt = revision === 0
    ? db.prepare('INSERT INTO study_records(account,revision,payload,updated_at) VALUES (?,1,?,?) ON CONFLICT(account) DO NOTHING').bind(user,payload,now)
    : db.prepare('UPDATE study_records SET revision=revision+1,payload=?,updated_at=? WHERE account=? AND revision=?').bind(payload,now,user,revision);
  // 保留被替换的版本。版本号不匹配时，备份和更新都不生效。
  const result = revision === 0 ? await stmt.run() : (await db.batch([
    db.prepare('INSERT OR IGNORE INTO study_history SELECT account,revision,payload,updated_at FROM study_records WHERE account=? AND revision=?').bind(user,revision),
    stmt,
    db.prepare('DELETE FROM study_history WHERE account=? AND revision <= (SELECT revision-31 FROM study_records WHERE account=?)').bind(user,user)
  ]))[1];
  if (result.meta.changes !== 1) return reply({error:'stale'},409);
  return reply({revision:revision+1, savedAt:now});
}
const routes = {
  async fetch(request, env) {
    const user = request.headers.get('oai-authenticated-user-id');
    const url = new URL(request.url);
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    if(path==='/api/healthz'){
      if(request.method!=='GET')return reply({error:'method'},405);
      if(!user&&request.headers.get('Sec-Fetch-Site')!=='same-origin')return reply({error:'signin'},401);
      try{
        if((await env.DB.prepare('SELECT 1 AS ok').bind().first())?.ok===1)return reply({ok:true,db:true});
      }catch{/* 不返回数据库错误详情 */}
      return reply({ok:false,db:false},503);
    }
    if(path==='/api/anki/collect'){
      try{return await collectAnki(request,env,user);}
      catch{return reply({error:'unavailable'},503);}
    }
    if(path==='/api/anki'){
      try{return await anki(request,env,user);}
      catch{return reply({error:'anki_unavailable'},503);}
    }
    if(path==='/api/health/collect'){
      try{return await collectGarmin(request,env,user);}
      catch{return reply({error:'unavailable'},503);}
    }
    if(path==='/api/health'){
      try{return await health(request,env,user);}
      catch{return reply({error:'health_unavailable'},503);}
    }
    if(path==='/api/weread'){
      if(!user)return reply({error:'signin'},401);
      try{return await weread(request,env,user,url);}
      catch{return reply({error:'weread_unavailable'},503);}
    }
    if(path==='/api/backup'||path==='/api/backup/restore'||path==='/api/backup/preview'||path==='/api/backup/parts'||path==='/api/backup/status'){
      try{return await backupRequest(request,env,user,url);}
      catch(e){console.error('backup.api.failed',e?.name);return reply({error:'backup_unavailable'},503);}
    }
    if (!user) return reply({error:'signin'},401);
    if(path.startsWith('/api/baidu/')){
      try{return await baidu(request,env,user,url);}
      catch(e){return e instanceof Response?e:reply({error:'baidu_unavailable'},502);}
    }
    if(path==='/api/attachments'||path.startsWith('/api/attachments/')){
      try{return await attachments(request,env.DB,user,url);}catch{return reply({error:'attachments'},503);}
    }
    if(path==='/api/study/archive'){
      try{return await archive(request,env.DB,user,url);}
      catch{return reply({error:'archive_unavailable'},503);}
    }
    if(path==='/api/bili')return bili(request,url);
    if(path==='/app-shell.html')return reply(assets['/index.html'],200,'text/html; charset=utf-8');
    if(path==='/sw-manifest.json')return reply(assets[path]);
    if (path === endpoint) {
      try { return await study(request,env.DB,user,url); }
      catch { console.error('study.api.failed',request.method); return reply({error:'unavailable'},503); }
    }
    if (!Object.hasOwn(assets,path)) return reply({error:'not_found'},404);
    if (path==='/manifest.webmanifest') return reply(assets[path],200,'application/manifest+json');
    if (path.endsWith('.png') || path.endsWith('.woff2')) return new Response(Uint8Array.from(atob(assets[path]),c=>c.charCodeAt(0)),
      {headers:{'Content-Type':path.endsWith('.woff2')?'font/woff2':'image/png','Cache-Control':'private, max-age=86400'}});
    if (path === '/vendor/sql-wasm.wasm') {
      const packed = Uint8Array.from(atob(assets[path]), c => c.charCodeAt(0));
      const stream = new Response(packed).body.pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream, {headers:{'Content-Type':'application/wasm','Cache-Control':'private, max-age=86400'}});
    }
    const html = path === '/index.html';
    const type = html ? 'text/html' : path.endsWith('.css') ? 'text/css' : 'text/javascript';
    let content = assets[path];
    if (html) {
      // 私有页面和本账号的初始快照一起返回，首屏无需再次请求 API。
      content = content.replace('data-account=""', () => 'data-account="' + encodeURIComponent(user) + '"');
      try {
        const initial = await readStudy(env.DB,user);
        const json = JSON.stringify(initial).replaceAll('<','\\u003c');
        content = content.replace('</head>', () => '<script type="application/json" id="initialStudy">' + json + '</script></head>');
      } catch { console.error('study.initial.failed'); }
    }
    return reply(content,200,type+'; charset=utf-8');
  }
};

export default {
  async fetch(request,env){
    const response=await routes.fetch(request,env);
    const h=response.headers,path=new URL(request.url).pathname;
    h.set('Referrer-Policy','no-referrer');
    h.set('X-Frame-Options','DENY');
    h.set('X-Content-Type-Options','nosniff');
    h.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    if(response.ok){
      if(/^\/(js\/(main|chunk)-[\w-]+\.js|styles-[\w-]+\.css|vendor\/.+|icon-\d+\.png)$/.test(path))
        h.set('Cache-Control','private, max-age=31536000, immutable');
      if(['/sw.js','/manifest.webmanifest','/sw-manifest.json'].includes(path))h.set('Cache-Control','private, no-cache');
      if(h.get('Content-Type')?.startsWith('text/html'))h.set('Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.weread.qq.com https://wfqqreader-1252317822.image.myqcloud.com; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    }
    return response;
  }
};

