// Explicit, optional lifecycle metadata. Never infer authorization from countdowns.
import {jst} from './policy.js';
export const SCHEDULE_TAGS={postedAt:'POSTDATE',hideAt:'TOPHIDE',showAt:'TOPSHOW',deleteAt:'DELETEAT'};
const date=/^\d{4}-\d{2}-\d{2}$/;
const datetime=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
export function normalizeSchedule(value={}){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!Object.hasOwn(SCHEDULE_TAGS,k)))throw Error('掲載予定の形式が不正です。');
 const result={};
 for(const [k,v] of Object.entries(value)){
  if(v==='')continue;
  if(typeof v!=='string'||!(k==='postedAt'?date:datetime).test(v)||jst(v)===null)throw Error('掲載予定の日時を確認してください。');
  result[k]=v;
 }
 const p=jst(result.postedAt),h=jst(result.hideAt),s=jst(result.showAt),d=jst(result.deleteAt);
 if(p!==null&&[h,s,d].some(x=>x!==null&&x<p))throw Error('掲載予定が掲載日より前です。');
 if(h!==null&&s!==null&&s<=h)throw Error('再表示日時は非表示日時より後にしてください。');
 if(d!==null&&[h,s].some(x=>x!==null&&x>=d))throw Error('非表示・再表示日時は削除日時より前にしてください。');
 return result;
}
export function scheduleFromTags(tags){return Object.fromEntries(Object.entries(SCHEDULE_TAGS).filter(([,t])=>Object.hasOwn(tags,t)).map(([k,t])=>[k,tags[t]]));}
export function scheduleTokens(value){const s=normalizeSchedule(value);return Object.entries(SCHEDULE_TAGS).filter(([k])=>s[k]).map(([k,t])=>t+':'+s[k]);}
export function hasTopSchedule(s){return !!(s?.hideAt||s?.showAt);}
export function evaluateSchedule(notice,now=Date.now()){
 if(!Number.isFinite(now))throw Error('invalid now');
 if(notice.issues?.length||notice.protectedNotice)return {action:'hold',reason:'protected-or-structure'};
 let s;try{s=normalizeSchedule(notice.schedule??{});}catch{return {action:'hold',reason:'invalid-schedule'};}
 if(hasTopSchedule(s)&&(notice.format!=='pair'||!['ON','OFF'].includes(notice.boxTop)))return {action:'hold',reason:'unsafe-top-format'};
 if(s.deleteAt&&now>=jst(s.deleteAt))return {action:'delete',reason:'explicit-delete-date'};
 let desired=null;
 if(s.hideAt&&now>=jst(s.hideAt))desired='OFF';
 if(s.showAt&&now>=jst(s.showAt))desired='ON';
 if(desired&&desired!==notice.boxTop)return {action:'set-box-top',desiredBoxTop:desired,reason:'explicit-top-schedule'};
 return {action:'keep',reason:Object.keys(s).some(k=>k!=='postedAt')?'schedule-no-change':'continuous-default'};
}
