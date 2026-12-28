export function splitShare(text){
  const m=text.match(/https?:\/\/pan\.baidu\.com\/s\/[\w-]+(?:\?[^\s，。]*)?/i);
  if(!m)return {url:text};
  const url=new URL(m[0]),code=url.searchParams.get('pwd')||text.match(/提取码\s*[:：]?\s*([a-zA-Z0-9]{4})/)?.[1];
  url.searchParams.delete('pwd');
  return {url:url.href,...(/^[a-zA-Z0-9]{4}$/.test(code||'')?{shareCode:code}:{})};
}
export function diskUrl(path){return 'https://pan.baidu.com/disk/main#/index?category=all&path='+encodeURIComponent(path||'/');}
