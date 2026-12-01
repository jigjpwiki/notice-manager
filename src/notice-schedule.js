// Explicit, optional lifecycle metadata. Never infer authorization from countdowns.
import {jst} from './policy.js';
export const SCHEDULE_TAGS={postedAt:'POSTDATE',hideAt:'TOPHIDE',showAt:'TOPSHOW',deleteAt:'DELETEAT',topMode:'TOPMODE',eventStartAt:'EVENTSTART'};
const date=/^\d{4}-\d{2}-\d{2}$/;
const datetime=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
export function normalizeSchedule(value={}){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!Object.hasOwn(SCHEDULE_TAGS,k)))throw Error('掲載予定の形式が不正です。');
 const result={};
 for(const [k,v] of Object.entries(value)){
  if(v==='')continue;
  if(k==='topMode'){if(!['WEEKLY','CONTINUOUS','MANUAL'].includes(v))throw Error('箱トップの運用方式が不正です。');result[k]=v;continue;}
  if(typeof v!=='string'||!(k==='postedAt'?date:datetime).test(v)||jst(v)===null)throw Error('掲載予定の日時を確認してください。');
  result[k]=v;
 }
 if(result.topMode&&result.topMode!=='MANUAL'&&(result.hideAt||result.showAt))throw Error('個別の表示日時は手動設定を選択してください。');
 const p=jst(result.postedAt),h=jst(result.hideAt),s=jst(result.showAt),d=jst(result.deleteAt);
 if(p!==null&&[h,s,d].some(x=>x!==null&&x<p))throw Error('掲載予定が掲載日より前です。');
 if(h!==null&&s!==null&&s<=h)throw Error('再表示日時は非表示日時より後にしてください。');
 if(d!==null&&[h,s].some(x=>x!==null&&x>=d))throw Error('非表示・再表示日時は削除日時より前にしてください。');
 return result;
}
export function scheduleFromTags(tags){return Object.fromEntries(Object.entries(SCHEDULE_TAGS).filter(([,t])=>Object.hasOwn(tags,t)).map(([k,t])=>[k,tags[t]]));}
export function scheduleTokens(value){const s=normalizeSchedule(value);return Object.entries(SCHEDULE_TAGS).filter(([k])=>s[k]).map(([k,t])=>t+':'+s[k]);}
export function hasTopSchedule(s){return !!(s?.hideAt||s?.showAt||s?.topMode==='WEEKLY');}
const DAY=86400000;
const stamp=ms=>new Date(ms+9*3600000).toISOString().slice(0,19);
function uniqueDate(values,needTime=false){
 if(!Array.isArray(values)||!values.length)return null;
 const times=values.map(x=>needTime&&!/[ T]\d{2}:\d{2}/.test(x)?null:jst(x));
 return times.includes(null)||new Set(times).size!==1?null:times[0];
}
// Existing OFF without metadata is ambiguous. Never revive it by inference.
// Standard mode is persisted when an eligible legacy item first changes.
export function effectiveTopSchedule(n){
 const s=n.schedule??{};
 if(s.topMode==='CONTINUOUS'||s.topMode==='MANUAL'||s.hideAt||s.showAt)return {mode:s.topMode??'MANUAL',...s};
 const explicit=s.topMode==='WEEKLY';
 if(n.format!=='pair'||!['ON','OFF'].includes(n.boxTop)||['GOODSNORMAL','FANBOX','SCHEDULEDSTREAMS'].includes(n.type)||(!explicit&&n.boxTop!=='ON'))return {mode:'CONTINUOUS',...s};
 const announced=uniqueDate(n.announcedCandidates);
 if(announced===null)return {mode:'WEEKLY',uncertain:true,...s};
 // Countdown is a display-window candidate only; not deletion authorization.
 // For events, don't assume a countdown/DELETEAT is the event start.
 const deadline=n.type==='GOODSLIMIT'?uniqueDate(n.deadlineCandidates,true):s.eventStartAt?jst(s.eventStartAt):null;
 const event=['EVENT','SCHOOL','COLAB'].includes(n.type);
 if((event||n.type==='GOODSLIMIT')&&deadline===null)return {mode:'WEEKLY',uncertain:true,...s};
 const hide=announced+7*DAY,show=deadline===null?null:deadline-7*DAY;
 // If windows overlap, or the first display window already reaches expiry, keep ON.
 if(deadline!==null&&(show<=hide))return {mode:'WEEKLY',overlap:true,...s};
 if(deadline!==null&&deadline<announced)return {mode:'WEEKLY',uncertain:true,...s};
 if(s.deleteAt&&jst(s.deleteAt)<=hide)return {mode:'WEEKLY',overlap:true,...s};
 return {mode:'WEEKLY',...s,hideAt:stamp(hide),...(show===null?{}:{showAt:stamp(show)})};
}
export function evaluateSchedule(notice,now=Date.now()){
 if(!Number.isFinite(now))throw Error('invalid now');
 if(notice.issues?.length)return {action:'hold',reason:'structure-review'};
 let s;try{s=normalizeSchedule(notice.schedule??{});}catch{return {action:'hold',reason:'invalid-schedule'};}
 if(hasTopSchedule(s)&&(notice.format!=='pair'||!['ON','OFF'].includes(notice.boxTop)))return {action:'hold',reason:'unsafe-top-format'};
 if(s.deleteAt&&now>=jst(s.deleteAt))return {action:'delete',reason:'explicit-delete-date'};
 const top=effectiveTopSchedule(notice);
 if(top.uncertain)return {action:'hold',reason:'weekly-dates-unconfirmed'};
 let desired=null;
 if(top.hideAt&&now>=jst(top.hideAt))desired='OFF';
 if(top.showAt&&now>=jst(top.showAt))desired='ON';
 if(desired&&desired!==notice.boxTop)return {action:'set-box-top',desiredBoxTop:desired,reason:'top-schedule',...(top.mode==='WEEKLY'&&!s.topMode?{schedule:{...s,topMode:'WEEKLY'}}:{})};
 return {action:'keep',reason:top.mode==='WEEKLY'?'weekly-no-change':'schedule-no-change'};
}
