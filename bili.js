import { biliPagesFromData } from './web/js/core/catalog.js';
import { reply } from './server/http.js';
export async function bili(request,url){
  if(request.method!=='GET')return reply({error:'method'},405);
  if((request.headers.has('Origin')&&request.headers.get('Origin')!==url.origin)||
    ['cross-site','same-site'].includes(request.headers.get('Sec-Fetch-Site')))return reply({error:'origin'},403);
  const id=url.searchParams.get('id');
  if(!/^(BV[0-9A-Za-z]{10}|av\d{1,18})$/.test(id))return reply({error:'id'},400);
  try{
    const query=id.startsWith('BV')?'bvid='+id:'aid='+id.slice(2);
    const upstream=await fetch('https://api.bilibili.com/x/web-interface/view?'+query,{
      redirect:'error',signal:AbortSignal.timeout(9000),headers:{'User-Agent':'Mozilla/5.0 StudyTracker'}
    });
    const data=upstream.ok && biliPagesFromData(await upstream.json(),id);
    if(data){
      const response=reply(data);
      response.headers.set('Cache-Control','private, max-age=300');
      return response;
    }
  }catch{/* 不转发上游错误正文 */}
  return reply({error:'catalog'},502);
}
