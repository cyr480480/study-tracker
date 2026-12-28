import {md5} from './md5.js';
const enc=new TextEncoder(),magic=enc.encode('STBK1');
export async function protect(bytes,pass,restore=false){
  if(!pass)throw Error('请输入加密口令');
  if(restore&&(!magic.every((x,i)=>x===bytes[i])||bytes.length<49))throw Error('备份格式错误');
  const salt=restore?bytes.slice(5,21):crypto.getRandomValues(new Uint8Array(16));
  const iv=restore?bytes.slice(21,33):crypto.getRandomValues(new Uint8Array(12));
  const source=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:210000,hash:'SHA-256'},source,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const alg={name:'AES-GCM',iv};
  if(restore){
    try{return new Uint8Array(await crypto.subtle.decrypt(alg,key,bytes.subarray(33)));}
    catch{throw Error('口令有误或备份已损坏');}
  }
  const data=new Uint8Array(await crypto.subtle.encrypt(alg,key,bytes));
  const out=new Uint8Array(33+data.length);
  out.set(magic);out.set(salt,5);out.set(iv,21);out.set(data,33);return out;
}
export async function uploadBlocks(bytes,path,call,progress,signal){
  const blocks=[];
  for(let i=0;i<bytes.length;i+=4194304)blocks.push(bytes.subarray(i,i+4194304));
  const blockList=blocks.map(md5),fields={path,size:bytes.length,blockList};
  signal.throwIfAborted();
  const start=await call('backup/init',fields,signal);
  if(start.complete){progress(1);return start;}
  const {uploadId}=start,parts=start.parts||blocks.map((_,i)=>i);
  for(const [n,i] of parts.entries()){
    if(!Number.isInteger(i)||!blocks[i])throw Error('分片索引无效');
    for(let attempt=0;;attempt++){
      signal.throwIfAborted();
      try{
        const res=await call('backup/part?'+new URLSearchParams({path,uploadId,partseq:i}),blocks[i],signal);
        if(res.md5!==blockList[i])throw Error('分片校验失败');
        break;
      }catch(e){
        if(attempt>=3||signal.aborted)throw e;
        await new Promise(resolve=>setTimeout(resolve,250*2**attempt));
      }
    }
    progress((n+1)/(parts.length+1));
  }
  signal.throwIfAborted();
  const done=await call('backup/commit',{...fields,uploadId},signal);
  progress(1);return done;
}
