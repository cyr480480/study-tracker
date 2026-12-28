import { sealSecret, openSecret, timingSafeEqualStr, ownersFor } from './server/crypto.js';
function repo(env){
  return /^[\w.-]+\/[\w.-]+$/.test(env.GARMIN_REPO)?env.GARMIN_REPO:'OWNER/garmin-health-daily';
}
import { reply } from './server/http.js';
// 仅原账户可读。后台任务只可上传指标和日报，核对日期、字段与日报摘要值，不接受客户端指定账户。
const metricNames=new Set('sleep deep light rem awake nap score hrv hrvWeek rhr stress high low battery steps moderate vigorous workouts exercise distance acute chronic ratio recovery'.split(' '));
const labels={balance:['BALANCED','UNBALANCED','LOW','POOR'],training:['RECOVERY','PRODUCTIVE','MAINTAINING','DETRAINING','PEAKING','UNPRODUCTIVE','OVERREACHING','STRAINED'],load:['LOW','OPTIMAL','HIGH','VERY_HIGH']};
const isoDay=ms=>new Date(ms).toISOString().slice(0,10);
export const validDay=d=>typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) && isoDay(Date.parse(d))===d;

function historicalReport(current,history){
  const lines=[];
  for(const [key,label,scale,unit] of [['sleep','睡眠',3600,'小时'],['hrv','夜间 HRV',1,'毫秒'],['acute','短期训练负荷',1,'']]){
    if(!Number.isFinite(current[key]))continue;
    const prior=history.map(m=>m[key]).filter(Number.isFinite);
    let line=label+' '+(current[key]/scale).toFixed(1)+unit;
    if(prior.length){
      const mean=prior.reduce((a,b)=>a+b,0)/prior.length/scale;
      line+='，此前有记录的 '+prior.length+' 天平均 '+mean.toFixed(1)+unit;
    }
    lines.push(line+'。');
  }
  if(!lines.length && Number.isFinite(current.steps))lines.push('当天已记录 '+current.steps+' 步。');
  return lines.join('\n');
}

// 只从本账号已有记录生成，不接收外部正文，不改采集时间。
async function backfillReports(db,owner,dates){
  const now=Date.now(),today=isoDay(now+28800000);
  if(!Array.isArray(dates)||!dates.length||dates.length>31||
     dates.some(d=>!validDay(d)||d>=today))return reply({error:'dates'},400);
  const wanted=new Set(dates.sort());
  const first=Date.parse(dates[0]),last=dates.at(-1),windowMs=6*86400000;
  if(Date.parse(last)-first>30*86400000)return reply({error:'range'},400);
  const {results}=await db.prepare('SELECT day,metrics FROM health_days WHERE account=? AND day BETWEEN ? AND ? ORDER BY day')
    .bind(owner,isoDay(first-windowMs),last).all();
  const rows=results.map(r=>({...r,values:JSON.parse(r.metrics)}));
  const updates=[];
  for(const r of rows){
    if(!wanted.has(r.day)||Object.hasOwn(r.values,'report')||Object.hasOwn(r.values,'reportedAt'))continue;
    const since=isoDay(Date.parse(r.day)-windowMs);
    const history=rows.filter(p=>p.day>=since&&p.day<r.day).map(p=>p.values);
    const report=historicalReport(r.values,history);
    if(!report)continue;
    updates.push(db.prepare(`UPDATE health_days SET metrics=json_set(metrics,'$.report',?,'$.reportedAt',?)
      WHERE account=? AND day=? AND metrics=? AND json_type(metrics,'$.report') IS NULL`)
      .bind(report,now,owner,r.day,r.metrics));
  }
  const written=updates.length?await db.batch(updates):[];
  return reply({filled:written.reduce((n,s)=>n+s.meta.changes,0)});
}

