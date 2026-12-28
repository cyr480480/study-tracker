export function focusBar(timer,time,change){
  let el=document.getElementById('focusBar');
  if(!timer){el?.remove();return;}
  if(!el){
    el=document.createElement('aside');el.id='focusBar';el.className='card';
    el.innerHTML='<a href="#/today"></a><button class="btn sm"></button><button class="btn sm">结束</button>';
    el.children[1].onclick=()=>change('toggle');el.children[2].onclick=()=>change('finish');
    document.body.append(el);
  }
  el.children[0].textContent='⏱ '+time+' · '+timer.label;
  el.children[1].textContent=timer.start?'暂停':'继续';
}
