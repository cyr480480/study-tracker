let ctx,gain,noise;
export function ambient(type,volume,seconds){
  if(noise){noise.stop();noise.disconnect();noise=null;}
  if(!type||!window.AudioContext)return;
  ctx??=new AudioContext();
  ctx.resume();
  const buffer=ctx.createBuffer(1,ctx.sampleRate*5,ctx.sampleRate),data=buffer.getChannelData(0);
  let b=0,p=0,q=0;
  for(let i=0;i<data.length;i++){
    const w=Math.random()*2-1;
    b=(b+.02*w)/1.02;p=.997*p+.05*w;q=.96*q+.3*w;
    data[i]=type==='brown'?3*b:type==='pink'?(p+q+w*.5)*.35:w;
  }
  noise=ctx.createBufferSource();noise.buffer=buffer;noise.loop=true;
  gain=ctx.createGain();noise.connect(gain).connect(ctx.destination);
  adjustVolume(volume,seconds);noise.start();
}
export function adjustVolume(volume,seconds){
  if(!noise)return;
  const t=ctx.currentTime,v=Number(volume)/500;
  gain.gain.cancelScheduledValues(t);
  gain.gain.setValueAtTime(v,t);
  gain.gain.setValueAtTime(v,t+Math.max(0,seconds-20));
  gain.gain.linearRampToValueAtTime(0,t+Math.max(0,seconds));
}
