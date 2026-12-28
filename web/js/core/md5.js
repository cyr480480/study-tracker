// 仅用于网盘协议的 block_list 校验。完整性和保密性由备份 SHA-256 与 AES-GCM 负责。
const k=Int32Array.from({length:64},(_,i)=>Math.floor(Math.abs(Math.sin(i+1))*4294967296));
const shifts=[7,12,17,22,5,9,14,20,4,11,16,23,6,10,15,21];
export function md5(input){
  const src=typeof input==='string'?new TextEncoder().encode(input):input;
  const data=new Uint8Array(Math.ceil((src.length+9)/64)*64);
  data.set(src);data[src.length]=128;
  const view=new DataView(data.buffer);
  view.setBigUint64(data.length-8,BigInt(src.length)*8n,true);
  const words=new Int32Array([0x67452301,0xefcdab89,0x98badcfe,0x10325476]);
  for(let pos=0;pos<data.length;pos+=64){
    let [a,b,c,d]=words;
    for(let i=0;i<64;i++){
      const round=i>>4;
      const f=round===0?(b&c)|(~b&d):round===1?(d&b)|(~d&c):round===2?b^c^d:c^(b|~d);
      const index=(round===0?i:round===1?5*i+1:round===2?3*i+5:7*i)&15;
      const n=a+f+k[i]+view.getInt32(pos+4*index,true);
      const rot=shifts[round*4+i%4];
      a=d;d=c;c=b;b=(b+((n<<rot)|(n>>>(32-rot))))|0;
    }
    words[0]+=a;words[1]+=b;words[2]+=c;words[3]+=d;
  }
  const out=new DataView(new ArrayBuffer(16));
  words.forEach((w,i)=>{out.setInt32(i*4,w,true);});
  return Array.from(new Uint8Array(out.buffer),x=>x.toString(16).padStart(2,'0')).join('');
}
