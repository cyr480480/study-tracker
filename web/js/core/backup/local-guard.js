// V18.2 P0-01：恢复学习记录前的本机数据保护判定（纯函数，供恢复向导与自动化测试共用）。
// 规则：
// - 不恢复 study 模块时，不因本机是否有未同步修改而阻断，也绝不读写本机学习数据。
// - 恢复 study 时，若本机存在未同步修改或预览后本机发生变化，必须由用户显式选择，禁止静默覆盖。
// - 用户显式选择 keep（保留本机继续）或 synced（已先同步）时放行；synced 仍应由调用方再次确认 pending 已清空。
export function studyRestoreGuard({hasStudy=false,localPending=false,localChanged=false,forceChoice=null}={}){
  if(!hasStudy)return {blocked:false,action:'skip',reason:'module-isolated'};
  if(forceChoice==='keep'||forceChoice==='synced')return {blocked:false,action:forceChoice,reason:'user-choice'};
  if(localPending)return {blocked:true,action:'ask',reason:'pending-local-changes'};
  if(localChanged)return {blocked:true,action:'ask',reason:'local-changed-after-preview'};
  return {blocked:false,action:'proceed',reason:'clean'};
}
// 恢复成功后是否允许用云端回读覆盖本机：恢复过程中本机又有修改时必须保留本机，等待下次同步合并。
export function canApplyRemoteStudy({localChoice=null,beforeRestoreRaw=null,latestRaw=null}={}){
  if(localChoice==='keep')return {apply:false,reason:'kept-local'};
  if(beforeRestoreRaw===null&&latestRaw===null)return {apply:true,reason:'no-local-state'};
  if(beforeRestoreRaw===null||latestRaw===null)return {apply:false,reason:'missing-local-snapshot'};
  if(beforeRestoreRaw!==latestRaw)return {apply:false,reason:'local-changed-during-restore'};
  return {apply:true,reason:'unchanged'};
}
