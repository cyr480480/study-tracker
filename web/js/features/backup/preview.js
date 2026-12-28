import { validateBackupEntryPath, inspectZipCentralDirectory, sha256Hex } from '../../core/backup/full.js';
import { loadFflate, dec, wereadFromFiles, collectWereadNoteFiles } from './codec.js';
import { unpackVolumes } from '../../core/backup/volumes.js';
import { readArchives } from './export.js';

const validateZipEntryPath=validateBackupEntryPath;
async function parseAndVerifyBackup(bytes,maxBytes=80_000_000){
  if(!(bytes instanceof Uint8Array)||bytes.length>maxBytes)throw new Error('备份文件过大或不是有效 ZIP');
  // 解压前先检查中央目录，受限条目数/大小/压缩比/重复路径，避免解压炸弹先占用内存。
  const cd=inspectZipCentralDirectory(bytes,{maxEntries:1200,maxTotal:maxBytes,maxFile:8_000_000});
  const fflate=await loadFflate();
  let raw;
  try{raw=fflate.unzipSync(bytes);}
  catch(e){throw new Error(e.message||'ZIP 文件损坏');}
  const names=Object.keys(raw);
  if(names.length!==cd.entries)throw new Error('ZIP 条目数量与目录不一致');
  let total=0;for(const n of names){if(!validateBackupEntryPath(n))throw new Error('备份包含非法路径');total+=raw[n].length;if(total>maxBytes)throw new Error('解压后备份过大');}
  if(!names.includes('manifest.json')||!names.includes('checksums.json'))throw new Error('缺少 manifest.json 或 checksums.json');
  let manifest,checks;
  try{manifest=JSON.parse(dec.decode(raw['manifest.json']));checks=JSON.parse(dec.decode(raw['checksums.json']));}catch{throw new Error('备份清单格式损坏');}
  if(manifest?.format!=='study-tracker-full-backup'||manifest.version!==1)throw new Error('不支持的备份版本');
  if(checks?.algorithm!=='SHA-256'||!checks.files||typeof checks.files!=='object')throw new Error('缺少 SHA-256 校验信息');
  const files=Object.create(null);
  for(const [path,info] of Object.entries(checks.files)){
    if(!validateBackupEntryPath(path)||!raw[path])throw new Error('备份缺少文件：'+path);
    const hash=await sha256Hex(raw[path]);
    if(hash!==info.sha256)throw new Error('文件校验失败：'+path);
    if(raw[path].length!==info.bytes)throw new Error('文件大小不符：'+path);
    if(!path.endsWith('.webp'))files[path]=dec.decode(raw[path]);
  }
  for(const name of names)if(name!=='manifest.json'&&name!=='checksums.json'&&!checks.files[name])throw new Error('备份包含未登记文件：'+name);
  unpackVolumes(files,validateBackupEntryPath);
  function json(path,fallback){if(!(path in files))return fallback;try{return JSON.parse(files[path]);}catch{throw new Error('JSON 损坏：'+path);}}
  const localStudy=json('study/records.json',null);
  const read=(p,fallback)=>{if(!(p in files))return fallback;try{return JSON.parse(files[p]);}catch{throw new Error('JSON 损坏：'+p);}};
  const readFn=Object.assign((p,fb)=>read(p,fb),{names:Object.keys(files)});
  const weread=wereadFromFiles(readFn);
  const wrNotes=collectWereadNoteFiles(readFn);
  weread.notes=wrNotes.notes;weread.chunks=wrNotes.chunks;
  const reviewFile=json('review/fsrs.json',{settings:null,cards:[]});
  const review={settings:reviewFile&&reviewFile.settings!==undefined?reviewFile.settings:null,cards:Array.isArray(reviewFile?.cards)?reviewFile.cards:[]};
  const plannerFile=json('planner/study-plan.json',{done:{},order:{},locks:[]});
  const planner={done:plannerFile?.done&&typeof plannerFile.done==='object'?plannerFile.done:{},order:plannerFile?.order&&typeof plannerFile.order==='object'?plannerFile.order:{},locks:Array.isArray(plannerFile?.locks)?plannerFile.locks:[]};
  const settingsFile=json('settings/settings.json',{settings:{}});
  const settings=settingsFile&&typeof settingsFile.settings==='object'&&!Array.isArray(settingsFile.settings)?settingsFile.settings:{};
  const courses=json('courses/courses.json',[]);
  const examPlan=json('exam-plan/exam-logs.json',[]);
  const focus=json('focus/focus-sessions.json',[]);
  const algoFile=json('algo/problems.json',{problems:[],history:[]});
  const algo={problems:Array.isArray(algoFile?.problems)?algoFile.problems:[],history:Array.isArray(algoFile?.history)?algoFile.history:[]};
  const mistakesFile=json('mistakes/mistakes.json',{items:[]});
  const parsed={manifest,checks,files,
    study:localStudy?.local||json('study/cloud.json',null),
    attachments:json('attachments/index.json',[]).map(item=>{
      const path='attachments/'+item.id+'.webp';
      if(!/^att_[a-f0-9]{64}$/.test(item.id)||checks.files[path]?.sha256!==item.sha256||item.id!=='att_'+item.sha256)throw Error('附件校验失败');
      const bytes=raw[path];let text='';
      for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));
      return {...item,data:btoa(text)};
    }),
    archives:readArchives(files,json),
    cloudStudy:json('study/cloud.json',null),history:json('study/history.json',[]),
    health:json('health/health-days.json',[]),anki:json('anki/stats.json',null),
    weread,
    courses:Array.isArray(courses)?courses:[],
    examPlan:Array.isArray(examPlan)?examPlan:[],
    focus:Array.isArray(focus)?focus:[],
    algo,
    mistakes:{items:Array.isArray(mistakesFile?.items)?mistakesFile.items.filter(x=>x&&x.sourceType!=='algo'):[]},
    review,planner,settings
  };
  const statusOf=(count,exists=true)=>!exists?'missing':(count?'complete':'empty');
  const legacyMeta={
    format:'study-tracker-module-status',version:0,legacyFallback:true,
    complete:false,
    cloudAvailable:!!parsed.cloudStudy,
    modules:{
      study:{status:parsed.study?'legacy':'missing',count:1,source:'local'},
      history:{status:(parsed.history||[]).length?'legacy':'empty',count:(parsed.history||[]).length,source:'cloud'},
      health:{status:(parsed.health||[]).length?'legacy':'empty',count:(parsed.health||[]).length,source:'cloud'},
      anki:{status:parsed.anki?'legacy':'empty',count:parsed.anki?1:0,source:'cloud'},
      weread:{status:parsed.weread?.connected?'legacy':'empty',count:(parsed.weread?.progress||[]).length+(parsed.weread?.notes||[]).length+(parsed.weread?.chunks||[]).length,source:'cloud',restorable:true},
      courses:{status:statusOf(parsed.courses.length),count:parsed.courses.length,source:'local'},
      examPlan:{status:statusOf(parsed.examPlan.length),count:parsed.examPlan.length,source:'local'},
      focus:{status:statusOf(parsed.focus.length),count:parsed.focus.length,source:'local'},
      algo:{status:statusOf(parsed.algo.problems.length+parsed.algo.history.length),count:parsed.algo.problems.length+parsed.algo.history.length,source:'local'},
      mistakes:{status:statusOf(parsed.mistakes.items.length),count:parsed.mistakes.items.length,source:'local'},
      review:{status:statusOf(parsed.review.cards.length),count:parsed.review.cards.length,source:'local'},
      planner:{status:statusOf(Object.keys(parsed.planner.done).length+Object.keys(parsed.planner.order).length+parsed.planner.locks.length),count:Object.keys(parsed.planner.done).length+Object.keys(parsed.planner.order).length+parsed.planner.locks.length,source:'local'},
      reports:{status:'complete',count:1,source:'local',restorable:false},
      settings:{status:statusOf(Object.keys(parsed.settings).length),count:Object.keys(parsed.settings).length,source:'local'}
    }
  };
  parsed.modulesMeta=json('modules.json',legacyMeta);
  parsed.legacyBackup=!('modules.json' in files);
  if(!parsed.legacyBackup){
    for(const [name,m] of Object.entries(parsed.modulesMeta.modules||{})){
      if(name==='reports'||m.status!=='complete')continue;
      if(!Number.isSafeInteger(m.count)||m.count<0||!/^[a-f0-9]{64}$/i.test(m.sha256||'')||(m.checksum&&m.sha256!==m.checksum))
        throw new Error('模块清单缺少有效的数量或摘要：'+name);
    }
  }
  return parsed;
}
const SLICE_KEYS=['courses','examPlan','focus','algo','mistakes','review','planner','settings'];
function moduleRows(parsed){
  const ms=parsed.modulesMeta?.modules||{};
  const fb=(_k,count)=>({status:count?'complete':'empty',count,source:'local'});
  const wrCount=(parsed.weread?.progress||[]).length+(parsed.weread?.notes||[]).length+(parsed.weread?.chunks||[]).length;
  const fallback={
    study:parsed.study?fb('study',1):{status:'missing',count:0},
    health:fb('health',(parsed.health||[]).length),
    anki:parsed.anki?fb('anki',1):{status:'empty',count:0},
    history:fb('history',(parsed.history||[]).length),
    weread:parsed.weread?.connected?{status:'complete',count:wrCount,source:'cloud',restorable:true}:{status:'empty',count:0,source:'cloud',restorable:true},
    courses:fb('courses',parsed.courses?.length||0),
    examPlan:fb('examPlan',parsed.examPlan?.length||0),
    focus:fb('focus',parsed.focus?.length||0),
    algo:fb('algo',(parsed.algo?.problems?.length||0)+(parsed.algo?.history?.length||0)),
    mistakes:fb('mistakes',parsed.mistakes?.items?.length||0),
    review:fb('review',parsed.review?.cards?.length||0),
    planner:fb('planner',Object.keys(parsed.planner?.done||{}).length+Object.keys(parsed.planner?.order||{}).length+(parsed.planner?.locks?.length||0)),
    settings:fb('settings',Object.keys(parsed.settings||{}).length)
  };
  return [
    ['study','学习记录与本地数据（整库）',ms.study||fallback.study,'study'],
    ...(parsed.attachments?.length?[['attachments','图片附件',ms.attachments,'attachments']]:[]),
    ...(Object.keys(parsed.archives||{}).length?[['archives','往年归档（需同时恢复学习记录）',ms.archives,'archives']]:[]),
    ['history','历史版本（只补充缺失旧版本）',ms.history||fallback.history,'history'],
    ['health','健康日报',ms.health||fallback.health,'health'],
    ['anki','Anki 统计快照',ms.anki||fallback.anki,'anki'],
    ['weread','微信读书缓存（不含 API Key）',ms.weread?{...ms.weread,restorable:true}:fallback.weread,'weread'],
    ['courses','课程与课时（子模块）',ms.courses||fallback.courses,'slice'],
    ['examPlan','考研计划/记录（子模块）',ms.examPlan||fallback.examPlan,'slice'],
    ['focus','专注记录（子模块）',ms.focus||fallback.focus,'slice'],
    ['algo','算法题库与练习（子模块）',ms.algo||fallback.algo,'slice'],
    ['mistakes','错题中心自定义错题（子模块）',ms.mistakes||fallback.mistakes,'slice'],
    ['review','FSRS 复习调度（子模块）',ms.review||fallback.review,'slice'],
    ['planner','学习计划状态（子模块）',ms.planner||fallback.planner,'slice'],
    ['settings','非敏感设置（子模块）',ms.settings||fallback.settings,'slice']
  ];
}
function moduleDetail(k,parsed){
  if(k==='study')return parsed.study?'可恢复':'缺失';
  if(k==='health')return `${(parsed.health||[]).length} 天`;
  if(k==='anki')return parsed.anki?'可用':'空';
  if(k==='archives')return Object.keys(parsed.archives||{}).join('、')+' 年';
  if(k==='history')return `${(parsed.history||[]).length} 个版本`;
  if(k==='weread'){const w=parsed.weread;return w?.connected?`进度 ${w.progress?.length||0} · 笔记 ${w.notes?.length||0} · 分块 ${w.chunks?.length||0}`:'无缓存';}
  if(k==='courses')return `${parsed.courses?.length||0} 门`;
  if(k==='examPlan')return `${parsed.examPlan?.length||0} 条`;
  if(k==='focus')return `${parsed.focus?.length||0} 条`;
  if(k==='algo')return `题 ${parsed.algo?.problems?.length||0} · 练习 ${parsed.algo?.history?.length||0}`;
  if(k==='mistakes')return `${parsed.mistakes?.items?.length||0} 道`;
  if(k==='review')return `${parsed.review?.cards?.length||0} 张卡片`;
  if(k==='planner')return `完成 ${Object.keys(parsed.planner?.done||{}).length} · 排序 ${Object.keys(parsed.planner?.order||{}).length} · 锁定 ${parsed.planner?.locks?.length||0}`;
  if(k==='settings')return `${Object.keys(parsed.settings||{}).length} 项`;
  return '';
}
function parseManualValue(raw){
  const t=String(raw??'').trim();
  if(t==='true')return true;
  if(t==='false')return false;
  if(t==='null')return null;
  if(/^-?\d+(\.\d+)?$/.test(t))return Number(t);
  if(/^[\[{"]/.test(t)){try{return JSON.parse(t);}catch{/* 非法 JSON 回落为文本 */}}
  return String(raw??'');
}

export { parseAndVerifyBackup, moduleRows, moduleDetail, SLICE_KEYS, parseManualValue, validateZipEntryPath };
