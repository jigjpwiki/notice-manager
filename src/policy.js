// Deterministic preview-only policy. Extracted candidates are NOT confirmations.
const DAY=86400000;
export function jst(value){
  if(typeof value!=='string')return null;
  const m=value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if(!m)return null;
  const [y,mo,d,h,mi,s]=[+m[1],+m[2],+m[3],+(m[4]??0),+(m[5]??0),+(m[6]??0)];
  if(y<1900||mo<1||mo>12||d<1||h>23||mi>59||s>59)return null;
  const utc=Date.UTC(y,mo-1,d,h,mi,s),check=new Date(utc);
  if(check.getUTCFullYear()!==y||check.getUTCMonth()!==mo-1||check.getUTCDate()!==d)return null;
  return utc-9*3600000;
}
const time=s=>typeof s==='string'&&/[ T]\d{2}:\d{2}/.test(s)?jst(s):null;
const hold=reason=>({action:'review',reason,expiresAt:null,desiredBoxTop:null});
export function evaluate(notice,confirmed={},now=Date.now()){
  if(!Number.isFinite(now))throw Error('invalid now');
  if(notice.issues?.length)return hold('構造の要確認');
  if(notice.protectedNotice)return hold('卒業・引退等の永続告知を保護');
  if(confirmed.paused||confirmed.permanent)return {action:'keep',reason:'手動停止・永久掲載',expiresAt:null,desiredBoxTop:null};
  if(confirmed.verified!==true||!confirmed.evidence?.trim())return hold('期限・運用条件の確認が必要');
  let expires=null,windows=[];
  const announced=jst(confirmed.announcedAt);
  if(notice.type==='GOODSNORMAL')return {action:'keep',reason:'常設グッズ',expiresAt:null,desiredBoxTop:null};
  if(notice.type==='GOODSLIMIT'){
    expires=time(confirmed.saleEndAt);
    if(expires===null)return hold('販売終了日時が未確定');
    windows.push([expires-7*DAY,expires]);
  }else if(['EVENT','SCHOOL','COLAB'].includes(notice.type)){
    const start=time(confirmed.eventStartAt),end=time(confirmed.eventEndAt);
    if(start===null||end===null||end<start)return hold('開催開始・終了日時の確認が必要');
    if(confirmed.archiveMode==='none')expires=end;
    else if(confirmed.archiveMode==='free')expires=end+7*DAY;
    else if(confirmed.archiveMode==='paid'){
      expires=time(confirmed.archiveSaleEndAt);
      if(expires===null||expires<end)return hold('アーカイブ販売終了日時が未確定');
      windows.push([expires-7*DAY,expires]);
    }else return hold('アーカイブ条件が未確定');
    windows.push([start-7*DAY,Math.min(expires,end+7*DAY)]);
  }else{
    expires=time(confirmed.expiresAt);
    if(expires===null)return hold('個別掲載期限の確認が必要');
  }
  if(announced!==null&&expires<announced)return hold('告知日と期限が矛盾');
  if(now>=expires)return {action:'expire',reason:'確認済み掲載期限に到達',expiresAt:expires,desiredBoxTop:null};
  // Only explicitly opted-in top listings; current OFF alone is never evidence.
  if(confirmed.topPolicy==='weekly-redisplay'&&confirmed.topEligible===true&&confirmed.topPinned!==true&&['ON','OFF'].includes(notice.boxTop)){
    if(announced===null)return hold('トップ表示の告知日が未確定');
    if(now<announced)return hold('告知日前');
    windows.push([announced,announced+7*DAY]);
    const desired=windows.some(([start,end])=>now>=start&&now<end)?'ON':'OFF';
    return {action:desired===notice.boxTop?'keep':'set-box-top',reason:'確認済みトップ掲載期間',expiresAt:expires,desiredBoxTop:desired};
  }
  return {action:'keep',reason:'掲載期間内',expiresAt:expires,desiredBoxTop:null};
}
