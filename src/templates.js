import {BOXES,TYPES} from './parser.js';
import {jst} from './policy.js';
import {stripLeadingBoxMarker} from './display-text.js';
import {normalizeSchedule,scheduleTokens,hasTopSchedule,standardSchedule,isEvent} from './notice-schedule.js';
const labels={OFFICIALNEWS:'公式',NEWS:'新着情報',EVENT:'イベント情報',SCHOOL:'学内イベント',MEDIA:'メディア情報',COLAB:'コラボイベント',GOODSLIMIT:'グッズ情報（期間限定）',GOODSNORMAL:'グッズ情報（常設）',OFFICIALSTREAMS:'公式配信',SCHEDULEDSTREAMS:'定期配信',FANBOX:'FANBOX',TALKPORT:'TalkPort',OTHER:'その他'};
const names={PN:'ぷろの&#12436;ぁ',PD:'パレデミア学園',PP:'パレプロ',PS:'パレデミアソラリス',TB:'VTuber登龍門',JG:'jig.jp',OT:'その他'};
const boxColors={PN:'orange',TB:'red',PD:'brown',PS:'lime',PP:'plum',JG:'dodgerblue',OT:'gray'};
export function extractTweetId(input){
  if(typeof input!=='string')return null;
  try{const u=new URL(input);if(u.protocol!=='https:'||u.username||u.password||u.port||!['x.com','www.x.com','twitter.com','www.twitter.com'].includes(u.hostname))return null;
    return u.pathname.match(/^\/(?:[A-Za-z0-9_]+|i\/web)\/status\/(\d{1,25})\/?$/)?.[1]??null;
  }catch{return null;}
}
function plain(value,label){
  if(typeof value!=='string'||!value.trim()||value.length>180||/[\r\n{}[\]&*#|<>:;,()]/.test(value))throw Error(label+'：記法と改行を含まない文字列を入力');
  return value.trim();
}
export function generateNotice(draft){
  const {box,type}=draft;
  if(!Object.hasOwn(BOXES,box)||!TYPES.includes(type))throw Error('所属・分類が不正');
  const title=plain(stripLeadingBoxMarker(plain(draft.title,'タイトル')),'タイトル');
  const persons=[...new Set((draft.persons??[]).map(x=>plain(x,'ライバー名')))];
  if(!draft.front&&!draft.boxTop&&!persons.length)throw Error('掲載先を選択');
  const tweetId=extractTweetId(draft.url);
  if(!tweetId)throw Error('初期版は公式X/Twitter投稿URLのみ対応');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(draft.announcedAt??'')||jst(draft.announcedAt)===null)throw Error('告知日を確認');
  const supplied=normalizeSchedule(draft.schedule??{});
  const standard=draft.schedule===undefined||supplied.topMode==='WEEKLY';
  const schedule=standard&&(!isEvent(type)||supplied.eventStartAt)?standardSchedule({type,announcedAt:draft.announcedAt,saleEndAt:draft.saleEndAt,eventStartAt:supplied.eventStartAt,deleteAt:supplied.deleteAt,boxTop:draft.boxTop}):supplied;
  if(hasTopSchedule(schedule)&&!draft.front&&!draft.boxTop)throw Error('箱トップの掲載予定にはOPEN/CLOSEペアが必要です。');
  let headline='&color('+boxColors[box]+'){&#9724;&#65038;}; '+title;
  if(type==='GOODSLIMIT'){
    if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(draft.saleEndAt??'')||jst(draft.saleEndAt)===null||jst(draft.saleEndAt)<jst(draft.announcedAt))throw Error('販売終了日時を確認');
    headline+=' '+draft.saleEndAt.slice(5,16).replace('-','/')+'まで&size(11){（あと&countdown('+draft.saleEndAt+'){&color(red){販売終了};};};）';
  }
  headline+='&new(nodate){'+draft.announcedAt+'};';
  const tags=['TYPE:'+type,'BOX:'+box,...persons.map(x=>'PERSON:'+x),'FRONT:'+(draft.front?'ON':'OFF'),'BOXTOP:'+(draft.boxTop?'ON':'OFF')].join(' ');
  const category=names[box]+labels[type];
  const switches=draft.front||draft.boxTop?['OPEN','CLOSE']:['OPEN'];
  return switches.map(sw=>'*'+category+' &null{'+tags+' SWITCH:'+sw+(scheduleTokens(schedule).length?' '+scheduleTokens(schedule).join(' '):'')+'};\n#fold('+headline+','+sw.toLowerCase()+'){{\n'+headline+'\n#twitter_tweet('+tweetId+')\n}}').join('\n\n')+'\n';
}
