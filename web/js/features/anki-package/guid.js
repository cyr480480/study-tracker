// 与 genanki.guid_for 完全一致：SHA-256 前 8 字节大端整数转 Anki Base91。
const BASE91='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$%&()*+,-./:;<=>?@[]^_`{|}~';

async function guidFromHashInt(value){
  if(value<=0n)return '';
  const out=[];
  while(value>0n){out.push(BASE91[Number(value%91n)]);value/=91n;}
  return out.reverse().join('');
}
async function guidFor(...values){
  const text=values.map(v=>String(v)).join('__');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  const bytes=new Uint8Array(digest).slice(0,8);
  let n=0n;
  for(const b of bytes)n=(n<<8n)|BigInt(b);
  return guidFromHashInt(n);
}
export { BASE91, guidFor };
