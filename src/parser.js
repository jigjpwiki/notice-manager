import {SCHEDULE_TAGS,scheduleFromTags,normalizeSchedule,hasTopSchedule} from './notice-schedule.js';
// Read-only parser. No mutation, no network, no normalization of the original source.
export const TYPES=['OFFICIALNEWS','NEWS','EVENT','SCHOOL','MEDIA','COLAB','GOODSLIMIT','GOODSNORMAL','OFFICIALSTREAMS','SCHEDULEDSTREAMS','FANBOX','TALKPORT','OTHER'];
export const BOXES={PN:'ProForma Nova',TB:'VTuber登龍門',PD:'パレデミア学園',PS:'パレデミアソラリス',PP:'Palette Project',JG:'jig.jp所属',OT:'その他'};
const unique=xs=>[...new Set(xs)];
const canonical=s=>s.replace(/\r\n/g,'\n').split('\n').map(x=>x.trim()).join('\n').trim();
export function parseTags(raw){
  const tags={},persons=[],issues=[];
  // Split only at identifier boundaries. Spaces in an exact page name survive.
  const re=/(?:^|\s)([A-Z]+):/g;
  const matches=[...raw.matchAll(re)];
  if(!matches.length||raw.slice(0,matches[0].index).trim())issues.push('invalid-tag-syntax');
  for(let i=0;i<matches.length;i++){
    const m=matches[i],key=m[1],value=raw.slice(m.index+m[0].length,matches[i+1]?.index??raw.length).trim();
    if(!['TYPE','BOX','PERSON','FRONT','BOXTOP','SWITCH',...Object.values(SCHEDULE_TAGS)].includes(key)){issues.push('unknown-tag:'+key);continue;}
    if(!value||/[A-Z]+:/.test(value)){issues.push('invalid-value:'+key);continue;}
    if(key==='PERSON'){persons.push(value);continue;}
    if(key in tags)issues.push('duplicate-tag:'+key);
    tags[key]=value;
  }
  if(!TYPES.includes(tags.TYPE))issues.push('unknown-type');
  if(!Object.hasOwn(BOXES,tags.BOX??''))issues.push('unknown-box');
  for(const key of ['FRONT','BOXTOP'])if(key in tags&&!['ON','OFF'].includes(tags[key]))issues.push('invalid-'+key.toLowerCase());
  if('SWITCH' in tags&&!['OPEN','CLOSE'].includes(tags.SWITCH))issues.push('invalid-switch');
  if(tags.SWITCH==='OPEN'&&(!tags.FRONT||!tags.BOXTOP))issues.push('missing-open-flags');
  if(unique(persons).length!==persons.length)issues.push('duplicate-person');
  try{normalizeSchedule(scheduleFromTags(tags));}catch{issues.push('invalid-schedule');}
  return {tags,persons,issues:unique(issues)};
}

