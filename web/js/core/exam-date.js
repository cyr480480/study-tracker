export function examDate(settings){
  return settings.studyPlan?.examDate||settings.targetDate||'';
}
export function setExamDate(settings,value){
  settings.targetDate=value;
  settings.studyPlan={...settings.studyPlan,examDate:value};
}
