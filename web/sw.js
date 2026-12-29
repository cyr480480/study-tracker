const version='__BUILD_ID__', prefix='study-shell-', name=prefix+version;
const manifest='/sw-manifest.json', shell='/app-shell.html';
let paths;
async function install(){
  const response=await fetch(manifest,{cache:'no-store'});
  const data=await response.clone().json();
  if(data.buildId!==version)throw Error('Build changed');
  const cache=await caches.open(name);
  paths=new Set(data.files);
  const core=data.core||data.files.filter(p=>p.endsWith('.css')&&!p.includes('/katex/')||p.startsWith('/js/')&&!p.includes('/chunk-')||/\/main-.*\.js$/.test(p));
  await cache.addAll([shell,...core]);
  await Promise.allSettled(data.files.filter(p=>!core.includes(p)&&p!==shell&&!p.includes('/katex/')&&!p.endsWith('.wasm')).map(p=>cache.add(p)));
  await cache.put(manifest,response);
  await self.skipWaiting();
}
self.addEventListener('install',e=>e.waitUntil(install()));
async function clear(all){
  for(const key of await caches.keys())if(key.startsWith(prefix)&&(all||key!==name))await caches.delete(key);
}
self.addEventListener('activate',e=>e.waitUntil(clear(false).then(()=>self.clients.claim())));
self.addEventListener('message',e=>{
  if(e.data?.type==='CLEAR_SHELL_CACHE')e.waitUntil(clear(true).then(()=>e.data.logout?null:install()));
});
async function navigate(request){
  let res;
  try{
    res=await fetch(request,{signal:AbortSignal.timeout(5000)});
    if(res.status<500)return res;
  }catch{/* 离线时继续使用本地数据 */}
  return await (await caches.open(name)).match(shell)||res||Response.error();
}
async function asset(event,path){
  const cache=await caches.open(name);
  if(!paths){
    const data=await cache.match(manifest);
    if(!data)return fetch(event.request);
    paths=new Set((await data.json()).files);
  }
  if(!paths.has(path))return fetch(event.request);
  const cached=await cache.match(path);
  const update=fetch(event.request).then(async res=>{
    if(res.ok&&!res.redirected&&!res.headers.get('Content-Type')?.includes('text/html'))await cache.put(path,res.clone());
    return res;
  });
  if(cached){event.waitUntil(update.catch(()=>{}));return cached;}
  return update;
}
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(url.origin!==self.location.origin||request.method!=='GET'||url.pathname.startsWith('/api/'))return;
  if(request.mode==='navigate'){
    if(['/','/index.html'].includes(url.pathname))event.respondWith(navigate(request));
  }else if(!url.search)event.respondWith(asset(event,url.pathname));
});
