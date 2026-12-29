const utf8=new TextEncoder();
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function aes(secret){
  const raw=decode(secret);
  if(raw.length!==32)throw Error('Invalid configuration key');
  return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
}
export async function sealSecret(secret,aad,text){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(aad)},await aes(secret),utf8.encode(text));
  return 'v1:'+btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)));
}
export async function openSecret(secret,aad,sealed){
  if(!sealed.startsWith('v1:'))throw Error('Invalid secret version');
  const bytes=decode(sealed.slice(3));
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:utf8.encode(aad)},await aes(secret),bytes.slice(12));
  return new TextDecoder().decode(data);
}
export async function timingSafeEqualStr(a,b){
  if(typeof a!=='string'||typeof b!=='string')return false;
  const [x,y]=await Promise.all([a,b].map(async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(s)))));
  if('timingSafeEqual' in crypto.subtle&&typeof crypto.subtle.timingSafeEqual==='function')return crypto.subtle.timingSafeEqual(x,y);
  let diff=0;
  for(let i=0;i<32;i++)diff|=x[i]^y[i];
  return diff===0;
}
export async function ownersFor(env){
  return env.OWNER_ACCOUNT?{results:[{account:env.OWNER_ACCOUNT}]}:
    env.DB.prepare('SELECT account FROM study_records WHERE revision>=? LIMIT 2').bind(1).all();
}
