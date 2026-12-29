import {openLinkedBook} from '../views/weread/index.js';
import {startFocusTimer} from './planner.js';
import {state,save,ui} from '../core/store.js';
import {esc,toast,todayStr} from '../core/util.js';
import {upsertMistake} from '../core/mistakes.js';
import {entities,backlinks} from '../core/links.js';
import {closeModal} from '../ui/modal.js';
import {render} from '../ui/shell.js';
import {openDetail} from '../views/mistakes.js';

export function addReview(raw,existing){
  const item=existing||upsertMistake(state,{nextReviewAt:Date.now(),...raw});
  if(!existing&&!save())return;
  openDetail(item.id);
}
export function episodeLinks(e){
  const refs=(backlinks(state).get('episode:'+e.id)||[]).filter(x=>x.type==='mistake');
  return '<div class="row"><button class="btn sm" data-ep-card="'+esc(e.id)+'">转为错题卡</button><button class="btn sm" data-ep-timer="'+esc(e.id)+'">开始专注</button>关联错题 '+refs.length+' 道'+
    refs.map(x=>'<button class="btn sm" data-link-type="mistake" data-link-id="'+esc(x.id)+'">'+esc(x.label)+'</button>').join('')+'</div>';
}
export function linkedHtml(m){
  const links=[...(m.links||[]),...(backlinks(state).get('mistake:'+m.id)||[])];
  return '<details><summary>知识来源 / 相关联条目（'+links.length+'）</summary><div class="row">'+links.map(l=>
    '<button class="btn" data-link-type="'+esc(l.type)+'" data-link-id="'+esc(l.id)+'">'+esc(l.label||l.id)+'</button>').join('')+
    (m.sourceType==='custom'?'<select aria-label="选择关联条目" id="linkTarget"><option value="">选择关联条目</option>'+entities(state).map((x,i)=>x.id===m.id?'':'<option value="'+i+'">'+esc(x.label)+'</option>').join('')+'</select><button class="btn" data-add-link="'+esc(m.id)+'">添加关联</button>':'')+'</div></details>';
}
document.addEventListener('click',async event=>{
  const b=event.target.closest('[data-ep-card],[data-ep-timer],[data-link-id],[data-add-link]');
  if(!b)return;
  const {epCard,epTimer,linkType,linkId,addLink}=b.dataset;
  if(addLink){
    const m=state.mistakes.find(x=>x.id===addLink);
    const target=entities(state)[document.getElementById('linkTarget').value];
    if(!m||!target)return;
    m.links??=[];
    if(m.links.length>=20||m.links.some(l=>l.id===target.id&&l.type===target.type))return toast('已关联或达到 20 条上限');
    m.links.push({id:target.id,type:target.type,label:target.label});
    if(save())openDetail(m.id);
    return;
  }
  if(epCard||epTimer){
    const course=state.courses.find(c=>c.episodes.some(e=>e.id===(epCard||epTimer)));
    const e=course?.episodes.find(e=>e.id===(epCard||epTimer));
    if(!e)return;
    if(epTimer){

      return startFocusTimer(state.settings.studyPlan?.lightDate===todayStr()?20:state.settings.studyPlan?.focusMinutes||25,e.title,false,{courseId:course.id,episodeId:e.id,subject:course.examSubject||''});
    }
    return addReview({title:e.title,subject:course.examSubject||'other',source:course.title,url:e.url||course.url,
      statement:e.title,note:ui.noteDrafts[e.id]??e.note,links:[{type:'episode',id:e.id,label:course.title+' · '+e.title}]},
      state.mistakes.find(m=>m.links?.some(l=>l.type==='episode'&&l.id===e.id)));
  }
  if(linkType==='mistake')return openDetail(linkId);
  if(linkType==='weread'){

    return openLinkedBook(linkId);
  }
  const target=entities(state).find(x=>x.type===linkType&&x.id===linkId);
  if(!target)return toast('条目不存在或已归档');
  closeModal();
  if(linkType==='resource'){ui.libQuery=target.label;ui.libCat='all';location.hash='#/library';}
  else if(linkType==='problem'){ui.algoQuery=target.label;ui.algoSet='mine';location.hash='#/algo';}
  else{ui.courseQuery=target.label;ui.openNotes[linkId]=true;ui.courseTab=state.courses.find(c=>c.id===linkId||c.episodes.some(e=>e.id===linkId))?.archived?'history':'active';location.hash='#/courses';}
  render();
});
