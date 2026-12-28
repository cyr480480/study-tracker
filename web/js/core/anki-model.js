/* Anki 历史未归属统计：旧快照中名为「未归属牌组」的牌组不再作为普通牌组显示。
   对已删除卡片/牌组的历史 revlog 保留独立历史统计，不猜测归属、不删除作答与用时。 */
export const UNASSIGNED_NAME='未归属牌组';
function sum(list){return (list||[]).reduce((n,x)=>n+(Number(x)||0),0);}
// 新版快照使用稳定字段 history/kind 标识历史作答；旧版快照无该字段时，
// 仅当路径恰为占位名且没有稳定牌组 ID 才按历史处理，避免误伤真实同名牌组。
function isUnassigned(deck){
  if(!deck||typeof deck!=='object')return false;
  if(deck.history===true||deck.kind==='history'||deck.historyReason)return true;
  if(deck.deckId!=null||deck.id!=null)return false;
  const path=Array.isArray(deck.path)?deck.path:[];
  return path.length===1&&path[0]===UNASSIGNED_NAME;
}
function combineHistory(decks){
  const dayMap=new Map(),ratings=[0,0,0,0],counts=[0,0,0,0,0,0];
  for(const d of decks){
    for(let i=0;i<6;i++)counts[i]+=Number(d.counts?.[i])||0;
    for(const row of Array.isArray(d.days)?d.days:[]){
      if(!Array.isArray(row)||row.length<7)continue;
      const day=row[0];const values=row.slice(3).map(Number);
      const cur=dayMap.get(day)||{day,answers:0,time:0,ratings:[0,0,0,0]};
      values.forEach((v,i)=>{cur.ratings[i]+=v||0;ratings[i]+=v||0;});
      cur.answers+=sum(values);cur.time+=Number(row[2])||0;
      dayMap.set(day,cur);
    }
  }
  const days=[...dayMap.values()].sort((a,b)=>a.day.localeCompare(b.day));
  return {
    found:decks.length>0,answers:sum(days.map(d=>d.answers)),time:sum(days.map(d=>d.time)),
    ratings,days,counts,cards:sum(counts),dateRange:days.length?[days[0].day,days.at(-1).day]:null,
    answerDays:days.filter(d=>d.answers>0).length,
    reason:'部分历史作答对应的卡片或牌组已不存在（已删除卡片、已删除牌组、卡片移动或手动调度等导致无法可靠还原原牌组）；不猜测归属。',
    legacyNameOnly:decks.some(d=>!d.history&&d.kind!=='history'&&!d.historyReason&&Array.isArray(d.path)&&d.path.length===1&&d.path[0]===UNASSIGNED_NAME)
  };
}
export function parseAnkiSnapshot(data){
  const all=Array.isArray(data?.decks)?data.decks:[];
  const historyDecks=all.filter(isUnassigned),decks=all.filter(d=>!isUnassigned(d));
  return {decks,unassigned:combineHistory(historyDecks),sourceDecks:all.length};
}
export function conservation(data){
  const parsed=parseAnkiSnapshot(data);
  const all=(data?.decks||[]);
  let totalAnswers=0,totalTime=0,totalCards=0;
  for(const d of all){
    totalCards+=sum(d.counts);
    for(const row of d.days||[]){if(Array.isArray(row)&&row.length>=7){totalTime+=Number(row[2])||0;totalAnswers+=sum(row.slice(3));}}
  }
  let deckAnswers=0,deckTime=0;
  for(const d of parsed.decks){
    for(const row of d.days||[]){if(Array.isArray(row)&&row.length>=7){deckTime+=Number(row[2])||0;deckAnswers+=sum(row.slice(3));}}
  }
  const history=parsed.unassigned;
  return {
    totalAnswers,totalTime,totalCards,deckAnswers,deckTime,historyAnswers:history.answers,historyTime:history.time,historyCards:history.cards,
    answersOk:deckAnswers+history.answers===totalAnswers,
    timeOk:deckTime+history.time===totalTime,
    cardsOk:parsed.decks.reduce((n,d)=>n+sum(d.counts),0)+history.cards===totalCards
  };
}
