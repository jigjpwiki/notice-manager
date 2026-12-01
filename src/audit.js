// Candidate classification only. A countdown is not an approval to delete.
import {jst} from './policy.js';
export function assessCandidate(notice,now=Date.now()){
  if(!Number.isFinite(now))throw Error('invalid clock');
  if(notice.issues.length)return {status:'structure-review',at:null};
  if(notice.protectedNotice)return {status:'protected',at:null};
  if(notice.type==='GOODSNORMAL')return {status:'permanent',at:null};
  const raw=notice.deadlineCandidates;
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
  return {notices:entries.length,sections:parsed.sections.length,unknownHeadings:parsed.unknown.length,counts,entries,mode:'read-only',topPolicy:'undecided'};
}
