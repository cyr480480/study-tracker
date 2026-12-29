export function loadChunk(promise){
  return promise.catch(()=>{
    window.dispatchEvent(new Event('study-chunk-error'));
    throw Error('站点资源加载失败，请刷新页面重试');
  });
}
