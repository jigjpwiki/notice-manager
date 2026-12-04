import {parseMaster} from './parser.js';

// Match the live front-page filters exactly. Do not manage categories that
// editors have intentionally commented out (FANBOX, GOODSNORMAL, OTHER).
export const FRONT_PAGE='FrontPage/重要なお知らせ';
export const EMPTY_PREFIX='//jigwiki-empty: ';
const PLACEHOLDER='-今はお知らせがないよ（ない場合は自動で↑の項目タイトル消したい）';
const PLACEHOLDER_COMMENT='//jigwiki-placeholder: '+PLACEHOLDER;
const FILTER_END='(?=.*FRONT:ON)(?=.*SWITCH:CLOSE)';
const config=[
 ['OFFICIALNEWS','公 式',100,'TYPE:OFFICIALNEWS',true],
 ['NEWS','新着情報',100,'TYPE:NEWS',true],
 ['EVENT','イベント情報',120,'TYPE:(?:EVENT|SCHOOL|COLAB)\\b',true],
 ['MEDIA','メディア情報',120,'TYPE:MEDIA\\b',true],
 ['GOODSLIMIT','グッズ情報（期間限定）',180,'TYPE:GOODSLIMIT',true],
 ['OFFICIALSTREAMS','公式配信',100,'TYPE:OFFICIALSTREAMS',false],
 ['SCHEDULEDSTREAMS','定期配信',100,'TYPE:SCHEDULEDSTREAMS',false],
 ['TALKPORT','Talkport',100,'TYPE:TALKPORT',false],
];
export const FRONT_CATEGORIES=config.map(([id,label,width,tag,front])=>{
 const filter='^(?=.*'+tag+')'+(front?FILTER_END:'');
 return {id,label,header:'|BGCOLOR(black):COLOR(white):CENTER:'+width+'|c',title:"|''"+label+"''|",include:'#includex(./マスター,"section=(filter='+filter+')",except=^\\*,titlestr=off,firsthead=off)',filter};
});
const unwrap=l=>l.startsWith(EMPTY_PREFIX)?l.slice(EMPTY_PREFIX.length):l;
// A nested plugin can increase the number of braces in a tab without changing
// its semantic identity. Preserve the original line; match only known labels.
const tabStart=/^#tab_content\((?:&#128226;|&#x1f4e2;|📢)[ \t]*主なお知らせ\)[ \t]*(\{{2,8})[ \t]*$/i;
const detailStart=/^#tab_content\((?:&#128064;|&#x1f440;|👀)[ \t]*詳しい予定\)[ \t]*(\{{2,8})[ \t]*$/i;
const tableStyle=l=>/^(?:\/\/(?:jigwiki-empty: )?)?\|BGCOLOR\(black\):COLOR\(white\):CENTER:\d+\|c$/.test(l);
const inert=l=>!l.trim()||l.startsWith('//');
export function planFrontCategories(front,master){
 const parsed=parseMaster(master);
 if(parsed.unknown.length||!parsed.sections.length)throw Error('master-structure-unconfirmed');
 if(front.includes('\r\n')&&/(^|[^\r])\n/.test(front))throw Error('mixed-front-newlines');
 const nl=front.includes('\r\n')?'\r\n':'\n',lines=front.split(/\r?\n/);
 const starts=lines.map((l,i)=>tabStart.test(l)?i:-1).filter(i=>i>=0),details=lines.map((l,i)=>detailStart.test(l)?i:-1).filter(i=>i>=0);
 if(starts.length!==1||details.length!==1||details[0]<=starts[0])throw Error('front-tabs-unconfirmed');
 const begin=starts[0],end=details[0],closing='}'.repeat(lines[begin].match(tabStart)[1].length);
 // The closing line must precede the next tab, with only blank/comment lines
 // in between. An unknown intervening tab or body must not expand our scope.
 let close=end-1;
 while(close>begin&&inert(lines[close]))close--;
 if(close<=begin||lines[close].trim()!==closing||lines.slice(begin+1,close).some(l=>/^\s*#tab_content\(/.test(l)))throw Error('front-tab-boundary-unconfirmed');
 const headings=parsed.sections.map(s=>s.raw.split(/\r?\n/)[0]);
 const changes=[],held=[],counts={};
 for(const c of FRONT_CATEGORIES){
  const count=headings.filter(l=>new RegExp(c.filter).test(l)).length;
  counts[c.id]=count;
  const matches=[];
  for(let i=begin+1;i<close;i++)if(unwrap(lines[i])===c.title)matches.push(i);
  // A manually hidden or altered category is never silently adopted.
  if(matches.length!==1){held.push(c.id);continue;}
  const i=matches[0],head=i-1;
  if(unwrap(lines[head]??'')!==c.header){held.push(c.id);continue;}
  let next=head+1;
  while(++next<close&&!tableStyle(lines[next])){}
  const block=lines.slice(head,next);
  const includeOffsets=block.map((l,k)=>unwrap(l)===c.include?k:-1).filter(k=>k>=0);
  if(includeOffsets.length!==1){held.push(c.id);continue;}
  const inc=head+includeOffsets[0],indices=[head,i,inc];
  const hidden=indices.every(j=>lines[j].startsWith(EMPTY_PREFIX)),visible=indices.every(j=>!lines[j].startsWith('//'));
  if(!hidden&&!visible){held.push(c.id);continue;}
  // Only the exact empty placeholder may be changed beyond the three known
  // template lines. An editor's other active text keeps the entire block visible.
  const others=block.map((line,k)=>({line,index:head+k})).filter(x=>!indices.includes(x.index));
  if(others.some(x=>!inert(x.line)&&x.line!==PLACEHOLDER)){held.push(c.id);continue;}
  let changed=false;
  for(const j of indices){
   const replacement=count?unwrap(lines[j]):EMPTY_PREFIX+unwrap(lines[j]);
   if(replacement!==lines[j]){lines[j]=replacement;changed=true;}
  }
  for(const x of others)if(x.line===PLACEHOLDER){lines[x.index]=PLACEHOLDER_COMMENT;changed=true;}
  if(changed)changes.push({category:c.id,visible:count>0,count});
 }
 return {after:lines.join(nl),changes,held,counts};
}
