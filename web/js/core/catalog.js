const seconds=n=>Number.isInteger(n)&&n>0&&n<=86400?n:0;
export function biliPagesFromData(result, expected) {
  var d = result && result.code === 0 ? result.data : result;
  if (!d || !/^BV[A-Za-z0-9]{10}$/.test(d.bvid) || !Array.isArray(d.pages) || !d.pages.length) return null;
  if (expected && expected !== d.bvid && expected !== 'av' + d.aid) return null;
  var seen = new Set();
  var pages = [];
  const sections=d.pages.length===1&&d.ugc_season?.sections;
  const season=Array.isArray(sections)&&sections.length;
  if(season){
    for(const section of sections){
      if(!Array.isArray(section?.episodes))return null;
      for(const ep of section.episodes){
        if(!/^BV[A-Za-z0-9]{10}$/.test(ep?.bvid)||typeof ep.title!=='string'||!ep.title.trim())return null;
        pages.push({page:pages.length+1,title:(sections.length>1&&section.title?section.title+' · ':'')+ep.title.trim(),
          url:'https://www.bilibili.com/video/'+ep.bvid,durationSec:seconds(ep.arc?.duration??ep.page?.duration)});
      }
    }
    if(!pages.length)return null;
  }else for (var i = 0; i < d.pages.length; i++) {
    var p = d.pages[i];
    if (!p || !Number.isSafeInteger(p.page) || p.page < 1 || seen.has(p.page)) return null;
    var title = p.part || p.title;
    if (typeof title !== 'string' || !title.trim()) return null;
    seen.add(p.page);
    pages.push({
      page:p.page,durationSec:seconds(p.durationSec??p.duration),title: 'P' + p.page + ' ' + title.trim(),
      url: 'https://www.bilibili.com/video/' + d.bvid + '?p=' + p.page
    });
  }
  return { bvid: d.bvid, title: String(d.title || ''), kind:season?'season':'pages',totalDurationSec:pages.reduce((n,p)=>n+p.durationSec,0),pages };
}

