// 同步错误分类、指数退避与抖动（纯函数，可独立测试）。
export const RETRY_DELAYS=[2000,5000,10000,30000,60000,120000,300000];
export function classifySyncError(kind,status){
  if(kind==='offline')return {retryable:true,code:'offline',label:'网络中断'};
  if(kind==='auth'||status===401||status===403)return {retryable:false,code:'auth',label:'登录失效或无权限'};
  if(kind==='conflict'||status===409)return {retryable:false,code:'conflict',label:'数据冲突'};
  if(kind==='rate'||status===429)return {retryable:true,code:'rate',label:'请求限流'};
  if(kind==='format'||status===400)return {retryable:false,code:'format',label:'数据格式错误'};
  if(kind==='size'||status===413)return {retryable:false,code:'size',label:'数据超出容量'};
  if(status>=500||kind==='server')return {retryable:true,code:'server',label:'服务端暂时异常'};
  if(kind==='network')return {retryable:true,code:'network',label:'网络异常'};
  return {retryable:true,code:kind||'unknown',label:'同步暂时失败'};
}
export function retryDelay(attempt,random=Math.random){
  const idx=Math.max(0,Math.min(RETRY_DELAYS.length-1,Math.floor(attempt)));
  const base=RETRY_DELAYS[idx];
  const factor=0.8+Math.max(0,Math.min(1,Number(random())||0))*0.4; // ±20% 抖动
  return Math.round(base*factor);
}
export function pollInterval(activityMs,hidden,online=true){
  if(!online)return 0;
  if(hidden)return 120000;
  if(activityMs<10000)return 15000;
  if(activityMs<120000)return 30000;
  return 90000;
}
