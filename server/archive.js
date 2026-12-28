import { reply } from './http.js';
import { validateData } from '../web/js/core/validate.js';

const validYear=year=>typeof year==='string'&&/^\d{4}$/.test(year)&&Number(year)>0&&Number(year)<new Date(Date.now()+28800000).getUTCFullYear();
async function pack(value){
  return new Response(new Response(JSON.stringify(value)).body.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
}
async function unpack(bytes){
  return new Response(new Response(new Uint8Array(bytes)).body.pipeThrough(new DecompressionStream('gzip'))).json();
}
export function summaryOf(year,data){
  if(!validYear(year)||!data?.days||Array.isArray(data.days)||!Array.isArray(data.archivedCourses)||
    !Array.isArray(data.tasks)||!Array.isArray(data.examLogs)||Object.keys(data).length!==4)throw Error('archive_format');
  const belongs=date=>date?.startsWith(year+'-');
  if(!Object.keys(data.days).every(belongs)||![...data.examLogs,...data.tasks].every(x=>belongs(x.date))||
     !data.archivedCourses.every(c=>c.archived&&belongs(c.completedAt)))throw Error('archive_year');
  validateData({schema:2,courses:data.archivedCourses,days:data.days,examLogs:data.examLogs,tasks:data.tasks,resources:[],algo:{problems:[]}});
  const summary={minutes:0,activeDays:0,episodes:0,problems:0};
  for(const d of Object.values(data.days)){
    if(d.minutes>0)summary.minutes+=d.minutes;
    if(d.minutes>0||d.episodes?.length||d.problems?.length)summary.activeDays++;
    if(d.episodes)summary.episodes+=d.episodes.length;
    if(d.problems)summary.problems+=d.problems.length;
  }
  return summary;
}
function freeze(state,year){
  const data={days:{},examLogs:[],tasks:[],archivedCourses:[]};
  for(const [date,d] of Object.entries(state.days)){
    if(date.startsWith(year+'-')){data.days[date]=d;delete state.days[date];}
  }
  for(const key of ['examLogs','tasks','courses']){
    if(!state[key])continue;
    state[key]=state[key].filter(item=>{
      const date=key==='courses'?(item.archived?item.completedAt:null):item.date;
      if(!date?.startsWith(year+'-'))return true;
      data[key==='courses'?'archivedCourses':key].push(item);
      return false;
    });
  }
  return data;
}
export async function archive(request,db,user,url){
  if(request.headers.get('X-Study-Account')!==encodeURIComponent(user)||
    (request.headers.has('Origin')&&request.headers.get('Origin')!==url.origin)||
    request.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'account'},403);
  if(request.method==='GET'){
    const year=url.searchParams.get('year');
    if(year===null){
      const list=await db.prepare('SELECT year,summary,updated_at FROM study_archives WHERE account=? ORDER BY year').bind(user).all();
      return reply(list.results.map(r=>({...r,summary:JSON.parse(r.summary)})));
    }
    if(!validYear(year))return reply({error:'year'},400);
    const row=await db.prepare('SELECT payload FROM study_archives WHERE account=? AND year=?').bind(user,year).first();
    return row?reply(await unpack(row.payload)):reply({error:'missing'},404);
  }
  if(request.method!=='POST')return reply({error:'method'},405);
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'type'},415);
  const {year,expectedRevision}=await request.json().catch(()=>null)||{};
  const action=url.searchParams.get('action');
  if(!validYear(year)||!Number.isSafeInteger(expectedRevision)||!['unarchive',null].includes(action))return reply({error:'year'},400);
  const row=await db.prepare('SELECT payload,revision FROM study_records WHERE account=?').bind(user).first();
  if(!row||row.revision!==expectedRevision)return reply({error:'stale'},409);
  const state=await unpack(row.payload);
  const now=Date.now();
  const guard='EXISTS(SELECT 1 FROM study_records WHERE account=? AND revision=?)';
  state.archivedYears??={};
  let change;
  if(action){
    const cold=await db.prepare('SELECT payload FROM study_archives WHERE account=? AND year=?').bind(user,year).first();
    if(!cold||!state.archivedYears[year])return reply({error:'missing'},404);
    const data=await unpack(cold.payload);
    Object.assign(state.days,data.days);
    for(const k of ['examLogs','tasks'])state[k]=[...(state[k]||[]),...data[k]];
    state.courses.push(...data.archivedCourses);
    delete state.archivedYears[year];
    change=db.prepare('DELETE FROM study_archives WHERE account=? AND year=? AND '+guard).bind(user,year,user,expectedRevision);
  }else{
    if(state.archivedYears[year])return reply({error:'frozen'},409);
    const data=freeze(state,year);
    if(!Object.values(data).some(v=>Object.keys(v).length))return reply({error:'empty'},400);
    const summary=summaryOf(year,data);
    const cold=await pack(data);
    if(cold.byteLength>1800000)return reply({error:'size'},413);
    state.archivedYears[year]=summary;
    change=db.prepare('INSERT INTO study_archives(account,year,payload,summary,updated_at) SELECT ?,?,?,?,? WHERE '+guard)
      .bind(user,year,cold,JSON.stringify(summary),now,user,expectedRevision);
  }
  state.updatedAt=now;
  try{validateData(state);}catch{return reply({error:'conflict'},409);}
  const hot=await pack(state);
  if(hot.byteLength>1800000||new TextEncoder().encode(JSON.stringify(state)).length>12*1024*1024)return reply({error:'size'},413);
  const results=await db.batch([
    db.prepare('INSERT OR IGNORE INTO study_history SELECT account,revision,payload,updated_at FROM study_records WHERE account=? AND revision=?').bind(user,expectedRevision),
    change,
    db.prepare('UPDATE study_records SET revision=revision+1,payload=?,updated_at=? WHERE account=? AND revision=?').bind(hot,now,user,expectedRevision),
    db.prepare('DELETE FROM study_history WHERE account=? AND revision<=?').bind(user,expectedRevision-30)
  ]);
  return results[2].meta.changes?reply({revision:expectedRevision+1,archivedYears:state.archivedYears}):reply({error:'stale'},409);
}