// 仅在服务端保存专用令牌。绑定站点密钥和原账户，独立于学习备份。
export async function collectGarmin(req,env,user){
  if(!user)return reply({error:'signin'},401);
  if(req.method!=='POST'||req.headers.get('X-Garmin-Request')!=='1'||
    req.headers.get('Origin')!==new URL(req.url).origin||
    req.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'origin'},403);
  const db=env.DB;
  const owners=await ownersFor(env);
  if(owners.results.length!==1||owners.results[0].account!==user)return reply({error:'account'},403);
  if(+req.headers.get('Content-Length')>1024)return reply({error:'size'},413);
  const {action,token}=await req.json();
  if(action==='remove'){
    await db.prepare("UPDATE health_dispatch SET sealed='',run_id='' WHERE account=?").bind(user).run();
    return reply({removed:true});
  }
  if(!['start','status'].includes(action))return reply({error:'action'},400);
  if(token!==undefined&&(action!=='start'||typeof token!=='string'||!/^github_pat_[a-zA-Z0-9_]{40,250}$/.test(token)))
    return reply({error:'token'},400);
  const row=await db.prepare('SELECT * FROM health_dispatch WHERE account=?').bind(user).first();
  if(!token&&!row?.sealed)return reply({error:'setup'},409);
  const pat=token||await openSecret(env.GARMIN_CONFIG_KEY,user,row.sealed.startsWith('v1:')?row.sealed:'v1:'+row.sealed);
  const dispatch=action==='start',now=Date.now();
  if(dispatch){
    const lock=await db.prepare(`INSERT INTO health_dispatch(account,started) VALUES(?,?)
      ON CONFLICT(account) DO UPDATE SET started=excluded.started,run_id=''
      WHERE health_dispatch.started<=?`).bind(user,now,now-60000).run();
    if(!lock.meta.changes)return reply({error:'busy'},429);
  }else if(!row.run_id||row.started<now-900000)return reply({state:'unknown'});
  const path=dispatch?'workflows/garmin.yml/dispatches':'runs/'+row.run_id;
  const res=await fetch('https://api.github.com/repos/'+repo(env)+'/actions/'+path,{
    method:dispatch?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+pat,Accept:'application/vnd.github+json','User-Agent':'StudyTracker',
      'X-GitHub-Api-Version':'2026-03-10','Content-Type':'application/json'},
    body:dispatch?JSON.stringify({ref:'main'}):undefined
  });
  if(!res.ok){
    if(dispatch&&[401,403,404].includes(res.status)){
      await db.prepare('UPDATE health_dispatch SET started=0 WHERE account=? AND started=?').bind(user,now).run();
      return reply({error:'token'},403);
    }
    return reply({error:'github'},502);
  }
  const result=res.status===204?{}:await res.json();
  if(!dispatch)return reply({state:result.status==='completed'?(result.conclusion==='success'?'success':'failed'):'pending'});
  const sealed=token?await sealSecret(env.GARMIN_CONFIG_KEY,user,pat):row.sealed;
  const run=Number.isSafeInteger(result.workflow_run_id)?String(result.workflow_run_id):'';
  await db.prepare('UPDATE health_dispatch SET sealed=?,run_id=? WHERE account=? AND started=?')
    .bind(sealed,run,user,now).run();
  return reply({state:run?'pending':'unknown'},202);
}

