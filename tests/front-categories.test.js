import test from 'node:test';
import assert from 'node:assert/strict';
import {FRONT_CATEGORIES,EMPTY_PREFIX,planFrontCategories,FRONT_PAGE} from '../src/front-categories.js';
import {syncFrontCategories} from '../src/sync-front-categories.js';
const start='#tab_content(&#128226; 主なお知らせ){{',end='#tab_content(&#128064; 詳しい予定){{';
const placeholder='-今はお知らせがないよ（ない場合は自動で↑の項目タイトル消したい）';
const block=c=>[c.header,c.title,c.include].join('\n');
const by=id=>FRONT_CATEGORIES.find(c=>c.id===id);
const manual="//|BGCOLOR(black):COLOR(white):CENTER:100|c\n//|''FANBOX''|\n//#includex(./マスター,\"section=(filter=^(?=.*TYPE:FANBOX)(?=.*FRONT:ON))\",except=^\\*,titlestr=off,firsthead=off)";
const front=[start,...FRONT_CATEGORIES.map(block),manual,'}}',end,'-予定は手動','}}',''].join('\n');
const record=(type,front='ON',sw='CLOSE')=>'*見出し &null{TYPE:'+type+' BOX:PP FRONT:'+front+' BOXTOP:OFF SWITCH:'+sw+'};\n#fold(告知,'+sw.toLowerCase()+'){{\n本文\n}}\n';
const p=(s,m)=>planFrontCategories(s,m);
test('only empty managed categories hide; grouping and manual sections are preserved',()=>{
 const master=record('NEWS')+record('SCHOOL')+record('COLAB')+record('MEDIA','OFF')+record('OFFICIALSTREAMS','OFF','OPEN');
 const r=p(front,master);
 assert.deepEqual(r.counts,{OFFICIALNEWS:0,NEWS:1,EVENT:2,MEDIA:0,GOODSLIMIT:0,OFFICIALSTREAMS:1,SCHEDULEDSTREAMS:0,TALKPORT:0});
 assert.ok(r.after.includes(block(by('EVENT'))));
 assert.ok(r.after.includes(block(by('NEWS'))));
 assert.ok(r.after.includes(block(by('MEDIA')).split('\n').map(l=>EMPTY_PREFIX+l).join('\n')));
 assert.ok(r.after.includes(manual));
 assert.ok(r.after.endsWith('}}\n'+end+'\n-予定は手動\n}}\n'));
 assert.equal(p(r.after,master).after,r.after);
});
test('new matching notice restores only owned comments; placeholder stays hidden',()=>{
 const official=by('OFFICIALNEWS');
 const initial=front.replace(block(official),[official.header,official.title,placeholder,official.include].join('\n'));
 const hidden=p(initial,record('NEWS')).after;
 assert.ok(hidden.includes(EMPTY_PREFIX+official.title));
 assert.ok(hidden.includes('//jigwiki-placeholder: '+placeholder));
 const shown=p(hidden,record('NEWS')+record('OFFICIALNEWS')).after;
 assert.ok(shown.includes(official.title+'\n//jigwiki-placeholder: '+placeholder+'\n'+official.include));
 assert.ok(!shown.includes(EMPTY_PREFIX+official.title));
});
test('manual contents, manual comments, unexpected structure and conflicting markers are not changed',()=>{
 const c=by('MEDIA'),d=by('NEWS');
 let f=front.replace(block(c),block(c)+'\n-手動で追加した告知').replace(block(d),block(d).split('\n').map(l=>'//'+l).join('\n'));
 let r=p(f,record('NEWS'));
 assert.ok(r.after.includes(block(c)+'\n-手動で追加した告知'));
 assert.ok(r.after.includes(block(d).split('\n').map(l=>'//'+l).join('\n')));
 assert.ok(r.held.includes('MEDIA')&&r.held.includes('NEWS'));
 f=front.replace(c.title,EMPTY_PREFIX+c.title);
 assert.ok(p(f,record('NEWS')).held.includes('MEDIA'));
 assert.throws(()=>p(front.replace(start,'changed'),record('NEWS')),/front-tabs-unconfirmed/);
 assert.throws(()=>p(front,'*broken TYPE:NEWS\ntext'),/master-structure-unconfirmed/);
});
test('CRLF retained and OPEN-only front NEWS does not count under the live filter',()=>{
 const r=p(front.replaceAll('\n','\r\n'),record('NEWS','ON','OPEN'));
 assert.equal(r.counts.NEWS,0);assert.ok(!/(^|[^\r])\n/.test(r.after));
});
function fixture({conflict=false,uncertain=false}={}){
 let f=front,reads=0,writes=0;
 const reader={getMaster:async()=>({source:record('NEWS')}),getPage:async page=>{assert.equal(page,FRONT_PAGE);reads++;return {source:conflict&&reads===2?f+'manual':f};}};
 const makeWriter=async()=>async s=>{writes++;f=s;if(uncertain)throw Error('transport');};
 return {reader,makeWriter,wait:async()=>{},log:()=>{},env:{WIKI_WRITE_ENABLED:'true'},get writes(){return writes;},get source(){return f;}};
}
test('front sync is idempotent, verifies one PUT even with a lost response',async()=>{
 const f=fixture({uncertain:true});
 assert.equal((await syncFrontCategories(f)).state,'verified');assert.equal(f.writes,1);
 assert.equal((await syncFrontCategories(f)).state,'no-change');assert.equal(f.writes,1);
});
test('concurrent page change and disabled writes never cause PUT',async()=>{
 const f=fixture({conflict:true});
 await assert.rejects(syncFrontCategories(f),/front-concurrent-change/);assert.equal(f.writes,0);
 assert.equal((await syncFrontCategories({...f,env:{}})).state,'disabled');assert.equal(f.writes,0);
});

test('live nested detailed tab uses three braces; only main tab changes',()=>{
 const live=front.replace(end,end+'{').replace('-予定は手動\n}}','-予定は手動\n}}}');
 const r=p(live,record('NEWS'));
 assert.ok(r.after.includes(EMPTY_PREFIX+by('MEDIA').title));
 assert.equal(r.after.slice(r.after.indexOf(end)),live.slice(live.indexOf(end)));
 assert.equal(p(r.after,record('NEWS')).after,r.after);
});
test('main tab delimiter depth, equivalent emoji and whitespace retain source; malformed boundaries fail closed',()=>{
 const live=front.replace(start,'#tab_content(📢  主なお知らせ){{{').replace('}}\n'+end,'}}}\n//manual note\n'+end);
 assert.ok(p(live,record('NEWS')).after.startsWith('#tab_content(📢  主なお知らせ){{{'));
 assert.throws(()=>p(live.replace('}}}\n//manual note','}}\n//manual note'),record('NEWS')),/front-tab-boundary-unconfirmed/);
 assert.throws(()=>p(front.replace('}}\n'+end,'#tab_content(other){{\n}}\n'+end),record('NEWS')),/front-tab-boundary-unconfirmed/);
 assert.throws(()=>p(front.replace(end,start+'\n'+end),record('NEWS')),/front-tabs-unconfirmed/);
});
