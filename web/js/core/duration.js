export const speeds=[1,1.25,1.5,2];
export function speed(){
  try{const n=Number(localStorage.getItem('study-tracker/speed'));return speeds.includes(n)?n:1;}
  catch{return 1;}
}
export function minutesLeft(episodes,rate=speed()){
  return episodes.reduce((sum,e)=>sum+(e.done?0:e.durationSec?Math.ceil(e.durationSec/60/rate):25),0);
}
