/* 微信读书笔记导出：Front Matter、章节、划线/想法去重、缓存截断说明、Obsidian 手写尾段保护。 */
import { download } from './backup.js';
import { toast } from '../core/util.js';
import { obs, rt } from './obsidian/state.js';
import { sanitizeBookFileName, buildWereadMarkdown, writeMarkedNote } from '../core/weread-export.js';
export { sanitizeBookFileName, buildWereadMarkdown };
export function exportWereadMarkdown(book,options={}){
  if(!book||!book.notes){toast('请先打开书籍并读取笔记后再导出','err');return null;}
  const out=buildWereadMarkdown(book,options);
  if(!out.bookmarks&&!out.reviews&&!options.includeEmpty){toast('当前筛选下没有可导出的划线或想法','err');return null;}
  download(out.filename,out.text,'text/markdown');
  toast(`已导出 ${out.bookmarks} 条划线、${out.reviews} 条想法`,'ok');
  return out;
}
export async function saveWereadToObsidian(book,options={}){
  if(!book||!book.notes){toast('请先打开书籍并读取笔记后再导出','err');return false;}
  if(!rt.handle){toast('请先在「Obsidian 同步」页连接仓库文件夹','err');return false;}
  try{
    if(rt.perm!=='granted'){
      const p=await rt.handle.requestPermission({mode:'readwrite'});
      rt.perm=p;if(p!=='granted'){toast('未获得 Obsidian 仓库写入权限','err');return false;}
    }
    const out=buildWereadMarkdown(book,options);
    const root=String(obs.folder||'学习打卡');
    let base=await rt.handle.getDirectoryHandle(root,{create:true});
    base=await base.getDirectoryHandle('微信读书',{create:true});
    const fh=await base.getFileHandle(out.filename,{create:true});
    if(!await writeMarkedNote(fh,out.text,options.confirmReplace,toast))return false;
    toast('已写入 Obsidian：'+root+'/微信读书/'+out.filename,'ok');
    return true;
  }catch(e){toast('写入 Obsidian 失败：'+(e.message||e.name),'err');return false;}
}
