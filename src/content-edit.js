import {jst} from './policy.js';
import {extractTweetId} from './templates.js';
import {stripLeadingBoxMarker,decodePlainTitleEntities} from './display-text.js';
import {personName,personNames} from './person-names.js';
const textOK=v=>typeof v==='string'&&v.trim()&&v.length<=180&&!/[\r\n{}[\]&*#|<>;,()]/.test(v)&&!/^(?:CENTER|LEFT|RIGHT|SIZE|COLOR|BGCOLOR):/i.test(v.trim());
const dateOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&jst(v)!==null;
const timeOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(v)&&jst(v)!==null;
function normalizedDeadline(v){
 const m=String(v??'').match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{2}:\d{2})(?::(\d{2}))?$/);
 if(!m)return null;const t=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')+'T'+m[4]+':'+(m[5]??'00');return timeOK(t)?t:null;
}
function deadlineCaption(title,at){
 if(!at)return null;
 const found=[...title.matchAll(/(\d{1,2})\/(\d{1,2})(?:[ \t]+(\d{1,2}):(\d{2}))?まで/g)].filter(m=>+m[1]===+at.slice(5,7)&&+m[2]===+at.slice(8,10)&&(!m[3]||(+m[3]===+at.slice(11,13)&&m[4]===at.slice(14,16))));
 return found.length===1?found[0]:null;
}
const dateRE=/&new\(nodate\)\{(\d{4}-\d{1,2}-\d{1,2})\};/g;
const tweetRE=/#twitter_tweet\((?:(?:https?:\/\/(?:www\.)?(?:x|twitter)\.com\/[^/\s]+\/status\/)?)(\d+)(?:\?[^)]*)?\)/g;
function titleParts(raw){
 const prefix=raw.match(/^(?:&color\([^)\n]*\)\{(?:&#(?:\d+|x[0-9a-f]+);|[◼■●◆★\uFE0E\uFE0F])+\};\s*|[◼■●◆★][\uFE0E\uFE0F]?\s*)/i)?.[0]??'';
 let rest=raw.slice(prefix.length),suffix='';
 const d=rest.match(/&new\(nodate\)\{\d{4}-\d{1,2}-\d{1,2}\};$/);
 if(d){suffix=d[0];rest=rest.slice(0,-d[0].length);}
 const c=rest.match(/\s*&size\([^)]*\)\{（あと&countdown\([^)]*\)\{(?:&color\([^)]*\)\{[^{}]*\};|[^{}])*?\};(?:\};）|）\};|）)$/);
 if(c){suffix=c[0]+suffix;rest=rest.slice(0,-c[0].length);}
 const text=decodePlainTitleEntities(rest);
 if(!textOK(text))return null;
 return {prefix,text,suffix};
}
function titleCanEdit(parts,n){
 if(!titleParts(n.title))return false;
 return parts.every(s=>{
  if(s.title!==n.title)return false;
  const lines=s.raw.split(/\r?\n/).slice(1),folds=lines.filter(x=>x.startsWith('#fold('));
  return folds.length?folds.length===1&&folds[0].startsWith('#fold('+s.title+',')&&lines.some(x=>x===s.title):lines[0]===s.title;
 });
}
export function editableContent(parsed,n){
 const parts=n.sections.map(i=>parsed.sections[i]);
 const d=n.announcedCandidates.length===1?n.announcedCandidates[0].split('-').map((x,i)=>i?x.padStart(2,'0'):x).join('-'):'';
 const title=titleCanEdit(parts,n)?titleParts(n.title).text:null;
 const deadline=n.type==='GOODSLIMIT'&&n.deadlineCandidates.length===1?normalizedDeadline(n.deadlineCandidates[0]):null;
 const deadlineAt=title!==null&&deadlineCaption(title,deadline)&&n.title.includes('&countdown('+n.deadlineCandidates[0]+')')?deadline:null;
 return {title,deadlineAt,announcedAt:dateOK(d)?d:null,
 url:n.tweetIds.length===1?'https://x.com/i/web/status/'+n.tweetIds[0]:null,persons:personNames(n.box,n.persons)};
}
export function normalizeContent(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['title','announcedAt','deadlineAt','url','persons'].includes(k)))throw Error('編集項目が不正です。');
 const out={};
 for(const [k,v] of Object.entries(input)){
  if(k==='title'){if(!textOK(v)||!textOK(stripLeadingBoxMarker(v)))throw Error('タイトルにWiki記法や改行は使用できません。');out[k]=stripLeadingBoxMarker(v);}
  if(k==='announcedAt'){if(!dateOK(v))throw Error('告知日を確認してください。');out[k]=v;}
  if(k==='deadlineAt'){if(!timeOK(v))throw Error('販売終了日時を確認してください。');out[k]=v;}
  if(k==='url'){if(typeof v!=='string'||v.length>1000||!extractTweetId(v))throw Error('Xの投稿URLを確認してください。');out[k]=v;}
  if(k==='persons'){if(!Array.isArray(v)||v.length>80||v.some(x=>!textOK(x)))throw Error('ライバー名を確認してください。');out[k]=[...new Set(v.map(x=>x.trim()))];}
 }
 return out;
}
export function patchContent(parsed,n,section,raw,changes){
 const c=normalizeContent(changes),editable=editableContent(parsed,n);
 if(c.title!==undefined||c.deadlineAt!==undefined){
  if(editable.title===null)throw Error('このタイトルはWikiで編集してください。');
  const {prefix,suffix,text}=titleParts(section.title);let title=c.title??text;
  if(c.deadlineAt!==undefined){
   if(!editable.deadlineAt)throw Error('この販売終了日時はWikiで編集してください。');
   const caption=deadlineCaption(title,editable.deadlineAt);
   if(caption){const t=c.deadlineAt,day=Number(t.slice(5,7))+'/'+Number(t.slice(8,10));title=title.slice(0,caption.index)+day+(caption[3]?' '+t.slice(11,16):'')+'まで'+title.slice(caption.index+caption[0].length);}
   else if(!deadlineCaption(title,c.deadlineAt))throw Error('タイトル内の販売終了日も確認してください。');
  }
  const next=prefix+title+suffix;
  raw=raw.split(/(\r?\n)/).map((line,i)=>i===0?line:line===section.title?next:line.startsWith('#fold('+section.title+',')?'#fold('+next+line.slice(6+section.title.length):line).join('');
 }
 if(c.deadlineAt!==undefined){
  const old=n.deadlineCandidates[0];raw=raw.replaceAll('&countdown('+old+')','&countdown('+c.deadlineAt.replace('T',' ')+')');
 }
 if(c.announcedAt!==undefined){
  if(editable.announcedAt===null)throw Error('この告知日はWikiで編集してください。');
  const old=n.announcedCandidates[0];
  raw=raw.replace(dateRE,(m,d)=>d===old?'&new(nodate){'+c.announcedAt+'};':m);
 }
 if(c.url!==undefined){
  if(!editable.url)throw Error('複数投稿や特殊な引用はWikiで編集してください。');
  const id=extractTweetId(c.url),old=n.tweetIds[0];
  if(parsed.notices.some(x=>x.id!==n.id&&x.tweetIds.includes(id)))throw Error('同じ投稿が登録済みです。');
  raw=raw.replace(tweetRE,(m,v)=>v===old?'#twitter_tweet('+id+')':m);
 }
 if(c.persons!==undefined){
  const names=personNames(n.box,c.persons);
  if(n.format==='open-only'&&!names.length)throw Error('個人専用のお知らせには対象ライバーが必要です。');
  // Preserve exact existing tokens, including legacy aliases, for unchanged people.
  const ids=names.flatMap(name=>{const old=section.persons.filter(id=>personName(n.box,id)===name);return old.length?old:[name];});
  raw=raw.replace(/^[^\r\n]*/,line=>line.replace(/&null\{([^{}]*)\};/,(_,body)=>{
   body=body.replace(/(?:^|\s)PERSON:.*?(?=\s[A-Z]+:|$)/g,'');
   if(ids.length)body=body.replace(/(?:^|\s)BOX:[^\s]+/,m=>m+' '+ids.map(x=>'PERSON:'+x).join(' '));
   return '&null{'+body+'};';
  }));
 }
 return raw;
}
