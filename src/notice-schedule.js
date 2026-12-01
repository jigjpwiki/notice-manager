// Only three lifecycle identifiers are written. Older tags are read for compatibility.
import {jst} from './policy.js';
export const SCHEDULE_TAGS={hideAt:'TOPHIDE',showAt:'TOPSHOW',deleteAt:'DELETEAT'};
export const LEGACY_TAGS={postedAt:'POSTDATE',topMode:'TOPMODE',eventStartAt:'EVENTSTART'};
export const READ_SCHEDULE_TAGS={...SCHEDULE_TAGS,...LEGACY_TAGS};
const datetime=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
const DAY=86400000;
const stamp=ms=>new Date(ms+9*3600000).toISOString().slice(0,19);
export function normalizeSchedule(value={}){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!Object.hasOwn(READ_SCHEDULE_TAGS,k)))throw Error('掲載予定の形式が不正です。');
 const result={};
 for(const [k,v] of Object.entries(value)){
  if(v==='')continue;
  if(k==='topMode'){if(!['WEEKLY','CONTINUOUS','MANUAL'].includes(v))throw Error('箱トップの運用方式が不正です。');result[k]=v;continue;}
  if(typeof v!=='string'||!(k==='postedAt'?/^\d{4}-\d{2}-\d{2}$/:datetime).test(v)||jst(v)===null)throw Error('掲載予定の日時を確認してください。');
  result[k]=v;
 }
 const h=jst(result.hideAt),s=jst(result.showAt),d=jst(result.deleteAt);
 if(h!==null&&s!==null&&s<=h)throw Error('再表示日時は非表示日時より後にしてください。');
 if(d!==null&&[h,s].some(x=>x!==null&&x>=d))throw Error('非表示・再表示日時は削除日時より前にしてください。');
 return result;
}
export function scheduleFromTags(tags){return Object.fromEntries(Object.entries(READ_SCHEDULE_TAGS).filter(([,t])=>Object.hasOwn(tags,t)).map(([k,t])=>[k,tags[t]]));}
export function scheduleTokens(value){const s=normalizeSchedule(value);return Object.entries(SCHEDULE_TAGS).filter(([k])=>s[k]).map(([k,t])=>t+':'+s[k]);}
export function hasTopSchedule(s){return !!(s?.hideAt||s?.showAt||s?.topMode==='WEEKLY');}
export const isEvent=type=>['EVENT','SCHOOL','COLAB'].includes(type);
export const isContinuousType=type=>['GOODSNORMAL','FANBOX','SCHEDULEDSTREAMS'].includes(type);
function uniqueDate(values,needTime=false){
 if(!Array.isArray(values)||!values.length)return null;
 const times=values.map(x=>needTime&&!/[ T]\d{2}:\d{2}/.test(x)?null:jst(x));
 return times.includes(null)||new Set(times).size!==1?null:times[0];
}
// Calculate in the editor; persist only dates. No implicit re-activation of untagged legacy notices.
export function standardSchedule({type,announcedAt,saleEndAt,eventStartAt,deleteAt,boxTop=true}){
 const s=normalizeSchedule({deleteAt:deleteAt??''});
 if(!boxTop||isContinuousType(type))return s;
 const announced=jst(announcedAt);
 if(announced===null)throw Error('告知日を確認してください。');
 const end=type==='GOODSLIMIT'?jst(saleEndAt):isEvent(type)?jst(eventStartAt):null;
 if((type==='GOODSLIMIT'||isEvent(type))&&end===null)throw Error('販売終了日時・開催日時を確認してください。');
 if(end!==null&&end<announced)throw Error('告知日と開催・終了日時を確認してください。');
 const hide=announced+7*DAY,show=end===null?null:end-7*DAY,deleteTime=jst(s.deleteAt);
 if((show!==null&&show<=hide)||(deleteTime!==null&&deleteTime<=hide))return s;
 s.hideAt=stamp(hide);
 if(show!==null&&(deleteTime===null||show<deleteTime))s.showAt=stamp(show);
 return normalizeSchedule(s);
}
export function resolvedSchedule(n,value){
 const s=normalizeSchedule(value??{});
 if(s.topMode==='WEEKLY'&&!s.hideAt&&!s.showAt){
  const announced=uniqueDate(n.announcedCandidates);
  if(announced===null)throw Error('告知日を確認してください。');
  const deadline=uniqueDate(n.deadlineCandidates,true);
  return standardSchedule({type:n.type,announcedAt:stamp(announced).slice(0,10),saleEndAt:deadline===null?null:stamp(deadline),eventStartAt:s.eventStartAt,deleteAt:s.deleteAt,boxTop:true});
 }
 return Object.fromEntries(Object.keys(SCHEDULE_TAGS).filter(k=>s[k]).map(k=>[k,s[k]]));
}
export function effectiveTopSchedule(n){
 try{const s=resolvedSchedule(n,n.schedule);return {mode:s.hideAt||s.showAt?'MANUAL':'CONTINUOUS',...s};}
 catch{return {mode:'MANUAL',uncertain:true,...n.schedule};}
}
export function evaluateSchedule(n,now=Date.now()){
 if(!Number.isFinite(now))throw Error('invalid now');
 if(n.issues?.length)return {action:'hold',reason:'structure-review'};
 let s;try{s=normalizeSchedule(n.schedule??{});}catch{return {action:'hold',reason:'invalid-schedule'};}
 if(hasTopSchedule(s)&&(n.format!=='pair'||!['ON','OFF'].includes(n.boxTop)))return {action:'hold',reason:'unsafe-top-format'};
 if(s.deleteAt&&now>=jst(s.deleteAt))return {action:'delete',reason:'explicit-delete-date'};
 const top=effectiveTopSchedule(n);
 if(top.uncertain)return {action:'hold',reason:'weekly-dates-unconfirmed'};
 let desired=null;
 if(top.hideAt&&now>=jst(top.hideAt))desired='OFF';
 if(top.showAt&&now>=jst(top.showAt))desired='ON';
 if(desired&&desired!==n.boxTop)return {action:'set-box-top',desiredBoxTop:desired,reason:'top-schedule',...(s.topMode==='WEEKLY'?{schedule:resolvedSchedule(n,s)}:{})};
 return {action:'keep',reason:'schedule-no-change'};
}
