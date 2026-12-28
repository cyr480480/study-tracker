const aliases={高数:'math',数学:'math',英语:'english',政治:'politics',算法:'algo',阅读:'reading',计算机:'408'};
export function quickCapture(input){
  const text=input.trim(),m=text.match(/^(\+|t|log|m)\s+(.+)$/i);
  if(!m)return null;
  const op=m[1].toLowerCase(),raw=m[2].trim();
  if(op==='m'){
    const tags=Array.from(raw.matchAll(/(?:^|\s)#(\S+)/g),x=>x[1]).slice(0,20),title=raw.replace(/(?:^|\s)#\S+/g,'').trim();
    return title?{op,title,tags,preview:'添加错题 · '+title+' '+tags.join(' ')}:null;
  }
  const subject=label=>aliases[label]||(['english','math','politics','408','java','algo','reading','anki'].includes(label.toLowerCase())?label.toLowerCase():'');
  if(op==='+'){
    const tag=raw.match(/\s+@(\S+)$/),sub=subject(tag?.[1]||'');
    const title=sub?raw.slice(0,tag.index):raw;
    return {op,title,subject:sub,preview:'今日任务 · '+title+' '+sub};
  }
  const time=raw.match(/^(\d+|flow)(?:\s+(.+))?$/);
  if(!time)return null;
  const flow=time[1]==='flow',minutes=flow?180:Number(time[1]),label=time[2]||'';
  if(op==='log'?(flow||minutes<1||minutes>1440):(minutes<5||minutes>180))return null;
  return {op,minutes,flow,label,subject:subject(label),preview:(op==='log'?'累加时长':'开始专注')+' · '+(flow?'正计时':minutes+' 分钟')+' '+label};
}