function blockInfo(raw){
  const lines=raw.split(/\r?\n/),issues=[],stack=[],folds=[];
  for(const line of lines.slice(1)){
    if(/^\s*\/\//.test(line))continue;
    const close=line.match(/^\s*(\}{2,})\s*$/);
    if(close){
      const n=stack.pop();
      if(n!==close[1].length)issues.push('unbalanced-block');
      continue;
    }
    const open=line.match(/^\s*#[a-zA-Z_]+(?:\(.*\))?(\{{2,})\s*$/);
    if(open){
      if(!stack.length&&line.startsWith('#fold(')){
        const m=line.match(/^#fold\((.*?)(?:,(open|close))?\)(\{{2,})\s*$/);
        if(m)folds.push({title:m[1],mode:m[2]??null});
      }
      stack.push(open[1].length);
    }
  }
  if(stack.length)issues.push('unbalanced-block');
  return {folds,issues:unique(issues)};
}

export function parseMaster(source){
  if(typeof source!=='string')throw new TypeError('source must be text');
  const headings=[...source.matchAll(/^\*(?!\*)[^\r\n]*/gm)];
  const sections=[],unknown=[];
  for(let i=0;i<headings.length;i++){
    const h=headings[i],start=h.index,limit=headings[i+1]?.index??source.length;
    const line=h[0],tagMatches=[...line.matchAll(/&null\{([^{}]*)\};/g)];
    // Rules, dividers and indented examples remain untouched.
    if(!tagMatches.length){if(/&null|TYPE:|BOX:/.test(line))unknown.push({start,line,reason:'malformed-heading'});continue;}
    const parsed=parseTags(tagMatches[0][1]);
    const segment=source.slice(start,limit);
    // Trailing comments and whitespace belong to surrounding document, not this record.
    // Preserve their bytes in the original source.
    const raw=segment.replace(/(?:\r?\n[ \t]*(?:\/\/[^\r\n]*)?)*[ \t]*(?:\r?\n)?$/,'');
    const end=start+raw.length;
    const body=raw.slice(line.length).replace(/^\r?\n/,'');
    const info=blockInfo(raw);
    const issues=[...parsed.issues,...info.issues];
    if(tagMatches.length!==1)issues.push('multiple-tag-blocks');
    if(!body.trim())issues.push('empty-body');
    if(info.folds.length>1)issues.push('multiple-top-folds');
    const mode=info.folds[0]?.mode;
    if(parsed.tags.SWITCH==='OPEN'&&mode!=='open')issues.push('fold-switch-mismatch');
    if(parsed.tags.SWITCH==='CLOSE'&&mode==='open')issues.push('fold-switch-mismatch');
    const tweetIds=unique([...body.matchAll(/#twitter_tweet\((?:(?:https?:\/\/(?:www\.)?(?:x|twitter)\.com\/[^/\s]+\/status\/)?)(\d+)(?:\?[^)]*)?\)/g)].map(m=>m[1]));
    const dates=unique([...body.matchAll(/&new\(nodate\)\{(\d{4}-\d{1,2}-\d{1,2})\}/g)].map(m=>m[1]));
    const deadlines=unique([...body.matchAll(/&countdown\(([^)\r\n]+)\)/g)].map(m=>m[1]));
    const anchor=line.match(/\[#([a-zA-Z0-9_-]+)\]\s*$/)?.[1]??null;
    const category=line.slice(1,tagMatches[0].index).trim();
    const title=info.folds[0]?.title??body.split(/\r?\n/).find(x=>x.trim())??category;
    const normalizedBody=canonical(body.replace(/^(#fold\(.*),(?:open|close)(\)\{{2,})\s*$/gm,'$1$2'));
    const pairKey=JSON.stringify([category,parsed.tags.TYPE,parsed.tags.BOX,[...parsed.persons].sort(),parsed.tags.FRONT??null,parsed.tags.BOXTOP??null,normalizedBody]);
    sections.push({index:sections.length,start,end,raw,category,title,anchor, ...parsed,issues:unique(issues),tweetIds,dates,deadlines,pairKey});
  }
  const groups=new Map();
  for(const s of sections){if(!groups.has(s.pairKey))groups.set(s.pairKey,[]);groups.get(s.pairKey).push(s);}
  const notices=[];
  for(const members of groups.values()){
    const opens=members.filter(s=>s.tags.SWITCH==='OPEN'),closes=members.filter(s=>s.tags.SWITCH==='CLOSE');
    const first=members[0],issues=unique(members.flatMap(s=>s.issues));
    let format='single';
    if(members.length===2&&opens.length===1&&closes.length===1)format='pair';
    else if(members.length>1){format='ambiguous';issues.push('ambiguous-duplicate');}
    else if(opens.length){
      format='open-only';
      if(!(first.persons.length&&first.tags.FRONT==='OFF'&&first.tags.BOXTOP==='OFF'))issues.push('unmatched-open');
    }else if(closes.length&&first.tags.BOXTOP==='ON')issues.push('unmatched-close');
    // A lone CLOSE fold with explicit display flags may be a broken pair, not a standalone.
    if(format==='single'&&closes.length&&first.tags.FRONT!==undefined&&first.tags.BOXTOP!==undefined&&/#fold\(.*,\s*close\)/.test(first.raw))issues.push('possible-unmatched-close');
    const schedule=scheduleFromTags(first.tags);
    if(members.some(s=>JSON.stringify(scheduleFromTags(s.tags))!==JSON.stringify(schedule)))issues.push('schedule-pair-mismatch');
    if(hasTopSchedule(schedule)&&(format!=='pair'||!['ON','OFF'].includes(first.tags.BOXTOP)))issues.push('unsafe-top-schedule');
    const protectedNotice=/卒業|引退|退学|活動終了|契約終了/.test(members.map(s=>s.raw).join('\n'));
    notices.push({id:'snapshot-'+first.start,format,sections:members.map(s=>s.index),category:first.category,title:first.title,type:first.tags.TYPE??null,box:first.tags.BOX??null,persons:first.persons,front:first.tags.FRONT??null,boxTop:first.tags.BOXTOP??null,tweetIds:unique(members.flatMap(s=>s.tweetIds)),announcedCandidates:unique(members.flatMap(s=>s.dates)),deadlineCandidates:unique(members.flatMap(s=>s.deadlines)),schedule,protectedNotice,issues:unique(issues)});
  }
  return {source,sections,notices,unknown};
}
