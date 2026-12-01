import {jst} from './policy.js';
import {extractTweetId} from './templates.js';
import {personName,personNames} from './person-names.js';
const textOK=v=>typeof v==='string'&&v.trim()&&v.length<=180&&!/[\r\n{}[\]&*#|<>:;,()]/.test(v);
const dateOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&jst(v)!==null;
const dateRE=/&new\(nodate\)\{(\d{4}-\d{1,2}-\d{1,2})\};/g;
const tweetRE=/#twitter_tweet\((?:(?:https?:\/\/(?:www\.)?(?:x|twitter)\.com\/[^/\s]+\/status\/)?)(\d+)(?:\?[^)]*)?\)/g;
function titleParts(raw){
 const prefix=raw.match(/^(?:&color\([^)\n]*\)\{(?:&#(?:\d+|x[0-9a-f]+);|[◼■●◆★])+\};\s*|[◼■●◆★]\s*)/i)?.[0]??'';
 let rest=raw.slice(prefix.length),suffix='';
 const d=rest.match(/&new\(nodate\)\{\d{4}-\d{1,2}-\d{1,2}\};$/);
 if(d){suffix=d[0];rest=rest.slice(0,-d[0].length);}
 const c=rest.match(/\s*&size\([^)]*\)\{（あと&countdown\([^)]*\)\{(?:&color\([^)]*\)\{[^{}]*\};|[^{}])*?\};(?:\};）|）\};|）)$/);
 if(c){suffix=c[0]+suffix;rest=rest.slice(0,-c[0].length);}
 if(!textOK(rest))return null;
 return {prefix,text:rest,suffix};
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
 return {title:titleCanEdit(parts,n)?titleParts(n.title).text:null,announcedAt:dateOK(d)?d:null,
 url:n.tweetIds.length===1?'https://x.com/i/web/status/'+n.tweetIds[0]:null,persons:personNames(n.box,n.persons)};
}
export function normalizeContent(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['title','announcedAt','url','persons'].includes(k)))throw Error('編集項目が不正です。');
 const out={};
 for(const [k,v] of Object.entries(input)){
  if(k==='title'){if(!textOK(v))throw Error('タイトルにWiki記法や改行は使用できません。');out[k]=v.trim();}
  if(k==='announcedAt'){if(!dateOK(v))throw Error('告知日を確認してください。');out[k]=v;}
  if(k==='url'){if(typeof v!=='string'||v.length>1000||!extractTweetId(v))throw Error('Xの投稿URLを確認してください。');out[k]=v;}
  if(k==='persons'){if(!Array.isArray(v)||v.length>80||v.some(x=>!textOK(x)))throw Error('ライバー名を確認してください。');out[k]=[...new Set(v.map(x=>x.trim()))];}
 }
 return out;
}
export function patchContent(parsed,n,section,raw,changes){
 const c=normalizeContent(changes),editable=editableContent(parsed,n);
 if(c.title!==undefined){
  if(editable.title===null)throw Error('このタイトルはWikiで編集してください。');
  const {prefix,suffix}=titleParts(section.title),next=prefix+c.title+suffix;
  raw=raw.split(/(\r?\n)/).map((line,i)=>i===0?line:line===section.title?next:line.startsWith('#fold('+section.title+',')?'#fold('+next+line.slice(6+section.title.length):line).join('');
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
