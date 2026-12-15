// Pure snapshot-based previews. Not a writer. Never normalize unrelated bytes.
import {parseMaster} from './parser.js';
import {generateNotice,extractTweetId} from './templates.js';
import {patchContent,normalizeContent} from './content-edit.js';
import {READ_SCHEDULE_TAGS,resolvedSchedule,scheduleTokens,hasTopSchedule} from './notice-schedule.js';
export function reusedPostNotices(parsed,url,excludeId=null){
  const id=extractTweetId(url);
  return id?parsed.notices.filter(n=>n.id!==excludeId&&n.tweetIds.includes(id)):[];
}
function reuseWarning(notices){
  return notices.length?['このXポストは別のお知らせで使用済みです。異なる告知として登録できます。']:[]; 
}
function select(parsed,id){
  const n=parsed.notices.find(x=>x.id===id);
  if(!n||n.issues.length)throw Error('このお知らせは構造の確認が必要です。');
  const parts=n.sections.map(i=>parsed.sections[i]);
  if(parts.some(s=>parsed.source.slice(s.start,s.end)!==s.raw))throw Error('元ソースが一致しません。');
  return {n,parts};
}
function finish(parsed,patches,kind){
  let after=parsed.source;
  for(const p of [...patches].sort((a,b)=>b.start-a.start)){
    if(after.slice(p.start,p.end)!==p.before)throw Error('差分の範囲が一致しません。');
    after=after.slice(0,p.start)+p.after+after.slice(p.end);
  }
  return {kind,patches,after,changed:after!==parsed.source};
}
export function previewDelete(parsed,id){
  const {parts}=select(parsed,id);
  // The selected source is shown in full. Adjacent comments and separators are not touched.
  return finish(parsed,parts.map(s=>({start:s.start,end:s.end,before:s.raw,after:''})),'delete');
}
export function previewFlags(parsed,id,flags={},schedule=undefined,content=undefined){
  const {n,parts}=select(parsed,id);
  const pairs=Object.entries(flags);
  if((!pairs.length&&schedule===undefined&&content===undefined)||pairs.some(([k,v])=>!['FRONT','BOXTOP'].includes(k)||!['ON','OFF'].includes(v)))throw Error('掲載先の指定が不正です。');
  if(n.format==='open-only'&&pairs.some(([,v])=>v==='ON'))throw Error('個人専用形式を他の掲載先に変更するには形式確認が必要です。');
  const dates=schedule===undefined?undefined:resolvedSchedule(n,schedule);
  const changes=content===undefined?undefined:normalizeContent(content);
  if(hasTopSchedule(dates)&&(n.format!=='pair'||!['ON','OFF'].includes(n.boxTop)))throw Error('この形式では箱トップの自動予定を設定できません。');
  const patches=parts.map(s=>{
    let first=true;
    let after=s.raw.replace(/^[^\r\n]*/,line=>{
      return line.replace(/&null\{([^{}]*)\};/,(_,body)=>{
        for(const [k,v] of pairs){
          const pattern=new RegExp('(^|\\s)'+k+':(?:ON|OFF)(?=\\s|$)','g');
          if([...body.matchAll(pattern)].length!==1)throw Error('既存の掲載先識別子が見つかりません。');
          body=body.replace(pattern,(_,prefix)=>prefix+k+':'+v);
        }
        if(dates!==undefined){
          for(const tag of Object.values(READ_SCHEDULE_TAGS))body=body.replace(new RegExp('(?:^|\\s)'+tag+':[^\\s]+(?=\\s|$)','g'),'');
          const tokens=scheduleTokens(dates);if(tokens.length)body=body.trimEnd()+' '+tokens.join(' ');
        }
        return '&null{'+body+'};';
      });
    });
    if(changes)after=patchContent(parsed,n,s,after,changes);
    return {start:s.start,end:s.end,before:s.raw,after};
  });
  const plan=finish(parsed,patches,'edit');
  const result=parseMaster(plan.after);
  const updated=result.notices.find(x=>x.id===n.id);
  if(result.notices.length!==parsed.notices.length||!updated||updated.issues.length)throw Error('変更後の構造が一致しません。');
  return {...plan,warnings:changes?.url?reuseWarning(reusedPostNotices(parsed,changes.url,n.id)):[]};
}
export function previewCreate(parsed,draft){
  let source=generateNotice(draft);
  const generated=parseMaster(source);
  if(generated.notices.length!==1||generated.notices[0].issues.length)throw Error('生成結果の構造が不正です。');
  const warnings=reuseWarning(reusedPostNotices(parsed,draft.url));
  if(!parsed.sections.length)throw Error('登録位置を確認できません。');
  // Insert after the last recognized notice, before any trailing document notes.
  const end=parsed.sections.at(-1).end;
  const eol=parsed.source.includes('\r\n')?'\r\n':'\n';
  source=source.trimEnd().replace(/\r?\n/g,eol);
  const plan=finish(parsed,[{start:end,end,before:'',after:eol+eol+source+eol}],'create');
  if(parseMaster(plan.after).notices.length!==parsed.notices.length+1)throw Error('同一内容の告知が存在するか、追加後の構造が一致しません。');
  return {...plan,warnings};
}
