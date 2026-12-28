// 保留可见文本语义，避免隐藏节点干扰正向或反向断言。
export async function waitVisibleText(page,selector,match,timeout=30000){
  const end=Date.now()+timeout;
  const locator=page.locator(selector);
  let rows=[];
  do{
    rows=await locator.allInnerTexts();
    if(rows.length&&await match(rows[0],rows))return;
    await page.waitForTimeout(40);
  }while(Date.now()<end);
  throw new Error('等待可见文本超时 '+selector+' '+String(match));
}
