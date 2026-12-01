// Candidate classification only. A countdown is not an approval to delete.
import {jst} from './policy.js';
import {evaluateSchedule} from './notice-schedule.js';
import {previewFlags,previewDelete} from './edit-preview.js';
export function assessCandidate(notice,now=Date.now()){
  if(!Number.isFinite(now))throw Error('invalid clock');
  if(notice.issues.length)return {status:'structure-review',at:null};
  if(notice.protectedNotice)return {status:'protected',at:null};
  if(notice.type==='GOODSNORMAL')return {status:'permanent',at:null};
  const raw=notice.schedule?.deleteAt?[notice.schedule.deleteAt]:notice.deadlineCandidates;
  if(!raw.length)return {status:'no-deadline',at:null};
  const times=raw.map(x=>/[ T]\d{2}:\d{2}/.test(x)?jst(x):null);
  if(times.includes(null)||new Set(times).size!==1)return {status:'date-review',at:null};
  const at=times[0];
  return {status:at<=now?'elapsed-candidate':at-now<=7*86400000?'upcoming-candidate':'future-candidate',at};
}
export function auditMaster(parsed,now=Date.now()){
  const counts={};
  const entries=parsed.notices.map(n=>({id:n.id,...assessCandidate(n,now)}));
  for(const e of entries)counts[e.status]=(counts[e.status]??0)+1;
  const scheduled={configured:0,hide:0,show:0,delete:0,hold:0};
  for(const n of parsed.notices){
    if(!n.schedule?.hideAt&&!n.schedule?.showAt&&!n.schedule?.deleteAt)continue;
    scheduled.configured++;
    const action=evaluateSchedule(n,now);
    if(action.action==='hold'||parsed.unknown.length){scheduled.hold++;continue;}
    try{
      if(action.action==='delete'){previewDelete(parsed,n.id);scheduled.delete++;}
      if(action.action==='set-box-top'){previewFlags(parsed,n.id,{BOXTOP:action.desiredBoxTop});scheduled[action.desiredBoxTop==='ON'?'show':'hide']++;}
    }catch{scheduled.hold++;}
  }
  return {notices:entries.length,sections:parsed.sections.length,unknownHeadings:parsed.unknown.length,counts,entries,scheduled,mode:'read-only',topPolicy:'continuous-by-default'};
}
