import {BASE,createWikiReader} from './wiki.js';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const PAGE='FrontPage/重要なお知らせ';
const oldEvent=String.raw`#includex(./マスター,"section=(filter=^(?=.*TYPE:EVENT)(?=.*FRONT:ON)(?=.*SWITCH:CLOSE))",except=^\*,titlestr=off,firsthead=off)`;
const event=oldEvent.replace('TYPE:EVENT',String.raw`TYPE:(?:EVENT|SCHOOL|COLAB)\b`);
const media=oldEvent.replace('TYPE:EVENT',String.raw`TYPE:MEDIA\b`);
const sha=s=>createHash('sha256').update(s).digest('hex');
const normalize=s=>s.replace(/\r\n/g,'\n').replace(/\n+$/,'');
function plan(source){
 const nl=source.includes('\r\n')?'\r\n':'\n',lines=source.split(/\r?\n/);
 const idx=lines.indexOf(oldEvent),nextIdx=lines.indexOf(event);
 if(idx<0){
   if(nextIdx>=0&&lines.filter(l=>l===event).length===1&&lines.filter(l=>l===media).length===1&&lines[nextIdx+2]==="|''メディア情報''|")return source;
   throw Error('unexpected-event-filter');
 }
 if(lines.filter(l=>l===oldEvent).length!==1||nextIdx>=0||lines.some(l=>!l.startsWith('//')&&l.includes('TYPE:MEDIA')))throw Error('duplicate-or-unexpected-filter');
 if(lines[idx-1]!=="|''イベント情報''|"||!/^\|.*BGCOLOR\(.*\).*COLOR\(.*\).*\|c$/.test(lines[idx-2]??''))throw Error('unexpected-event-header-style');
 const header=lines[idx-2];
 lines.splice(idx,1,event,header,"|''メディア情報''|",media);
 return lines.join(nl);
}
const testSource="|BGCOLOR(black):COLOR(white):CENTER:120|c\n|''イベント情報''|\n"+oldEvent+"\n//keep\n";
const testAfter=plan(testSource);
assert.equal(plan(testAfter),testAfter);
assert.equal(testAfter.replace(event+'\n|BGCOLOR(black):COLOR(white):CENTER:120|c\n'+ "|''メディア情報''|\n"+media,oldEvent),testSource);
const eventFilter=/^(?=.*TYPE:(?:EVENT|SCHOOL|COLAB)\b)(?=.*FRONT:ON)(?=.*SWITCH:CLOSE)/;
const mediaFilter=/^(?=.*TYPE:MEDIA\b)(?=.*FRONT:ON)(?=.*SWITCH:CLOSE)/;
for(const type of ['EVENT','SCHOOL','COLAB','MEDIA','FANBOX','GOODSNORMAL','OTHER','NEWS','OFFICIALNEWS','GOODSLIMIT','OFFICIALSTREAMS','SCHEDULEDSTREAMS','TALKPORT']){
 for(const front of ['ON','OFF'])for(const sw of ['OPEN','CLOSE']){
 const heading='* &null{TYPE:'+type+' BOX:PD FRONT:'+front+' SWITCH:'+sw+'};';
 assert.equal(eventFilter.test(heading),['EVENT','SCHOOL','COLAB'].includes(type)&&front==='ON'&&sw==='CLOSE');
 assert.equal(mediaFilter.test(heading),type==='MEDIA'&&front==='ON'&&sw==='CLOSE');
 }
}
console.log('FILTER_TESTS '+JSON.stringify({cases:52,passed:true}));
const reader=createWikiReader({cacheMs:0});
const {source:before}=await reader.getPage(PAGE),after=plan(before);
console.log('PLAN '+JSON.stringify({page:PAGE,changed:before!==after,beforeHash:sha(before),afterHash:sha(after),oldEvent,event,media,header:after.split(/\r?\n/).find((l,i,a)=>a[i+1]==="|''メディア情報''|")}));
if(before!==after){
 const auth=await fetch(BASE+'/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:process.env.WIKI_PASSWORD}),redirect:'manual',signal:AbortSignal.timeout(15000)});
 if(!auth.ok)throw Error('auth-failed');
 const {token}=await auth.json();if(typeof token!=='string'||!token)throw Error('missing-token');
 if((await reader.getPage(PAGE)).source!==before)throw Error('concurrent-page-change');
 await new Promise(r=>setTimeout(r,1500));
 const res=await fetch(BASE+'/page/'+encodeURIComponent(PAGE),{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({source:after}),redirect:'manual',signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('put-failed:'+res.status);
}
let actual;
for(const delay of [1500,2500,5000]){
 await new Promise(r=>setTimeout(r,delay));actual=(await reader.getPage(PAGE)).source;
 if(normalize(actual)===normalize(after))break;
}
if(normalize(actual)!==normalize(after)||plan(actual)!==actual)throw Error('verification-failed');
const master=(await reader.getMaster()).source,headings=master.split(/\r?\n/).filter(l=>/^\*(?!\*)/.test(l));
console.log('VERIFIED '+JSON.stringify({page:PAGE,changed:before!==after,hash:sha(actual),eventMatches:headings.filter(l=>eventFilter.test(l)).length,schoolMatches:headings.filter(l=>eventFilter.test(l)&&l.includes('TYPE:SCHOOL')).length,colabMatches:headings.filter(l=>eventFilter.test(l)&&l.includes('TYPE:COLAB')).length,mediaMatches:headings.filter(l=>mediaFilter.test(l)).length,lines:actual.split(/\r?\n/).filter(l=>l===event||l===media)}));