export async function health(req,env,user){
  const {DB:db,HEALTH_WRITER:key}=env;
  const writer=key && await timingSafeEqualStr(req.headers.get('X-Health-Key'),key);
  if(req.method==='GET' && user && !writer){
    const params=new URL(req.url).searchParams;
    const year=params.get('year');
    if(year!==null){
      // 年度/自定义范围健康历史：按账号隔离、稳定游标分页，不删除旧记录、不重复累计。
      if(!/^\d{4}$/.test(year))return reply({error:'date'},400);
      const from=year+'-01-01',to=year+'-12-31';
      const cursor=params.get('cursor')||'';
      if(cursor&&!/^\d{4}-\d{2}-\d{2}$/.test(cursor))return reply({error:'date'},400);
      const limit=Math.min(400,Math.max(1,Number(params.get('limit'))||400));
      const cov=await db.prepare('SELECT COUNT(*) AS n,MIN(day) AS first,MAX(day) AS last FROM health_days WHERE account=? AND day BETWEEN ? AND ?').bind(user,from,to).first();
      const rows=await db.prepare('SELECT day,collected,metrics FROM health_days WHERE account=? AND day BETWEEN ? AND ? AND day>? ORDER BY day LIMIT ?').bind(user,from,to,cursor,limit).all();
      const list=rows.results.map(r=>({day:r.day,collected:r.collected,...JSON.parse(r.metrics)}));
      return reply({year,from,to,total:Number(cov&&cov.n)||0,firstDay:cov&&cov.first||null,lastDay:cov&&cov.last||null,count:list.length,nextCursor:list.length===limit?list.at(-1).day:null,rows:list});
    }
    const before=params.get('before')||'9999-12-31';
    if(!/^\d{4}-\d{2}-\d{2}$/.test(before))return reply({error:'date'},400);
    const rows=await db.prepare('SELECT day,collected,metrics FROM health_days WHERE account=? AND day<? ORDER BY day DESC LIMIT 90').bind(user,before).all();
    const response=reply(rows.results.map(r=>({day:r.day,collected:r.collected,...JSON.parse(r.metrics)})));
    const auth=await db.prepare('SELECT failure FROM garmin_session WHERE account=?').bind(user).first();
    response.headers.set('X-Garmin-Repo',repo(env));
    if(auth?.failure)response.headers.set('X-Garmin-Auth-Failed',String(auth.failure));
    return response;
  }
  if(!writer)return reply({error:'denied'},403);
  const owners=await ownersFor(env);
  if(owners.results.length!==1)return reply({error:'account'},409);
  const owner=owners.results[0].account;
  // 密文只允许后台采集器读写。浏览器只接收失败时间。
  if(new URL(req.url).searchParams.has('session')){
    if(req.method==='GET'){
      const saved=await db.prepare('SELECT sealed FROM garmin_session WHERE account=?').bind(owner).first();
      return reply({sealed:saved?.sealed||''});
    }
    if(req.method!=='POST'||!req.headers.get('Content-Type')?.startsWith('application/json')||
       Number(req.headers.get('Content-Length'))>32768)return reply({error:'request'},400);
    const {sealed,failure}=await req.json();
    if(failure===true){
      await db.prepare('INSERT INTO garmin_session(account,failure) VALUES(?,?) ON CONFLICT(account) DO UPDATE SET failure=excluded.failure')
        .bind(owner,Date.now()).run();
    }else if(typeof sealed==='string'&&/^[A-Za-z0-9_=-]{100,32000}$/.test(sealed)){
      await db.prepare('INSERT INTO garmin_session(account,sealed) VALUES(?,?) ON CONFLICT(account) DO UPDATE SET sealed=excluded.sealed,failure=0')
        .bind(owner,sealed).run();
    }else return reply({error:'format'},400);
    return reply({saved:true});
  }
  if(req.method==='GET'){
    const rows=await db.prepare('SELECT day,collected,metrics FROM health_days WHERE account=? ORDER BY day DESC LIMIT 90').bind(owner).all();
    return reply(await Promise.all(rows.results.map(async r=>{
      const metrics=JSON.parse(r.metrics);
      const result={day:r.day,collected:r.collected,fields:Object.keys(metrics)};
      if(metrics.report){
        const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(metrics.report));
        result.reportHash=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
      }
      return result;
    })));
  }
  if(req.method!=='POST'||!req.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'request'},400);
  const raw=await req.text();
  if(raw.length>90000)return reply({error:'size'},413);
  const rows=JSON.parse(raw);
  if(rows && Object.hasOwn(rows,'backfill') && Object.keys(rows).length===1)
    return backfillReports(db,owner,rows.backfill);
  const bad=()=>reply({error:'format'},400);
  if(!Array.isArray(rows)||!rows.length||rows.length>31)return bad();
  const statements=[];
  for(const {day,collected,...fields} of rows){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day||
        !Number.isSafeInteger(collected)||collected<0||collected>Date.now()+600000||!Object.keys(fields).length)return bad();
    for(const [k,v] of Object.entries(fields)){
      if(k==='report'){
        if(typeof v!=='string'||!v.trim()||v.length>2000||/[\x00-\x09\x0b-\x1f]/.test(v)||
           new Date(collected+28800000).toISOString().slice(0,10)!==day)return bad();
        continue;
      }
      if(metricNames.has(k)?(!Number.isFinite(v)||v<0||v>1e7):(!Object.hasOwn(labels,k)||!labels[k].includes(v)))return bad();
    }
    if(fields.report)fields.reportedAt=collected;
    statements.push(db.prepare('INSERT INTO health_days(account,day,collected,metrics) VALUES(?,?,?,?) ON CONFLICT(account,day) DO UPDATE SET collected=excluded.collected,metrics=json_patch(health_days.metrics,excluded.metrics) WHERE excluded.collected>=health_days.collected').bind(owner,day,collected,JSON.stringify(fields)));
  }
  await db.batch(statements);
  return reply({accepted:rows.length});
}
