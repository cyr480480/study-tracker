// 在浏览器上下文执行，同时验证热镜像与大记录持久化指针。
export async function countMistakes(){
  const key='java-learning-tracker/v1',value=localStorage.getItem(key);
  if(!value?.startsWith('idb:'))return JSON.parse(value)?.mistakes?.length;
  const request=indexedDB.open('study-store-v2');
  return new Promise((resolve,reject)=>{
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const read=db.transaction('state').objectStore('state').get(key);
      read.onerror=()=>reject(read.error);
      read.onsuccess=()=>{
        db.close();
        if(read.result?.version!==value)return reject(Error('IndexedDB 版本不一致'));
        resolve(JSON.parse(read.result.json).mistakes.length);
      };
    };
  });
}
