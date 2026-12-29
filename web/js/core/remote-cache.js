const entries=new Map();
const account=()=>document.documentElement.dataset.account;
let owner;
export function invalidate(channel=''){
  for(const url of entries.keys()){
    if(!channel||url.split('?')[0]==='/api/'+channel)entries.delete(url);
  }
}

// 共享同账号正在进行的请求。每个调用方拿到独立响应，保留采集状态头。
export async function remoteRead(url){
  if(!/^\/api\/(health|anki|weread)(\?|$)/.test(url))throw Error('未知数据源');
  const current=account();
  if(current!==owner){invalidate();owner=current;}
  let entry=entries.get(url);
  if(!entry||entry.until<=Date.now()){
    entry={until:Date.now()+60000,pending:fetch(url,{cache:'no-store',signal:AbortSignal.timeout(12000)})
      .then(async response=>{
        if(!response.ok)throw Error('云端暂不可用');
        const body=await response.text();
        JSON.parse(body);
        return {body,headers:response.headers};
      })};
    entries.set(url,entry);
  }
  try{
    const data=await entry.pending;
    if(current!==account()||entries.get(url)!==entry)throw Error('读取已失效');
    return new Response(data.body,{headers:data.headers});
  }catch(error){
    if(entries.get(url)===entry)entries.delete(url);
    throw error;
  }
}
if(typeof window!=='undefined')window.addEventListener('study-account-changed',()=>invalidate());

// 年报和周期分析各自保留展示状态。每个数据源单独完成，慢请求不拖住其他卡片。
export async function loadInsights(view,health,redraw,channel='',observe=null){
  const ticket=Symbol();
  view.ticket=ticket;
  view.loading=true;
  view.data??={health:[],anki:null,weread:null};
  view.errors??=new Set();
  const channels=channel?[channel]:['anki','weread','health'];
  const current=account();
  const active=()=>view.ticket===ticket&&current===account();
  let scheduled;
  await Promise.all(channels.map(async key=>{
    try{
      const value=key==='health'?await health():await (await remoteRead('/api/'+key)).json();
      if(!active())return;
      if(key==='weread'&&value&&observe)value.observations=observe(value);
      view.data[key]=value;
      view.errors.delete(key);
    }catch{
      if(!active())return;
      view.errors.add(key);
    }
    // 相邻到达的结果合并为一次重绘。
    if(!scheduled)scheduled=setTimeout(()=>{
      scheduled=null;
      if(active())redraw();
    },80);
  }));
  clearTimeout(scheduled);
  if(!active())return;
  view.loadedAt=Date.now();
  view.loading=false;
  redraw();
}
