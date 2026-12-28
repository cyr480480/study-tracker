/**
 * @typedef {{id:string, type:'course'|'episode'|'problem'|'mistake'|'resource'|'weread', label?:string}} EntityLink
 * @typedef {{id:string, mime:'image/webp'|'image/jpeg'|'image/png', size:number, sha256:string}} AttachmentRef
 * @typedef {{id:string, title:string, done?:boolean, note?:string, durationSec?:number, baiduPath?:string, baiduFsId?:string, fileSize?:number, links?:EntityLink[]}} Episode
 * @typedef {{id:string,title:string,episodes:Episode[],archived?:boolean,examSubject?:string,baiduDir?:string,baiduRootFsId?:string,links?:EntityLink[]}} Course
 * @typedef {{id:string,title:string,tags:string[],training:{date:string,result:string}[],links?:EntityLink[],fsrs?:Schedule}} AlgoProblem
 * @typedef {{id:string,title:string,subject:string,statement?:string,links?:EntityLink[],fsrs?:Schedule,externalRef?:{type:'weread',bookId:string,noteId:string}}} Mistake
 * @typedef {{history?:{at:string,ratingKey:string}[],paused?:boolean,card?:{due:string,scheduled_days:number}}} Schedule
 * @typedef {{id:string,minutes:number,start?:number,end?:number,subject?:string,courseId?:string,episodeId?:string,taskId?:string,label?:string,interruption?:string}} FocusSession
 * @typedef {{mode:'fixed'|'fsrs',easyDays?:boolean,enableFuzz?:boolean,loadBalance?:boolean,dailyReviewLimit?:number,sortMode?:'due'|'retrievability-desc'|'overdueness',weights?:number[],requestRetention?:number,maximumInterval?:number}} FsrsSettings
 * @typedef {{examDate?:string,focusMinutes?:number,lightDate?:string,restDays?:number[],specialDays?:Record<string,number>}} StudyPlan
 * @typedef {{schema:number,courses:Course[],mistakes:Mistake[],algo:{problems:AlgoProblem[]},settings:{fsrs?:FsrsSettings,studyPlan?:StudyPlan},days:Record<string,{minutes?:number,note?:string,focusSessions?:FocusSession[]}>}} StudyState
 */
export {};
