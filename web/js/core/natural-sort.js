const collate=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
function numeric(name){
  return name.replace(/[〇零一二三四五六七八九十百千两]+(?=[讲章节课部集篇])/g,s=>{
    let n=0,d=0;
    for(const c of s){
      const unit=({十:10,百:100,千:1000})[c];
      if(unit){n+=(d||1)*unit;d=0;}
      else d=d*10+'零一二三四五六七八九'.indexOf(c==='〇'?'零':c==='两'?'二':c);
    }
    return String(n+d);
  });
}
export function naturalSort(a,b){return collate.compare(numeric(a),numeric(b));}
export function appendFiles(course,files,makeId){
  const seen=new Set(course.episodes.flatMap(e=>[e.baiduFsId,e.baiduPath]).filter(Boolean));
  const before=course.episodes.length;
  for(const f of files){
    if(seen.has(f.fsId)||seen.has(f.path))continue;
    const title=f.path.slice(course.baiduDir==='/'?1:course.baiduDir.length+1).replace(/\.[^.]+$/,'').split('/').join(' · ');
    course.episodes.push({id:makeId(),title:title.slice(0,200),done:false,note:'',url:'',baiduFsId:f.fsId,baiduPath:f.path,fileSize:f.size,...(f.durationSec?{durationSec:f.durationSec}:{})});
    seen.add(f.fsId);seen.add(f.path);
  }
  return course.episodes.length-before;
}
